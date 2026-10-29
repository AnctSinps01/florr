import { oval } from "../drawing.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  mound: "#b69a64",
  moundRx: 23,
  moundRy: 19,
  moundY: 2,
  hole: "#3f3a2b",
  holeEdge: "#7c6747",
  holeWidth: 1.4,
  holes: Object.freeze([
    [-9, -4, 7, 5],
    [8, 7, 6, 4.5],
    [-3, 13, 4.5, 3.2],
  ]),
});

export const order = 18;
export const definition = {
  name: "Ant Hole",
  zh: "蚁穴",
  color: "#785340",
  hp: 1,
  damage: 1,
  speed: 0,
  xp: 240,
  drops: ["antEgg", "heavy", "fang", "pincer"],
};
export const spawns = { antHell: 1 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx;

    oval(c, 0, ART.moundY, ART.moundRx, ART.moundRy, ART.mound, ART.ink, ART.edge);
    for (const [x, y, rx, ry] of ART.holes)
      oval(c, x, y, rx, ry, ART.hole, ART.holeEdge, ART.holeWidth);
  } finally {
    ctx.restore();
  }
}
