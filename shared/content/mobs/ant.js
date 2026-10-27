import { oval } from "../drawing.js";
import { simpleAntennae, walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#9c6b4b",
  rearX: 13,
  rearRadius: 11,
  thoraxX: -1,
  thoraxRadius: 7,
  headX: -15,
  headRadius: 8,
  legRoots: Object.freeze([-6, 2, 10]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 6,
    kneeY: 14,
    footY: 21,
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
  antennaX: -20,
  antennaSpread: 4,
  antennaLength: 9,
  antennaSwayScale: 0.25,
  swayAmp: 1.5,
  swaySpeed: 8,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 3;
export const definition = {
  name: "Ant",
  zh: "蚂蚁",
  color: "#9c6b4b",
  hp: 85,
  damage: 14,
  radius: 23,
  speed: 60,
  aggro: 210,
  xp: 18,
  drops: ["egg", "leaf"],
};
export const spawns = { garden: 2, desert: 2, forest: 1, antHell: 2 };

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
      ART.rearX,
      0,
      ART.rearRadius,
      ART.rearRadius,
      col,
      ART.ink,
      ART.edge,
    );
    oval(
      c,
      ART.thoraxX,
      0,
      ART.thoraxRadius,
      ART.thoraxRadius,
      col,
      ART.ink,
      ART.edge,
    );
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
