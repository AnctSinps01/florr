// Experience curve. Early levels use 1.274 per level through level 30, then
// 1.1275 per level. Each threshold is rounded before the next multiplication.
export const XP_CURVE = Object.freeze({
  start: 15,
  earlyLevel: 30,
  earlyRatio: 1.274,
  lateRatio: 1.1275,
});

// Player base stats use one geometric curve from level 1 to the stat cap.
// The cap only freezes stats; character level itself has no upper bound.
export const PLAYER_STAT_CURVE = Object.freeze({
  level: 60,
  health: Object.freeze({ start: 216, end: 11634 }),
  bodyDamage: Object.freeze({ start: 27, end: 1454 }),
});

const curveValue = ({ start, end }, level) => {
  if (level <= 1) return start;
  if (level >= PLAYER_STAT_CURVE.level) return end;
  const t = (level - 1) / (PLAYER_STAT_CURVE.level - 1);
  return Math.round(start * (end / start) ** t);
};

export function playerStatsForLevel(level) {
  const l = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  return {
    health: curveValue(PLAYER_STAT_CURVE.health, l),
    bodyDamage: curveValue(PLAYER_STAT_CURVE.bodyDamage, l),
  };
}

const levelCosts = [XP_CURVE.start];
export function xpForLevel(level) {
  const l = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  while (levelCosts.length < l) {
    const index = levelCosts.length - 1,
      ratio = levelCosts.length < XP_CURVE.earlyLevel
        ? XP_CURVE.earlyRatio
        : XP_CURVE.lateRatio;
    levelCosts.push(Math.round(levelCosts[index] * ratio));
  }
  return levelCosts[l - 1];
}
