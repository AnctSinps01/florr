import { TAU, oval, polygon } from "../drawing.js";
import { simpleAntennae } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#f6cd55",
  dark: "#5a5138",
  bodyX: 2,
  bodyRx: 21,
  bodyRy: 12,
  clipRx: 20,
  clipRy: 11,
  wingFill: "#f8f8e6cc",
  wingEdge: "#aeb792",
  wingWidth: 1.2,
  wingX: 0,
  wingY: 13,
  wingRx: 13,
  wingRy: 6.5,
  wingAngle: 0.5,
  wingFlapSpeed: 22,
  wingFlapAmp: 0.08,
  stripeXs: Object.freeze([1, 12]),
  stripeWidth: 5,
  stripeTop: -13,
  stripeHeight: 26,
  headX: -18,
  headRx: 8.5,
  headRy: 9,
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
  antennaLength: 8,
  antennaSwayScale: 0.25,
  swayAmp: 1.5,
  swaySpeed: 8,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 2;
export const definition = {
  name: "Bee",
  zh: "蜜蜂",
  color: "#f6cd55",
  hp: 50,
  damage: 17,
  radius: 19,
  speed: 95,
  aggro: 230,
  xp: 18,
  drops: ["stinger", "light"],
};
export const spawns = { garden: 2 };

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

    oval(c, ART.headX, 0, ART.headRx, ART.headRy, ART.dark, ART.ink, ART.edge);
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
        [22, -2.5],
        [31, 0],
        [22, 2.5],
      ],
      ART.dark,
      ART.ink,
      ART.stingerWidth,
    );
  } finally {
    ctx.restore();
  }
}
