import { TAU, oval, polygon } from "../drawing.js";
import { simpleAntennae } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#e9b84f",
  dark: "#4d4430",
  bodyX: 2,
  bodyRx: 22,
  bodyRy: 10,
  clipRx: 21,
  clipRy: 9,
  wingFill: "#f4f1d9b8",
  wingEdge: "#a7a884",
  wingWidth: 1.2,
  wingX: 2,
  wingY: 12,
  wingRx: 14,
  wingRy: 6,
  wingAngle: 0.45,
  wingFlapSpeed: 26,
  wingFlapAmp: 0.09,
  stripeXs: Object.freeze([1, 10, 19]),
  stripeWidth: 5,
  stripeTop: -11,
  stripeHeight: 22,
  headX: -18,
  headRadius: 9,
  stingerWidth: 1.2,
  antenna: Object.freeze({
    color: "#55604a",
    width: 1.6,
    bend: 0.55,
    rise1: 4,
    rise2: 7,
  }),
  antennaX: -22,
  antennaSpread: 4,
  antennaLength: 10,
  antennaSwayScale: 0.25,
  swayAmp: 1.5,
  swaySpeed: 8,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 9;
export const definition = {
  name: "Hornet",
  zh: "黄蜂",
  color: "#e9b84f",
  hp: 62,
  damage: 20,
  radius: 21,
  speed: 105,
  aggro: 260,
  xp: 23,
  drops: ["stinger", "wing", "dahlia"],
};
export const spawns = { garden: 1, forest: 1, jungle: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      sway = Math.sin(t * ART.swaySpeed + phase) * ART.swayAmp,
      col = def?.color || ART.fallback;

    for (const side of [-1, 1]) {
      const flap = Math.sin(t * ART.wingFlapSpeed + phase) * ART.wingFlapAmp;
      oval(
        c,
        ART.wingX,
        side * ART.wingY,
        ART.wingRx,
        ART.wingRy,
        ART.wingFill,
        ART.wingEdge,
        ART.wingWidth,
        side * (ART.wingAngle + flap),
      );
    }

    oval(c, ART.bodyX, 0, ART.bodyRx, ART.bodyRy, col, ART.ink, ART.edge);
    c.save();
    try {
      c.beginPath();
      c.ellipse(ART.bodyX, 0, ART.clipRx, ART.clipRy, 0, 0, TAU);
      c.clip();
      c.fillStyle = ART.dark;
      for (const x of ART.stripeXs)
        c.fillRect(
          x - ART.stripeWidth / 2,
          ART.stripeTop,
          ART.stripeWidth,
          ART.stripeHeight,
        );
    } finally {
      c.restore();
    }

    oval(
      c,
      ART.headX,
      0,
      ART.headRadius,
      ART.headRadius,
      ART.dark,
      ART.ink,
      ART.edge,
    );
    simpleAntennae(
      c,
      ART.antennaX,
      ART.antennaSpread,
      ART.antennaLength,
      sway * ART.antennaSwayScale,
      ART.antenna,
    );
    polygon(
      c,
      [
        [23, -2],
        [33, 0],
        [23, 2],
      ],
      ART.dark,
      ART.ink,
      ART.stingerWidth,
    );
  } finally {
    ctx.restore();
  }
}
