import { HEALTH_TRAIL, STATUS_BAR_STYLE } from "/ui-config.js";

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);

const nowValue = (nowMs) => {
  if (Number.isFinite(nowMs)) return nowMs;
  if (typeof performance !== "undefined" && Number.isFinite(performance.now?.())) {
    return performance.now();
  }
  return Date.now();
};

const visualRatio = (hp, maxHp) => {
  if (!(maxHp > 0)) return 0;
  return clamp01(hp / maxHp);
};

const trailStore = new Map();
const damageNotes = new Map();
let lastPruneAt = -Infinity;

const prune = (now) => {
  const interval = Math.max(0, HEALTH_TRAIL.pruneIntervalMs);
  if (now - lastPruneAt < interval) return;
  lastPruneAt = now;

  const ttl = Math.max(0, HEALTH_TRAIL.stateTtlMs);
  for (const [key, state] of trailStore) {
    if (now - state.lastSeen > ttl) trailStore.delete(key);
  }
  for (const [key, note] of damageNotes) {
    if (now - note.at > 1000) damageNotes.delete(key);
  }
};

const noteDamage = (key, cause, nowMs) => {
  if (!key) return;
  const now = nowValue(nowMs),
    note = damageNotes.get(key) || { physical: false, poison: false, at: now };
  if (cause === "poison") note.poison = true;
  else note.physical = true;
  note.at = now;
  damageNotes.set(key, note);
};

const chase = (state, now, chaseMs, target = state.current) => {
  if (now < state.holdUntil) return;
  const elapsed = Math.max(0, now - Math.max(state.lastTime, state.holdUntil));
  if (!(elapsed > 0)) return;

  if (!(chaseMs > 0)) {
    state.trail = target;
    return;
  }

  state.trail = target + (state.trail - target) * Math.exp(-elapsed / chaseMs);
  const snapThreshold = Math.max(0, HEALTH_TRAIL.snapThreshold);
  if (Math.abs(state.trail - target) <= snapThreshold) state.trail = target;
};

const sample = (key, hp, maxHp, nowMs, reducedMotion = false) => {
  const now = nowValue(nowMs);
  prune(now);

  const rawHp = finiteOr(hp, 0);
  const rawMaxHp = finiteOr(maxHp, 0);
  let state = trailStore.get(key);
  if (!state) {
    const current = visualRatio(rawHp, rawMaxHp);
    state = {
      hp: rawHp,
      maxHp: rawMaxHp,
      current,
      display: current,
      trail: current,
      holdUntil: now,
      lastTime: now,
      lastSeen: now,
    };
    trailStore.set(key, state);
    return { current: state.display, trail: state.trail };
  }

  // A clock moving backwards must not make the visual trail run in reverse.
  const time = Math.max(now, state.lastTime);
  const sameTime = time === state.lastTime;
  const maxChanged = rawMaxHp !== state.maxHp;
  const hpChanged = rawHp !== state.hp;
  const hpDropped = rawHp < state.hp;
  const current = visualRatio(rawHp, rawMaxHp);
  const holdMs = Math.max(
    0,
    reducedMotion ? HEALTH_TRAIL.reducedHoldMs : HEALTH_TRAIL.holdMs,
  );
  const chaseMs = Math.max(
    0,
    reducedMotion ? HEALTH_TRAIL.reducedChaseMs : HEALTH_TRAIL.chaseMs,
  );
  const greenChaseMs = Math.max(
    0,
    reducedMotion ? HEALTH_TRAIL.reducedGreenChaseMs : HEALTH_TRAIL.greenChaseMs,
  );

  if (maxChanged) {
    // A max-health change is a new baseline, so a talent or stat change cannot look like damage.
    state.current = current;
    state.display = current;
    state.trail = current;
    state.holdUntil = time;
    damageNotes.delete(key);
  } else if (hpChanged) {
    const previousDisplay = state.display,
      rawNote = damageNotes.get(key),
      note = rawNote && now - rawNote.at <= 1000 ? rawNote : null,
      poisonOnly = !!(note && note.poison && !note.physical);
    state.current = current;
    damageNotes.delete(key);
    if (hpDropped) {
      if (poisonOnly) {
        // Tiny poison ticks must not create or extend the red damage trail.
        if (state.trail <= previousDisplay + HEALTH_TRAIL.snapThreshold) state.trail = state.current;
      } else {
        state.trail = Math.max(state.trail, previousDisplay, state.current);
        state.holdUntil = time + holdMs;
      }
    } else {
      // Healing must not leave the red damage layer above the rising green bar.
      state.trail = state.display;
    }
  }
  // Regen changes HP too; it must not prevent an earlier damage trail from catching up.
  if (!maxChanged && !sameTime) {
    const elapsed = time - state.lastTime;
    if (greenChaseMs > 0) {
      state.display += (state.current - state.display) * (1 - Math.exp(-elapsed / greenChaseMs));
      const snapThreshold = Math.max(0, HEALTH_TRAIL.snapThreshold);
      if (Math.abs(state.display - state.current) <= snapThreshold) state.display = state.current;
    } else state.display = state.current;
    chase(state, time, chaseMs, state.display);
  }

  if (state.display < state.current) state.trail = state.display;
  else state.trail = Math.max(state.trail, state.display);
  state.hp = rawHp;
  state.maxHp = rawMaxHp;
  state.lastTime = time;
  state.lastSeen = now;
  return { current: state.display, trail: state.trail };
};

