import { line, oval } from "../drawing.js";
import { simpleAntennae, walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#8a68a6",
  dark: "#5d4780",
  bodyX: 3,
  bodyRx: 20,
  bodyRy: 17,
  seamWidth: 1.6,
  headX: -16,
  headRadius: 10,
  legRoots: Object.freeze([-9, 1, 11]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 8,
    kneeY: 17,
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
  antennaX: -23,
  antennaSpread: 4,
  antennaLength: 7,
  antennaSwayScale: 0.2,
  swayAmp: 1.5,
  swaySpeed: 8,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 4;
export const definition = {
  name: "Beetle",
  zh: "甲虫",
  color: "#8a68a6",
  hp: 1,
  damage: 1,
  speed: 44,
  aggro: 180,
  xp: 25,
  drops: ["rock", "iris", "beetleEgg"],
};
export const spawns = { desert: 1, forest: 3, jungle: 1 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      sway = Math.sin(t * ART.swaySpeed + phase) * ART.swayAmp,
      col = def?.color || ART.fallback,
      egg = entity.egg === true || entity.ally === true,
      ink = egg ? "#b58c12" : ART.ink,
      dark = egg ? "#d5ae1f" : ART.dark;

    walkingLegs(c, t, phase, ART.legRoots, egg ? { ...ART.legs, color: col } : ART.legs);

    oval(c, ART.bodyX, 0, ART.bodyRx, ART.bodyRy, col, ink, ART.edge);
    line(
      c,
      [
        [-12, 0],
        [23, 0],
      ],
      dark,
      ART.seamWidth,
    );
    oval(
      c,
      ART.headX,
      0,
      ART.headRadius,
      ART.headRadius,
      dark,
      ink,
      ART.edge,
    );
    simpleAntennae(
      c,
      ART.antennaX,
      ART.antennaSpread,
      ART.antennaLength,
      sway * ART.antennaSwayScale,
      egg ? { ...ART.antenna, color: col } : ART.antenna,
    );
  } finally {
    ctx.restore();
  }
}
