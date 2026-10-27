// Experience curve. base is the 0→1 cost; every next threshold is the previous
// threshold multiplied by ratio and rounded. profile.xp stores current-level XP.
export const XP_CURVE = Object.freeze({ base: 60, ratio: 1.1 });

const levelCosts = [XP_CURVE.base];
export function xpForLevel(level) {
  const index = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
  while (levelCosts.length <= index) {
    levelCosts.push(
      Math.round(levelCosts[levelCosts.length - 1] * XP_CURVE.ratio),
    );
  }
  return levelCosts[index];
}