export const healthTrails = Object.freeze({
  sample,
  noteDamage,
  clear() {
    trailStore.clear();
    damageNotes.clear();
    lastPruneAt = -Infinity;
  },
});

const drawRoundRect = (c, x, y, width, height, radius) => {
  c.beginPath();
  c.roundRect(x, y, width, height, radius);
  c.fill();
};

const drawBarFill = (c, x, y, width, height, ratio, color, lowFillOpacityPower) => {
  const barWidth = width * clamp01(finiteOr(ratio, 0));
  if (!(barWidth > 0) || !(height > 0)) return;

  const barHeight = Math.min(height, barWidth);
  const barY = y + (height - barHeight) / 2;
  const radius = barHeight / 2;
  const alphaRatio = barWidth < height ? barWidth / height : 1;
  const alpha = Math.pow(alphaRatio, lowFillOpacityPower);

  c.save();
  try {
    c.globalAlpha *= Number.isFinite(alpha) ? alpha : 1;
    c.fillStyle = color;
    drawRoundRect(c, x, barY, barWidth, barHeight, radius);
  } finally {
    c.restore();
  }
};

export const drawStatusBar = (
  c,
  rect,
  {
    current,
    trail = current,
    color = STATUS_BAR_STYLE.healthColor,
    borderWidth = STATUS_BAR_STYLE.defaultBorderWidth,
    borderColor = STATUS_BAR_STYLE.borderColor,
  } = {},
) => {
  if (!c || !rect) return;

  const x = finiteOr(rect.x, 0);
  const y = finiteOr(rect.y, 0);
  const width = finiteOr(rect.w, finiteOr(rect.width, 0));
  const height = finiteOr(rect.h, finiteOr(rect.height, 0));
  if (!(width > 0) || !(height > 0)) return;

  const safeCurrent = clamp01(finiteOr(current, 0));
  const safeTrail = Math.max(safeCurrent, clamp01(finiteOr(trail, safeCurrent)));
  const inset = Math.max(0, borderWidth);
  const innerX = x + inset;
  const innerY = y + inset;
  const innerWidth = Math.max(0, width - inset * 2);
  const innerHeight = Math.max(0, height - inset * 2);

  c.save();
  try {
    c.shadowColor = "transparent";
    c.shadowBlur = 0;
    c.shadowOffsetX = 0;
    c.shadowOffsetY = 0;

    c.fillStyle = borderColor;
    drawRoundRect(c, x, y, width, height, Math.min(width, height) / 2);
    if (!(innerWidth > 0) || !(innerHeight > 0)) return;

    c.fillStyle = STATUS_BAR_STYLE.emptyColor;
    drawRoundRect(c, innerX, innerY, innerWidth, innerHeight, innerHeight / 2);

    c.save();
    try {
      c.beginPath();
      c.roundRect(innerX, innerY, innerWidth, innerHeight, innerHeight / 2);
      c.clip();

      const lowFillOpacityPower = Math.max(0, STATUS_BAR_STYLE.lowFillOpacityPower);
      if (safeTrail > safeCurrent) {
        const damageHeight = innerHeight * clamp01(STATUS_BAR_STYLE.damageHeightRatio);
        drawBarFill(
          c,
          innerX,
          innerY + (innerHeight - damageHeight) / 2,
          innerWidth,
          damageHeight,
          safeTrail,
          STATUS_BAR_STYLE.damageColor,
          lowFillOpacityPower,
        );
      }
      drawBarFill(
        c,
        innerX,
        innerY,
        innerWidth,
        innerHeight,
        safeCurrent,
        color,
        lowFillOpacityPower,
      );
    } finally {
      c.restore();
    }
  } finally {
    c.restore();
  }
};
