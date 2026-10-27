import { oval, polygon } from "../drawing.js";
import { simpleAntennae, walkingLegs } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#b87c54",
  wing: "#f7efd9b0",
  wingEdge: "#c9b58b",
  wingWidth: 1.2,
  wingX: 6,
  wingY: 15,
  wingRx: 20,
  wingRy: 9,
  wingAngle: -0.35,
  legRoots: Object.freeze([-4, 4, 12]),
  legs: Object.freeze({
    color: "#55604a",
    width: 2.4,
    rootY: 8,
    kneeY: 18,
    footY: 25,
    stride: 2.8,
    kneeOffset: -4,
    footOffset: 2,
    kneeWave: 0.3,
    wave: 1.9,
    speed: 9,
  }),
  rearX: 16,
  rearRx: 20,
  rearRy: 14,
  thoraxRx: 9,
  thoraxRy: 8,
  headX: -17,
  headRadius: 11,
  crownFill: "#f0ce6b",
  crownEdge: "#a87a35",
  crownWidth: 1.2,
  antenna: Object.freeze({
    color: "#55604a",
    width: 1.6,
    bend: 0.55,
    rise1: 4,
    rise2: 7,
  }),
  antennaX: -22,
  antennaSpread: 6,
  antennaLength: 12,
  swayAmp: 1.5,
  swaySpeed: 8,
  antennaSwayScale: 0.25,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 8;
export const definition = {
  name: "Queen Ant",
  zh: "蚁后",
  color: "#b87c54",
  hp: 900,
  damage: 36,
  radius: 52,
  speed: 30,
  aggro: 330,
  xp: 200,
  drops: ["egg", "rose", "rock"],
  boss: true,
};
export const spawns = {};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      sway = Math.sin(t * ART.swaySpeed + phase) * ART.swayAmp,
      col = def?.color || ART.fallback;

    for (const side of [-1, 1])
      oval(
        c,
        ART.wingX,
        side * ART.wingY,
        ART.wingRx,
        ART.wingRy,
        ART.wing,
        ART.wingEdge,
        ART.wingWidth,
        side * ART.wingAngle,
      );

    walkingLegs(c, t, phase, ART.legRoots, ART.legs);

    oval(c, ART.rearX, 0, ART.rearRx, ART.rearRy, col, ART.ink, ART.edge);
    oval(c, 0, 0, ART.thoraxRx, ART.thoraxRy, col, ART.ink, ART.edge);
    oval(c, ART.headX, 0, ART.headRadius, ART.headRadius, col, ART.ink, ART.edge);

    polygon(
      c,
      [
        [-24, -8],
        [-30, -13],
        [-27, -4],
        [-32, 0],
        [-27, 4],
        [-30, 13],
        [-24, 8],
      ],
      ART.crownFill,
      ART.crownEdge,
      ART.crownWidth,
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

export const encounters = [{ id: "boss", rarity: 3, position: { x: 5520, y: 2200 }, respawn: { x: 5500, y: 2100 } }];
