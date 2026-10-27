import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 4;
export const definition = {
  name: "Beetle",
  zh: "甲虫",
  color: "#8a68a6",
  hp: 135,
  damage: 20,
  radius: 28,
  speed: 44,
  aggro: 180,
  xp: 25,
  drops: ["rock", "iris"],
};
export const spawns = { desert: 1, forest: 3, jungle: 1 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      t = time,
      dark = "#3e4938",
      walk = Math.sin(t * 9 + (m.x || 0)) * 3;

    const queen = m.type === "queen";
    for (let side of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const x = -12 + i * 12;
        line(
          c,
          [
            [x, side * 6],
            [x + walk - 4, side * 17],
            [x + walk + 5, side * 24],
          ],
          dark,
          2,
        );
      }

    ellipse(c, 4, 0, 21, 18, def.color, dark, 2.5);
    line(
      c,
      [
        [-13, 0],
        [25, 0],
      ],
      "#564a62",
      2,
    );
    ellipse(c, -17, 0, 10, 12, "#645b71", dark, 2);
    line(
      c,
      [
        [-22, -8],
        [-31, -12],
        [-27, -19],
      ],
      dark,
      2,
    );
    line(
      c,
      [
        [-22, 8],
        [-31, 12],
        [-27, 19],
      ],
      dark,
      2,
    );
  } finally {
    ctx.restore();
  }
}
