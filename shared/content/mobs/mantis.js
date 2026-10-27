import { oval } from "../drawing.js";
import { simpleAntennae, walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#7eae6b",
  bodyX: 10,
  bodyRx: 14,
  bodyRy: 8,
  thoraxX: -1,
  thoraxRx: 9,
  thoraxRy: 7,
  headX: -16,
  headRadius: 8,
  legRoots: Object.freeze([-6, 2, 10]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 6,
    kneeY: 15,
    footY: 23,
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
  antennaX: -21,
  antennaSpread: 4,
  antennaLength: 14,
  antennaSwayScale: 0.25,
  swayAmp: 1.5,
  swaySpeed: 8,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 10;
export const definition = {
  name: "Mantis",
  zh: "螳螂",
  color: "#7eae6b",
  hp: 115,
  damage: 25,
  radius: 28,
  speed: 76,
  aggro: 270,
  xp: 30,
  drops: ["leaf", "claw", "fang"],
};
export const spawns = { jungle: 3 };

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

    oval(c, ART.bodyX, 0, ART.bodyRx, ART.bodyRy, col, ART.ink, ART.edge);
    oval(
      c,
      ART.thoraxX,
      0,
      ART.thoraxRx,
      ART.thoraxRy,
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
