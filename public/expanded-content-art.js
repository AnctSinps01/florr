// Legacy entry points remain available; type art lives with each content module.
import { PETAL_TYPES, MOB_TYPES } from "/shared/catalog.js";
import { TAU, INK, BORDER, shape, oval, line, polygon, eyes, antennae } from "/shared/content/drawing.js";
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
        }, null, i ? "#467e70" : "#6c9d7b", 2.3);
      } else if (variant === 1) {
        shape(c, p => {
          p.moveTo(-2, 7); p.bezierCurveTo(-15, -1, -8, -11, -2, -8); p.bezierCurveTo(7, -13, 14, -2, 2, 7); p.closePath();
        }, "#c9d6bd", "#638e80", 1);
        for (const dx of [-5, 0, 5]) line(c, [[0, 6], [dx, -6]], "#83a899", 0.8);
      } else for (const [bx, by, r] of [[-5, 4, 3], [3, -3, 4], [7, 7, 1.8], [-5, -8, 1.5]]) {
        oval(c, bx, by, r, r, "#cce5d322", "#bad8ca", 1);
        oval(c, bx - r * 0.3, by - r * 0.3, r * 0.22, r * 0.22, "#e1edd7", null);
      }
    } else if (type === "jungle") {
      if (variant === 0) {
        line(c, [[-7, 8], [-1, 0], [5, -9]], "#487449", 1.2);
        for (let i = 0; i < 5; i++) {
          const px = -5 + i * 2.2, py = 5 - i * 3;
          for (const side of [-1, 1]) shape(c, p => {
            p.moveTo(px, py); p.quadraticCurveTo(px + side * 5, py - 5, px + side * 6, py - 2);
            p.quadraticCurveTo(px + side * 3, py + 1, px, py); p.closePath();
          }, "#588553", null);
        }
      } else if (variant === 1) {
        shape(c, p => {
          p.moveTo(-7, 8); p.bezierCurveTo(-13, -6, -2, -12, 8, -7); p.bezierCurveTo(11, 2, 2, 10, -7, 8); p.closePath();
        }, "#53824e", "#466d43", 1);
        line(c, [[-7, 8], [4, -5]], "#89a86b", 1); line(c, [[-3, 3], [-6, -3]], "#76965b", 0.8); line(c, [[0, 0], [6, 1]], "#76965b", 0.8);
      } else {
        line(c, [[0, 10], [0, 0]], "#587d4b", 1.4); oval(c, 3, 6, 4, 1.7, "#6f9456", null, 1, -0.6);
        for (let i = 0; i < 5; i++) {
          const a = i * TAU / 5;
          oval(c, Math.cos(a) * 4, Math.sin(a) * 4 - 2, 3.6, 2.6, "#c79082", "#7f7954", 0.7, a);
        }
        oval(c, 0, -2, 2.3, 2.3, "#d8be75", null);
      }
    } else if (variant === 0) {
      for (const [px, py, r] of [[-7, 5, 2.2], [3, -6, 2.8], [8, 5, 1.7], [-6, -5, 1.2], [0, 2, 1]]) oval(c, px, py, r, r * 0.7, "#aa8856", "#866f48", 0.7);
    } else if (variant === 1) {
      line(c, [[-10, -5], [-4, -3], [-1, 2], [5, 3], [9, 8]], "#806847", 1);
      line(c, [[-1, 2], [-6, 7], [-5, 10]], "#806847", 0.8); line(c, [[5, 3], [7, -4], [10, -6]], "#806847", 0.8);
    } else {
      shape(c, p => { p.moveTo(-10, 5); p.bezierCurveTo(-5, 8, -3, -7, 10, -5); }, null, "#b19463", 4);
      shape(c, p => { p.moveTo(-10, 5); p.bezierCurveTo(-5, 8, -3, -7, 10, -5); }, null, "#806c48", 1.1);
      oval(c, -9, 5, 2.6, 1.8, "#665c3d", null); oval(c, 8, -5, 2, 1.4, "#665c3d", null);
    }
    return true;
  } finally { c.restore(); }
}
