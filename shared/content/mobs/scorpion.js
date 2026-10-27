import { oval, polygon } from "../drawing.js";
import { limb, walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#cf9a54",
  bodyX: 0,
  bodyRx: 17,
  bodyRy: 11,
  headX: -13,
  headRadius: 8,
  tail: Object.freeze([
    Object.freeze([17, -3, 5]),
    Object.freeze([22, -10, 4.5]),
    Object.freeze([23, -18, 4]),
    Object.freeze([20, -25, 3.5]),
  ]),
  tailWidth: 1.8,
  tipFill: "#7b4f2d",
  tipWidth: 1.2,
  clawX: -24,
  clawY: 13,
  clawRx: 5,
  clawRy: 4.5,
  clawEdge: 1.8,
  clawArmWidth: 3.5,
  clawFingerWidth: 2.6,
  legRoots: Object.freeze([-8, 0, 8, 16]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 7,
    kneeY: 15,
    footY: 23,
    stride: 2.8,
    kneeOffset: -4,
    footOffset: 2,
    kneeWave: 0.3,
    wave: 1.9,
    speed: 9,
  }),
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 7;
export const definition = {
  name: "Scorpion",
  zh: "蝎子",
  color: "#cf9a54",
  hp: 170,
  damage: 27,
  radius: 29,
  speed: 65,
  aggro: 270,
  xp: 35,
  drops: ["stinger", "iris"],
};
export const spawns = { desert: 2, antHell: 1 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      col = def?.color || ART.fallback;

    walkingLegs(c, t, phase, ART.legRoots, ART.legs);

    for (const [x, y, r] of ART.tail)
      oval(c, x, y, r, r, col, ART.ink, ART.tailWidth);
    polygon(
      c,
      [
        [20, -24],
        [14, -28],
        [21, -30],
      ],
      ART.tipFill,
      ART.ink,
      ART.tipWidth,
    );

    oval(c, ART.bodyX, 0, ART.bodyRx, ART.bodyRy, col, ART.ink, ART.edge);
    oval(
      c,
      ART.headX,
      0,
      ART.headRadius,
      ART.headRadius,
      col,
      ART.ink,
      ART.edge,
    );

    for (const side of [-1, 1]) {
      limb(
        c,
        [
          [-15, side * 7],
          [-23, side * 12],
        ],
        ART.ink,
        ART.clawArmWidth,
      );
      oval(
        c,
        ART.clawX,
        side * ART.clawY,
        ART.clawRx,
        ART.clawRy,
        col,
        ART.ink,
        ART.clawEdge,
      );
      limb(
        c,
        [
          [-27, side * 11],
          [-33, side * 9],
        ],
        ART.ink,
        ART.clawFingerWidth,
      );
      limb(
        c,
        [
          [-27, side * 15],
          [-33, side * 17],
        ],
        ART.ink,
        ART.clawFingerWidth,
      );
    }
  } finally {
    ctx.restore();
  }
}
