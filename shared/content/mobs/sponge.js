import { oval } from "../drawing.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#dfc96f",
  bodyRx: 22,
  bodyRy: 21,
  pore: "#8a7c4c",
  pores: Object.freeze([
    [-10, -8, 5],
    [4, -11, 4.5],
    [13, -1, 4],
    [-3, 3, 5.5],
    [-12, 9, 3.8],
  ]),
});

export const order = 15;
export const definition = {
  name: "Sponge",
  zh: "海绵",
  color: "#dfc96f",
  hp: 200,
  damage: 12,
  radius: 33,
  speed: 0,
  aggro: 0,
  xp: 26,
  drops: ["coral", "pearl", "shell"],
};
export const spawns = { ocean: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      col = def?.color || ART.fallback;

    oval(c, 0, 0, ART.bodyRx, ART.bodyRy, col, ART.ink, ART.edge);
    for (const [x, y, r] of ART.pores) oval(c, x, y, r, r, ART.pore, null);
  } finally {
    ctx.restore();
  }
}
