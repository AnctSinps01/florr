import { oval } from "../drawing.js";
import { simpleAntennae, walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#96634d",
  headColor: "#6b4232",
  rearX: 15,
  rearRadius: 11,
  thoraxRadius: 7,
  headX: -18,
  headRadius: 12,
  legRoots: Object.freeze([-6, 4, 14]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 7,
    kneeY: 17,
    footY: 25,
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
  antennaX: -25,
  antennaSpread: 5,
  antennaLength: 11,
  swayAmp: 1.5,
  swaySpeed: 8,
  antennaSwayScale: 0.25,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 16;
export const definition = {
  name: "Soldier Ant",
  zh: "兵蚁",
  color: "#96634d",
  hp: 145,
  damage: 23,
  radius: 28,
  speed: 61,
  aggro: 260,
  xp: 30,
  drops: ["egg", "heavy", "fang"],
};
export const spawns = { antHell: 4 };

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

    oval(c, ART.rearX, 0, ART.rearRadius, ART.rearRadius, col, ART.ink, ART.edge);
    oval(c, 0, 0, ART.thoraxRadius, ART.thoraxRadius, col, ART.ink, ART.edge);
    oval(c, ART.headX, 0, ART.headRadius, ART.headRadius, ART.headColor, ART.ink, ART.edge);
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
