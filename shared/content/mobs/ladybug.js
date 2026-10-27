import { oval } from "../drawing.js";
import { simpleAntennae, walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#ed6262",
  dark: "#3f4739",
  bodyX: 2,
  bodyRadius: 21,
  headX: -17,
  headRadius: 9,
  spotRadius: 3.6,
  spots: Object.freeze([
    Object.freeze([-4, -8]),
    Object.freeze([12, -7]),
    Object.freeze([-4, 8]),
    Object.freeze([12, 7]),
  ]),
  legRoots: Object.freeze([-10, 0, 10]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 12,
    kneeY: 19,
    footY: 24,
    stride: 2.8,
    kneeOffset: -4,
    footOffset: 2,
    kneeWave: 0.3,
    wave: 1.9,
    speed: 9,
  }),
  antenna: Object.freeze({
    color: "#55604a",
    width: 1.6,
    bend: 0.55,
    rise1: 4,
    rise2: 7,
  }),
  antennaX: -22,
  antennaSpread: 4.5,
  antennaLength: 9,
  antennaSwayScale: 0.3,
  swayAmp: 1.5,
  swaySpeed: 8,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 1;
export const definition = {
  name: "Ladybug",
  zh: "瓢虫",
  color: "#ed6262",
  hp: 65,
  damage: 12,
  radius: 24,
  speed: 38,
  aggro: 170,
  xp: 14,
  drops: ["basic", "rose"],
};
export const spawns = { garden: 4 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      sway = Math.sin(t * ART.swaySpeed + phase) * ART.swayAmp,
      col = def?.color || ART.fallback;

    walkingLegs(c, t, phase, ART.legRoots, ART.legs);

    oval(
      c,
      ART.bodyX,
      0,
      ART.bodyRadius,
      ART.bodyRadius,
      col,
      ART.ink,
      ART.edge,
    );
    for (const [x, y] of ART.spots)
      oval(c, x, y, ART.spotRadius, ART.spotRadius, ART.dark, null);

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
  } finally {
    ctx.restore();
  }
}
