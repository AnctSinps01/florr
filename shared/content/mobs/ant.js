import { TAU, ellipse, legacyLine as line } from "../drawing.js";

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

    ellipse(c, 15, 0, 14, 11, def.color, dark, 2);
    ellipse(c, -5, 0, 9, 8, def.color, dark, 2);
    ellipse(c, -19, 0, 11, 11, def.color, dark, 2);
    for (const side of [-1, 1]) {
      line(
        c,
        [
          [-23, side * 6],
          [-31, side * 12],
          [-34, side * 8],
        ],
        dark,
        1.7,
      );
      ellipse(c, -24, side * 4, 1.7, 1.7, "#fff0cc", null);
    }
  } finally {
    ctx.restore();
  }
}
