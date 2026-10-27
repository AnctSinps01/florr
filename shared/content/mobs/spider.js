import { oval } from "../drawing.js";
import { walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#5d526a",
  bodyRadius: 21,
  legRoots: Object.freeze([-12, -4, 4, 12]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 7,
    kneeY: 19,
    footY: 32,
    stride: 3,
    kneeOffset: -4,
    footOffset: 2,
    kneeWave: 0.3,
    wave: 1.9,
    speed: 9,
  }),
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 5;
export const definition = {
  name: "Spider",
  zh: "蜘蛛",
  color: "#5d526a",
  hp: 90,
  damage: 19,
  radius: 25,
  speed: 85,
  aggro: 270,
  xp: 27,
  drops: ["iris", "stinger", "web"],
};
export const spawns = { forest: 3, jungle: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      col = def?.color || ART.fallback;

    walkingLegs(c, t, phase, ART.legRoots, ART.legs);
    oval(
      c,
      0,
      0,
      ART.bodyRadius,
      ART.bodyRadius,
      col,
      ART.ink,
      ART.edge,
    );
  } finally {
    ctx.restore();
  }
}
