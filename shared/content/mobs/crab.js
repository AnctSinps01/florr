import { oval } from "../drawing.js";
import { limb } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#da8668",
  bodyRx: 15,
  bodyRy: 23,
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    count: 4,
    rootX: 3,
    rootSpacing: 3,
    rootY: 10,
    rootYSpacing: 3.5,
    kneeX: 8,
    kneeY: 18,
    kneeYSpacing: 2.5,
    footX: 17,
    footY: 27,
    footYSpacing: 2,
    stride: 4,
    kneeSwing: 0.5,
    wave: Math.PI,
    speed: 10,
  }),
  clawX: -21,
  clawY: 16,
  clawRx: 5.5,
  clawRy: 5,
  clawEdge: 1.8,
  clawArmWidth: 4,
  clawFingerWidth: 2.6,
  gaitBase: 0.2,
  gaitSpeed: 32,
  gaitSpan: 0.8,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 12;
export const definition = {
  name: "Crab",
  zh: "螃蟹",
  color: "#da8668",
  hp: 155,
  damage: 22,
  radius: 29,
  speed: 40,
  aggro: 190,
  xp: 28,
  drops: ["shell", "claw", "sand"],
};
export const spawns = { ocean: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      col = def?.color || ART.fallback,
      speed = Math.hypot(entity.vx || 0, entity.vy || 0),
      gait =
        t === 0
          ? 0
          : ART.gaitBase + Math.min(1, speed / ART.gaitSpeed) * ART.gaitSpan;

    // Four paired legs stay on the broad Y sides and sweep backward toward +X.
    for (const side of [-1, 1])
      for (let i = 0; i < ART.legs.count; i++) {
        const rootX = ART.legs.rootX - i * ART.legs.rootSpacing,
          rootY = side * (ART.legs.rootY + i * ART.legs.rootYSpacing),
          step =
            t * ART.legs.speed +
            phase +
            i * ART.legs.wave +
            (side < 0 ? Math.PI : 0),
          stride = Math.sin(step) * ART.legs.stride * gait;
        limb(
          c,
          [
            [rootX, rootY],
            [
              rootX + ART.legs.kneeX + stride * ART.legs.kneeSwing,
              side * (ART.legs.kneeY + i * ART.legs.kneeYSpacing),
            ],
            [
              rootX + ART.legs.footX + stride,
              side * (ART.legs.footY + i * ART.legs.footYSpacing),
            ],
          ],
          ART.legs.color,
          ART.legs.width,
        );
      }

    oval(c, 0, 0, ART.bodyRx, ART.bodyRy, col, ART.ink, ART.edge);

    for (const side of [-1, 1]) {
      limb(
        c,
        [
          [-8, side * 11],
          [-17, side * 15],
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
          [-25, side * 14],
          [-31, side * 12],
        ],
        ART.ink,
        ART.clawFingerWidth,
      );
      limb(
        c,
        [
          [-25, side * 18],
          [-31, side * 20],
        ],
        ART.ink,
        ART.clawFingerWidth,
      );
    }
  } finally {
    ctx.restore();
  }
}
