// Legacy entry points remain available; type art lives with each content module.
import { PETAL_TYPES, MOB_TYPES } from "/shared/catalog.js";
import { TAU, INK, BORDER, shape, oval, line, polygon, eyes, antennae } from "/shared/content/drawing.js";
import { BIOME_DETAIL_ART } from "/ui-config.js";
export { drawSegment as drawCentipedeSegment } from "/shared/content/mobs/centipede.js";
export function drawExpandedPetal(ctx, type, def) {
  const module = PETAL_TYPES[type];
  if (!module) return false;
  module.draw(ctx, { type }, 0, def);
  return true;
}
export function drawExpandedMob(ctx, entity, time, def) {
  const module = MOB_TYPES[entity.type];
  if (!module) return false;
  module.draw(ctx, entity, time, def);
  return true;
}
export function drawExpandedBiomeDetail(ctx, biome, x, y, seed) {
  const type = typeof biome === "string" ? biome : biome?.id;
  if (type !== "ocean" && type !== "jungle" && type !== "antHell") return false;
  const s = Number.isFinite(seed) ? Math.min(1, Math.max(0, seed)) : 0;
  const variant = Math.min(2, Math.floor(s * 3)), c = ctx;
  c.save();
  try {
    c.translate(x, y); c.rotate((s - 0.5) * 1.1); c.globalAlpha *= 0.42;
    if (type === "ocean") {
      if (variant === 0) {
        for (let i = -1; i <= 1; i++) shape(c, p => {
          p.moveTo(i * 3, 10); p.bezierCurveTo(i * 6 - 7, 2, i * 5 + 7, -3, i * 4, -10 + Math.abs(i) * 3);
        }, null, i ? BIOME_DETAIL_ART.oceanGrassB : BIOME_DETAIL_ART.oceanGrassA, BIOME_DETAIL_ART.oceanGrassWidth);
      } else if (variant === 1) {
        shape(c, p => {
          p.moveTo(-2, 7); p.bezierCurveTo(-15, -1, -8, -11, -2, -8); p.bezierCurveTo(7, -13, 14, -2, 2, 7); p.closePath();
        }, BIOME_DETAIL_ART.oceanLeafFill, BIOME_DETAIL_ART.oceanLeafStroke, BIOME_DETAIL_ART.oceanLeafWidth);
        for (const dx of [-5, 0, 5]) line(c, [[0, 6], [dx, -6]], BIOME_DETAIL_ART.oceanVein, BIOME_DETAIL_ART.oceanVeinWidth);
      } else for (const [bx, by, r] of [[-5, 4, 3], [3, -3, 4], [7, 7, 1.8], [-5, -8, 1.5]]) {
        oval(c, bx, by, r, r, BIOME_DETAIL_ART.oceanBubbleFill, BIOME_DETAIL_ART.oceanBubbleStroke, BIOME_DETAIL_ART.oceanBubbleWidth);
        oval(c, bx - r * 0.3, by - r * 0.3, r * 0.22, r * 0.22, BIOME_DETAIL_ART.oceanGlint, null);
      }
    } else if (type === "jungle") {
      if (variant === 0) {
        line(c, [[-7, 8], [-1, 0], [5, -9]], BIOME_DETAIL_ART.jungleStem, BIOME_DETAIL_ART.jungleStemWidth);
        for (let i = 0; i < 5; i++) {
          const px = -5 + i * 2.2, py = 5 - i * 3;
          for (const side of [-1, 1]) shape(c, p => {
            p.moveTo(px, py); p.quadraticCurveTo(px + side * 5, py - 5, px + side * 6, py - 2);
            p.quadraticCurveTo(px + side * 3, py + 1, px, py); p.closePath();
          }, BIOME_DETAIL_ART.jungleLeaf, null);
        }
      } else if (variant === 1) {
        shape(c, p => {
          p.moveTo(-7, 8); p.bezierCurveTo(-13, -6, -2, -12, 8, -7); p.bezierCurveTo(11, 2, 2, 10, -7, 8); p.closePath();
        }, BIOME_DETAIL_ART.jungleFrondFill, BIOME_DETAIL_ART.jungleFrondStroke, BIOME_DETAIL_ART.jungleFrondWidth);
        line(c, [[-7, 8], [4, -5]], BIOME_DETAIL_ART.jungleVeinA, BIOME_DETAIL_ART.jungleVeinAWidth);
        line(c, [[-3, 3], [-6, -3]], BIOME_DETAIL_ART.jungleVeinB, BIOME_DETAIL_ART.jungleVeinBWidth);
        line(c, [[0, 0], [6, 1]], BIOME_DETAIL_ART.jungleVeinB, BIOME_DETAIL_ART.jungleVeinBWidth);
      } else {
        line(c, [[0, 10], [0, 0]], BIOME_DETAIL_ART.jungleFlowerStem, BIOME_DETAIL_ART.jungleFlowerStemWidth);
        oval(c, 3, 6, 4, 1.7, BIOME_DETAIL_ART.jungleFlowerLeaf, null, 1, -0.6);
        for (let i = 0; i < 5; i++) {
          const a = i * TAU / 5;
          oval(c, Math.cos(a) * 4, Math.sin(a) * 4 - 2, 3.6, 2.6, BIOME_DETAIL_ART.junglePetal, BIOME_DETAIL_ART.junglePetalStroke, BIOME_DETAIL_ART.junglePetalWidth, a);
        }
        oval(c, 0, -2, 2.3, 2.3, BIOME_DETAIL_ART.jungleFlowerCenter, null);
      }
    } else if (variant === 0) {
      for (const [px, py, r] of [[-7, 5, 2.2], [3, -6, 2.8], [8, 5, 1.7], [-6, -5, 1.2], [0, 2, 1]]) oval(c, px, py, r, r * 0.7, BIOME_DETAIL_ART.antPebble, BIOME_DETAIL_ART.antPebbleStroke, BIOME_DETAIL_ART.antPebbleWidth);
    } else if (variant === 1) {
      line(c, [[-10, -5], [-4, -3], [-1, 2], [5, 3], [9, 8]], BIOME_DETAIL_ART.antTrail, BIOME_DETAIL_ART.antTrailWidth);
      line(c, [[-1, 2], [-6, 7], [-5, 10]], BIOME_DETAIL_ART.antTrail, BIOME_DETAIL_ART.antTrailFineWidth);
      line(c, [[5, 3], [7, -4], [10, -6]], BIOME_DETAIL_ART.antTrail, BIOME_DETAIL_ART.antTrailFineWidth);
    } else {
      shape(c, p => { p.moveTo(-10, 5); p.bezierCurveTo(-5, 8, -3, -7, 10, -5); }, null, BIOME_DETAIL_ART.antMoundOuter, BIOME_DETAIL_ART.antMoundOuterWidth);
      shape(c, p => { p.moveTo(-10, 5); p.bezierCurveTo(-5, 8, -3, -7, 10, -5); }, null, BIOME_DETAIL_ART.antMoundInner, BIOME_DETAIL_ART.antMoundInnerWidth);
      oval(c, -9, 5, 2.6, 1.8, BIOME_DETAIL_ART.antMoundDot, null);
      oval(c, 8, -5, 2, 1.4, BIOME_DETAIL_ART.antMoundDot, null);
    }
    return true;
  } finally { c.restore(); }
}
