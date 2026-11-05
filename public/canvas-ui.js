import {
  RARITIES,
  PETALS,
  MOBS,
  xpForLevel,
  slotsForLevel,
  petalStats,
} from "/shared/catalog.js";
import { freePetalCount, projectEquipmentMove } from "/shared/equipment.js";
import { craftTargets } from "/shared/craft.js";
import { SUPER_RARITY, UNIQUE_RARITY } from "/shared/rarities.js";
import { projectDisplayProfile } from "/ui-state.js";
import { resolvePetalBodyCount } from "/shared/presentation/multi-body.js";
import { drawPetalTooltip } from "/petal-tooltip.js";
import { compactNumber } from "/shared/format.js";
import { gameFont, paintText } from "/typography.js";
import { healthTrails, drawStatusBar } from "/status-bars.js";
import { drawFlowerBody } from "/flower-art.js";
import { TALENT_NODES, talentState } from "/shared/talents.js";
import {
  UI_COLORS, PANEL_LAYOUT, PANEL_THEMES, CARD_STYLE, CARD_INNER_INSET,
  CARD_MOTION, SLOT_LAYOUT, SLOT_SWAP_MOTION, DEATH_BUTTON_MOTION,
  UI_BREAKPOINTS, UI_INPUT, UI_MOTION, CARD_ICON_CACHE,
  CARD_RELOAD_SPIN_N, CARD_DARKEN_AMOUNT, PLAYER_HUD, TALENT_LAYOUT, COUNT_BADGE, STATUS_BAR_STYLE, UI_TEXT_FILL,
  UI_PALETTE, PANEL_ART, MINIMAP_ART, CRAFT_UI,
} from "/ui-config.js";
// 保留既有导入接口；实际调参统一在 ui-config.js。
export { CARD_RELOAD_SPIN_N, CARD_DARKEN_AMOUNT } from "/ui-config.js";
const { ink: INK, muted: MUTED, cream: CREAM, line: LINE } = UI_COLORS;
const RARITY_BORDERS = RARITIES.map(({ color }) => {
  const hex = color.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return CARD_STYLE.colors.invalidRarityBorder;
  return "#" + [0, 2, 4].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * CARD_STYLE.borderBrightness).toString(16).padStart(2, "0")).join("");
});
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const inside = (p, r) =>
  !!r && p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h;
const formatCardCount = (count) => count <= 1000 ? String(count) : compactNumber(count);
const font = gameFont;
const $ = (id) => document.getElementById(id);

