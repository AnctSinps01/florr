import {
  RARITIES,
  PETALS,
  MOBS,
  CRAFT_CHANCE,
  xpForLevel,
  slotsForLevel,
  petalStats,
} from "/shared/catalog.js";
const INK = "#244b3d",
  MUTED = "#71836a",
  CREAM = "#fffdf2",
  LINE = "#d6dfc8";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const inside = (p, r) =>
  !!r && p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h;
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
    this.pointers = new Map();
    this.scroll = { inventory: 0, help: 0, chat: 0 };
    this.scrollAreas = {};
    this.hover = null;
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
          this.setScroll(area.key, this.scroll[area.key] + e.deltaY);
        } else if (this.hit(p)) e.preventDefault();
      },
      { passive: false, capture: true },
    );
    window.addEventListener("blur", () => this.cancel());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.cancel();
    });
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
  setScroll(key, value) {
    this.scroll[key] = clamp(value, 0, this.scrollAreas[key]?.max || 0);
  }
  cancel() {
    if (this.drag?.active)
      this.returnCard(this.drag.petal, this.drag.x, this.drag.y);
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
    this.actions.clearPointer();
  }
  returnCard(petal, x, y) {
    if (petal)
      this.returnAnimations.push({
        petal: { ...petal },
        x,
        y,
        start: performance.now(),
        duration: this.getState().prefs.motion ? 170 : 360,
      });
  }
  nearestSlot(p) {
    let best = null,
      distance = Infinity;
    for (const r of this.hitRegions) {
      if (r.kind !== "slot" || r.disabled) continue;
      const dx = Math.max(r.x - p.x, 0, p.x - r.x - r.w),
        dy = Math.max(r.y - p.y, 0, p.y - r.y - r.h),
        d = Math.hypot(dx, dy);
      if (d <= Math.max(18, r.w * 0.4) && d < distance) {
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
      if (r.kind === "scrollbar") state.scrollStart = this.scroll[r.key];
      if (
        ["slot", "petal"].includes(r.kind) &&
        !s.craftMode &&
        !s.dead &&
        s.connected &&
        r.petal &&
        !r.disabled &&
        (r.from.bank !== "inventory" || r.freeCount > 0) &&
        e.button === 0 &&
        !this.drag
      )
        this.drag = {
          pointerId: e.pointerId,
          from: r.from,
          petal: r.petal,
          x: p.x,
          y: p.y,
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
      if (Math.hypot(p.x - owned.start.x, p.y - owned.start.y) > 6)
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
          Math.abs(dy) > 6 &&
          Math.abs(dy) > Math.abs(dx) * 1.2 &&
          performance.now() - owned.startedAt < 180
        ) {
          owned.scrollKey = "inventory";
          this.drag = null;
          this.setScroll(
            "inventory",
            this.scroll.inventory - (p.y - owned.last.y),
          );
        } else {
          Object.assign(this.drag, { x: p.x, y: p.y, active: owned.moved });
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
            this.actions.move(d.from, { bank: target.bank, slot: target.slot });
        } else {
          if (
            !cancelled &&
            !s.craftMode &&
            !s.dead &&
            s.connected &&
            d.from.bank !== "inventory"
          )
            this.actions.move(d.from, { bank: "inventory" });
          this.returnCard(d.petal, p.x, p.y);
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
    const s = this.getState();
    if (r.disabled) return;
    if (r.kind === "petal") this.actions.select(r.petal);
    else if (r.kind === "slot") {
      if (s.craftMode || s.dead || !s.connected) return;
      if (button === 2 && r.petal) {
        this.actions.move(r.from, { bank: "inventory" });
        this.returnCard(r.petal, r.x + r.w / 2, r.y + r.h / 2);
      } else if (
        s.selected &&
        this.actions.freeCount(s.selected.type, s.selected.rarity) > 0
      )
        this.actions.move(
          {
            bank: "inventory",
            petal: s.selected.type,
            rarity: s.selected.rarity,
          },
          { bank: r.bank, slot: r.slot },
        );
      else this.actions.openInventory();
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
  button(c, id, text, r, options = {}) {
    const hover = this.hover?.id === id;
    this.box(
      c,
      r,
      options.primary
        ? options.disabled
          ? "#b6c4a6"
          : hover
            ? "#568362"
            : "#477759"
        : hover
          ? "#f0f3e2"
          : CREAM,
      options.primary ? null : LINE,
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
  panel(c, key, r, fill = "#fffdf2f2") {
    this.box(c, r, fill, "#ffffffa0", 17, true);
    this.panels[key] = { ...r };
    this.region(`${key}-panel`, r, { kind: "panel" });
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
  card(c, petal, r, options = {}) {
    const rarity = RARITIES[petal?.rarity],
      fill = petal && rarity ? rarity.color : "#e6ead9b8";
    c.save();
    if (options.faded) c.globalAlpha *= 0.32;
    this.box(
      c,
      r,
      fill,
      options.selected ? "#244b3d" : "#43614c42",
      Math.max(7, r.w * 0.16),
    );
    if (options.selected) {
      c.strokeStyle = "#fffdf2";
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, Math.max(5, r.w * 0.12));
      c.stroke();
    }
    if (petal) {
      c.save();
      c.translate(r.x + r.w / 2, r.y + r.h * (r.w >= 62 ? 0.4 : 0.48));
      const scale = r.w >= 62 ? r.w / 37 : r.w / 35;
      c.scale(scale, scale);
      this.drawPetal(c, petal.type, petal.rarity, 0);
      c.restore();
      if (r.w >= 52)
        this.text(
          c,
          PETALS[petal.type]?.zh || petal.type,
          r.x + r.w / 2,
          r.y + r.h - (options.count !== undefined ? 24 : 10),
          r.w >= 78 ? 12 : 10,
          "#203c30",
          700,
          "center",
          r.w - 7,
        );
      if (options.count !== undefined && r.w >= 62)
        this.text(
          c,
          `${options.count} / ${options.total}`,
          r.x + r.w / 2,
          r.y + r.h - 10,
          10,
          INK,
          600,
          "center",
        );
    } else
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
    const s = this.getState();
    if (!s.joined) return;
    this.width = width;
    this.height = height;
    this.hitRegions = [];
    this.panels = {};
    this.scrollAreas = {};
    if ((!s.connected || s.dead || s.craftMode) && this.drag) this.cancel();
    this.mobile = width < 700;
    this.short = height < 560;
    c.save();
    c.globalAlpha = 1;
    this.drawHud(c, s, width, height);
    this.drawEquipment(c, s, width, height);
    this.drawRails(c, s);
    this.drawQuestDrops(c, s, width);
    this.drawChat(c, s, width);
    if (s.coarse) this.drawTouch(c, s, width);
    if (shown("helpPanel")) this.drawHelp(c, width);
    if (shown("inventoryPanel")) this.drawInventory(c, s, width, height);
    if (shown("settingsModal")) this.drawSettings(c, s, width, height);
    if (s.dead) this.drawDeath(c, width, height);
    if (shown("connection")) this.drawConnection(c, width, height);
    this.drawToasts(c, width, height);
    this.drawFloatingCards(c, now);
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
      (b) => p && p.x >= b.x && p.x < b.x + b.w,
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
    c.arc(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, 0, Math.PI * 2);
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
    c.beginPath();
    c.arc(
      ox + world.spawn.x * scale,
      oy + world.spawn.y * scale,
      world.safeRadius * scale,
      0,
      Math.PI * 2,
    );
    c.fillStyle = "#fff8d466";
    c.fill();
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
      gap = this.mobile ? 5 : 7,
      size = Math.min(
        this.mobile ? 55 : this.short ? 43 : 58,
        (w - 34 - (n - 1) * gap) / n,
      ),
      total = n * size + (n - 1) * gap,
      desiredChatWidth = this.mobile ? Math.min(218, w - 24) : 282,
      minimumChatWidth = this.mobile ? 180 : 218,
      open = shown("chatForm"),
      chatHeight = open ? 36 : 29,
      logHeight = $("chatLog").children.length
        ? this.short
          ? 44
          : this.mobile
            ? 78
            : 115
        : 0;
    let x = (w - total) / 2;
    // Keep the two banks at the bottom when a separate left chat column fits.
    if (x - 24 < minimumChatWidth && w - total - 36 >= minimumChatWidth)
      x = w - total - 12;
    const stacked = x - 24 < minimumChatWidth,
      chatWidth = stacked
        ? desiredChatWidth
        : Math.min(desiredChatWidth, x - 24),
      chatY = h - 12 - chatHeight,
      logY = chatY - (logHeight ? logHeight + 8 : 0),
      equipmentBottom = stacked ? logY - 12 : h - 14,
      equipmentY = equipmentBottom - size * 2 - 20;
    return {
      equipment: { n, gap, size, total, x, y: equipmentY },
      chat: {
        x: 12,
        y: chatY,
        w: chatWidth,
        h: chatHeight,
        logH: logHeight,
        logY,
      },
      stacked,
    };
  }
  drawEquipment(c, s, w, h) {
    this.bottom = this.bottomLayout(s, w, h);
    const { n, gap, size, total, x, y } = this.bottom.equipment;
    this.equipmentTop = y - 24;
    this.panels.equipment = { x, y, w: total, h: size * 2 + 24 };
    this.text(
      c,
      `${$("stanceLabel").textContent}  ·  数字 1–9 / 0 交换主副`,
      x + total / 2,
      y - 19,
      this.mobile ? 9 : 11,
      "#365a3b",
      650,
      "center",
      w - 24,
    );
    for (const [row, bank, label] of [
      [0, "main", "主"],
      [1, "reserve", "副"],
    ]) {
      const sy = y + row * (size + 20);
      this.text(
        c,
        label,
        Math.max(8, x - 12),
        sy + size / 2,
        10,
        "#375d3d",
        700,
        "center",
      );
      for (let i = 0; i < n; i++) {
        const petal =
            (bank === "main" ? s.profile?.loadout : s.profile?.reserve)?.[i] ||
            null,
          r = { x: x + i * (size + gap), y: sy, w: size, h: size };
        this.card(c, petal, r, {
          index: i === 9 ? 0 : i + 1,
          faded:
            this.drag?.active &&
            this.drag.from.bank === bank &&
            this.drag.from.slot === i,
        });
        if (this.drag?.target?.bank === bank && this.drag.target.slot === i) {
          c.strokeStyle = "#fffbe6";
          c.lineWidth = 3;
          c.beginPath();
          c.roundRect(r.x - 3, r.y - 3, size + 6, size + 6, 12);
          c.stroke();
        }
        this.region(bank === "main" ? `slot-${i}` : `reserve-slot-${i}`, r, {
          kind: "slot",
          bank,
          slot: i,
          from: { bank, slot: i },
          petal,
          disabled: s.dead || !s.connected || s.craftMode,
        });
      }
    }
  }
  drawRails(c, s) {
    const y = this.mobile ? 100 : 116,
      bw = this.mobile ? 104 : 164,
      bh = this.mobile ? 30 : 36;
    for (const [i, id, label] of [
      [0, "inventoryBtn", this.mobile ? "▦ 背包  B" : "▦  花瓣背包       B"],
      [1, "helpBtn", this.mobile ? "? 指南  H" : "?  冒险指南       H"],
      [
        2,
        "mouseBtn",
        this.mobile
          ? `⌖ 跟随 ${s.prefs.mouse ? "开" : "关"}`
          : `⌖  鼠标跟随 · ${s.prefs.mouse ? "开" : "关"}    M`,
      ],
    ])
      this.button(
        c,
        id,
        label,
        { x: 12, y: y + i * (bh + 6), w: bw, h: bh },
        { size: this.mobile ? 10 : 12 },
      );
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
  drawInventory(c, s, w, h) {
    const pw = Math.min(440, w - 24),
      x = this.mobile ? (w - pw) / 2 : Math.min(194, (w - pw) / 2),
      y = this.short
        ? 12
        : this.mobile
          ? Math.min(170, Math.max(100, h * 0.17))
          : 114,
      ph = Math.max(
        170,
        Math.min(this.short ? h - 145 : 590, this.equipmentTop - 9 - y),
      );
    this.panel(c, "inventory", { x, y, w: pw, h: ph });
    this.text(c, "花瓣收藏", x + 16, y + 24, 19, INK, 750);
    this.button(
      c,
      "closeInventory",
      "×",
      { x: x + pw - 43, y: y + 10, w: 29, h: 29 },
      { size: 20 },
    );
    this.button(
      c,
      "bagTab",
      "装备背包",
      { x: x + 14, y: y + 49, w: (pw - 35) / 2, h: 30 },
      { primary: !s.craftMode },
    );
    this.button(
      c,
      "craftTab",
      "合成工坊",
      { x: x + 21 + (pw - 35) / 2, y: y + 49, w: (pw - 35) / 2, h: 30 },
      { primary: s.craftMode },
    );
    this.text(
      c,
      s.craftMode
        ? "选择花瓣合成 · 合成模式禁止拖拽"
        : s.coarse
          ? "竖滑滚动 · 长按或横拖装备 · 远放回包"
          : "拖到主 / 副槽装备，远离槽位松开可收回",
      x + 15,
      y + 95,
      this.mobile ? 10 : 11,
      MUTED,
      500,
      "left",
      pw - 28,
    );
    const footerH = s.craftMode
        ? this.short
          ? 100
          : 136
        : s.selected
          ? 48
          : 18,
      area = {
        x: x + 14,
        y: y + 108,
        w: pw - 28,
        h: Math.max(26, ph - 108 - footerH),
      };
    const entries = Object.entries(s.profile?.inventory || {})
      .filter(([key, count]) => {
        const [type, rarity] = key.split(":");
        return count > 0 && PETALS[type] && RARITIES[Number(rarity)];
      })
      .sort(
        (a, b) =>
          Number(b[0].split(":")[1]) - Number(a[0].split(":")[1]) ||
          a[0].localeCompare(b[0]),
      );
    const cols = 4,
      gap = 8,
      size = (area.w - 12 - (cols - 1) * gap) / cols,
      contentHeight = Math.ceil(entries.length / cols) * (size + gap);
    this.scrollArea(c, "inventory", area, contentHeight, (scroll) => {
      for (let i = 0; i < entries.length; i++) {
        const [key, total] = entries[i],
          [type, str] = key.split(":"),
          rarity = Number(str),
          petal = { type, rarity },
          free = this.actions.freeCount(type, rarity),
          cr = {
            x: area.x + (i % cols) * (size + gap),
            y: area.y + Math.floor(i / cols) * (size + gap) - scroll,
            w: size,
            h: size,
          };
        if (cr.y + size < area.y || cr.y > area.y + area.h) continue;
        this.card(c, petal, cr, {
          count: free,
          total,
          selected: s.selected?.type === type && s.selected?.rarity === rarity,
          faded:
            this.drag?.active &&
            this.drag.from.bank === "inventory" &&
            this.drag.petal.type === type &&
            this.drag.petal.rarity === rarity,
        });
        this.region(`petal-${type}-${rarity}`, cr, {
          kind: "petal",
          petal,
          from: { bank: "inventory", petal: type, rarity },
          clip: area,
          disabled: false,
          freeCount: free,
          total,
        });
      }
      if (!entries.length)
        this.text(
          c,
          "花园里的第一枚惊喜正在等你。",
          area.x + 5,
          area.y + 24,
          12,
          MUTED,
        );
    });
    const fy = area.y + area.h + 9;
    if (s.craftMode) {
      c.strokeStyle = LINE;
      c.beginPath();
      c.moveTo(x + 14, fy);
      c.lineTo(x + pw - 14, fy);
      c.stroke();
      const selection = s.selected,
        count = selection
          ? this.actions.freeCount(selection.type, selection.rarity)
          : 0,
        chance = selection ? CRAFT_CHANCE[selection.rarity] : undefined;
      this.text(
        c,
        selection
          ? `${RARITIES[selection.rarity].zh} · ${PETALS[selection.type].zh} × ${count}`
          : "选择一种花瓣，开始合成",
        x + 16,
        fy + 16,
        11,
        INK,
        650,
      );
      this.text(
        c,
        selection && chance === undefined
          ? "已达到最高品质"
          : `5 合 1 · 成功率 ${Math.round((chance || 0) * 100)}% · 失败消耗 2 枚 · Shift 全部`,
        x + 16,
        fy + 36,
        10,
        MUTED,
        500,
        "left",
        pw - 32,
      );
      const btnY = this.short ? fy + 49 : fy + 58;
      this.button(
        c,
        "craftBtn",
        $("craftBtn").textContent.trim(),
        { x: x + 14, y: btnY, w: pw - 28, h: this.short ? 30 : 35 },
        {
          primary: true,
          disabled: $("craftBtn").disabled || s.dead || !s.connected,
          size: 12,
        },
      );
      if (!this.short)
        this.text(
          c,
          $("craftResult").textContent,
          x + 16,
          btnY + 49,
          10,
          MUTED,
          500,
          "left",
          pw - 32,
        );
    } else if (s.selected) {
      const stats = petalStats(s.selected.type, s.selected.rarity);
      this.text(
        c,
        `${RARITIES[s.selected.rarity].zh} · ${PETALS[s.selected.type].zh}  伤害 ${Math.round(stats.damage)} · 耐久 ${Math.round(stats.hp)}`,
        x + 16,
        fy + 11,
        10,
        INK,
        650,
        "left",
        pw - 32,
      );
      this.text(
        c,
        PETALS[s.selected.type].description,
        x + 16,
        fy + 29,
        10,
        MUTED,
        500,
        "left",
        pw - 32,
      );
    }
  }
  drawHelp(c, w) {
    const pw = Math.min(420, w - 24),
      ph = Math.min(306, Math.max(180, this.equipmentTop - 110)),
      x = this.mobile ? 12 : 194,
      y = this.mobile ? 110 : Math.max(116, this.equipmentTop - ph - 18);
    this.panel(c, "help", { x, y, w: pw, h: ph });
    this.text(c, "你好，小小冒险家", x + 16, y + 25, 17, INK, 750);
    this.button(
      c,
      "closeHelp",
      "×",
      { x: x + pw - 42, y: y + 10, w: 28, h: 28 },
      { size: 20 },
    );
    const lines = [
        "WASD / 方向键移动 · M 鼠标跟随",
        "Space / 左键进攻 · Shift / 右键防御",
        "B 背包与合成 · Enter 聊天 · Esc 关闭",
        "数字 1–9 / 0：交换对应的主、副槽花瓣",
        "装备背包、主槽、副槽之间可任意拖拽",
        "靠近槽位会吸附；远离松开，花瓣回背包",
        "背包花瓣远放只取消，合成模式禁止拖拽",
        "靠近掉落即可拾取；安全圈内可以休息。",
      ],
      area = { x: x + 16, y: y + 51, w: pw - 32, h: ph - 64 };
    this.scrollArea(c, "help", area, lines.length * 26, (scroll) => {
      for (let i = 0; i < lines.length; i++)
        this.text(
          c,
          lines[i],
          area.x,
          area.y + 12 + i * 26 - scroll,
          this.mobile ? 10 : 12,
          i > 3 ? MUTED : INK,
          500,
          "left",
          area.w - 12,
        );
    });
  }
  drawSettings(c, s, w, h) {
    this.region("settings-backdrop", { x: 0, y: 0, w, h }, { kind: "panel" });
    c.fillStyle = "#213e3538";
    c.fillRect(0, 0, w, h);
    const pw = Math.min(360, w - 32),
      ph = Math.min(328, h - 24),
      x = (w - pw) / 2,
      y = (h - ph) / 2;
    this.panel(c, "settings", { x, y, w: pw, h: ph });
    this.text(c, "花园设置", x + 20, y + 28, 21, INK, 750);
    this.button(
      c,
      "closeSettings",
      "×",
      { x: x + pw - 46, y: y + 14, w: 30, h: 30 },
      { size: 20 },
    );
    const rows = [
        ["sound", "soundSetting", "音效"],
        ["mouse", "mouseSetting", "鼠标跟随移动"],
        ["damage", "damageSetting", "显示伤害数字"],
        ["motion", "motionSetting", "减少动态效果"],
      ],
      step = Math.min(48, (ph - 106) / 4);
    rows.forEach(([key, id, label], i) => {
      const ry = y + 65 + i * step;
      this.text(c, label, x + 20, ry + 14, 13);
      this.box(
        c,
        { x: x + pw - 68, y: ry + 2, w: 44, h: 24 },
        s.prefs[key] ? "#7fa16b" : "#d7dfca",
        null,
        12,
      );
      this.box(
        c,
        { x: x + pw - 65 + (s.prefs[key] ? 20 : 0), y: ry + 5, w: 18, h: 18 },
        CREAM,
        null,
        9,
      );
      this.region(
        id,
        { x: x + 14, y: ry - 2, w: pw - 28, h: step - 4 },
        { kind: "setting", key },
      );
    });
    this.text(
      c,
      "设置会自动保存在当前浏览器。",
      x + 20,
      y + ph - 24,
      11,
      MUTED,
    );
  }
  drawDeath(c, w, h) {
    c.fillStyle = "#213e3566";
    c.fillRect(0, 0, w, h);
    this.region("death-backdrop", { x: 0, y: 0, w, h }, { kind: "panel" });
    const pw = Math.min(380, w - 32),
      ph = Math.min(300, h - 30),
      x = (w - pw) / 2,
      y = (h - ph) / 2;
    this.panel(c, "death", { x, y, w: pw, h: ph });
    this.text(c, "❀", w / 2, y + ph * 0.2, 48, "#91a578", 500, "center");
    this.text(
      c,
      "花朵需要片刻休息",
      w / 2,
      y + ph * 0.43,
      21,
      INK,
      750,
      "center",
    );
    this.text(
      c,
      "每次重新盛开，都是新的冒险。",
      w / 2,
      y + ph * 0.58,
      12,
      MUTED,
      500,
      "center",
    );
    this.button(
      c,
      "respawnBtn",
      "再次盛开 ↗",
      { x: x + 24, y: y + ph - 67, w: pw - 48, h: 42 },
      { primary: true, disabled: $("respawnBtn").disabled },
    );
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
        this.scroll.chat = Math.max(0, total - logH);
      }
      this.box(c, area, "#fffdf2a8", null, 10);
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
        { size: 11 },
      );
    else {
      const r = { x, y, w: pw, h: 36 };
      this.box(c, r, CREAM, "#7e9d6b", 10);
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
      r = { x: 14, y, w: size, h: size };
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
      this.box(c, r, "#fffdf2ed", "#ffffffa0", 12, true);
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
    const bag = this.hitRegions.find((r) => r.id === "inventoryBtn");
    this.returnAnimations = this.returnAnimations.filter(
      (a) => now - a.start < a.duration,
    );
    for (const a of this.returnAnimations) {
      const t = clamp((now - a.start) / a.duration, 0, 1),
        ease = 1 - (1 - t) ** 3,
        tx = bag ? bag.x + bag.w / 2 : 36,
        ty = bag ? bag.y + bag.h / 2 : 120,
        x = a.x + (tx - a.x) * ease,
        y = a.y + (ty - a.y) * ease - Math.sin(t * Math.PI) * 24,
        size = 44 * (1 - ease * 0.85);
      c.save();
      c.translate(x, y);
      c.rotate(this.getState().prefs.motion ? 0 : t * Math.PI * 2.3);
      c.globalAlpha = 1 - t * 0.65;
      this.card(c, a.petal, { x: -size / 2, y: -size / 2, w: size, h: size });
      c.restore();
    }
    if (this.drag?.active) {
      const d = this.drag,
        size = Math.min(70, Math.max(40, d.size)),
        target = d.target,
        x = target ? target.x + target.w / 2 : d.x,
        y = target ? target.y + target.h / 2 : d.y;
      c.save();
      c.globalAlpha = 0.94;
      this.card(c, d.petal, {
        x: x - size / 2,
        y: y - size / 2,
        w: size,
        h: size,
      });
      c.restore();
    }
  }
}
