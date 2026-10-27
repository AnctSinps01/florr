import { oval } from "../drawing.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  outerRadius: 24,
  outer: "#f2e5c4",
  middleRadius: 16,
  middle: "#c67c66",
  middleWidth: 1.6,
  innerRadius: 8,
  inner: "#f2e5c4",
  innerWidth: 1.4,
});

export const order = 0;
export const definition = {
  name: "Training Dummy",
  zh: "训练假人",
  color: "#d6bd8c",
  hp: 1000000,
  damage: 12,
  speed: 0,
  aggro: 0,
  xp: 0,
  drops: [],
  training: true,
};
export const spawns = {};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx;

    oval(c, 0, 0, ART.outerRadius, ART.outerRadius, ART.outer, ART.ink, ART.edge);
    oval(c, 0, 0, ART.middleRadius, ART.middleRadius, ART.middle, ART.ink, ART.middleWidth);
    oval(c, 0, 0, ART.innerRadius, ART.innerRadius, ART.inner, ART.ink, ART.innerWidth);
  } finally {
    ctx.restore();
  }
}

// Eight practice dummies, one per rarity, scattered around spawn.
// Offsets keep the larger tiers away from the spawn point.
const PRACTICE_POINTS = Object.freeze([
  Object.freeze([160, -400]),
  Object.freeze([-190, -50]),
  Object.freeze([280, 400]),
  Object.freeze([-170, 580]),
  Object.freeze([500, -550]),
  Object.freeze([0, 1050]),
  Object.freeze([880, 1400]),
  Object.freeze([1680, 2100]),
]);

export const encounters = bounds => PRACTICE_POINTS.map(([dx, dy], rarity) => ({
  id: `practice-${rarity}`,
  rarity,
  position: { x: bounds.spawn.x + dx, y: bounds.spawn.y + dy },
  respawn: false,
}));