export class CanvasUI {
  constructor({ canvas, getState, actions, drawPetal }) {
    Object.assign(this, { canvas, getState, actions, drawPetal });
    this.hitRegions = [];
    this.panels = {};
    this.drag = null;
    this.returnAnimations = [];
    this.equipAnimations = [];
    this.equipQueue = [];
    this.inventoryTargets = new Map();
    this.swapAnimations = [];
    this.swapHints = new Map();
    this.pendingMove = null;
    this.deathStartedAt = null;
    this.panelMotion = { inventory: 0, craft: 0, talents: 0, settings: 0 };
    this.lastFrame = null;
    this.lastEquipment = null;
    this.pointers = new Map();
    this.scroll = { inventory: 0, craft: 0, chat: 0, settings: 0 };
    this.scrollTarget = { ...this.scroll };
    this.scrollAreas = {};
    this.hover = null;
    this.mousePosition = null;
    this.blockPointer = false;
    this.composing = false;
    $("chatInput").addEventListener(
      "compositionstart",
      () => (this.composing = true),
    );
    $("chatInput").addEventListener(
      "compositionend",
      () => (this.composing = false),
    );
    for (const name of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "lostpointercapture",
    ])
      canvas.addEventListener(name, (e) => this.pointerEvent(e), {
        capture: true,
      });
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (!this.getState().joined) return;
        const p = { x: e.clientX, y: e.clientY },
          area = Object.values(this.scrollAreas)
            .reverse()
            .find((r) => inside(p, r));
        if (area) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.setScroll(
            area.key,
            this.scrollTarget[area.key] + e.deltaY,
            area.key === "inventory" || area.key === "craft" || area.key === "chat",
          );
        } else if (this.hit(p)) e.preventDefault();
      },
      { passive: false, capture: true },
    );
    canvas.addEventListener("pointerleave", () => {
      this.mousePosition = null;
      this.hover = null;
      this.blockPointer = false;
    });
    window.addEventListener("blur", () => this.cancel(true));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.cancel(true);
    });
  }
  shown(id) {
    const ui = this.getState().ui;
    const panel = { inventoryPanel: "inventory", craftWindow: "craft", craftPanel: "craft", talentWindow: "talents", settingsModal: "settings" }[id];
    return panel ? !!ui.panels[panel] : !!ui.visibility[id];
  }
  projectProfile(profile) {
    if (!profile) return profile;
    // A pending queue head is the same move, so project it only once.
    const moves = [...(this.pendingMove && !this.pendingMove.acknowledged ? [this.pendingMove] : []),
      ...this.equipQueue.filter(move => move.status === "queued")];
    return projectDisplayProfile(profile, moves, projectEquipmentMove);
  }
  displayState(state = this.getState()) { return state; }
  freeCount(type, rarity, state = this.displayState()) {
    let free = freePetalCount(state.profile, type, rarity);
    // Drag reservations are presentation only, separate from equipment counts.
    if (this.drag?.active && this.drag.from.bank === "inventory" &&
        this.drag.petal.type === type && this.drag.petal.rarity === rarity) free--;
    return Math.max(0, free);
  }
  craftAvailableCount(type, rarity, state = this.displayState()) {
    const override = state.craftAvailable?.type === type && state.craftAvailable.rarity === rarity;
    return override ? state.craftAvailable.count : this.freeCount(type, rarity, state);
  }
  move(from, to, origin = null, onSettled = null) {
    if (this.pendingMove) {
      if (origin) this.returnCard(origin.petal, origin.x, origin.y, from);
      return false;
    }
    const state = this.displayState(),
      petal = from.bank === "inventory"
        ? { type: from.petal, rarity: from.rarity }
        : (from.bank === "main" ? state.profile?.loadout : state.profile?.reserve)?.[from.slot];
    if (!petal) return false;
    const sourceRect = this.hitRegions.find((r) => from.bank === "inventory"
        ? r.kind === "petal" && r.petal.type === petal.type && r.petal.rarity === petal.rarity
        : r.kind === "slot" && !r.animated && r.bank === from.bank && r.slot === from.slot),
      home = origin || (sourceRect ? { x: sourceRect.x + sourceRect.w / 2, y: sourceRect.y + sourceRect.h / 2 } : null),
      pending = { from: { ...from }, to: { ...to }, petal, origin: home };
    if (from.bank !== "inventory" && to.bank !== "inventory" &&
        !(from.bank === "main" && to.bank === "reserve" && from.slot === to.slot) &&
        !(from.bank === "reserve" && to.bank === "main" && from.slot === to.slot)) {
      const other = (to.bank === "main" ? state.profile?.loadout : state.profile?.reserve)?.[to.slot] || null;
      this.startSwap(from, to, petal, other);
    }
    this.pendingMove = pending;
    this.actions.displayChanged?.();
    const settle = (ok) => {
      if (this.pendingMove !== pending) return;
      this.pendingMove = null;
      if (!ok) {
        if (pending.returnAnimation) this.returnAnimations = this.returnAnimations.filter(a => a !== pending.returnAnimation);
        this.swapAnimations = this.swapAnimations.filter((a) =>
          ![from, to].some((p) => (a.from.bank === p.bank && a.from.slot === p.slot) ||
            (a.to.bank === p.bank && a.to.slot === p.slot)));
        const flight = pending.equipAnimation;
        const r = flight ? this.equipFlightPose(flight, performance.now()) :
          origin || this.hitRegions.find((r) => r.kind === "slot" && r.bank === to.bank && r.slot === to.slot) || home;
        if (flight) this.equipAnimations = this.equipAnimations.filter(a => a !== flight);
        if (r) this.returnCard(petal, r.x + (r.w || 0) / 2, r.y + (r.h || 0) / 2, from);
      }
      onSettled?.(ok);
      this.actions.displayChanged?.();
      this.processEquipQueue();
    };
    try {
      const result = this.actions.move(from, to);
      if (result && typeof result.then === "function")
        result.then((ok) => settle(ok === true), () => settle(false));
      else settle(result === true);
    } catch { settle(false); }
    return true;
  }
  equipInventory(petal, rect = null) {
    const s = this.displayState();
    if (!petal || !s.profile || s.dead || !s.connected || s.recoveryRequired || s.craftMode ||
        this.freeCount(petal.type, petal.rarity, s) <= this.returningCount(petal.type, petal.rarity)) return false;
    const source = rect && (rect.w || rect.width) > 0 ? rect :
      this.hitRegions.find(r => r.kind === "petal" && r.petal.type === petal.type && r.petal.rarity === petal.rarity) ||
      this.inventoryTargets.get(`${petal.type}:${petal.rarity}`);
    if (!source) return false;
    const size = source.w || source.width || this.panelCardSize(),
      origin = { petal: { ...petal }, x: source.x + size / 2, y: source.y + (source.h || source.height || size) / 2 };
    let to = null;
    const n = slotsForLevel(s.profile.level);
    for (const bank of ["main", "reserve"]) {
      const items = bank === "main" ? s.profile.loadout : s.profile.reserve;
      for (let slot = 0; slot < n; slot++) if (!items?.[slot]) { to = { bank, slot }; break; }
      if (to) break;
    }
    if (!to) {
      const bounce = this.returnCard(petal, origin.x, origin.y, { bank: "inventory", petal: petal.type, rarity: petal.rarity });
      if (bounce) { bounce.bounce = true; bounce.startSize = size; bounce.duration = s.prefs.motion ? CARD_MOTION.bounce.reducedDuration : CARD_MOTION.bounce.duration; }
      return false;
    }
    const flight = {
      petal: { ...petal }, from: { bank: "inventory", petal: petal.type, rarity: petal.rarity }, to,
      origin, x: origin.x, y: origin.y, startSize: size,
      start: performance.now(), duration: s.prefs.motion ? CARD_MOTION.equip.reducedDuration : CARD_MOTION.equip.duration, status: "queued",
    };
    this.equipQueue.push(flight);
    this.equipAnimations.push(flight);
    this.actions.displayChanged?.();
    this.processEquipQueue();
    return true;
  }
  processEquipQueue() {
    if (this.pendingMove || !this.equipQueue.length) return;
    const flight = this.equipQueue[0], raw = this.getState(), s = { ...raw, profile: raw.authoritativeProfile },
      items = flight.to.bank === "main" ? s.profile?.loadout : s.profile?.reserve;
    if (s.dead || !s.connected || s.recoveryRequired || s.craftMode || items?.[flight.to.slot] ||
        this.freeCount(flight.petal.type, flight.petal.rarity, s) <= 0) {
      this.equipQueue.shift();
      this.equipAnimations = this.equipAnimations.filter(a => a !== flight);
      const r = this.equipFlightPose(flight, performance.now());
      this.returnCard(flight.petal, r.x + r.w / 2, r.y + r.h / 2, flight.from);
      this.actions.displayChanged?.();
      this.processEquipQueue();
      return;
    }
    flight.status = "pending";
    const accepted = this.move(flight.from, flight.to, flight.origin, ok => {
      flight.status = ok ? "complete" : "failed";
      this.equipQueue = this.equipQueue.filter(a => a !== flight);
    });
    if (accepted && this.pendingMove && flight.status === "pending") this.pendingMove.equipAnimation = flight;
    else if (!accepted) {
      this.equipQueue = this.equipQueue.filter(a => a !== flight);
      this.equipAnimations = this.equipAnimations.filter(a => a !== flight);
      this.returnCard(flight.petal, flight.x, flight.y, flight.from);
      this.processEquipQueue();
    }
  }
  equipFlightPose(a, now) {
    const target = this.slotRect(a.to.bank, a.to.slot),
      t = clamp((now - a.start) / a.duration, 0, 1), ease = t * t * (3 - 2 * t),
      size = a.startSize + ((target?.w || a.startSize) - a.startSize) * ease,
      x = a.x + ((target ? target.x + target.w / 2 : a.x) - a.x) * ease,
      y = a.y + ((target ? target.y + target.h / 2 : a.y) - a.y) * ease -
        Math.sin(t * Math.PI) * (this.getState().prefs.motion ? CARD_MOTION.equip.reducedLift : CARD_MOTION.equip.lift);
    return { x: x - size / 2, y: y - size / 2, w: size, h: size };
  }
  blocksMouseFollow() {
    return ["inventoryPanel", "craftWindow", "craftPanel", "talentWindow", "settingsModal"].some(id => this.shown(id));
  }
  get blocksWorldPointer() {
    return this.blockPointer || this.pointers.size > 0;
  }
  region(id, r, extra = {}) {
    const region = { id, x: r.x, y: r.y, w: r.w, h: r.h, ...extra };
    this.hitRegions.push(region);
    return region;
  }
  hit(p) {
    return [...this.hitRegions]
      .reverse()
      .find((r) => inside(p, r) && (!r.clip || inside(p, r.clip)));
  }
  setScroll(key, value, smooth = false) {
    const target = clamp(value, 0, this.scrollAreas[key]?.max || 0);
    this.scrollTarget[key] = target;
    if (!smooth || this.getState().prefs.motion) this.scroll[key] = target;
  }
  cancel(forgetPosition = false, clearPointer = true) {
    if (this.drag?.active)
      this.returnCard(this.drag.petal, this.drag.x, this.drag.y, this.drag.from);
    this.drag = null;
    const pointers = [...this.pointers.values()];
    this.pointers.clear();
    for (const p of pointers) {
      if (p.region.kind === "joystick")
        this.actions.touch("joystick", { x: 0, y: 0 });
      if (p.region.kind === "touch")
        this.actions.touch(p.region.control, false);
      try {
        this.canvas.releasePointerCapture(p.id);
      } catch {}
    }
    this.blockPointer = false;
    if (forgetPosition) { this.mousePosition = null; this.hover = null; }
    if (clearPointer) this.actions.clearPointer(forgetPosition);
  }
  returnCard(petal, x, y, from = null) {
    if (!petal) return;
    const animation = {
      petal: { ...petal }, x, y, from,
      toInventory: !from || from.bank === "inventory",
      startSize: from?.bank === "inventory" ? this.panelCardSize() : CARD_MOTION.return.startSize,
      start: performance.now(), duration: this.getState().prefs.motion ? CARD_MOTION.return.reducedDuration : CARD_MOTION.return.duration,
    };
    const pending = this.pendingMove;
    if (animation.toInventory && pending?.to.bank === "inventory" &&
        pending.petal.type === petal.type && pending.petal.rarity === petal.rarity)
      pending.returnAnimation = animation;
    this.returnAnimations.push(animation);
    return animation;
  }
  returningCount(type, rarity) {
    const now = this.now ?? performance.now();
    return this.returnAnimations.filter(a => a.toInventory && a.petal.type === type &&
      a.petal.rarity === rarity && now - a.start < a.duration).length;
  }
  nearestSlot(p) {
    const covers = [this.panels.inventory, this.panels.craft].filter(Boolean);
    if (covers.some(r => inside(p, r))) return null;
    let best = null,
      distance = Infinity;
    for (const r of this.hitRegions) {
      if (r.kind !== "slot" || r.disabled || r.animated) continue;
      if (covers.some(panel => inside({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, panel))) continue;
      const dx = Math.max(r.x - p.x, 0, p.x - r.x - r.w),
        dy = Math.max(r.y - p.y, 0, p.y - r.y - r.h),
        d = Math.hypot(dx, dy);
      if (d <= Math.max(UI_INPUT.slotSnapMinDistance, r.w * UI_INPUT.slotSnapWidthRatio) && d < distance) {
        best = r;
        distance = d;
      }
    }
    return best;
  }
  pointerEvent(e) {
    const s = this.getState();
    if (!s.joined) return;
    const p = { x: e.clientX, y: e.clientY },
      owned = this.pointers.get(e.pointerId);
    if (e.pointerType !== "touch" && ["pointerdown", "pointermove", "pointerup"].includes(e.type)) {
      this.mousePosition = p;
      this.actions.trackPointer?.(p);
    }
    if (e.type === "pointerdown") {
      const r = this.hit(p);
      this.blockPointer = !!r;
      if (!r) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      this.actions.clearPointer();
      if (document.activeElement === $("chatInput") && r.id !== "chatInput")
        this.actions.closeChat();
      const state = {
        id: e.pointerId,
        region: r,
        start: p,
        last: p,
        moved: false,
        button: e.button,
        touch: e.pointerType === "touch",
        startedAt: performance.now(),
        scrollKey: null,
      };
      this.pointers.set(e.pointerId, state);
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}
      if (r.kind === "touch") this.actions.touch(r.control, true);
      if (r.kind === "joystick") this.moveJoystick(p, r);
      if (r.kind === "scrollbar") {
        this.setScroll(r.key, this.scroll[r.key]);
        state.scrollStart = this.scroll[r.key];
      } else if (state.touch) {
        const area = Object.values(this.scrollAreas).find((a) => inside(p, a));
        if (area) this.setScroll(area.key, this.scroll[area.key]);
      }
      if (
        ["slot", "petal"].includes(r.kind) &&
        !s.craftMode &&
        !this.shown("craftWindow") &&
        !this.shown("craftPanel") &&
        !s.dead &&
        s.connected &&
        r.petal &&
        !r.disabled &&
        (r.from.bank !== "inventory" || r.freeCount > 0) &&
        e.button === 0 &&
        !this.drag &&
        !this.pendingMove
      )
        this.drag = {
          pointerId: e.pointerId,
          from: r.from,
          petal: r.petal,
          x: r.x + r.w / 2,
          y: r.y + r.h / 2,
          pointerX: p.x,
          pointerY: p.y,
          originX: r.x + r.w / 2,
          originY: r.y + r.h / 2,
          size: r.w,
          active: false,
          target: null,
        };
      return;
    }
    if (e.type === "pointermove") {
      this.hover = this.hit(p);
      if (e.pointerType !== "touch") {
        this.blockPointer = !!this.hover;
        this.canvas.style.cursor = this.drag?.active
          ? "grabbing"
          : this.hover && this.hover.kind !== "panel"
            ? "pointer"
            : "";
      }
      if (!owned) {
        if (this.hover) e.stopImmediatePropagation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      const r = owned.region;
      if (Math.hypot(p.x - owned.start.x, p.y - owned.start.y) > UI_INPUT.dragThreshold)
        owned.moved = true;
      if (r.kind === "joystick") this.moveJoystick(p, r);
      else if (r.kind === "scrollbar") {
        const a = this.scrollAreas[r.key];
        if (a)
          this.setScroll(
            r.key,
            owned.scrollStart +
              ((p.y - owned.start.y) * a.max) / Math.max(1, a.h - r.h),
          );
      } else if (this.drag?.pointerId === e.pointerId) {
        if (s.craftMode || s.dead || !s.connected) {
          this.cancel();
          return;
        }
        const area = this.scrollAreas.inventory;
        const dx = p.x - owned.start.x,
          dy = p.y - owned.start.y;
        if (
          owned.touch &&
          this.drag.from.bank === "inventory" &&
          !this.drag.active &&
          area?.max > 0 &&
          inside(p, area) &&
          Math.abs(dy) > UI_INPUT.touchScroll.distance &&
          Math.abs(dy) > Math.abs(dx) * UI_INPUT.touchScroll.verticalRatio &&
          performance.now() - owned.startedAt < UI_INPUT.touchScroll.windowMs
        ) {
          owned.scrollKey = "inventory";
          this.drag = null;
          this.setScroll(
            "inventory",
            this.scroll.inventory - (p.y - owned.last.y),
          );
        } else {
          Object.assign(this.drag, { pointerX: p.x, pointerY: p.y, active: owned.moved });
          this.drag.target = this.nearestSlot(p);
        }
      } else if (owned.touch && owned.moved) {
        const a = owned.scrollKey
          ? this.scrollAreas[owned.scrollKey]
          : Object.values(this.scrollAreas).find((a) => inside(owned.start, a));
        if (a) this.setScroll(a.key, this.scroll[a.key] - (p.y - owned.last.y));
      }
      owned.last = p;
      return;
    }
    if (!owned) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const cancelled = e.type !== "pointerup",
      r = owned.region;
    if (r.kind === "joystick") this.actions.touch("joystick", { x: 0, y: 0 });
    if (r.kind === "touch") this.actions.touch(r.control, false);
    const d = this.drag?.pointerId === e.pointerId ? this.drag : null;
    if (d) {
      this.drag = null;
      if (d.active) {
        const target =
          !cancelled && !s.craftMode && !this.shown("craftWindow") && !this.shown("craftPanel") && !s.dead && s.connected
            ? this.nearestSlot(p)
            : null;
        if (target) {
          if (d.from.bank !== target.bank || d.from.slot !== target.slot)
            this.move(d.from, { bank: target.bank, slot: target.slot },
              { petal: d.petal, x: d.x, y: d.y });
          else this.returnCard(d.petal, d.x, d.y, d.from);
        } else {
          if (!cancelled && !s.craftMode && !this.shown("craftWindow") && !this.shown("craftPanel") && !s.dead && s.connected && d.from.bank !== "inventory") {
            this.move(d.from, { bank: "inventory" }, { petal: d.petal, x: d.x, y: d.y });
            this.returnCard(d.petal, d.x, d.y);
          } else this.returnCard(d.petal, d.x, d.y, d.from);
        }
      } else if (!cancelled && !owned.moved) this.activate(r, owned.button, e);
    } else if (
      !cancelled &&
      !owned.moved &&
      inside(p, r) &&
      (!r.clip || inside(p, r.clip))
    )
      this.activate(r, owned.button, e);
    this.pointers.delete(e.pointerId);
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {}
    this.blockPointer = e.pointerType !== "touch" && !!this.hit(p);
  }
  moveJoystick(p, r) {
    const dx = p.x - r.x - r.w / 2,
      dy = p.y - r.y - r.h / 2,
      k = Math.min(1, 33 / (Math.hypot(dx, dy) || 1));
    this.actions.touch("joystick", { x: (dx * k) / 33, y: (dy * k) / 33 });
  }
  activate(r, button, e) {
    const s = this.displayState();
    if (s.dead && r.id !== "respawnBtn") return;
    if (r.id === "respawnBtn" && (!s.dead || !s.connected || s.ui.respawnPending)) return;
    if (r.disabled) return;
    if (r.kind === "talent") {
      if (this.shown("talentWindow")) this.actions.unlockTalent?.(r.nodeId);
    } else if (r.kind === "craftCell") {
      if (this.shown("craftWindow") && r.freeCount > 0)
        this.actions.stageCraft?.(r.petal, !!e?.shiftKey, r);
    } else if (r.kind === "craftPreview") {
      if (this.shown("craftWindow")) this.actions.releaseCraft?.();
    } else if (r.kind === "petal") {
      this.equipInventory(r.petal, r);
    } else if (r.kind === "slot") {
      if (s.dead || !s.connected) return;
      if (s.craftMode || this.shown("craftWindow") || this.shown("craftPanel")) {
        if (r.petal) this.move(r.from, { bank: "inventory" });
        return;
      }
      if (button === 2 && r.petal) {
        this.move(r.from, { bank: "inventory" });
        this.returnCard(r.petal, r.x + r.w / 2, r.y + r.h / 2);
      } else this.actions.swapSlot?.(r.from?.slot);
    } else if (r.panelName && this.actions.togglePanel) this.actions.togglePanel(r.panelName);
    else if (r.id === "inventoryLayout") {
      this.setScroll("inventory", 0);
        this.actions.toggleInventoryLayout?.();
    } else if (r.kind === "setting") this.actions.setting(r.key);
    else if (r.kind === "settingsTab") {
      this.actions.settingsPage(r.page);
      this.setScroll("settings", 0);
    }
    else if (["craftBtn", "uniqueCraftBtn", "eternalCraftBtn"].includes(r.id) && this.actions.craft)
      this.actions.craft(!!e?.shiftKey, r.targetRarity);
    else if (r.id === "chatInput") this.actions.openChat();
    else if (r.id === "sendChat") this.actions.submitChat();
    else if (!["panel", "scrollbar", "touch", "joystick"].includes(r.kind))
      this.actions.click(r.id);
  }
  box(c, r, fill = CREAM, stroke = LINE, radius = 15, shadow = false, lineWidth = 1) {
    c.save();
    if (shadow) {
      c.shadowColor = UI_PALETTE.shadow;
      c.shadowBlur = PANEL_ART.frameShadowBlur;
      c.shadowOffsetY = PANEL_ART.frameShadowOffsetY;
    }
    c.beginPath();
    c.roundRect(r.x, r.y, r.w, r.h, Math.min(radius, r.w / 2, r.h / 2));
    c.fillStyle = fill;
    c.fill();
    c.shadowColor = "transparent";
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = lineWidth;
      c.stroke();
    }
    c.restore();
  }
  text(
    c,
    text,
    x,
    y,
    size = 12,
    color = INK,
    weight = 500,
    align = "left",
    maxWidth,
  ) {
    c.font = font(size, weight);
    c.textAlign = align;
    c.textBaseline = "middle";
    paintText(c, String(text), x, y, size, maxWidth, color);
  }
  closeButton(c, id, r, options = {}) {
    const hover = this.hover?.id === id;
    this.box(c, r, hover ? UI_PALETTE.closeHover : UI_PALETTE.closeFill, UI_PALETTE.closeStroke, 6);
    this.text(c, "×", r.x + r.w / 2, r.y + r.h / 2,
      options.size || 20, options.textColor || UI_PALETTE.closeText, 700, "center");
    this.region(id, r, { kind: "button", ...options });
  }
  button(c, id, text, r, options = {}) {
    if (text === "×") return this.closeButton(c, id, r, options);
    const hover = this.hover?.id === id;
    this.box(
      c,
      r,
      options.fill || (options.primary
        ? options.disabled
          ? UI_PALETTE.primaryDisabled
          : hover
            ? UI_PALETTE.primaryHover
            : UI_PALETTE.primary
        : hover
          ? UI_PALETTE.secondaryHover
          : UI_PALETTE.secondary),
      options.stroke || (options.primary ? UI_PALETTE.primaryStroke : UI_PALETTE.secondaryStroke),
      options.radius ?? 10,
      options.shadow ?? false,
      options.borderWidth ?? 1,
    );
    this.text(
      c,
      text,
      r.x + r.w / 2,
      r.y + r.h / 2,
      options.size || 12,
      options.textColor || INK,
      650,
      "center",
      r.w - 10,
    );
    this.region(id, r, { kind: "button", ...options });
  }
  panel(c, key, r) {
    this.compactPanel(c, key, r);
  }
  bar(c, r, ratio, color) {
    this.box(c, r, UI_PALETTE.barTrack, null, r.h / 2);
    if (ratio > 0)
      this.box(
        c,
        { ...r, w: Math.max(r.h, r.w * clamp(ratio, 0, 1)) },
        color,
        null,
        r.h / 2,
      );
  }
  drawCardIcon(c, petal, x, y, size) {
    if (!petal) return;
    this.cardIcons ||= new Map();
    const bodyCount = resolvePetalBodyCount(PETALS[petal.type], petal, talentState(this.getState().profile));
    const key = `${petal.type}:${petal.rarity ?? 0}:${bodyCount}`;
    let icon = this.cardIcons.get(key);
    if (!icon) {
      icon = document.createElement("canvas");
      const logicalSize = CARD_ICON_CACHE.logicalSize,
        bitmapSize = Math.max(1, Math.round(logicalSize * CARD_ICON_CACHE.pixelRatio));
      icon.width = bitmapSize; icon.height = bitmapSize;
      const iconCtx = icon.getContext("2d");
      iconCtx.save();
      iconCtx.scale(bitmapSize / logicalSize, bitmapSize / logicalSize);
      iconCtx.translate(logicalSize / 2, logicalSize / 2);
      iconCtx.scale(logicalSize / CARD_STYLE.iconReferenceSize, logicalSize / CARD_STYLE.iconReferenceSize);
      this.drawPetal(iconCtx, petal.type, petal.rarity, 0, { ...petal, bodyCount });
      iconCtx.restore();
      if (this.cardIcons.size >= CARD_ICON_CACHE.maxEntries) this.cardIcons.delete(this.cardIcons.keys().next().value);
      this.cardIcons.set(key, icon);
    } else {
      this.cardIcons.delete(key);
      this.cardIcons.set(key, icon);
    }
    c.drawImage(icon, x - size / 2, y - size / 2, size, size);
  }
  countBadge(c, count, r, { rightInset = COUNT_BADGE.rightInset, topOffset = COUNT_BADGE.topOffset } = {}) {
    c.save();
    c.translate(r.x + r.w - rightInset, r.y + topOffset);
    c.rotate(COUNT_BADGE.angle);
    const size = Math.max(COUNT_BADGE.minFontSize, Math.min(COUNT_BADGE.maxFontSize, r.w * COUNT_BADGE.fontRatio));
    c.font = font(size);
    c.textAlign = "right"; c.textBaseline = "middle";
    const label = `x${formatCardCount(count)}`;
    paintText(c, label, 0, 0, size, undefined, COUNT_BADGE.color);
    c.restore();
  }
  hudLabel(c, label, x, y, size, align, maxWidth) {
    this.text(c, label, x, y, size, PLAYER_HUD.textColor, 700, align, maxWidth);
  }
  card(c, petal, r, options = {}) {
    if (options.scale && options.scale !== 1) {
      c.save();
      c.translate(r.x, r.y);
      c.scale(options.scale, options.scale);
      this.card(c, petal, { x: 0, y: 0, w: r.w / options.scale, h: r.h / options.scale },
        { ...options, scale: 1 });
      c.restore();
      return;
    }
    const rarity = RARITIES[petal?.rarity],
      fill = options.fill || (petal && rarity ? rarity.color : CARD_STYLE.colors.emptyFill),
      shadeFill = (color) => {
        const hex = typeof color === "string" ? color.replace("#", "") : "";
        if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return CARD_STYLE.colors.invalidShade;
        return `#${[0, 2, 4].map((i) => Math.round(clamp(parseInt(hex.slice(i, i + 2), 16) - CARD_DARKEN_AMOUNT, 0, 255)).toString(16).padStart(2, "0")).join("")}${hex.length === 8 ? hex.slice(6) : ""}`;
      },
      durability = Number.isFinite(options.durability) ? clamp(options.durability, 0, 1) : null,
      reloadProgress = Number.isFinite(options.reloadProgress) ? clamp(options.reloadProgress, 0, 1) : null,
      cardRadius = Math.max(CARD_STYLE.backgroundRadius.min, r.w * CARD_STYLE.backgroundRadius.ratio);
    const drawDurabilityBand = () => {
      if (durability === null || durability <= 0 || !petal) return;
      c.save();
      try {
        c.beginPath();
        c.roundRect(r.x + CARD_STYLE.borderInset, r.y + CARD_STYLE.borderInset,
          r.w - CARD_STYLE.borderInset * 2, r.h - CARD_STYLE.borderInset * 2,
          Math.max(CARD_STYLE.clipRadius.min, r.w * CARD_STYLE.clipRadius.ratio));
        c.clip();
        c.fillStyle = fill;
        const inset = CARD_INNER_INSET, height = Math.max(0, r.h - inset * 2);
        c.fillRect(r.x, r.y + inset + height * (1 - durability), r.w, height * durability);
      } finally {
        c.restore();
      }
    };
    c.save();
    if (options.faded) c.globalAlpha *= CARD_STYLE.fadedOpacity;
    if (reloadProgress !== null) {
      // 与普通花瓣槽卡相同：正常深色底 + 浅色 reload 扇区。
      this.box(c, r, shadeFill(fill), null, cardRadius);
      if (reloadProgress > 0) {
        c.save();
        c.beginPath();
        c.roundRect(r.x + CARD_STYLE.borderInset, r.y + CARD_STYLE.borderInset,
          r.w - CARD_STYLE.borderInset * 2, r.h - CARD_STYLE.borderInset * 2,
          Math.max(CARD_STYLE.clipRadius.min, r.w * CARD_STYLE.clipRadius.ratio));
        c.clip();
        if (reloadProgress >= 1 - 1e-6) this.box(c, r, fill, null, cardRadius);
        else {
          const cx = r.x + r.w / 2, cy = r.y + r.h / 2,
            start = -Math.PI / 2 + CARD_RELOAD_SPIN_N * Math.PI * 2 * reloadProgress,
            end = start + Math.PI * 2 * reloadProgress;
          c.beginPath();
          c.moveTo(cx, cy);
          c.arc(cx, cy, Math.hypot(r.w, r.h), start, end);
          c.closePath();
          c.fillStyle = fill;
          c.fill();
        }
        c.restore();
      }
      // 耐久浅色层最后画，reload 扇区之上仍然能看到当前 charge。
      if (durability !== null && petal) drawDurabilityBand();
    } else if (durability !== null && petal) {
      this.box(c, r, shadeFill(fill), null, cardRadius);
      drawDurabilityBand();
    } else this.box(c, r, fill, null, cardRadius);
    c.strokeStyle = options.border || (rarity ? RARITY_BORDERS[petal.rarity] : CARD_STYLE.colors.emptyBorder);
    c.lineWidth = options.borderWidth ?? (rarity ? CARD_STYLE.borderWidth : CARD_STYLE.emptyBorderWidth);
    c.beginPath();
    c.roundRect(r.x + CARD_STYLE.borderInset, r.y + CARD_STYLE.borderInset,
      r.w - CARD_STYLE.borderInset * 2, r.h - CARD_STYLE.borderInset * 2,
      Math.max(CARD_STYLE.borderRadius.min, r.w * CARD_STYLE.borderRadius.ratio));
    c.stroke();
    if (petal) {
      const iconX = r.x + r.w / 2,
        iconY = r.y + r.h * (options.noLabel ? CARD_STYLE.iconCenterY.noLabel : r.w >= CARD_STYLE.largeCardWidth ? CARD_STYLE.iconCenterY.large : CARD_STYLE.iconCenterY.small),
        iconSize = r.w >= CARD_STYLE.largeCardWidth ? r.w : r.w * CARD_STYLE.iconReferenceSize / CARD_STYLE.smallIconReferenceSize;
      this.drawCardIcon(c, options.bodyCount === undefined ? petal : { ...petal, bodyCount: options.bodyCount }, iconX, iconY, iconSize);
      if (r.w >= PANEL_ART.cardText.labelMinWidth && !options.noLabel)
        this.text(
          c,
          PETALS[petal.type]?.zh || petal.type,
          r.x + r.w / 2,
          r.y + r.h - PANEL_ART.cardText.labelBottom,
          Math.max(PANEL_ART.cardText.labelFontMin,
            Math.min(PANEL_ART.cardText.labelFontMax, r.w * PANEL_ART.cardText.labelFontRatio)),
          UI_TEXT_FILL.slotName,
          700,
          "center",
          r.w - PANEL_ART.cardText.labelInset,
        );
      if (options.count > 1) this.countBadge(c, options.count, r);
    } else if (!options.empty)
      this.text(
        c,
        "+",
        r.x + r.w / 2,
        r.y + r.h / 2,
        Math.min(PANEL_ART.cardText.emptyPlusMax, r.w * PANEL_ART.cardText.emptyPlusRatio),
        UI_PALETTE.emptyPlus,
        400,
        "center",
      );
    if (options.index !== undefined) {
      this.box(
        c,
        { x: r.x + PANEL_ART.cardText.indexInset, y: r.y + PANEL_ART.cardText.indexInset,
          w: PANEL_ART.cardText.indexSize, h: PANEL_ART.cardText.indexSize },
        UI_PALETTE.indexChip,
        null,
        PANEL_ART.cardText.indexRadius,
      );
      this.text(
        c,
        options.index,
        r.x + PANEL_ART.cardText.indexSize / 2 + PANEL_ART.cardText.indexInset,
        r.y + PANEL_ART.cardText.indexSize / 2 + PANEL_ART.cardText.indexInset,
        PANEL_ART.cardText.indexFont,
        INK,
        700,
        "center",
      );
    }
    c.restore();
  }
  scrollArea(c, key, r, contentHeight, draw) {
    const max = Math.max(0, contentHeight - r.h);
    this.scroll[key] = clamp(this.scroll[key], 0, max);
    const target = this.scrollTarget[key] = clamp(this.scrollTarget[key], 0, max);
    this.scroll[key] += (target - this.scroll[key]) * this.scrollEase;
    if (Math.abs(target - this.scroll[key]) < UI_MOTION.scrollSnapDistance) this.scroll[key] = target;
    this.scrollAreas[key] = { ...r, key, max, contentHeight };
    c.save();
    c.beginPath();
    c.rect(r.x, r.y, r.w, r.h);
    c.clip();
    draw(this.scroll[key]);
    c.restore();
    if (max > 0) {
      const sb = PANEL_ART.scrollbar,
        track = { x: r.x + r.w - sb.inset, y: r.y + sb.top,
          w: sb.width, h: r.h - sb.top * 2 };
      this.box(c, track, key === "craft" ? CRAFT_UI.background : UI_PALETTE.scrollTrack, null, 2);
      const thumbH = Math.min(
          track.h,
          Math.max(sb.thumbMin, (track.h * r.h) / contentHeight),
        ),
        thumb = {
          x: track.x,
          y: track.y + ((track.h - thumbH) * this.scroll[key]) / max,
          w: sb.width,
          h: thumbH,
        };
      this.box(c, thumb, UI_PALETTE.scrollThumb, null, 2);
      this.region(
        `${key}-scrollbar`,
        { ...thumb, x: thumb.x - sb.inset, w: sb.hitWidth },
        { kind: "scrollbar", key },
      );
    }
  }
  draw(c, width, height, now) {
    const raw = this.getState();
    if (!raw.joined) { this.lastFrame = null; this.deathStartedAt = null; return; }
    this.dt = clamp(this.lastFrame === null ? 1 / UI_MOTION.fallbackFps : (now - this.lastFrame) / 1000, 0, UI_MOTION.maxFrameDtMs / 1000);
    this.lastFrame = now;
    this.now = now;
    const s = this.displayState(raw);
    if (!s.dead) this.deathStartedAt = null;
    else if (this.deathStartedAt === null) this.deathStartedAt = now;
    this.scrollEase = s.prefs.motion ? 1 : 1 - Math.exp(-this.dt / (UI_MOTION.scrollTimeMs / 1000));
    this.width = width;
    this.height = height;
    this.hitRegions = [];
    this.panels = {};
    this.inventoryTargets.clear();
    this.scrollAreas = {};
    if ((!s.connected || s.dead || s.craftMode) && this.drag) this.cancel();
    this.mobile = width < UI_BREAKPOINTS.mobileWidth;
    this.short = height < UI_BREAKPOINTS.shortHeight;
    for (const [key, open] of [["inventory", this.shown("inventoryPanel")], ["craft", this.shown("craftWindow")], ["talents", this.shown("talentWindow")], ["settings", this.shown("settingsModal")]]) {
      const target = open ? 1 : 0;
      this.panelMotion[key] += (target - this.panelMotion[key]) * (1 - Math.exp(-this.dt / ((s.prefs.motion ? UI_MOTION.reducedPanelTimeMs : UI_MOTION.panelTimeMs) / 1000)));
      if (Math.abs(target - this.panelMotion[key]) < UI_MOTION.panelSnapEpsilon) this.panelMotion[key] = target;
    }
    if (this.drag?.active) {
      const d = this.drag;
      d.target = d.target ? { ...d.target, ...this.slotRect(d.target.bank, d.target.slot) } : null;
      const tx = d.target ? d.target.x + d.target.w / 2 : d.pointerX,
        ty = d.target ? d.target.y + d.target.h / 2 : d.pointerY,
        // Exponential time-based following stays consistent at 30/60/144 fps.
        alpha = 1 - Math.exp(-this.dt / ((s.prefs.motion ? UI_MOTION.reducedDragFollowTimeMs : UI_MOTION.dragFollowTimeMs) / 1000));
      d.x += (tx - d.x) * alpha;
      d.y += (ty - d.y) * alpha;
    }
    c.save();
    c.globalAlpha = 1;
    this.drawHud(c, s, width, height);
    this.drawEquipment(c, s, width, height);
    this.drawRails(c, s);
    this.drawChat(c, s, width);
    if (!s.dead) {
      if (s.coarse) this.drawTouch(c, s, width);
      if (this.panelMotion.inventory > 0) this.drawInventory(c, s, width, height);
      if (this.panelMotion.craft > 0) this.drawCraft(c, s, width, height);
      if (this.panelMotion.talents > 0) this.drawTalents(c, s, width, height);
      if (this.panelMotion.settings > 0) this.drawSettings(c, s, width, height);
      if (this.shown("connection")) this.drawConnection(c, width, height);
    }
    this.drawToasts(c, width, height);
    this.drawFloatingCards(c, now);
    if (s.dead) this.drawDeath(c, width, height, s);
    if (this.mousePosition && !this.drag?.active && !s.dead) {
      const hovered = this.hit(this.mousePosition);
      if (hovered?.petal && ["petal", "craftCell", "slot"].includes(hovered.kind) &&
          (hovered.kind === "slot" || hovered.freeCount > 0)) {
        drawPetalTooltip(c, {
          petal: hovered.kind === "slot" ? { ...hovered.petal,
            bodyCount: this.slotCardState(s, hovered.bank, hovered.slot, hovered.petal).bodyCount } : hovered.petal,
          anchor: hovered, mouse: this.mousePosition, width, height,
          drawPetal: this.drawPetal, profile: s.profile,
          count: hovered.kind === "craftCell" ? hovered.freeCount : null,
        });
      }
    }
    c.restore();
  }
  drawHudBoard(c, config, bar) {
    const left = config.x,
      right = bar.x + bar.w,
      radius = bar.h / 2;
    if (!(right > left)) return;
    c.save();
    try {
      c.fillStyle = config.healthBorderColor;
      c.beginPath();
      c.roundRect(left, bar.y, right - left, bar.h, radius);
      c.fill();
    } finally {
      c.restore();
    }
  }
  drawHudAvatar(c, centerX, centerY, radius, look = { x: 0, y: 0 }, player = null) {
    if (!(radius > 0)) return;
    c.save();
    try {
      c.translate(centerX, centerY);
      c.scale(radius / 24, radius / 24);
      drawFlowerBody(c, { lookX: look.x, lookY: look.y, player });
    } finally {
      c.restore();
    }
  }
  hudAvatarLook(player, centerX, centerY) {
    const angle = player?.angle || 0;
    let x = Math.cos(angle) * 2, y = Math.sin(angle) * 2;
    const mouse = this.mousePosition;
    if (mouse && Number.isFinite(mouse.x) && Number.isFinite(mouse.y)) {
      const dx = mouse.x - centerX, dy = mouse.y - centerY,
        distance = Math.hypot(dx, dy);
      if (distance > 0.001) {
        x = (dx / distance) * 2;
        y = (dy / distance) * 2;
      }
    }
    return { x, y };
  }
  drawHud(c, s, w) {
    const compact = this.mobile, config = PLAYER_HUD,
      x = config.x, y = config.y, p = s.player,
      avatarRadius = config.avatarRadius,
      avatarCenterX = x + avatarRadius,
      avatarCenterY = y + config.healthHeight / 2,
      barX = avatarCenterX + avatarRadius + config.avatarGap,
      healthWidth = Math.min(compact ? config.mobileHealthWidth : config.healthWidth,
        Math.max(96, w - 140 - avatarRadius * 2 - config.avatarGap)),
      xpWidth = Math.min(compact ? config.mobileXpWidth : config.xpWidth, healthWidth),
      health = { x: barX, y, w: healthWidth, h: config.healthHeight },
      experience = { x: barX, y: y + health.h + config.gap, w: xpWidth, h: config.xpHeight },
      hp = Math.max(0, p?.hp || 0), maxHp = Math.max(1, p?.maxHp || 100),
      level = s.profile?.level ?? 1, currentXp = Math.max(0, s.profile?.xp || 0), need = xpForLevel(level),
      hovered = inside(this.mousePosition || {}, experience);
    this.drawHudBoard(c, config, health);
    this.drawHudAvatar(c, avatarCenterX, avatarCenterY, avatarRadius,
      s.hudLook || this.hudAvatarLook(p, avatarCenterX, avatarCenterY), p);
    // 仅记录布局/命中范围，不绘制 player 面板背景。
    const panelTop = Math.min(y, avatarCenterY - avatarRadius),
      panelBottom = Math.max(y + health.h + config.gap + experience.h, avatarCenterY + avatarRadius);
    this.panels.player = {
      x, y: panelTop, w: avatarRadius * 2 + config.avatarGap + healthWidth,
      h: panelBottom - panelTop,
    };
    const healthState = healthTrails.sample("player:" + s.id, hp, maxHp, this.now, s.prefs.motion);
    drawStatusBar(c, health, {
      ...healthState,
      borderWidth: config.healthBorderWidth,
      borderColor: config.healthBorderColor,
    });
    this.hudLabel(c, s.profile?.name || "小花", barX + health.w / 2, y + health.h / 2,
      config.idFontSize, "center", health.w - config.padding * 2);
    drawStatusBar(c, experience, {
      current: currentXp / need,
      color: STATUS_BAR_STYLE.xpColor,
      borderWidth: config.xpBorderWidth,
      borderColor: config.xpBorderColor,
    });
    this.hudLabel(c, hovered ? `${compactNumber(currentXp)}/${compactNumber(need)}` : `lv${level}`,
      experience.x + experience.w / 2, experience.y + experience.h / 2,
      config.xpFontSize, "center", experience.w - config.padding * 2);
    this.region("player-status", health, { kind: "panel" });
    this.region("player-experience", experience, { kind: "panel" });
    const map = PANEL_ART.mapPanel,
      ms = this.short ? map.short : compact ? map.mobile : map.desktop,
      mr = { x: w - ms - map.xInset, y: map.topY, w: ms, h: ms + map.heightExtra };
    this.panel(c, "map", mr);
    const biome = s.world.biomes.find(
      (b) => p && p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h,
    );
    this.text(
      c,
      biome?.name || "花园",
      mr.x + map.headerInset,
      mr.y + 13,
      compact ? map.titleCompact : map.title,
      UI_TEXT_FILL.right,
      700,
    );
    if (!compact)
      this.text(
        c,
        `● ${s.snapshot?.online ?? 1} 在线`,
        mr.x + mr.w - map.headerInset,
        mr.y + 13,
        map.onlineFont,
        UI_TEXT_FILL.right,
        500,
        "right",
      );
    this.drawMap(c, s, { x: mr.x + map.contentInset, y: mr.y + map.contentTop,
      w: ms - map.contentInset * 2, h: ms - map.contentInset * 2 });
    this.text(
      c,
      compact
        ? `${Math.round(p?.x || 0)}, ${Math.round(p?.y || 0)}`
        : `${Math.round(p?.x || 0)}, ${Math.round(p?.y || 0)} · ${s.latency || "—"} ms`,
      mr.x + ms / 2,
      mr.y + mr.h - map.footerInset,
      compact ? map.footerCompact : map.footer,
      UI_TEXT_FILL.right,
      500,
      "center",
    );
  }
  drawMap(c, s, r) {
    c.save();
    c.beginPath();
    c.rect(r.x, r.y, r.w, r.h);
    c.clip();
    c.fillStyle = UI_PALETTE.mapBackground;
    c.fillRect(r.x, r.y, r.w, r.h);
    const world = s.world,
      scale = Math.min(r.w / world.width, r.h / world.height),
      ox = r.x + (r.w - world.width * scale) / 2,
      oy = r.y + (r.h - world.height * scale) / 2;
    for (const b of world.biomes) {
      c.fillStyle = b.color;
      c.fillRect(ox + b.x * scale, oy + b.y * scale, b.w * scale, b.h * scale);
    }
    const hud = MINIMAP_ART.hud;
    for (const m of s.renderedScene?.mobs || []) {
      c.beginPath();
      c.arc(
        ox + m.x * scale,
        oy + m.y * scale,
        MOBS[m.type]?.boss ? hud.bossRadius : hud.mobRadius,
        0,
        Math.PI * 2,
      );
      c.fillStyle = MOBS[m.type]?.boss ? UI_PALETTE.mapBoss : UI_PALETTE.mapMob;
      c.fill();
    }
    for (const p of s.renderedScene?.players || []) {
      if (!p.alive) continue;
      c.beginPath();
      c.arc(
        ox + p.x * scale,
        oy + p.y * scale,
        p.id === s.id ? hud.selfRadius : hud.playerRadius,
        0,
        Math.PI * 2,
      );
      c.fillStyle = UI_PALETTE.mapPlayer;
      c.fill();
      c.strokeStyle = UI_PALETTE.mapStroke;
      c.lineWidth = hud.strokeWidth;
      c.stroke();
    }
    c.restore();
  }
  bottomLayout(s, w, h) {
    const n = slotsForLevel(s.profile?.level || 1),
      gap = this.mobile ? SLOT_LAYOUT.mobileGap : SLOT_LAYOUT.desktopGap,
      size = Math.min(this.mobile ? SLOT_LAYOUT.mobileSize : this.short ? SLOT_LAYOUT.shortSize : SLOT_LAYOUT.desktopSize, (w - SLOT_LAYOUT.widthInset - (n - 1) * gap) / n),
      reserveScale = SLOT_LAYOUT.reserveScale,
      total = n * size + (n - 1) * gap,
      open = this.shown("chatForm"), chatHeight = open ? PANEL_ART.chat.openHeight : PANEL_ART.chat.closedHeight,
      logHeight = s.ui.chatRows.length ? this.short ? PANEL_ART.chat.logShort : this.mobile ? PANEL_ART.chat.logMobile : PANEL_ART.chat.logDesktop : 0,
      minimumChatWidth = this.mobile ? PANEL_ART.chat.minWidthMobile : PANEL_ART.chat.minWidthDesktop;
    let x = (w - total) / 2;
    if (x - PANEL_ART.chat.leftGuard < minimumChatWidth &&
        w - total - PANEL_ART.chat.rightGuard >= minimumChatWidth) x = w - total - PANEL_ART.chat.x;
    const stacked = x - PANEL_ART.chat.leftGuard < minimumChatWidth,
      chatWidth = stacked
        ? Math.min(this.mobile ? PANEL_ART.chat.widthMobile : PANEL_ART.chat.widthDesktop, w - PANEL_ART.chat.widthInset)
        : Math.min(this.mobile ? PANEL_ART.chat.widthMobile : PANEL_ART.chat.widthDesktop, x - PANEL_ART.chat.leftGuard),
      chatY = h - PANEL_ART.chat.bottom - chatHeight,
      logY = chatY - (logHeight ? logHeight + PANEL_ART.chat.gap : 0),
      equipmentBottom = stacked ? logY - SLOT_LAYOUT.stackedBottomGap : h - SLOT_LAYOUT.bottomInset,
      equipmentY = equipmentBottom - size * (1 + reserveScale) - SLOT_LAYOUT.bankGap;
    return {
      equipment: { n, gap, size, total, x, y: equipmentY, reserveScale },
      chat: { x: PANEL_ART.chat.x, y: chatY, w: chatWidth, h: chatHeight, logH: logHeight, logY }, stacked,
    };
  }
  slotRect(bank, slot) {
    const e = this.bottom?.equipment;
    if (!e) return null;
    const scale = bank === "reserve" ? e.reserveScale : 1,
      size = e.size * scale, total = e.total * scale;
    return { x: e.x + (e.total - total) / 2 + slot * (e.size + e.gap) * scale,
      y: e.y + (bank === "reserve" ? e.size + SLOT_LAYOUT.bankGap : 0), w: size, h: size };
  }
  animateSwap(slot) {
    if (!this.bottom || !Number.isInteger(slot)) return;
    const s = this.displayState(), main = s.profile?.loadout?.[slot] || null,
      reserve = s.profile?.reserve?.[slot] || null,
      signature = JSON.stringify([main, reserve]), now = performance.now(), hint = this.swapHints.get(slot);
    if (hint?.signature === signature && now - hint.start < SLOT_SWAP_MOTION.repeatGuardMs) return;
    this.swapHints.set(slot, { signature, start: now });
    this.startSwap({ bank: "main", slot }, { bank: "reserve", slot }, main, reserve, now);
  }
  startSwap(from, to, source, target, now = performance.now()) {
    this.swapAnimations = this.swapAnimations.filter((a) => ![from, to].some((p) =>
      (a.from.bank === p.bank && a.from.slot === p.slot) || (a.to.bank === p.bank && a.to.slot === p.slot)));
    this.returnAnimations = this.returnAnimations.filter(a => a.toInventory || !a.from ||
      ![from, to].some(p => p.bank === a.from.bank && p.slot === a.from.slot));
    const duration = this.getState().prefs.motion ? SLOT_SWAP_MOTION.reducedDuration : SLOT_SWAP_MOTION.duration;
    for (const [a, b, petal, direction] of [[from, to, source, 1], [to, from, target, -1]])
      if (petal) this.swapAnimations.push({ from: a, to: b, petal: { ...petal }, start: now, duration, direction });
  }
  slotCardState(s, bank, slot, petal) {
    const state = { durability: 1 };
    if (!petal) return state;
    const bonuses = talentState(s.profile);
    state.bodyCount = resolvePetalBodyCount(PETALS[petal.type], petal, bonuses);
    if (bank !== "main") return state;
    const now = s.dead
      ? (this.deadCardNow ??= (Number.isFinite(this.now) ? this.now : performance.now()))
      : this.now;
    if (!s.dead) this.deadCardNow = null;
    const snapshotPlayer = s.snapshot?.players?.find((player) => player.id === s.id),
      runtime = s.player?.petals?.[slot] || snapshotPlayer?.petals?.[slot];
    if (!runtime || runtime.type !== petal.type || runtime.rarity !== petal.rarity) return state;
    const key = `${bank}:${slot}:${petal.type}:${petal.rarity}`;
    if ((runtime.reloadCooldown === null || runtime.reloadCooldown === undefined) && this.reloadClocks?.has(key)) {
      // 回充完成时直接接上当前耐久，不从reload期间的0再做矩形补满动画。
      this.durabilityClocks?.delete(key);
    }
    state.bodyCount = resolvePetalBodyCount(PETALS[petal.type], runtime, bonuses);
    const durability = Number(runtime.cardDurability);
    if (Number.isFinite(durability))
      state.durability = this.smoothDurability(bank, slot, petal,
        clamp(durability, 0, 1), s, runtime.cardDurabilityDiscrete === true, now);
    else {
      const hp = Number(runtime.hp), maxHp = Number(runtime.maxHp);
      if (Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0)
        state.durability = this.smoothDurability(bank, slot, petal,
          clamp(hp / maxHp, 0, 1), s, false, now);
    }
    const reload = Number(runtime.reloadDuration) ||
        Number(petalStats(petal.type, petal.rarity)?.reload) *
          (1 - talentState(s.profile).reloadBonus);
    this.reloadClocks ||= new Map();
    if (runtime.reloadCooldown === null || runtime.reloadCooldown === undefined) {
      this.reloadClocks.delete(key);
      return state;
    }
    const cooldown = Number(runtime.reloadCooldown);
    if (!(reload > 0) || !Number.isFinite(cooldown)) {
      this.reloadClocks.delete(key);
      state.reloadProgress = 0;
      return state;
    }
    const old = this.reloadClocks.get(key);
    if (!old || Math.abs(cooldown - old.raw) > UI_MOTION.reloadSyncThresholdMs / 1000 ||
        cooldown > old.raw + UI_MOTION.reloadIncreaseThresholdMs / 1000)
      this.reloadClocks.set(key, { raw: cooldown, at: now });
    const clock = this.reloadClocks.get(key),
      remaining = Math.max(0, clock.raw - (now - clock.at) / 1000);
    state.reloadProgress = 1 - clamp(remaining / reload, 0, 1);
    return state;
  }
  slotDurability(s, bank, slot, petal) {
    return this.slotCardState(s, bank, slot, petal).durability;
  }
  smoothDurability(bank, slot, petal, target, s, discrete = false,
    now = Number.isFinite(this.now) ? this.now : performance.now()) {
    if (!(target >= 0)) return target;
    this.durabilityClocks ||= new Map();
    const key = `${bank}:${slot}:${petal.type}:${petal.rarity}`;
    let state = this.durabilityClocks.get(key);
    if (!state || discrete) {
      this.durabilityClocks.set(key, { value: target, at: now });
      return target;
    }
    const dt = Math.min(UI_MOTION.maxFrameDtMs, Math.max(0, now - state.at)),
      time = s.prefs.motion ? UI_MOTION.reducedDurabilityTimeMs : UI_MOTION.durabilityTimeMs;
    state.at = now;
    if (time > 0) {
      state.value += (target - state.value) * (1 - Math.exp(-dt / time));
      if (Math.abs(state.value - target) < 0.001) state.value = target;
    } else state.value = target;
    return clamp(state.value, 0, 1);
  }
  drawEquipment(c, s, w, h) {
    this.bottom = this.bottomLayout(s, w, h);
    const { n, size, total, x, y, reserveScale } = this.bottom.equipment,
      current = { main: [...(s.profile?.loadout || [])], reserve: [...(s.profile?.reserve || [])] },
      same = (a, b) => (a?.type || null) === (b?.type || null) && (a?.rarity ?? -1) === (b?.rarity ?? -1);
    this.equipmentTop = y - SLOT_LAYOUT.topPadding;
    this.panels.equipment = { x, y, w: total, h: size * (1 + reserveScale) + SLOT_LAYOUT.bankGap };
    if (this.lastEquipment) for (let i = 0; i < n; i++) {
      const oldMain = this.lastEquipment.main[i], oldReserve = this.lastEquipment.reserve[i];
      if (!same(oldMain, oldReserve) && same(current.main[i], oldReserve) && same(current.reserve[i], oldMain)) {
        const hint = this.swapHints.get(i), signature = JSON.stringify([oldMain || null, oldReserve || null]);
        if (!hint || hint.signature !== signature || this.now - hint.start > SLOT_SWAP_MOTION.acknowledgementGuardMs)
          this.startSwap({ bank: "main", slot: i }, { bank: "reserve", slot: i }, oldMain, oldReserve, this.now);
        this.swapHints.delete(i);
      }
    }
    this.lastEquipment = current;
    this.swapAnimations = this.swapAnimations.filter((a) => this.now - a.start < a.duration);
    for (const bank of ["main", "reserve"]) {
      const scale = bank === "reserve" ? reserveScale : 1, first = this.slotRect(bank, 0);
      this.text(c, bank === "reserve" ? "副" : "主",
        Math.max(PANEL_ART.equipmentLabel.minX, first.x - PANEL_ART.equipmentLabel.inset * scale),
        first.y + first.h / 2, PANEL_ART.equipmentLabel.font * scale,
        UI_PALETTE.equipmentLabel, 700, "center");
      for (let i = 0; i < n; i++) {
        const petal = current[bank][i] || null, r = this.slotRect(bank, i),
          flying = this.swapAnimations.some(a => [a.from, a.to].some(p => p.bank === bank && p.slot === i)),
          lifted = this.drag?.active && this.drag.from.bank === bank && this.drag.from.slot === i,
          equipFlying = (this.equipAnimations || []).some((a) => a?.to?.bank === bank && a.to.slot === i && Number.isFinite(a.start) && Number.isFinite(a.duration) && this.now - a.start < a.duration),
           returning = this.returnAnimations.some(a => !a.toInventory && a.from?.bank === bank &&
            a.from.slot === i && this.now - a.start < a.duration),
          hidden = flying || lifted || returning || equipFlying;
        const cardState = hidden ? {} : this.slotCardState(s, bank, i, petal);
         this.card(c, hidden ? null : petal, r, { index: i === 9 ? 0 : i + 1, scale, ...cardState });
        if (this.drag?.target?.bank === bank && this.drag.target.slot === i) {
          const target = SLOT_LAYOUT.target, padding = target.padding * scale;
          c.strokeStyle = target.color; c.lineWidth = target.borderWidth * scale; c.beginPath();
          c.roundRect(r.x - padding, r.y - padding, r.w + padding * 2, r.h + padding * 2, target.radius * scale); c.stroke();
        }
        this.region(bank === "main" ? `slot-${i}` : `reserve-slot-${i}`, r, {
          kind: "slot", bank, slot: i, from: { bank, slot: i }, petal: hidden ? null : petal,
          disabled: s.dead || !s.connected || this.equipQueue.some(a => a.to.bank === bank && a.to.slot === i) });
      }
    }
    // Moving cards use the same rectangles for paint and pointer hit testing.
    for (const a of this.swapAnimations) {
      const from = this.slotRect(a.from.bank, a.from.slot), to = this.slotRect(a.to.bank, a.to.slot);
      if (!from || !to) continue;
      const t = clamp((this.now - a.start) / a.duration, 0, 1), ease = t * t * (3 - 2 * t),
        bend = Math.sin(t * Math.PI) * (s.prefs.motion ? 0 : SLOT_SWAP_MOTION.bend) * a.direction,
        r = { x: from.x + (to.x - from.x) * ease + bend, y: from.y + (to.y - from.y) * ease,
          w: from.w + (to.w - from.w) * ease, h: from.h + (to.h - from.h) * ease };
      const destination = current[a.to.bank][a.to.slot],
        owner = same(destination, a.petal) ? a.to : a.from;
      if (this.drag?.active && this.drag.from.bank === owner.bank && this.drag.from.slot === owner.slot) continue;
      this.card(c, a.petal, r, { index: a.to.slot === 9 ? 0 : a.to.slot + 1, scale: r.w / size, ...this.slotCardState(s, a.to.bank, a.to.slot, a.petal) });
      this.region(`swap-${a.to.bank}-${a.to.slot}`, r, { kind: "slot", bank: owner.bank,
        slot: owner.slot, from: owner, petal: a.petal, animated: true,
        disabled: s.dead || !s.connected || s.craftMode || this.equipQueue.some(a => a.to.bank === owner.bank && a.to.slot === owner.slot) });
    }
  }
  drawRails(c, s) {
    const rail = PANEL_ART.rail,
      gap = rail.gap,
      chatTop = this.bottom.chat.logH ? this.bottom.chat.logY : this.bottom.chat.y,
      bottom = this.bottom.stacked && this.bottom.equipment.x < 58
        ? Math.min(chatTop - 10, this.equipmentTop - 10) : chatTop - 10,
      entries = [["inventoryBtn", "inventory", "bag", "Z"], ["craftPanelBtn", "craft", "craft", "C"],
        ["talentsBtn", "talents", "talents", "X"], ["settingsPanelBtn", "settings", "settings", "Esc"]],
      size = Math.min(this.mobile ? rail.mobile : rail.desktop,
        Math.max(rail.min, (bottom - rail.bottomOffset - (entries.length - 1) * gap) / entries.length));
    for (let i = 0; i < entries.length; i++) {
      const [id, panelName, icon, key] = entries[i],
        r = { x: rail.inset, y: bottom - size - i * (size + gap), w: size, h: size },
        active = panelName === "inventory" ? this.shown("inventoryPanel") :
          panelName === "craft" ? this.shown("craftWindow") :
          panelName === "talents" ? this.shown("talentWindow") : this.shown("settingsModal");
      this.box(c, r, active ? UI_PALETTE.railActive : this.hover?.id === id ? UI_PALETTE.railHover : UI_PALETTE.rail, UI_PALETTE.railEdge, 8);
      this.box(c, { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 }, UI_PALETTE.transparent, UI_PALETTE.railInset, 6);
      this.drawContentIcon(c, icon, r);
      if (panelName === "talents") this.countBadge(c, talentState(s.profile).available, r,
        { rightInset: COUNT_BADGE.talentRightInset });
      const hint = `[${key}]`;
      c.font = font(rail.hintFont, 750);
      const hintWidth = Math.ceil(c.measureText(hint).width) + rail.hintPadding,
        hintRight = r.x + size, hintY = r.y + size - rail.hintYOffset;
      this.box(c, { x: hintRight - hintWidth, y: hintY, w: hintWidth, h: rail.hintHeight }, UI_PALETTE.hint, UI_PALETTE.hintEdge, 3);
      this.text(c, hint, hintRight - rail.hintRight, hintY + rail.hintHeight / 2,
        rail.hintFont, INK, 750, "right");
      this.region(id, { ...r, h: size + 4 }, { kind: "button", panelName });
    }
  }
  drawContentIcon(c, icon, r) {
    c.save(); c.translate(r.x + r.w / 2, r.y + r.h / 2 - 1);
    c.scale(r.w / PANEL_ART.rail.iconReference, r.w / PANEL_ART.rail.iconReference);
    c.lineWidth = 1.7; c.lineJoin = "round";
    if (icon === "bag") {
      c.strokeStyle = UI_PALETTE.iconBagOutline; c.fillStyle = UI_PALETTE.iconBagBody;
      c.beginPath(); c.roundRect(-9, -6, 18, 17, 4); c.fill(); c.stroke();
      c.strokeStyle = UI_PALETTE.iconBagStrap; c.lineWidth = 2.7;
      c.beginPath(); c.roundRect(-4, -11, 8, 8, 3); c.stroke();
      c.lineWidth = 1.4; c.fillStyle = UI_PALETTE.iconBagPocket;
      c.beginPath(); c.roundRect(-6, 0, 12, 8, 2); c.fill(); c.stroke();
      c.fillStyle = UI_PALETTE.iconBagGold; c.fillRect(-1.4, 0.5, 2.8, 3.8);
      c.strokeStyle = UI_PALETTE.iconBagLine; c.lineWidth = 1;
      c.beginPath(); c.moveTo(-6, -3.5); c.lineTo(6, -3.5); c.stroke();
    } else if (icon === "talents") {
      c.strokeStyle = UI_PALETTE.iconTalentStem; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(0, 10); c.lineTo(0, -1); c.lineTo(-8, -9); c.moveTo(0, -1); c.lineTo(8, -9); c.stroke();
      for (const [x, y] of [[0, 10], [-8, -9], [8, -9]]) {
        c.fillStyle = y > 0 ? UI_PALETTE.iconTalentGold : UI_PALETTE.iconTalentLeaf;
        c.beginPath(); c.arc(x, y, 4.2, 0, Math.PI * 2); c.fill(); c.stroke();
      }
    } else if (icon === "craft") {
      c.fillStyle = UI_PALETTE.iconCraftLeaf; c.strokeStyle = UI_PALETTE.iconCraftLeafEdge;
      c.beginPath(); c.ellipse(-8, 7, 5, 2.8, -0.5, 0, Math.PI * 2); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(8, 7, 5, 2.8, 0.5, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = UI_PALETTE.iconCraftPetalEdge;
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5 - Math.PI / 2;
        c.fillStyle = i % 2 ? UI_PALETTE.iconCraftPetalA : UI_PALETTE.iconCraftPetalB;
        c.beginPath(); c.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 4.2, 6, a + Math.PI / 2, 0, Math.PI * 2); c.fill(); c.stroke();
      }
      c.fillStyle = UI_PALETTE.iconCraftGold; c.strokeStyle = UI_PALETTE.iconCraftGoldEdge;
      c.beginPath(); c.arc(0, 0, 4, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = UI_PALETTE.iconCraftGoldLight; c.beginPath(); c.arc(-1, -1, 1.3, 0, Math.PI * 2); c.fill();
    } else {
      c.fillStyle = UI_PALETTE.iconSettings; c.strokeStyle = UI_PALETTE.iconSettingsEdge;
      c.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, radius = i % 3 === 0 ? 11 : 8,
          px = Math.cos(a) * radius, py = Math.sin(a) * radius;
        if (!i) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = UI_PALETTE.iconSettingsInner; c.beginPath(); c.arc(0, 0, 4.4, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = UI_PALETTE.iconSettingsDot; c.beginPath(); c.arc(0, 0, 1.6, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }
  panelCardSize() {
    return PANEL_LAYOUT.cardSize;
  }
  compactPanel(c, key, r) {
    const theme = PANEL_THEMES[key] || PANEL_THEMES.inventory;
    this.panels[key] = r;
    this.box(c, r, theme.fill, null, PANEL_ART.frameRadius, true);
    c.save();
    c.strokeStyle = theme.edge; c.lineWidth = PANEL_ART.frameEdgeWidth;
    c.beginPath();
    c.roundRect(r.x + PANEL_ART.frameEdgeInset, r.y + PANEL_ART.frameEdgeInset,
      r.w - PANEL_ART.frameEdgeInset * 2, r.h - PANEL_ART.frameEdgeInset * 2,
      PANEL_ART.frameEdgeRadius);
    c.stroke();
    c.strokeStyle = UI_PALETTE.panelHighlight; c.lineWidth = PANEL_ART.frameInnerWidth;
    c.beginPath();
    c.roundRect(r.x + PANEL_ART.frameInnerInset, r.y + PANEL_ART.frameInnerInset,
      r.w - PANEL_ART.frameInnerInset * 2, r.h - PANEL_ART.frameInnerInset * 2,
      PANEL_ART.frameInnerRadius);
    c.stroke();
    c.restore();
    this.region(key + "-panel", r, { kind: "panel" });
  }
  drawInventory(c, s, w, h) {
    const byType = new Map();
    for (const [key, total] of Object.entries(s.profile?.inventory || {})) {
      const [type, str] = key.split(":"), rarity = Number(str);
      if (total <= 0 || !PETALS[type] || !RARITIES[rarity]) continue;
      if (!byType.has(type)) byType.set(type, []);
      const free = this.craftAvailableCount(type, rarity, s),
        staged = s.craftMaterial?.type === type && s.craftMaterial.rarity === rarity ? s.craftMaterial.count : 0,
        visible = Math.max(0, free - this.returningCount(type, rarity) -
          (this.craftReturningCount?.(type, rarity) || 0) - staged);
      byType.get(type).push({ type, rarity, total, free, visible });
    }
    const types = [...byType.keys()].sort((a, b) => a.localeCompare(b));
    for (const entries of byType.values()) entries.sort((a, b) => b.rarity - a.rarity);
    const items = s.inventoryExpanded
      ? types.flatMap(type => byType.get(type).filter(p => p.free > 0).map(p => ({ type, petal: p })))
          .sort((a, b) => b.petal.rarity - a.petal.rarity || a.petal.type.localeCompare(b.petal.type))
      : types.map(type => ({ type, petal: byType.get(type).find(p => p.visible > 0) || null }));
    const cells = [{ layout: true }, ...items], margin = PANEL_LAYOUT.margin,
      x = margin, pad = PANEL_LAYOUT.padding, gap = PANEL_LAYOUT.gap, cols = PANEL_LAYOUT.inventoryColumns,
      pw = Math.min(PANEL_LAYOUT.inventoryWidth, Math.max(1, w - 2 * margin)),
      equipment = this.panels.equipment,
      overlapsEquipment = equipment && x < equipment.x + equipment.w && x + pw > equipment.x,
      bottom = overlapsEquipment ? Math.max(margin + 1, this.equipmentTop - margin) : h - margin,
      ph = Math.min(PANEL_LAYOUT.inventoryHeight, Math.max(1, bottom - margin)),
      size = Math.min(this.panelCardSize(), (pw - 2 * pad - PANEL_ART.inventory.widthExtra - (cols - 1) * gap) / cols),
      rows = Math.max(1, Math.ceil(cells.length / cols)),
      contentHeight = rows * (size + gap) - gap + PANEL_ART.inventory.contentPad,
      header = PANEL_ART.inventory.header, y = h - (h - bottom + ph) * this.panelMotion.inventory;
    this.compactPanel(c, "inventory", { x, y, w: pw, h: ph });
    this.text(c, "背包", x + pad + PANEL_ART.inventory.titleX, y + PANEL_ART.inventory.titleY,
      PANEL_ART.inventory.titleFont, UI_PALETTE.panelTitle, 750);
    this.button(c, "closeInventory", "×", {
      x: x + pw - PANEL_ART.inventory.closeInset, y: y + PANEL_ART.inventory.closeY,
      w: PANEL_ART.inventory.closeSize, h: PANEL_ART.inventory.closeSize,
    });
    const area = { x: x + pad, y: y + header, w: pw - 2 * pad, h: Math.max(1, ph - header - pad) };
    this.box(c, { x: area.x - PANEL_ART.inventory.wellInset, y: area.y - PANEL_ART.inventory.wellInset,
      w: area.w + PANEL_ART.inventory.wellInset * 2, h: area.h + PANEL_ART.inventory.wellInset * 2 },
      PANEL_THEMES.inventory.well, UI_PALETTE.inventoryWellEdge, PANEL_ART.inventory.wellRadius);
    this.scrollArea(c, "inventory", area, contentHeight, scroll => {
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i], petal = cell.petal, row = Math.floor(i / cols),
          rowItems = Math.min(cols, cells.length - row * cols),
          offset = (cols - rowItems) * (size + gap) / 2,
          cr = { x: area.x + offset + (i % cols) * (size + gap),
            y: area.y + PANEL_ART.inventory.rowTopExtra + row * (size + gap) - scroll, w: size, h: size };
        if (!cell.layout) {
          const entries = s.inventoryExpanded ? [petal] : byType.get(cell.type);
          for (const entry of entries || []) if (entry)
            this.inventoryTargets.set(entry.type + ":" + entry.rarity, { ...cr, clip: area });
        }
        if (cr.y + size < area.y || cr.y > area.y + area.h) continue;
        if (cell.layout) {
          const side = Math.min(PANEL_ART.inventory.layoutSideMax, size - PANEL_ART.inventory.layoutSideInset),
            box = { x: cr.x + (size - side) / 2, y: cr.y + PANEL_ART.inventory.layoutBoxY, w: side, h: side },
            checked = !s.inventoryExpanded;
          this.box(c, box, checked ? UI_PALETTE.checkboxOn : UI_PALETTE.checkboxOff, UI_PALETTE.checkboxStroke, 6);
          c.save(); c.strokeStyle = UI_PALETTE.checkboxInner; c.lineWidth = 1.5;
          c.beginPath(); c.roundRect(box.x + 0.75, box.y + 0.75, side - 1.5, side - 1.5, 5); c.stroke(); c.restore();
          this.text(c, "堆叠", cr.x + size / 2, cr.y + size - PANEL_ART.inventory.layoutLabelOffset,
            PANEL_ART.inventory.layoutLabelFont, INK, 650, "center", size - 3);
          this.region("inventoryLayout", cr, { kind: "button", checked, clip: area });
          continue;
        }
        if (!petal || !petal.visible) {
          this.card(c, null, cr, { empty: true });
          this.text(c, PETALS[cell.type]?.zh || cell.type, cr.x + size / 2, cr.y + size / 2,
            PANEL_ART.inventory.emptyLabelFont, INK, 600, "center", size - PANEL_ART.inventory.emptyLabelInset);
          this.region("empty-petal-" + cell.type, cr, { kind: "panel", clip: area });
          continue;
        }
        this.card(c, petal, cr, { count: petal.visible, noLabel: true });
        this.region("petal-" + petal.type + "-" + petal.rarity, cr, { kind: "petal", petal: { type: petal.type, rarity: petal.rarity },
          from: { bank: "inventory", petal: petal.type, rarity: petal.rarity }, clip: area,
          disabled: !this.shown("inventoryPanel") || s.dead || !s.connected,
          freeCount: petal.visible, total: petal.total });
      }
      if (!items.length) this.text(c, "暂无花瓣", area.x + PANEL_ART.inventory.emptyLabelInset,
        area.y + size + PANEL_ART.inventory.emptyHintY, 10, MUTED);
    });
  }
  craftTransferTarget(transfer) {
    return (this.shown("craftWindow")
      ? transfer.direction === "in"
        ? this.craftPreviewRect
        : this.craftTargets?.get(transfer.key) || this.craftPreviewRect
      : this.inventoryTargets?.get(transfer.key)) || transfer.to;
  }
  animateCraftStage(material, originRect, quantity = material.count) {
    const now = performance.now(), key = material.type + ":" + material.rarity;
    this.craftTransfers ||= [];
    this.craftTransfers = this.craftTransfers.filter(transfer => transfer.key !== key || transfer.direction !== "out");
    const target = this.craftPreviewRect;
    if (!target || quantity <= 0) return;
    this.craftTransfers.push({ key, petal: { type: material.type, rarity: material.rarity },
      count: quantity, direction: "in", to: { ...target },
      born: now, duration: this.getState().prefs?.motion ? CARD_MOTION.craft.reducedDuration : CARD_MOTION.craft.duration });
  }
  animateCraftRelease(material, quantity = material.count) {
    const now = performance.now(), key = material.type + ":" + material.rarity;
    this.craftTransfers ||= [];
    this.craftTransfers = this.craftTransfers.filter(transfer => transfer.key !== key || transfer.direction !== "in");
    if (quantity <= 0) return;
    const target = (this.shown("craftWindow") ? this.craftTargets?.get(key) : this.inventoryTargets?.get(key))
      || this.craftPreviewRect;
    if (!target) return;
    this.craftTransfers.push({ key, petal: { type: material.type, rarity: material.rarity },
      count: quantity, direction: "out", to: { ...target },
      born: now, duration: this.getState().prefs?.motion ? CARD_MOTION.craft.reducedDuration : CARD_MOTION.craft.duration });
  }
  craftReturningCount(type, rarity) {
    const now = performance.now(), key = type + ":" + rarity;
    return (this.craftTransfers || []).reduce((sum, transfer) => sum +
      (transfer.direction === "out" && transfer.key === key && now - transfer.born < transfer.duration ? transfer.count : 0), 0);
  }
  drawCraftTransfers(c, s) {
    const now = performance.now();
    this.craftTransfers = (this.craftTransfers || []).filter(transfer => now - transfer.born < transfer.duration);
    for (const transfer of this.craftTransfers) {
      const target = this.craftTransferTarget(transfer),
        progress = clamp((now - transfer.born) / transfer.duration, 0, 1),
        eased = 1 - Math.pow(1 - progress, 3),
        size = target.w,
        rotation = s.prefs.motion ? 0 : (1 - eased) * CARD_MOTION.craft.spin;
      if (!(size > 0) || eased <= 0) continue;
      c.save();
      try {
        c.translate(target.x + size / 2, target.y + size / 2);
        c.rotate(rotation);
        c.scale(eased, eased);
        this.card(c, transfer.petal, { x: -size / 2, y: -size / 2, w: size, h: size },
          { count: transfer.count, noLabel: true });
      } finally {
        c.restore();
      }
    }
  }
  drawCraft(c, s, w, h) {
    const margin = PANEL_LAYOUT.margin, x = margin, pad = PANEL_LAYOUT.padding, gap = PANEL_LAYOUT.gap,
      pw = Math.min(PANEL_LAYOUT.craftWidth, Math.max(1, w - 2 * margin)),
      ph = Math.min(PANEL_LAYOUT.craftHeight, Math.max(1, h - 2 * margin)),
      y = h - (ph + margin) * this.panelMotion.craft,
      count = SUPER_RARITY + 1,
      size = Math.max(1, Math.min(this.panelCardSize(),
        (pw - 2 * pad - 2 * gap - (count - 1) * gap) / count)),
      controlsHeight = Math.min(PANEL_LAYOUT.craftControlsHeight,
        Math.max(s.craftMaterial?.rarity === SUPER_RARITY ? CRAFT_UI.superMinControlsHeight : 112, ph - 74)),
      gridHeader = 8, types = Object.keys(PETALS),
      contentHeight = types.length * (size + gap) - gap + 4,
      selection = s.craftMaterial, free = selection?.count || 0,
      selectionAvailable = selection ? this.craftAvailableCount(selection.type, selection.rarity, s) : 0,
      recipe = selection ? craftTargets(selection.rarity)[0] : null,
      chance = recipe?.chance, superSelected = selection?.rarity === SUPER_RARITY,
      result = s.ui.craftResult;
    this.compactPanel(c, "craft", { x, y, w: pw, h: ph });
    this.button(c, "closeCraft", "×", {
      x: x + pw - PANEL_ART.inventory.closeInset, y: y + PANEL_ART.inventory.closeY,
      w: PANEL_ART.inventory.closeSize, h: PANEL_ART.inventory.closeSize,
    });

    // The operation area stays fixed; selection and results never resize the grid.
    const previewSize = PANEL_LAYOUT.craftPreviewSize, preview = { x: x + pad + 8, y: y + 31, w: previewSize, h: previewSize },
      buttonWidth = 64, buttonHeight = 56, buttonX = x + pw - pad - buttonWidth - 36,
      dataX = x + 90, dataWidth = Math.max(1, (superSelected ? x + pw - pad : buttonX) - dataX - 10);
    this.craftPreviewRect = { ...preview };
    this.region("craftPreview", preview, { kind: "craftPreview" });
    this.craftTargets ||= new Map();
    this.craftTargets.clear();
    const entering = selection ? (this.craftTransfers || []).reduce((sum, transfer) => sum +
      (transfer.direction === "in" && transfer.key === selection.type + ":" + selection.rarity &&
        performance.now() - transfer.born < transfer.duration ? transfer.count : 0), 0) : 0;
    const previewCount = Math.max(0, free - entering);
    this.card(c, previewCount > 0 ? selection : null, preview, { empty: true, noLabel: true, count: previewCount,
      fill: !selection || previewCount === 0 ? UI_PALETTE.previewIdle : selectionAvailable < 5 ? UI_PALETTE.previewReady : RARITIES[selection.rarity].color });
    this.text(c, selection ? RARITIES[selection.rarity].zh + " " + PETALS[selection.type].zh : "选择材料",
      dataX, y + 39, 11, INK, 700, "left", dataWidth);
    this.text(c, "暂存 × " + free, dataX, y + 60, 11, INK, 600, "left", dataWidth);
    if (superSelected) {
      const eternal = craftTargets(selection.rarity).find(target => !target.unique);
      this.text(c, "唯一 5换1 · 全服1张 · 24h保护", dataX, y + CRAFT_UI.superInfo.chanceY,
        10, MUTED, 500, "left", dataWidth);
      this.text(c, `永恒 ${Math.round((eternal?.chance || 0) * 100)}% · 失败等概率耗1–4 · Shift批量`,
        dataX, y + CRAFT_UI.superInfo.rulesY, 9, MUTED, 500, "left", dataWidth);
      const layout = CRAFT_UI.splitButtons, inset = pad + layout.xInset,
        targetWidth = Math.max(1, (pw - inset * 2 - layout.gap) / 2);
      for (const [index, target] of s.ui.craft.targets.entries()) {
        const id = target.targetRarity === UNIQUE_RARITY ? "uniqueCraftBtn" : "eternalCraftBtn";
        this.button(c, id, target.label,
          { x: x + inset + index * (targetWidth + layout.gap), y: y + layout.y,
            w: targetWidth, h: layout.height },
          { primary: true, disabled: target.disabled || s.dead || !s.connected || s.recoveryRequired || !this.shown("craftWindow"),
            size: layout.fontSize, targetRarity: target.targetRarity,
            textColor: target.countdown ? CRAFT_UI.countdownColor : undefined });
      }
    } else {
      this.text(c, chance === undefined ? (selection ? "最高等级" : "") : "成功率 " + Math.round(chance * 100) + "%",
        dataX, y + 80, 10, MUTED, 500, "left", dataWidth);
      this.text(c, selection && chance !== undefined
        ? (free < 5 ? "还需 " + (5 - free) + " 枚" : "成功耗5 · 失败等概率耗1–4") : "",
        dataX, y + 100, 9, MUTED, 500, "left", dataWidth);
      const nativeLabel = s.ui.craft.label,
        label = nativeLabel.startsWith("正在合成") ? "合成中"
          : chance === undefined && selection ? "最高等级"
          : nativeLabel.startsWith("全部") ? "全部合成" : "合成";
      this.button(c, "craftBtn", label,
        { x: buttonX, y: y + 42, w: buttonWidth, h: buttonHeight },
        { primary: true, disabled: s.ui.craft.disabled || !this.shown("craftWindow"), size: 12,
          targetRarity: recipe?.targetRarity });
      this.text(c, "Shift 全部", buttonX + buttonWidth / 2, y + 87, 8, MUTED, 600, "center", buttonWidth - 6);
      if (recipe)
        this.text(c, "→ " + RARITIES[recipe.targetRarity].zh, preview.x + previewSize / 2, y + 113, 10, MUTED, 500, "center", previewSize + 8);
    }
    if (result) this.text(c, result, x + pad + 4,
      y + Math.min(controlsHeight - (superSelected ? 11 : 17), superSelected ? CRAFT_UI.superInfo.resultY : 148),
      10, MUTED, 500, "left", pw - 2 * pad - 8);

    const splitY = y + controlsHeight;
    c.save(); c.strokeStyle = UI_PALETTE.divider; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x + pad, splitY); c.lineTo(x + pw - pad, splitY); c.stroke(); c.restore();
    const area = { x: x + pad, y: splitY + gridHeader, w: pw - 2 * pad,
      h: Math.max(1, ph - controlsHeight - gridHeader - pad) },
      gridOffset = gap;
    this.box(c, { x: area.x - 1, y: area.y - 1, w: area.w + 2, h: area.h + 2 }, PANEL_THEMES.craft.well, UI_PALETTE.craftWellEdge, 5);
    this.scrollArea(c, "craft", area, contentHeight, scroll => {
      for (let row = 0; row < types.length; row++) {
        const type = types[row], cy = area.y + 2 + row * (size + gap) - scroll;
        for (let rarity = 0; rarity < count; rarity++) {
          const petal = { type, rarity }, key = type + ":" + rarity,
            available = this.craftAvailableCount(type, rarity, s),
            staged = selection?.type === type && selection.rarity === rarity ? selection.count : 0,
            n = Math.max(0, available - staged - this.craftReturningCount(type, rarity)),
            cr = { x: area.x + gridOffset + rarity * (size + gap), y: cy, w: size, h: size },
            ready = available >= 5, craftable = craftTargets(rarity).length > 0;
          this.craftTargets.set(key, { ...cr, clip: area });
          if (cy + size < area.y || cy > area.y + area.h) continue;
          this.card(c, n > 0 ? petal : null, cr, { count: n, noLabel: true, empty: true,
            fill: n === 0 ? UI_PALETTE.previewIdle : ready || !craftable ? RARITIES[rarity].color : UI_PALETTE.previewReady,
            border: n > 0 && !ready && craftable ? CARD_STYLE.colors.emptyBorder : undefined,
            borderWidth: n > 0 && !ready && craftable ? CARD_STYLE.emptyBorderWidth : undefined });
          this.region("craft-cell-" + type + "-" + rarity, cr, { kind: "craftCell", petal,
            freeCount: n, clip: area, disabled: !craftable || !ready || n === 0 || s.craftPending || s.recoveryRequired || s.dead || !s.connected || !this.shown("craftWindow") });
        }
      }
    });
  }
  drawTalents(c, s, w, h) {
    const config = TALENT_LAYOUT, margin = PANEL_LAYOUT.margin,
      pw = Math.min(config.width, Math.max(1, w - margin * 2)),
      ph = Math.min(config.height, Math.max(1, h - margin * 2)),
      x = margin, y = h - (ph + margin) * this.panelMotion.talents,
      state = talentState(s.profile), unlocked = new Set(state.unlocked),
      maxX = Math.max(0, ...TALENT_NODES.map(node => node.x)),
      maxY = Math.max(0, ...TALENT_NODES.map(node => node.y)),
      scale = Math.min(1, Math.max(0.05, (pw - config.rootX - config.padding - config.nodeSize / 2) / (maxX + config.nodeSize / 2)),
        Math.max(0.05, (ph - config.rootY - config.padding - config.nodeSize / 2) / (maxY + config.nodeSize / 2))),
      size = config.nodeSize * scale,
      positions = new Map(TALENT_NODES.map(node => [node.id, {
        x: x + config.rootX + node.x * scale - size / 2,
        y: y + Math.min(config.rootY, Math.max(76, ph - 76)) + node.y * scale - size / 2,
        w: size, h: size,
      }]));
    this.compactPanel(c, "talents", { x, y, w: pw, h: ph });
    this.button(c, "closeTalents", "×", {
      x: x + pw - PANEL_ART.inventory.closeInset, y: y + PANEL_ART.inventory.closeY,
      w: PANEL_ART.inventory.closeSize, h: PANEL_ART.inventory.closeSize,
    });
    this.text(c, "天赋", x + config.padding, y + 22, 17, INK, 800);
    this.text(c, `剩余 ${state.available} / ${state.total}`, x + config.padding, y + 47, 12, INK, 700);
    if (ph > 230) this.text(c, "先解锁父节点，再解锁子节点", x + config.padding, y + 69, 10, MUTED, 500, "left", pw - config.padding * 2);
    for (const node of TALENT_NODES) {
      if (!node.parent) continue;
      const r = positions.get(node.id), parent = positions.get(node.parent);
      if (!parent) continue;
      c.save(); c.strokeStyle = unlocked.has(node.id) ? UI_PALETTE.linkOn : UI_PALETTE.linkOff; c.lineWidth = config.linkWidth;
      c.beginPath(); c.moveTo(parent.x + parent.w, parent.y + parent.h / 2);
      c.lineTo(r.x, r.y + r.h / 2); c.stroke(); c.restore();
    }
    for (const node of TALENT_NODES) {
      const r = positions.get(node.id), owned = unlocked.has(node.id),
        parentReady = !node.parent || unlocked.has(node.parent),
        canBuy = !owned && parentReady && state.available >= node.cost && !s.dead && s.connected && this.shown("talentWindow");
      this.box(c, r, owned ? UI_PALETTE.nodeOwned : canBuy ? UI_PALETTE.nodeBuyable : UI_PALETTE.nodeLocked,
        owned ? UI_PALETTE.nodeOwnedEdge : UI_PALETTE.nodeLockedEdge, Math.min(10, size / 4));
      this.text(c, node.parent ? (node.short || node.label) : "root", r.x + size / 2, r.y + size / 2,
        Math.max(9, Math.min(15, size * 0.29)), INK, 800, "center", size - 4);
      const labelWidth = maxX > 0 ? Math.max(size, 140 * scale - 4) : size;
      this.text(c, owned ? "已解锁" : `${node.cost} 点`, r.x + size / 2, r.y + size + 14, 9, MUTED, 600, "center", labelWidth);
      this.region("talent-" + node.id, r, { kind: "talent", nodeId: node.id,
        disabled: (!canBuy && !owned) || s.dead || !s.connected || s.talentPending });
    }
    if (ph > 240) {
      this.text(c, [
        `生命 +${Math.round(state.healthBonus * 100)}%`,
        `转速 +${state.spinBonus.toFixed(1)}`,
        `冷却 -${Math.round(state.reloadBonus * 100)}%`,
        `延伸 +${Math.round(state.rangeBonus)}`,
        `花瓣生命 +${Math.round(state.petalHealthBonus * 100)}%`,
      ].join(" · "), x + config.padding, y + ph - 68, 12, INK, 750,
        "left", pw - config.padding * 2);
      this.text(c, "点击已解锁节点可取消它及其子节点；同分支只取最高阶", x + config.padding, y + ph - 44,
        10, MUTED, 500, "left", pw - config.padding * 2);
    }
  }
  drawSettingRows(c, s, area, rows) {
    const cfg = PANEL_ART.settings,
      step = cfg.rowStep;
    this.scrollArea(c, "settings", area, rows.length * step + 4, (scroll) => {
      rows.forEach(([key, id, label], i) => {
        const ry = area.y + 3 + i * step - scroll,
          rect = { x: area.x + 2, y: ry - 2, w: area.w - 12, h: cfg.rowHeight };
        this.box(c, rect, UI_PALETTE.settingsRow, UI_PALETTE.settingsRowEdge, 6);
        this.text(c, label, rect.x + 8, ry + 14, 12, UI_TEXT_FILL.settings, 500, "left", rect.w - 66);
        this.box(c, { x: rect.x + rect.w - 54, y: ry + 2, w: 44, h: 24 },
          s.prefs[key] ? UI_PALETTE.toggleOn : UI_PALETTE.toggleOff, null, 12);
        this.box(c, { x: rect.x + rect.w - 51 + (s.prefs[key] ? 20 : 0), y: ry + 5, w: 18, h: 18 },
          CREAM, null, 9);
        this.region(id, rect, { kind: "setting", key, clip: area });
      });
    });
  }
  drawSettings(c, s, w, h) {
    const margin = PANEL_LAYOUT.margin, player = this.panels.player, cfg = PANEL_ART.settings,
      pages = [["general", "常规"], ["sound", "声音"], ["controls", "操作"]],
      page = pages.some(([key]) => key === s.ui.settingsPage) ? s.ui.settingsPage : "general",
      heights = { general: cfg.generalHeight, sound: cfg.soundHeight, controls: cfg.controlsHeight },
      pw = Math.min(cfg.width, w - 2 * margin),
      y = Math.min((player ? player.y + player.h : margin + 90) + margin,
        Math.max(margin, h - margin - heights[page])),
      ph = Math.max(1, Math.min(heights[page], h - y - margin)),
      x = margin - (pw + margin) * (1 - this.panelMotion.settings);
    this.panel(c, "settings", { x, y, w: pw, h: ph });
    this.text(c, "花园设置", x + 20, y + 28, 19, UI_TEXT_FILL.settings, 750);
    this.button(c, "closeSettings", "×",
      { x: x + pw - 46, y: y + 14, w: 30, h: 30 }, { size: 20, textColor: UI_TEXT_FILL.settings });

    const tabGap = cfg.tabGap,
      tabWidth = (pw - cfg.inset * 2 - tabGap * 2) / 3;
    pages.forEach(([key, label], index) => {
      const rect = { x: x + cfg.inset + index * (tabWidth + tabGap), y: y + cfg.tabY,
        w: tabWidth, h: cfg.tabHeight },
        active = key === page;
      this.box(c, rect, active ? UI_PALETTE.railActive : UI_PALETTE.settingsRow,
        active ? UI_PALETTE.railEdge : UI_PALETTE.settingsRowEdge, 6);
      this.text(c, label, rect.x + rect.w / 2, rect.y + rect.h / 2, 11,
        UI_TEXT_FILL.settings, 700, "center", rect.w - 6);
      this.region("settingsTab-" + key, rect, { kind: "settingsTab", page: key });
    });

    const area = { x: x + cfg.inset, y: y + cfg.contentTop,
      w: Math.max(1, pw - cfg.inset * 2),
      h: Math.max(1, ph - cfg.contentTop - cfg.contentBottom) };
    if (page === "general") {
      this.drawSettingRows(c, s, area, [
        ["mouse", "mouseSetting", "鼠标跟随移动 [M]"],
        ["damage", "damageSetting", "显示怪物伤害数字"],
        ["motion", "motionSetting", "减少动态效果"],
      ]);
    } else if (page === "sound") {
      this.text(c, "音乐与音效", area.x + 4, area.y + 4, 12, UI_TEXT_FILL.settings, 750);
      this.text(c, "开启后播放拾取、升级、合成与受击音效。", area.x + 4, area.y + 22,
        10, UI_TEXT_FILL.settings, 500, "left", area.w - 8);
      this.drawSettingRows(c, s, { ...area, y: area.y + 38, h: Math.max(1, area.h - 38) }, [
        ["sound", "soundSetting", "音乐 / 音效"],
      ]);
    } else {
      const hints = [
        "WASD / 方向键：移动",
        "左键 / 空格：进攻；右键 / Shift：防御",
        "数字 1–0：主副槽互换",
        "Z：背包；C：合成；X：天赋；Esc：设置",
        "按住 Shift 点合成：合成全部",
        "Enter：聊天；聊天时 Esc：关闭聊天",
        "拖动卡片：装备 / 换位；右键槽位：卸下",
        "背包：点卡装备，布局键切换堆叠 / 展开",
      ];
      const contentHeight = hints.length * cfg.hintStep + 44;
      this.scrollArea(c, "settings", area, contentHeight, (scroll) => {
        this.text(c, "操作提示", area.x + 4, area.y + 6 - scroll,
          12, UI_TEXT_FILL.settings, 750);
        hints.forEach((hint, i) => this.text(c, hint, area.x + 4,
          area.y + cfg.hintTop + i * cfg.hintStep - scroll,
          10, UI_TEXT_FILL.settings, 500, "left", area.w - 8));
        this.text(c, "设置会自动保存在当前浏览器。", area.x + 4,
          area.y + cfg.hintTop + hints.length * cfg.hintStep + 8 - scroll,
          9, UI_TEXT_FILL.settings, 500, "left", area.w - 8);
      });
    }
  }
  drawDeath(c, w, h, s) {
    this.hitRegions = [];
    this.scrollAreas = {};
    this.region("death-backdrop", { x: 0, y: 0, w, h }, { kind: "panel" });
    c.fillStyle = UI_PALETTE.backdropDeath;
    c.fillRect(0, 0, w, h);
    const death = PANEL_ART.death,
      duration = s.prefs.motion ? DEATH_BUTTON_MOTION.reducedDuration : DEATH_BUTTON_MOTION.duration,
      progress = duration ? clamp((this.now - this.deathStartedAt) / duration, 0, 1) : 1,
      eased = 1 - (1 - progress) ** 3,
      bw = Math.min(death.width, Math.max(1, w - death.inset * 2)),
      bh = Math.min(death.height, Math.max(1, h - death.inset * 2)),
      x = (w - bw) / 2,
      targetY = clamp(h / 2 + death.bodyGap, death.inset, h - bh - death.inset),
      startY = h + death.startOffset,
      y = startY + (targetY - startY) * eased,
      pending = s.ui.respawnPending;
    this.button(c, "respawnBtn",
      !s.connected ? "正在连接…" : pending ? "正在重生…" : "再次盛开 ↗",
      { x, y, w: bw, h: bh },
      { primary: true, size: death.font, disabled: pending || !s.connected,
        radius: death.radius, borderWidth: death.borderWidth, shadow: true });
  }
  drawConnection(c, w, h) {
    const link = PANEL_ART.connection,
      pw = Math.min(link.width, w - link.inset),
      x = (w - pw) / 2,
      y = h < 500 ? link.topShort : link.top;
    this.panel(c, "connection", { x, y, w: pw, h: link.height });
    this.text(
      c,
      this.getState().ui.connectionText,
      x + link.textInset,
      y + link.textY,
      link.textFont,
      INK,
      600,
      "left",
      pw - link.textWidthInset,
    );
    this.button(
      c,
      "reconnectBtn",
      "重新连接",
      { x: x + pw - link.buttonRight, y: y + link.buttonY,
        w: link.buttonWidth, h: link.buttonHeight },
      { primary: true, size: link.buttonFont },
    );
  }
  drawChat(c, s, w) {
    const chat = PANEL_ART.chat,
      open = this.shown("chatForm"),
      { x, y, w: pw, logH, logY } = this.bottom.chat;
    const rows = s.ui.chatRows;
    if (rows.length) {
      const area = { x, y: logY, w: pw, h: logH },
        wrapped = [];
      c.font = font(chat.logFont);
      for (const row of rows) {
        let line = "";
        for (const ch of `${row.name}  ${row.text}`) {
          if (c.measureText(line + ch).width > pw - chat.textInset * 2) {
            wrapped.push({ text: line, color: row.color });
            line = ch;
          } else line += ch;
        }
        wrapped.push({ text: line, color: row.color });
      }
      const total = wrapped.length * chat.rowHeight + chat.gap;
      const version = JSON.stringify(rows);
      if (version !== this.chatVersion) {
        this.chatVersion = version;
        this.scrollTarget.chat = Math.max(0, total - logH);
      }
      this.box(c, area, UI_PALETTE.chatLog, UI_PALETTE.chatLogEdge, 8);
      this.region("chatLog", area, { kind: "panel" });
      this.scrollArea(c, "chat", area, total, (scroll) => {
        const offset = scroll;
        wrapped.forEach((line, i) =>
          this.text(
            c,
            line.text,
            x + chat.textInset,
            area.y + chat.rowTop + i * chat.rowHeight - offset,
            chat.logFont,
            line.color || INK,
            500,
            "left",
            pw - chat.textInset * 2,
          ),
        );
      });
    }
    if (!open)
      this.button(
        c,
        "chatBtn",
        "↵ 说点什么…",
        { x, y, w: this.mobile ? chat.buttonWidthMobile : chat.buttonWidth, h: chat.buttonHeight },
        { size: chat.buttonFont, fill: UI_PALETTE.chatLog, stroke: UI_PALETTE.chatLogEdge },
      );
    else {
      const r = { x, y, w: pw, h: chat.inputHeight };
      this.box(c, r, UI_PALETTE.chatInput, UI_PALETTE.chatInputEdge, chat.radius);
      this.region("chatInput", { ...r, w: pw - chat.inputInset }, { kind: "input" });
      const input = $("chatInput");
      input.style.left = `${x}px`;
      input.style.top = `${y}px`;
      input.style.width = `${pw - chat.inputInset}px`;
      input.style.height = `${chat.inputHeight}px`;
      c.save();
      c.beginPath();
      c.rect(x + chat.clipX, y + chat.inputTop, pw - chat.clipWidthInset, chat.clipHeight);
      c.clip();
      const value = input.value || "Enter 发送 · Esc 关闭",
        cursor = input.selectionStart ?? value.length,
        before = input.value.slice(0, cursor);
      c.font = font(chat.valueFont);
      const offset = Math.max(0, c.measureText(before).width - (pw - chat.valueWidthInset));
      this.text(
        c,
        value,
        x + chat.inputX - offset,
        y + chat.inputTextY,
        chat.valueFont,
        input.value ? INK : MUTED,
      );
      if (
        document.activeElement === input &&
        Math.floor(performance.now() / 500) % 2 === 0
      ) {
        const cx = x + chat.inputX + c.measureText(before).width - offset;
        c.strokeStyle = INK;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(cx, y + chat.cursorTop);
        c.lineTo(cx, y + chat.cursorBottom);
        c.stroke();
      }
      c.restore();
      this.button(
        c,
        "sendChat",
        "发送",
        { x: x + pw - chat.sendRight, y: y + chat.sendY,
          w: chat.sendWidth, h: chat.sendHeight },
        { primary: true, size: 10 },
      );
    }
  }
  drawTouch(c, s, w) {
    const touch = PANEL_ART.touch,
      size = this.short ? touch.joystickShort : touch.joystick,
      y = Math.max(touch.yMin, this.equipmentTop - size - touch.offset),
      r = { x: this.mobile ? touch.mobileX : touch.desktopX, y, w: size, h: size };
    c.save();
    c.globalAlpha = touch.opacity;
    this.box(c, r, UI_PALETTE.touchBase, UI_PALETTE.touchBaseEdge, size / 2);
    this.box(
      c,
      {
        x: r.x + size / 2 - touch.baseRadius + s.touch.x * touch.knobTravel,
        y: r.y + size / 2 - touch.baseRadius + s.touch.y * touch.knobTravel,
        w: touch.knobSize,
        h: touch.knobSize,
      },
      UI_PALETTE.touchKnob,
      UI_PALETTE.touchKnobEdge,
      touch.baseRadius,
    );
    this.region("joystick", r, { kind: "joystick" });
    const side = this.short ? touch.sideShort : touch.side;
    for (const [i, id, control, label] of [
      [0, "touchDefend", "defend", "防御"],
      [1, "touchAttack", "attack", "进攻"],
    ]) {
      const ar = {
        x: w - touch.rightInset - (2 - i) * (side + touch.gap) + touch.gap,
        y: y + size - side,
        w: side,
        h: side,
      };
      this.box(
        c,
        ar,
        s.touch[control] ? UI_PALETTE.touchActive : UI_PALETTE.touchIdle,
        UI_PALETTE.touchIdleEdge,
        side / 2,
      );
      this.text(
        c,
        label,
        ar.x + side / 2,
        ar.y + side / 2,
        touch.textFont,
        UI_TEXT_FILL.right,
        700,
        "center",
      );
      this.region(id, ar, { kind: "touch", control });
    }
    c.restore();
  }
  drawToasts(c, w, h) {
    const toast = PANEL_ART.toast;
    this.getState().ui.toasts.filter(row => row.expires > this.now).slice(-toast.max).forEach((row, i) => {
      c.font = font(toast.font, 600);
      const pw = Math.min(w - toast.widthInset, c.measureText(row.text).width + toast.padding),
        r = {
          x: (w - pw) / 2,
          y: Math.max(toast.topMin, h * toast.topRatio) + i * toast.gap,
          w: pw,
          h: toast.height,
        };
      this.box(c, r, UI_PALETTE.toast, UI_PALETTE.toastEdge, toast.radius, true);
      this.text(
        c,
        row.text,
        w / 2,
        r.y + toast.fontY,
        toast.font,
        INK,
        600,
        "center",
        pw - toast.textInset,
      );
    });
  }
  drawFloatingCards(c, now) {
    const bag = this.hitRegions.find((r) => r.id === "inventoryBtn"), state = this.displayState();
    this.returnAnimations = this.returnAnimations.filter((a) => now - a.start < a.duration);
    for (const a of this.returnAnimations) {
      const motion = a.bounce ? CARD_MOTION.bounce : CARD_MOTION.return,
        slot = !a.toInventory && a.from ? this.slotRect(a.from.bank, a.from.slot) : null,
        inventory = a.toInventory ? this.inventoryTargets.get(a.petal.type + ":" + a.petal.rarity) : null,
        target = slot || inventory || bag,
        t = clamp((now - a.start) / a.duration, 0, 1), ease = 1 - (1 - t) ** 3,
        tx = target ? target.x + target.w / 2 : 30,
        rawY = target ? target.y + target.h / 2 : this.height - 80,
        ty = target?.clip ? clamp(rawY, target.clip.y + target.h / 2, target.clip.y + target.clip.h - target.h / 2) : rawY,
        x = a.x + (tx - a.x) * ease,
        y = a.y + (ty - a.y) * ease - Math.sin(t * Math.PI) * (state.prefs.motion ? motion.reducedLift : motion.lift),
        size = (a.startSize + ((target?.w || CARD_MOTION.return.fallbackTargetSize) - a.startSize) * ease) * (a.bounce && !state.prefs.motion ? 1 + Math.sin(t * Math.PI) * CARD_MOTION.bounce.scale : 1),
        health = slot ? this.slotCardState(state, a.from.bank, a.from.slot, a.petal) : {};
      c.save(); c.translate(x, y); c.globalAlpha = 1;
      this.card(c, a.petal, { x: -size / 2, y: -size / 2, w: size, h: size }, { noLabel: true, ...health }); c.restore();
    }
    this.equipAnimations = this.equipAnimations.filter(a => now - a.start < a.duration);
    for (const a of this.equipAnimations) {
      const rect = this.equipFlightPose(a, now);
      this.card(c, a.petal, rect, { noLabel: true, ...this.slotCardState(state, a.to.bank, a.to.slot, a.petal) });
    }
    this.drawCraftTransfers?.(c, state);
    if (this.drag?.active) {
      const d = this.drag, size = d.size,
        slotState = d.from.bank === "inventory" ? {} : this.slotCardState(state, d.from.bank, d.from.slot, d.petal);
      c.save(); c.globalAlpha = CARD_MOTION.drag.opacity;
      this.card(c, d.petal, { x: d.x - size / 2, y: d.y - size / 2, w: size, h: size }, { noLabel: true, ...slotState });
      c.restore();
    }
  }
}
