import {
  RARITIES,
  PETALS,
  MOBS,
  CRAFT_CHANCE,
  xpForLevel,
  slotsForLevel,
  petalStats,
} from "/shared/catalog.js";
import { drawPetalTooltip } from "/petal-tooltip.js";
import {
  UI_COLORS, PANEL_LAYOUT, PANEL_THEMES, CARD_STYLE, CARD_INNER_INSET,
  CARD_MOTION, SLOT_LAYOUT, SLOT_SWAP_MOTION, DEATH_BUTTON_MOTION,
  UI_BREAKPOINTS, UI_INPUT, UI_MOTION, CARD_ICON_CACHE,
  CARD_RELOAD_SPIN_N, CARD_DARKEN_AMOUNT,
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
const formatCardCount = (count) => {
  if (count <= 1000) return String(count);
  const compact = count < 10000 ? Math.floor(count / 100) / 10 : Math.floor(count / 1000);
  return `${compact}k`;
};
const font = (size, weight = 500) =>
  `${weight} ${size}px Inter,"Segoe UI","Microsoft YaHei",sans-serif`;
const $ = (id) => document.getElementById(id),
  shown = (id) => !$(id).classList.contains("hidden");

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
    this.panelMotion = { inventory: 0, craft: 0, settings: 0 };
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
            area.key === "inventory" || area.key === "craft",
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
  displayState(state = this.getState()) {
    const moves = [...(this.pendingMove ? [this.pendingMove] : []), ...this.equipQueue];
    if (!moves.length || !state.profile) return state;
    const profile = {
      ...state.profile,
      loadout: [...(state.profile.loadout || [])],
      reserve: [...(state.profile.reserve || [])],
    };
    const bank = (name) => name === "main" ? profile.loadout : profile.reserve;
    for (const { from, to } of moves) {
      if (from.bank === "inventory") {
        if (to.bank !== "inventory") bank(to.bank)[to.slot] = { type: from.petal, rarity: from.rarity };
      } else if (to.bank === "inventory") bank(from.bank)[from.slot] = null;
      else {
        const source = bank(from.bank), target = bank(to.bank);
        [source[from.slot], target[to.slot]] = [target[to.slot] || null, source[from.slot] || null];
      }
    }
    return { ...state, profile };
  }
  freeCount(type, rarity, state = this.displayState()) {
    const profile = state.profile;
    let free = (profile?.inventory?.[`${type}:${rarity}`] || 0) -
      [...(profile?.loadout || []), ...(profile?.reserve || [])].filter(
        (p) => p?.type === type && p.rarity === rarity,
      ).length;
    // A lifted card leaves the grid immediately, before a server request exists.
    if (this.drag?.active && this.drag.from.bank === "inventory" &&
        this.drag.petal.type === type && this.drag.petal.rarity === rarity) free--;
    return Math.max(0, free);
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
    if (!petal || !s.profile || s.dead || !s.connected || s.craftMode ||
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
    this.processEquipQueue();
    return true;
  }
  processEquipQueue() {
    if (this.pendingMove || !this.equipQueue.length) return;
    const flight = this.equipQueue[0], s = this.getState(),
      items = flight.to.bank === "main" ? s.profile?.loadout : s.profile?.reserve;
    if (s.dead || !s.connected || s.craftMode || items?.[flight.to.slot] ||
        this.freeCount(flight.petal.type, flight.petal.rarity, s) <= 0) {
      this.equipQueue.shift();
      this.equipAnimations = this.equipAnimations.filter(a => a !== flight);
      const r = this.equipFlightPose(flight, performance.now());
      this.returnCard(flight.petal, r.x + r.w / 2, r.y + r.h / 2, flight.from);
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
    return ["inventoryPanel", "craftWindow", "settingsModal"].some(shown);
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
  cancel(forgetPosition = false) {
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
    this.actions.clearPointer(forgetPosition);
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
        if (this.blockPointer) this.actions.clearPointer();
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
          !cancelled && !s.craftMode && !s.dead && s.connected
            ? this.nearestSlot(p)
            : null;
        if (target) {
          if (d.from.bank !== target.bank || d.from.slot !== target.slot)
            this.move(d.from, { bank: target.bank, slot: target.slot },
              { petal: d.petal, x: d.x, y: d.y });
          else this.returnCard(d.petal, d.x, d.y, d.from);
        } else {
          if (!cancelled && !s.craftMode && !s.dead && s.connected && d.from.bank !== "inventory") {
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
    if (r.id === "respawnBtn" && (!s.dead || !s.connected || $("respawnBtn").disabled)) return;
    if (r.disabled) return;
    if (r.kind === "craftCell") {
      if (shown("craftWindow") && r.freeCount > 0)
        this.actions.stageCraft?.(r.petal, !!e?.shiftKey, r);
    } else if (r.kind === "petal") {
      this.equipInventory(r.petal, r);
    } else if (r.kind === "slot") {
      if (s.craftMode || s.dead || !s.connected) return;
      if (button === 2 && r.petal) {
        this.move(r.from, { bank: "inventory" });
        this.returnCard(r.petal, r.x + r.w / 2, r.y + r.h / 2);
      } else this.actions.openInventory();
    } else if (r.panelName && this.actions.togglePanel) this.actions.togglePanel(r.panelName);
    else if (r.id === "inventoryLayout") {
      this.setScroll("inventory", 0);
        this.actions.toggleInventoryLayout?.();
    } else if (r.kind === "setting") this.actions.setting(r.key);
    else if (r.id === "settings-backdrop") this.actions.click("closeSettings");
    else if (r.id === "craftBtn" && this.actions.craft) this.actions.craft(!!e?.shiftKey);
    else if (r.id === "chatInput") this.actions.openChat();
    else if (r.id === "sendChat") $("chatForm").requestSubmit();
    else if (!["panel", "scrollbar", "touch", "joystick"].includes(r.kind))
      this.actions.click(r.id);
  }
  box(c, r, fill = CREAM, stroke = LINE, radius = 15, shadow = false) {
    c.save();
    if (shadow) {
      c.shadowColor = "#264b3224";
      c.shadowBlur = 18;
      c.shadowOffsetY = 5;
    }
    c.beginPath();
    c.roundRect(r.x, r.y, r.w, r.h, Math.min(radius, r.w / 2, r.h / 2));
    c.fillStyle = fill;
    c.fill();
    c.shadowColor = "transparent";
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = 1;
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
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = "middle";
    if (maxWidth) c.fillText(String(text), x, y, maxWidth);
    else c.fillText(String(text), x, y);
  }
  closeButton(c, id, r, options = {}) {
    const hover = this.hover?.id === id;
    this.box(c, r, hover ? "#e5edcc" : "#c5d5ae", "#4b6849", 6);
    c.save();
    c.strokeStyle = "#3f5a40"; c.lineWidth = 1.8; c.lineCap = "round";
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2, d = Math.min(r.w, r.h) * 0.19;
    c.beginPath(); c.moveTo(cx - d, cy - d); c.lineTo(cx + d, cy + d);
    c.moveTo(cx + d, cy - d); c.lineTo(cx - d, cy + d); c.stroke(); c.restore();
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
          ? "#b6c4a6"
          : hover
            ? "#568362"
            : "#477759"
        : hover
          ? "#e1e9ce"
          : "#cbdab8"),
      options.stroke || (options.primary ? "#31533c" : "#5b7752"),
      10,
    );
    this.text(
      c,
      text,
      r.x + r.w / 2,
      r.y + r.h / 2,
      options.size || 12,
      options.primary ? "#fffdf2" : options.disabled ? "#9aa48c" : INK,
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
    this.box(c, r, "#dce5cd", null, r.h / 2);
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
    const key = `${petal.type}:${petal.rarity ?? 0}`;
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
      this.drawPetal(iconCtx, petal.type, petal.rarity, 0);
      iconCtx.restore();
      if (this.cardIcons.size >= CARD_ICON_CACHE.maxEntries) this.cardIcons.delete(this.cardIcons.keys().next().value);
      this.cardIcons.set(key, icon);
    } else {
      this.cardIcons.delete(key);
      this.cardIcons.set(key, icon);
    }
    c.drawImage(icon, x - size / 2, y - size / 2, size, size);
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
    c.save();
    if (options.faded) c.globalAlpha *= CARD_STYLE.fadedOpacity;
    if (reloadProgress !== null) {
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
    } else if (durability !== null && petal) {
      this.box(c, r, shadeFill(fill), null, cardRadius);
      if (durability > 0) {
        c.save();
        c.beginPath();
        c.roundRect(r.x + CARD_STYLE.borderInset, r.y + CARD_STYLE.borderInset,
          r.w - CARD_STYLE.borderInset * 2, r.h - CARD_STYLE.borderInset * 2,
          Math.max(CARD_STYLE.clipRadius.min, r.w * CARD_STYLE.clipRadius.ratio));
        c.clip();
        c.fillStyle = fill;
        const inset = CARD_INNER_INSET, height = Math.max(0, r.h - inset * 2);
        c.fillRect(r.x, r.y + inset + height * (1 - durability), r.w, height * durability);
        c.restore();
      }
    } else this.box(c, r, fill, null, cardRadius);
    c.strokeStyle = rarity ? RARITY_BORDERS[petal.rarity] : CARD_STYLE.colors.emptyBorder;
    c.lineWidth = rarity ? CARD_STYLE.borderWidth : CARD_STYLE.emptyBorderWidth;
    c.beginPath();
    c.roundRect(r.x + CARD_STYLE.borderInset, r.y + CARD_STYLE.borderInset,
      r.w - CARD_STYLE.borderInset * 2, r.h - CARD_STYLE.borderInset * 2,
      Math.max(CARD_STYLE.borderRadius.min, r.w * CARD_STYLE.borderRadius.ratio));
    c.stroke();
    if (petal) {
      const iconX = r.x + r.w / 2,
        iconY = r.y + r.h * (options.noLabel ? CARD_STYLE.iconCenterY.noLabel : r.w >= CARD_STYLE.largeCardWidth ? CARD_STYLE.iconCenterY.large : CARD_STYLE.iconCenterY.small),
        iconSize = r.w >= CARD_STYLE.largeCardWidth ? r.w : r.w * CARD_STYLE.iconReferenceSize / CARD_STYLE.smallIconReferenceSize;
      this.drawCardIcon(c, petal, iconX, iconY, iconSize);
      if (r.w >= 47 && !options.noLabel)
        this.text(
          c,
          PETALS[petal.type]?.zh || petal.type,
          r.x + r.w / 2,
          r.y + r.h - 9,
          Math.max(8, Math.min(10, r.w * 0.17)),
          "#203c30",
          700,
          "center",
          r.w - 7,
        );
      if (options.count > 1) {
        c.save();
        c.translate(r.x + r.w - 3, r.y + 7);
        c.rotate(0.14);
        c.font = font(Math.max(10, Math.min(14, r.w * 0.23)), 800);
        c.textAlign = "right";
        c.textBaseline = "middle";
        c.strokeStyle = "#244b3db8";
        c.lineWidth = 2.6;
        c.lineJoin = "round";
        c.strokeText(`x${formatCardCount(options.count)}`, 0, 0);
        c.fillStyle = "#fffdf2";
        c.fillText(`x${formatCardCount(options.count)}`, 0, 0);
        c.restore();
      }
    } else if (!options.empty)
      this.text(
        c,
        "+",
        r.x + r.w / 2,
        r.y + r.h / 2,
        Math.min(25, r.w * 0.5),
        "#87987b",
        400,
        "center",
      );
    if (options.index !== undefined) {
      this.box(
        c,
        { x: r.x + 3, y: r.y + 3, w: 15, h: 15 },
        "#fffdf2c9",
        null,
        5,
      );
      this.text(
        c,
        options.index,
        r.x + 10.5,
        r.y + 10.5,
        10,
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
      const track = { x: r.x + r.w - 5, y: r.y + 2, w: 4, h: r.h - 4 };
      this.box(c, track, "#dce4ce", null, 2);
      const thumbH = Math.min(
          track.h,
          Math.max(22, (track.h * r.h) / contentHeight),
        ),
        thumb = {
          x: track.x,
          y: track.y + ((track.h - thumbH) * this.scroll[key]) / max,
          w: 4,
          h: thumbH,
        };
      this.box(c, thumb, "#91a582", null, 2);
      this.region(
        `${key}-scrollbar`,
        { ...thumb, x: thumb.x - 5, w: 14 },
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
    for (const [key, open] of [["inventory", shown("inventoryPanel")], ["craft", shown("craftWindow")], ["settings", shown("settingsModal")]]) {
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
    this.drawQuestDrops(c, s, width);
    this.drawChat(c, s, width);
    if (!s.dead) {
      if (s.coarse) this.drawTouch(c, s, width);
      if (this.panelMotion.inventory > 0) this.drawInventory(c, s, width, height);
      if (this.panelMotion.craft > 0) this.drawCraft(c, s, width, height);
      if (this.panelMotion.settings > 0) this.drawSettings(c, s, width, height);
      if (shown("connection")) this.drawConnection(c, width, height);
    }
    this.drawToasts(c, width, height);
    this.drawFloatingCards(c, now);
    if (s.dead) this.drawDeath(c, width, height, s);
    if (this.mousePosition && !this.drag?.active && !s.dead) {
      const hovered = this.hit(this.mousePosition);
      if (hovered?.petal && ["petal", "craftCell", "slot"].includes(hovered.kind) &&
          (hovered.kind === "slot" || hovered.freeCount > 0)) {
        drawPetalTooltip(c, {
          petal: hovered.petal, anchor: hovered, mouse: this.mousePosition, width, height,
          drawPetal: this.drawPetal, profile: s.profile,
          count: hovered.kind === "craftCell" ? hovered.freeCount : null,
        });
      }
    }
    c.restore();
  }
  drawHud(c, s, w) {
    const compact = this.mobile,
      x = 12,
      y = 12,
      pw = compact ? Math.min(222, w - 140) : 272;
    this.panel(c, "player", { x, y, w: pw, h: compact ? 78 : 90 });
    this.text(
      c,
      "✿",
      x + 24,
      y + 28,
      compact ? 29 : 34,
      "#719b62",
      700,
      "center",
    );
    const tx = x + 46,
      bw = pw - 58;
    this.text(
      c,
      s.profile?.name || "小花",
      tx,
      y + 18,
      compact ? 12 : 14,
      INK,
      750,
      "left",
      bw - 40,
    );
    this.text(
      c,
      `Lv. ${s.profile?.level || 1}`,
      x + pw - 12,
      y + 18,
      11,
      MUTED,
      700,
      "right",
    );
    const p = s.player;
    this.bar(
      c,
      { x: tx, y: y + 31, w: bw, h: 14 },
      (p?.hp || 0) / (p?.maxHp || 1),
      p?.hp / p?.maxHp < 0.3 ? "#da8b71" : "#82ab6b",
    );
    this.text(
      c,
      `${Math.ceil(p?.hp || 0)} / ${Math.round(p?.maxHp || 100)}`,
      tx + bw / 2,
      y + 38,
      10,
      "#284e36",
      700,
      "center",
    );
    this.bar(
      c,
      { x: tx, y: y + 51, w: bw, h: 5 },
      (s.profile?.xp || 0) / xpForLevel(s.profile?.level || 1),
      "#d6b96c",
    );
    this.text(
      c,
      `${s.profile?.xp || 0} / ${xpForLevel(s.profile?.level || 1)} XP`,
      tx,
      y + 66,
      9,
      MUTED,
    );
    const ts = compact ? 30 : 34;
    for (const [i, id, label] of [
      [0, "soundBtn", s.prefs.sound ? "♫" : "♪"],
      [1, "fullscreenBtn", "⛶"],
      [2, "settingsBtn", "⚙"],
    ])
      this.button(
        c,
        id,
        label,
        { x: w - 12 - (3 - i) * (ts + 5) + 5, y: 12, w: ts, h: ts },
        { size: 19 },
      );
    const ms = this.short ? 76 : compact ? 106 : 154,
      mr = { x: w - ms - 12, y: compact ? 54 : 57, w: ms, h: ms + 38 };
    this.panel(c, "map", mr);
    const biome = s.world.biomes.find(
      (b) => p && p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h,
    );
    this.text(
      c,
      biome?.name || "花园",
      mr.x + 9,
      mr.y + 13,
      compact ? 10 : 12,
      INK,
      700,
    );
    if (!compact)
      this.text(
        c,
        `● ${s.snapshot?.online ?? 1} 在线`,
        mr.x + mr.w - 9,
        mr.y + 13,
        10,
        MUTED,
        500,
        "right",
      );
    this.drawMap(c, s, { x: mr.x + 7, y: mr.y + 25, w: ms - 14, h: ms - 14 });
    this.text(
      c,
      compact
        ? `${Math.round(p?.x || 0)}, ${Math.round(p?.y || 0)}`
        : `${Math.round(p?.x || 0)}, ${Math.round(p?.y || 0)} · ${s.latency || "—"} ms`,
      mr.x + ms / 2,
      mr.y + mr.h - 6,
      compact ? 8 : 9,
      MUTED,
      500,
      "center",
    );
  }
  drawMap(c, s, r) {
    c.save();
    c.beginPath();
    c.rect(r.x, r.y, r.w, r.h);
    c.clip();
    c.fillStyle = "#cbd5ac";
    c.fillRect(r.x, r.y, r.w, r.h);
    const world = s.world,
      scale = Math.min(r.w / world.width, r.h / world.height),
      ox = r.x + (r.w - world.width * scale) / 2,
      oy = r.y + (r.h - world.height * scale) / 2;
    for (const b of world.biomes) {
      c.fillStyle = b.color;
      c.fillRect(ox + b.x * scale, oy + b.y * scale, b.w * scale, b.h * scale);
    }
    for (const m of s.snapshot?.mobs || []) {
      c.beginPath();
      c.arc(
        ox + m.x * scale,
        oy + m.y * scale,
        MOBS[m.type]?.boss ? 2.8 : 1,
        0,
        Math.PI * 2,
      );
      c.fillStyle = MOBS[m.type]?.boss ? "#b86657" : "#7b6c4a66";
      c.fill();
    }
    for (const p of s.snapshot?.players || []) {
      if (!p.alive) continue;
      c.beginPath();
      c.arc(
        ox + p.x * scale,
        oy + p.y * scale,
        p.id === s.id ? 3.3 : 2,
        0,
        Math.PI * 2,
      );
      c.fillStyle = "#fff9dc";
      c.fill();
      c.strokeStyle = "#477759";
      c.lineWidth = 1;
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
      open = shown("chatForm"), chatHeight = open ? 36 : 29,
      logHeight = $("chatLog").children.length ? this.short ? 44 : this.mobile ? 72 : 105 : 0,
      minimumChatWidth = this.mobile ? 180 : 218;
    let x = (w - total) / 2;
    if (x - 24 < minimumChatWidth && w - total - 36 >= minimumChatWidth) x = w - total - 12;
    const stacked = x - 24 < minimumChatWidth,
      chatWidth = stacked ? Math.min(this.mobile ? 218 : 282, w - 24) : Math.min(this.mobile ? 218 : 282, x - 24),
      chatY = h - 12 - chatHeight,
      logY = chatY - (logHeight ? logHeight + 8 : 0),
      equipmentBottom = stacked ? logY - SLOT_LAYOUT.stackedBottomGap : h - SLOT_LAYOUT.bottomInset,
      equipmentY = equipmentBottom - size * (1 + reserveScale) - SLOT_LAYOUT.bankGap;
    return {
      equipment: { n, gap, size, total, x, y: equipmentY, reserveScale },
      chat: { x: 12, y: chatY, w: chatWidth, h: chatHeight, logH: logHeight, logY }, stacked,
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
    if (!petal || bank !== "main") return state;
    const snapshotPlayer = s.snapshot?.players?.find((player) => player.id === s.id),
      runtime = s.player?.petals?.[slot] || snapshotPlayer?.petals?.[slot];
    if (!runtime || runtime.type !== petal.type || runtime.rarity !== petal.rarity) return state;
    const hp = Number(runtime.hp), maxHp = Number(runtime.maxHp);
    if (Number.isFinite(hp) && Number.isFinite(maxHp) && maxHp > 0)
      state.durability = clamp(hp / maxHp, 0, 1);
    const reload = Number(petalStats(petal.type, petal.rarity)?.reload),
      now = Number.isFinite(this.now) ? this.now : performance.now();
    if (!(reload > 0)) return state;
    this.reloadClocks ||= new Map();
    const key = `${bank}:${slot}:${petal.type}:${petal.rarity}`;
    if (runtime.ready !== false) {
      this.reloadClocks.delete(key);
      return state;
    }
    const cooldown = Number(runtime.cooldown);
    if (Number.isFinite(cooldown)) {
      const old = this.reloadClocks.get(key);
      if (!old || Math.abs(cooldown - old.raw) > UI_MOTION.reloadSyncThresholdMs / 1000 || cooldown > old.raw + UI_MOTION.reloadIncreaseThresholdMs / 1000)
        this.reloadClocks.set(key, { raw: cooldown, at: now });
      const clock = this.reloadClocks.get(key), remaining = Math.max(0, clock.raw - (now - clock.at) / 1000);
      state.reloadProgress = 1 - clamp(remaining / reload, 0, 1);
    } else state.reloadProgress = 0;
    return state;
  }
  slotDurability(s, bank, slot, petal) {
    return this.slotCardState(s, bank, slot, petal).durability;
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
      this.text(c, bank === "reserve" ? "副" : "主", Math.max(7, first.x - 10 * scale),
        first.y + first.h / 2, 10 * scale, "#476949", 700, "center");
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
          disabled: s.dead || !s.connected || s.craftMode || this.equipQueue.some(a => a.to.bank === bank && a.to.slot === i) });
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
    const gap = 7,
      chatTop = this.bottom.chat.logH ? this.bottom.chat.logY : this.bottom.chat.y,
      bottom = this.bottom.stacked && this.bottom.equipment.x < 58
        ? Math.min(chatTop - 10, this.equipmentTop - 10) : chatTop - 10,
      entries = [["inventoryBtn", "inventory", "bag", "Z"], ["craftPanelBtn", "craft", "craft", "C"],
        ["settingsPanelBtn", "settings", "settings", "Esc"]],
      size = Math.min(this.mobile ? 40 : 44, Math.max(20, (bottom - 8 - (entries.length - 1) * gap) / entries.length));
    for (let i = 0; i < entries.length; i++) {
      const [id, panelName, icon, key] = entries[i],
        r = { x: 12, y: bottom - size - i * (size + gap), w: size, h: size },
        active = panelName === "inventory" ? shown("inventoryPanel") :
          panelName === "craft" ? shown("craftWindow") :
          shown("settingsModal");
      this.box(c, r, active ? "#bfd19b" : this.hover?.id === id ? "#b9cda0" : "#91ad7e", "#466446", 8);
      this.box(c, { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 }, "#ffffff00", "#e4efd177", 6);
      this.drawContentIcon(c, icon, r);
      const hint = `[${key}]`;
      c.font = font(8, 750);
      const hintWidth = Math.ceil(c.measureText(hint).width) + 2,
        hintRight = r.x + size, hintY = r.y + size - 9;
      this.box(c, { x: hintRight - hintWidth, y: hintY, w: hintWidth, h: 13 }, "#e5eacbf5", "#56734c", 3);
      this.text(c, hint, hintRight - 1, hintY + 6.5, 8, INK, 750, "right");
      this.region(id, { ...r, h: size + 4 }, { kind: "button", panelName });
    }
  }
  drawContentIcon(c, icon, r) {
    c.save(); c.translate(r.x + r.w / 2, r.y + r.h / 2 - 1); c.scale(r.w / 37, r.w / 37);
    c.lineWidth = 1.7; c.lineJoin = "round";
    if (icon === "bag") {
      c.strokeStyle = "#735238"; c.fillStyle = "#d3a15b";
      c.beginPath(); c.roundRect(-9, -6, 18, 17, 4); c.fill(); c.stroke();
      c.strokeStyle = "#805b35"; c.lineWidth = 2.7;
      c.beginPath(); c.roundRect(-4, -11, 8, 8, 3); c.stroke();
      c.lineWidth = 1.4; c.fillStyle = "#b98147";
      c.beginPath(); c.roundRect(-6, 0, 12, 8, 2); c.fill(); c.stroke();
      c.fillStyle = "#f5d88b"; c.fillRect(-1.4, 0.5, 2.8, 3.8);
      c.strokeStyle = "#f0cc85"; c.lineWidth = 1;
      c.beginPath(); c.moveTo(-6, -3.5); c.lineTo(6, -3.5); c.stroke();
    } else if (icon === "craft") {
      c.fillStyle = "#67975e"; c.strokeStyle = "#436d46";
      c.beginPath(); c.ellipse(-8, 7, 5, 2.8, -0.5, 0, Math.PI * 2); c.fill(); c.stroke();
      c.beginPath(); c.ellipse(8, 7, 5, 2.8, 0.5, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = "#96677a";
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5 - Math.PI / 2;
        c.fillStyle = i % 2 ? "#f3cdd5" : "#e9adc4";
        c.beginPath(); c.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 4.2, 6, a + Math.PI / 2, 0, Math.PI * 2); c.fill(); c.stroke();
      }
      c.fillStyle = "#f0ca62"; c.strokeStyle = "#a07d3d";
      c.beginPath(); c.arc(0, 0, 4, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = "#fff1b7"; c.beginPath(); c.arc(-1, -1, 1.3, 0, Math.PI * 2); c.fill();
    } else {
      c.fillStyle = "#98b5b7"; c.strokeStyle = "#4b716c";
      c.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, radius = i % 3 === 0 ? 11 : 8,
          px = Math.cos(a) * radius, py = Math.sin(a) * radius;
        if (!i) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath(); c.fill(); c.stroke();
      c.fillStyle = "#e7e6bd"; c.beginPath(); c.arc(0, 0, 4.4, 0, Math.PI * 2); c.fill(); c.stroke();
      c.fillStyle = "#698d77"; c.beginPath(); c.arc(0, 0, 1.6, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }
  drawQuestDrops(c, s, w) {
    const small = this.mobile,
      pw = small ? 145 : 196,
      x = w - pw - 12;
    let y = this.panels.map.y + this.panels.map.h + 10;
    const q = s.profile?.quest || { kills: 0, target: 10 };
    if (this.short) {
      this.panel(c, "quest", { x, y, w: pw, h: 57 });
      this.text(
        c,
        `花园巡游  ${q.kills} / ${q.target}`,
        x + 10,
        y + 14,
        10,
        INK,
        700,
      );
      this.button(
        c,
        "claimQuestBtn",
        "领取奖励",
        { x: x + 10, y: y + 27, w: 72, h: 24 },
        { disabled: q.kills < q.target, size: 10 },
      );
      for (
        let i = 0;
        i < Math.min(Math.floor((pw - 91) / 31), s.recent.length);
        i++
      )
        this.card(c, s.recent[i], {
          x: x + 91 + i * 31,
          y: y + 25,
          w: 27,
          h: 27,
        });
      return;
    }
    this.panel(c, "quest", { x, y, w: pw, h: small ? 99 : 128 });
    this.text(c, "花园巡游", x + 12, y + 19, small ? 12 : 14, INK, 750);
    this.text(
      c,
      "击败花园里的小生物",
      x + 12,
      y + (small ? 38 : 45),
      small ? 9 : 11,
      MUTED,
    );
    this.bar(
      c,
      { x: x + 12, y: y + (small ? 52 : 67), w: pw - 24, h: 5 },
      q.kills / q.target,
      "#8eaa6f",
    );
    this.text(
      c,
      `${q.kills} / ${q.target}`,
      x + 12,
      y + (small ? 78 : 99),
      small ? 10 : 11,
      MUTED,
    );
    this.button(
      c,
      "claimQuestBtn",
      "领取奖励",
      {
        x: x + pw - (small ? 76 : 90),
        y: y + (small ? 66 : 85),
        w: small ? 64 : 78,
        h: 27,
      },
      { disabled: q.kills < q.target, size: 10 },
    );
    y += (small ? 99 : 128) + 10;
    if (y + 88 > this.equipmentTop - 80) return;
    const side = small ? 35 : 48,
      cols = 3,
      rows = Math.min(2, Math.ceil(Math.max(1, s.recent.length) / cols));
    this.panel(c, "drops", { x, y, w: pw, h: 36 + rows * (side + 6) });
    this.text(c, "最近拾取  ✧", x + 12, y + 18, small ? 11 : 13, INK, 700);
    if (!s.recent.length)
      this.text(
        c,
        "草丛里藏着下一枚惊喜",
        x + 12,
        y + 49,
        small ? 9 : 10,
        MUTED,
      );
    for (let i = 0; i < s.recent.length; i++)
      this.card(c, s.recent[i], {
        x: x + 12 + (i % cols) * (side + 6),
        y: y + 33 + Math.floor(i / cols) * (side + 6),
        w: side,
        h: side,
      });
  }
  panelCardSize() {
    return PANEL_LAYOUT.cardSize;
  }
  compactPanel(c, key, r) {
    const theme = PANEL_THEMES[key] || PANEL_THEMES.inventory;
    this.panels[key] = r;
    this.box(c, r, theme.fill, null, 10, true);
    c.save();
    c.strokeStyle = theme.edge; c.lineWidth = 2.5;
    c.beginPath(); c.roundRect(r.x + 1.25, r.y + 1.25, r.w - 2.5, r.h - 2.5, 9); c.stroke();
    c.strokeStyle = "#edf4d77a"; c.lineWidth = 1;
    c.beginPath(); c.roundRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8, 7); c.stroke();
    c.restore();
    this.region(key + "-panel", r, { kind: "panel" });
  }
  drawInventory(c, s, w, h) {
    const byType = new Map();
    for (const [key, total] of Object.entries(s.profile?.inventory || {})) {
      const [type, str] = key.split(":"), rarity = Number(str);
      if (total <= 0 || !PETALS[type] || !RARITIES[rarity]) continue;
      if (!byType.has(type)) byType.set(type, []);
      const free = s.craftAvailable?.type === type && s.craftAvailable.rarity === rarity
          ? s.craftAvailable.count : this.freeCount(type, rarity, s),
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
      ph = Math.min(PANEL_LAYOUT.inventoryHeight, Math.max(1, h - 2 * margin)),
      size = Math.min(this.panelCardSize(), (pw - 2 * pad - 8 - (cols - 1) * gap) / cols),
      rows = Math.max(1, Math.ceil(cells.length / cols)),
      contentHeight = rows * (size + gap) - gap + 5,
      header = 33, y = h - (ph + margin) * this.panelMotion.inventory;
    this.compactPanel(c, "inventory", { x, y, w: pw, h: ph });
    this.text(c, "背包", x + pad + 6, y + 17, 16, "#f5f5df", 750);
    this.button(c, "closeInventory", "×", { x: x + pw - 30, y: y + 5, w: 24, h: 24 });
    const area = { x: x + pad, y: y + header, w: pw - 2 * pad, h: Math.max(1, ph - header - pad) };
    this.box(c, { x: area.x - 1, y: area.y - 1, w: area.w + 2, h: area.h + 2 }, PANEL_THEMES.inventory.well, "#5c795866", 5);
    this.scrollArea(c, "inventory", area, contentHeight, scroll => {
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i], petal = cell.petal, row = Math.floor(i / cols),
          rowItems = Math.min(cols, cells.length - row * cols),
          offset = (cols - rowItems) * (size + gap) / 2,
          cr = { x: area.x + offset + (i % cols) * (size + gap),
            y: area.y + 3 + row * (size + gap) - scroll, w: size, h: size };
        if (!cell.layout) {
          const entries = s.inventoryExpanded ? [petal] : byType.get(cell.type);
          for (const entry of entries || []) if (entry)
            this.inventoryTargets.set(entry.type + ":" + entry.rarity, { ...cr, clip: area });
        }
        if (cr.y + size < area.y || cr.y > area.y + area.h) continue;
        if (cell.layout) {
          const side = Math.min(26, size - 10), box = { x: cr.x + (size - side) / 2, y: cr.y + 3, w: side, h: side },
            checked = !s.inventoryExpanded;
          this.box(c, box, checked ? "#fffdf1" : "#89968a", "#48664b", 6);
          c.save(); c.strokeStyle = "#4b674c"; c.lineWidth = 1.5;
          c.beginPath(); c.roundRect(box.x + 0.75, box.y + 0.75, side - 1.5, side - 1.5, 5); c.stroke(); c.restore();
          this.text(c, "堆叠", cr.x + size / 2, cr.y + size - 5, 8, "#476143", 650, "center", size - 3);
          this.region("inventoryLayout", cr, { kind: "button", checked, clip: area });
          continue;
        }
        if (!petal || !petal.visible) {
          this.card(c, null, cr, { empty: true });
          this.text(c, PETALS[cell.type]?.zh || cell.type, cr.x + size / 2, cr.y + size / 2, 8, "#899b7e", 600, "center", size - 4);
          this.region("empty-petal-" + cell.type, cr, { kind: "panel", clip: area });
          continue;
        }
        this.card(c, petal, cr, { count: petal.visible, noLabel: true });
        this.region("petal-" + petal.type + "-" + petal.rarity, cr, { kind: "petal", petal: { type: petal.type, rarity: petal.rarity },
          from: { bank: "inventory", petal: petal.type, rarity: petal.rarity }, clip: area,
          disabled: !shown("inventoryPanel") || s.dead || !s.connected,
          freeCount: petal.visible, total: petal.total });
      }
      if (!items.length) this.text(c, "暂无花瓣", area.x + 4, area.y + size + 22, 10, MUTED);
    });
  }
  craftTransferRect(transfer, now = performance.now()) {
    const progress = clamp((now - transfer.born) / transfer.duration, 0, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    const liveTarget = transfer.direction === "in" ? this.craftPreviewRect
      : (shown("craftWindow") ? this.craftTargets?.get(transfer.key)
        : this.inventoryTargets?.get(transfer.key));
    const target = liveTarget || transfer.to;
    const rect = {};
    for (const field of ["x", "y", "w", "h"])
      rect[field] = transfer.from[field] + (target[field] - transfer.from[field]) * eased;
    rect.y -= Math.sin(progress * Math.PI) * CARD_MOTION.craft.lift;
    return rect;
  }
  animateCraftStage(material, originRect, quantity = material.count) {
    const now = performance.now(), key = material.type + ":" + material.rarity;
    this.craftTransfers ||= [];
    this.craftTransfers = this.craftTransfers.filter(transfer => transfer.key !== key || transfer.direction !== "out");
    const source = originRect || this.craftTargets?.get(key) || this.inventoryTargets?.get(key) || this.craftPreviewRect;
    const target = this.craftPreviewRect || source;
    if (!source || !target || quantity <= 0) return;
    this.craftTransfers.push({ key, petal: { type: material.type, rarity: material.rarity },
      count: quantity, direction: "in", from: { ...source }, to: { ...target },
      born: now, duration: this.getState().prefs?.motion ? CARD_MOTION.craft.reducedDuration : CARD_MOTION.craft.duration });
  }
  animateCraftRelease(material, quantity = material.count) {
    const now = performance.now(), key = material.type + ":" + material.rarity;
    this.craftTransfers ||= [];
    const incoming = this.craftTransfers.find(transfer => transfer.key === key && transfer.direction === "in");
    const source = incoming ? this.craftTransferRect(incoming, now) : this.craftPreviewRect;
    // A result can arrive while the card is still moving into the preview.
    this.craftTransfers = this.craftTransfers.filter(transfer => transfer.key !== key || transfer.direction !== "in");
    if (quantity <= 0) return;
    const target = (shown("craftWindow") ? this.craftTargets?.get(key) : this.inventoryTargets?.get(key))
      || this.craftTargets?.get(key) || source;
    if (!source || !target) return;
    this.craftTransfers.push({ key, petal: { type: material.type, rarity: material.rarity }, count: quantity,
      direction: "out", from: { ...source }, to: { ...target },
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
      const rect = this.craftTransferRect(transfer, now);
      this.card(c, transfer.petal, rect, { count: transfer.count, noLabel: true });
    }
  }
  drawCraft(c, s, w, h) {
    const margin = PANEL_LAYOUT.margin, x = margin, pad = PANEL_LAYOUT.padding, gap = PANEL_LAYOUT.gap,
      pw = Math.min(PANEL_LAYOUT.craftWidth, Math.max(1, w - 2 * margin)),
      ph = Math.min(PANEL_LAYOUT.craftHeight, Math.max(1, h - 2 * margin)),
      y = h - (ph + margin) * this.panelMotion.craft,
      rowLabel = 0, scrollbar = 8, count = RARITIES.length,
      size = Math.min(this.panelCardSize(), (pw - 2 * pad - rowLabel - scrollbar - gap * count) / count),
      controlsHeight = Math.min(PANEL_LAYOUT.craftControlsHeight, Math.max(112, ph - 74)),
      gridHeader = 8, types = Object.keys(PETALS),
      contentHeight = types.length * (size + gap) - gap + 4,
      selection = s.craftMaterial, free = selection?.count || 0,
      chance = selection ? CRAFT_CHANCE[selection.rarity] : undefined,
      result = $("craftResult").textContent.trim();
    this.compactPanel(c, "craft", { x, y, w: pw, h: ph });
    this.button(c, "closeCraft", "×", { x: x + pw - 30, y: y + 5, w: 24, h: 24 });

    // The operation area stays fixed; selection and results never resize the grid.
    const previewSize = PANEL_LAYOUT.craftPreviewSize, preview = { x: x + pad + 8, y: y + 31, w: previewSize, h: previewSize },
      buttonWidth = 64, buttonHeight = 56, buttonX = x + pw - pad - buttonWidth - 36,
      dataX = x + 90, dataWidth = Math.max(1, buttonX - dataX - 10);
    this.craftPreviewRect = { ...preview };
    this.craftTargets ||= new Map();
    this.craftTargets.clear();
    const entering = selection ? (this.craftTransfers || []).reduce((sum, transfer) => sum +
      (transfer.direction === "in" && transfer.key === selection.type + ":" + selection.rarity &&
        performance.now() - transfer.born < transfer.duration ? transfer.count : 0), 0) : 0;
    const previewCount = Math.max(0, free - entering);
    this.card(c, previewCount > 0 ? selection : null, preview, { empty: true, noLabel: true, count: previewCount,
      fill: !selection || previewCount === 0 ? "#f0eddf" : free < 5 || chance === undefined ? "#dfe2dd" : RARITIES[selection.rarity].color });
    this.text(c, selection ? RARITIES[selection.rarity].zh + " " + PETALS[selection.type].zh : "选择材料",
      dataX, y + 39, 11, INK, 700, "left", dataWidth);
    this.text(c, "暂存 × " + free, dataX, y + 60, 11, INK, 600, "left", dataWidth);
    this.text(c, chance === undefined ? (selection ? "最高等级" : "") : "成功率 " + Math.round(chance * 100) + "%",
      dataX, y + 80, 10, MUTED, 500, "left", dataWidth);
    this.text(c, selection && chance !== undefined
      ? (free < 5 ? "还需 " + (5 - free) + " 枚" : "成功耗 5 · 失败耗 2") : "",
      dataX, y + 100, 9, MUTED, 500, "left", dataWidth);
    const nativeLabel = $("craftBtn").textContent.trim(),
      label = nativeLabel.startsWith("正在合成") ? "合成中"
        : chance === undefined && selection ? "最高等级"
        : nativeLabel.startsWith("全部") ? "全部合成" : "合成";
    this.button(c, "craftBtn", label,
      { x: buttonX, y: y + 42, w: buttonWidth, h: buttonHeight },
      { primary: true, disabled: $("craftBtn").disabled || !shown("craftWindow"), size: 12 });
    this.text(c, "Shift 全部", buttonX + buttonWidth / 2, y + 87, 8, "#edf3dc", 600, "center", buttonWidth - 6);
    if (selection && chance !== undefined)
      this.text(c, "→ " + RARITIES[selection.rarity + 1].zh, preview.x + previewSize / 2, y + 113, 10, MUTED, 500, "center", previewSize + 8);
    if (result) this.text(c, result, x + pad + 4, y + Math.min(controlsHeight - 17, 148), 10, MUTED, 500, "left", pw - 2 * pad - 8);

    const splitY = y + controlsHeight;
    c.save(); c.strokeStyle = "#5c7454"; c.lineWidth = 1;
    c.beginPath(); c.moveTo(x + pad, splitY); c.lineTo(x + pw - pad, splitY); c.stroke(); c.restore();
    const area = { x: x + pad, y: splitY + gridHeader, w: pw - 2 * pad,
      h: Math.max(1, ph - controlsHeight - gridHeader - pad) },
      gridOffset = gap;
    this.box(c, { x: area.x - 1, y: area.y - 1, w: area.w + 2, h: area.h + 2 }, PANEL_THEMES.craft.well, "#6a7d5866", 5);
    this.scrollArea(c, "craft", area, contentHeight, scroll => {
      for (let row = 0; row < types.length; row++) {
        const type = types[row], cy = area.y + 2 + row * (size + gap) - scroll;
        for (let rarity = 0; rarity < count; rarity++) {
          const petal = { type, rarity }, key = type + ":" + rarity,
            override = s.craftAvailable?.type === type && s.craftAvailable.rarity === rarity,
            available = override ? s.craftAvailable.count : this.freeCount(type, rarity, s),
            staged = selection?.type === type && selection.rarity === rarity ? selection.count : 0,
            n = Math.max(0, available - staged - this.craftReturningCount(type, rarity)),
            cr = { x: area.x + gridOffset + rarity * (size + gap), y: cy, w: size, h: size },
            ready = n >= 5 && CRAFT_CHANCE[rarity] !== undefined;
          this.craftTargets.set(key, { ...cr, clip: area });
          if (cy + size < area.y || cy > area.y + area.h) continue;
          this.card(c, n > 0 ? petal : null, cr, { count: n, noLabel: true, empty: true,
            fill: n === 0 ? "#f0eddf" : ready ? RARITIES[rarity].color : "#dfe2dd" });
          this.region("craft-cell-" + type + "-" + rarity, cr, { kind: "craftCell", petal,
            freeCount: n, clip: area, disabled: n === 0 || s.craftPending || s.dead || !s.connected || !shown("craftWindow") });
        }
      }
    });
  }
  drawSettings(c, s, w, h) {
    this.region("settings-backdrop", { x: 0, y: 0, w, h }, { kind: "panel" });
    c.save();
    c.globalAlpha *= this.panelMotion.settings;
    c.fillStyle = "#213e3538";
    c.fillRect(0, 0, w, h);
    c.restore();
    const margin = PANEL_LAYOUT.margin, player = this.panels.player,
      pw = Math.min(360, w - 2 * margin),
      y = Math.min((player ? player.y + player.h : margin + 90) + margin,
        Math.max(margin, h - margin - 150)),
      ph = Math.max(1, Math.min(510, h - y - margin)),
      x = margin - (pw + margin) * (1 - this.panelMotion.settings);
    this.panel(c, "settings", { x, y, w: pw, h: ph });
    this.text(c, "花园设置", x + 20, y + 28, 19, "#f5f5df", 750);
    this.button(c, "closeSettings", "×",
      { x: x + pw - 46, y: y + 14, w: 30, h: 30 }, { size: 20 });
    const rows = [
        ["sound", "soundSetting", "音效"],
        ["mouse", "mouseSetting", "鼠标跟随移动 [M]"],
        ["damage", "damageSetting", "显示怪物伤害数字"],
        ["motion", "motionSetting", "减少动态效果"],
      ],
      hints = [
        "WASD / 方向键：移动",
        "左键 / 空格：进攻；右键 / Shift：防御",
        "数字 1–0：主副槽互换",
        "Z：背包；C：合成；Esc：设置",
        "按住 Shift 点合成：合成全部",
        "Enter：聊天；聊天时 Esc：关闭聊天",
        "拖动卡片：装备 / 换位；右键槽位：卸下",
        "背包：点卡装备，布局键切换堆叠 / 展开",
      ],
      step = 42, hintStep = 21,
      contentHeight = rows.length * step + 34 + hints.length * hintStep + 30,
      area = { x: x + 10, y: y + 58, w: Math.max(1, pw - 20), h: Math.max(1, ph - 68) };
    this.scrollArea(c, "settings", area, contentHeight, scroll => {
      rows.forEach(([key, id, label], i) => {
        const ry = area.y + 3 + i * step - scroll,
          rect = { x: area.x + 2, y: ry - 2, w: area.w - 12, h: step - 4 };
        this.box(c, rect, "#cddbb780", "#617b5366", 6);
        this.text(c, label, rect.x + 8, ry + 14, 12, INK, 500, "left", rect.w - 66);
        this.box(c, { x: rect.x + rect.w - 54, y: ry + 2, w: 44, h: 24 },
          s.prefs[key] ? "#7fa16b" : "#d7dfca", null, 12);
        this.box(c, { x: rect.x + rect.w - 51 + (s.prefs[key] ? 20 : 0), y: ry + 5, w: 18, h: 18 },
          CREAM, null, 9);
        this.region(id, rect, { kind: "setting", key, clip: area });
      });
      const hintsY = area.y + rows.length * step + 17 - scroll;
      this.text(c, "操作提示", area.x + 10, hintsY, 12, INK, 750);
      hints.forEach((hint, i) => this.text(c, hint, area.x + 10,
        hintsY + 24 + i * hintStep, 11, INK, 500, "left", area.w - 25));
      this.text(c, "设置会自动保存在当前浏览器。", area.x + 10,
        hintsY + 24 + hints.length * hintStep + 7, 10, MUTED, 500, "left", area.w - 25);
    });
  }
  drawDeath(c, w, h, s) {
    this.hitRegions = [];
    this.scrollAreas = {};
    this.region("death-backdrop", { x: 0, y: 0, w, h }, { kind: "panel" });
    c.fillStyle = "#213e3550";
    c.fillRect(0, 0, w, h);
    const duration = s.prefs.motion ? DEATH_BUTTON_MOTION.reducedDuration : DEATH_BUTTON_MOTION.duration,
      progress = duration ? clamp((this.now - this.deathStartedAt) / duration, 0, 1) : 1,
      eased = 1 - (1 - progress) ** 3,
      bw = Math.min(180, Math.max(1, w - 24)),
      bh = Math.min(52, Math.max(1, h - 24)),
      x = (w - bw) / 2,
      startY = -bh - 12,
      y = startY + ((h - bh) / 2 - startY) * eased,
      pending = $("respawnBtn").disabled;
    this.button(c, "respawnBtn",
      !s.connected ? "正在连接…" : pending ? "正在重生…" : "再次盛开 ↗",
      { x, y, w: bw, h: bh },
      { primary: true, size: 15, disabled: pending || !s.connected });
  }
  drawConnection(c, w, h) {
    const pw = Math.min(490, w - 24),
      x = (w - pw) / 2,
      y = h < 500 ? 5 : 12;
    this.panel(c, "connection", { x, y, w: pw, h: 48 });
    this.text(
      c,
      $("connectionText").textContent,
      x + 13,
      y + 24,
      11,
      INK,
      600,
      "left",
      pw - 109,
    );
    this.button(
      c,
      "reconnectBtn",
      "重新连接",
      { x: x + pw - 92, y: y + 9, w: 80, h: 30 },
      { primary: true, size: 11 },
    );
  }
  drawChat(c, s, w) {
    const open = shown("chatForm"),
      { x, y, w: pw, logH, logY } = this.bottom.chat;
    const rows = [...$("chatLog").children].map((row) => ({
      name: row.querySelector("strong")?.textContent || "",
      text: row.querySelector("span")?.textContent || "",
    }));
    if (rows.length) {
      const area = { x, y: logY, w: pw, h: logH },
        wrapped = [];
      c.font = font(10);
      for (const row of rows) {
        let line = "";
        for (const ch of `${row.name}  ${row.text}`) {
          if (c.measureText(line + ch).width > pw - 16) {
            wrapped.push(line);
            line = ch;
          } else line += ch;
        }
        wrapped.push(line);
      }
      const total = wrapped.length * 19 + 8;
      const version = JSON.stringify(rows);
      if (version !== this.chatVersion) {
        this.chatVersion = version;
        this.scroll.chat = this.scrollTarget.chat = Math.max(0, total - logH);
      }
      this.box(c, area, "#a7bd8f99", "#53734c99", 8);
      this.region("chatLog", area, { kind: "panel" });
      this.scrollArea(c, "chat", area, total, (scroll) => {
        const offset = scroll;
        wrapped.forEach((line, i) =>
          this.text(
            c,
            line,
            x + 7,
            area.y + 11 + i * 19 - offset,
            10,
            INK,
            500,
            "left",
            pw - 14,
          ),
        );
      });
    }
    if (!open)
      this.button(
        c,
        "chatBtn",
        "↵ 说点什么…",
        { x, y, w: this.mobile ? 145 : 190, h: 29 },
        { size: 11, fill: "#a7bd8f99", stroke: "#53734c99" },
      );
    else {
      const r = { x, y, w: pw, h: 36 };
      this.box(c, r, "#bfd0a599", "#53734caa", 8);
      this.region("chatInput", { ...r, w: pw - 48 }, { kind: "input" });
      const input = $("chatInput");
      input.style.left = `${x}px`;
      input.style.top = `${y}px`;
      input.style.width = `${pw - 48}px`;
      input.style.height = "36px";
      c.save();
      c.beginPath();
      c.rect(x + 8, y + 3, pw - 65, 30);
      c.clip();
      const value = input.value || "Enter 发送 · Esc 关闭",
        cursor = input.selectionStart ?? value.length,
        before = input.value.slice(0, cursor);
      c.font = font(12);
      const offset = Math.max(0, c.measureText(before).width - (pw - 76));
      this.text(
        c,
        value,
        x + 9 - offset,
        y + 18,
        12,
        input.value ? INK : MUTED,
      );
      if (
        document.activeElement === input &&
        Math.floor(performance.now() / 500) % 2 === 0
      ) {
        const cx = x + 9 + c.measureText(before).width - offset;
        c.strokeStyle = INK;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(cx, y + 9);
        c.lineTo(cx, y + 26);
        c.stroke();
      }
      c.restore();
      this.button(
        c,
        "sendChat",
        "发送",
        { x: x + pw - 47, y: y + 4, w: 43, h: 28 },
        { primary: true, size: 10 },
      );
    }
  }
  drawTouch(c, s, w) {
    const size = this.short ? 72 : 92,
      y = Math.max(150, this.equipmentTop - size - 51),
      r = { x: this.mobile ? 62 : 14, y, w: size, h: size };
    c.save();
    c.globalAlpha = 0.76;
    this.box(c, r, "#fffdf267", "#fffdf28c", size / 2);
    this.box(
      c,
      {
        x: r.x + size / 2 - 18 + s.touch.x * 28,
        y: r.y + size / 2 - 18 + s.touch.y * 28,
        w: 36,
        h: 36,
      },
      "#fffdf2cc",
      "#a7b896",
      18,
    );
    this.region("joystick", r, { kind: "joystick" });
    const side = this.short ? 48 : 55;
    for (const [i, id, control, label] of [
      [0, "touchDefend", "defend", "防御"],
      [1, "touchAttack", "attack", "进攻"],
    ]) {
      const ar = {
        x: w - 14 - (2 - i) * (side + 8) + 8,
        y: y + size - side,
        w: side,
        h: side,
      };
      this.box(
        c,
        ar,
        s.touch[control] ? "#91b078" : "#fffdf2be",
        "#fffdf2c0",
        side / 2,
      );
      this.text(
        c,
        label,
        ar.x + side / 2,
        ar.y + side / 2,
        12,
        INK,
        700,
        "center",
      );
      this.region(id, ar, { kind: "touch", control });
    }
    c.restore();
  }
  drawToasts(c, w, h) {
    [...$("toastArea").children].slice(-3).forEach((row, i) => {
      c.font = font(12, 600);
      const pw = Math.min(w - 32, c.measureText(row.textContent).width + 30),
        r = {
          x: (w - pw) / 2,
          y: Math.max(62, h * 0.15) + i * 42,
          w: pw,
          h: 34,
        };
      this.box(c, r, "#bdcfa6ed", "#4c6b48", 8, true);
      this.text(
        c,
        row.textContent,
        w / 2,
        r.y + 17,
        12,
        INK,
        600,
        "center",
        pw - 20,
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
