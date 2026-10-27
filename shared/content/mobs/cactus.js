import { oval } from "../drawing.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#71ac70",
  arms: Object.freeze([
    Object.freeze({ x: -13, y: -5, rx: 6.5, ry: 12 }),
    Object.freeze({ x: 13, y: 5, rx: 6.5, ry: 11 }),
  ]),
  trunkX: 0,
  trunkY: 2,
  trunkRx: 10,
  trunkRy: 22,
  flowerFill: "#f2b3c4",
  flowerCenterFill: "#f4d76d",
  flowerX: 0,
  flowerY: -20,
  flowerRadius: 4.5,
  flowerCenterRadius: 1.8,
  flowerEdge: 1.4,
});

export const order = 6;
export const definition = {
  name: "Cactus",
  zh: "仙人掌",
  color: "#71ac70",
  hp: 180,
  damage: 24,
  radius: 32,
  speed: 0,
  aggro: 0,
  xp: 28,
  drops: ["cactus", "rock", "sand", "yucca"],
};
export const spawns = { desert: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      col = def?.color || ART.fallback;

    for (const arm of ART.arms)
      oval(c, arm.x, arm.y, arm.rx, arm.ry, col, ART.ink, ART.edge);
    oval(
      c,
      ART.trunkX,
      ART.trunkY,
      ART.trunkRx,
      ART.trunkRy,
      col,
      ART.ink,
      ART.edge,
    );
    oval(
      c,
      ART.flowerX,
      ART.flowerY,
      ART.flowerRadius,
      ART.flowerRadius,
      ART.flowerFill,
      ART.ink,
      ART.flowerEdge,
    );
    oval(
      c,
      ART.flowerX,
      ART.flowerY,
      ART.flowerCenterRadius,
      ART.flowerCenterRadius,
      ART.flowerCenterFill,
      null,
    );
  } finally {
    ctx.restore();
  }
}
