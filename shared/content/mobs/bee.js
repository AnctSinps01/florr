import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 2;
export const definition = {
  name: "Bee",
  zh: "蜜蜂",
  color: "#f6cd55",
  hp: 50,
  damage: 17,
  radius: 19,
  speed: 95,
  aggro: 230,
  xp: 18,
  drops: ["stinger", "light"],
};
export const spawns = { garden: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      t = time,
      dark = "#3e4938",
      walk = Math.sin(t * 9 + (m.x || 0)) * 3;

    ellipse(c, 1, -14, 14, 9, "#fffdeab0", "#e7eace", 1.5);
    ellipse(c, 1, 14, 14, 9, "#fffdeab0", "#e7eace", 1.5);
    ellipse(c, 1, 0, 23, 14, "#f0cc5e", dark, 2);
    c.save();
    c.beginPath();
    c.ellipse(1, 0, 23, 14, 0, 0, TAU);
    c.clip();
    for (let x = -4; x <= 15; x += 10) {
      c.fillStyle = "#635c3c";
      c.fillRect(x, -18, 5, 36);
    }
    c.restore();
    ellipse(c, -20, 0, 10, 11, "#d8b44a", dark, 2);
    for (const side of [-1, 1]) {
      ellipse(c, -23, side * 4, 2, 2, dark, null);
      line(
        c,
        [
          [-24, side * 8],
          [-29, side * 16],
        ],
        dark,
        1.5,
      );
    }
    line(
      c,
      [
        [23, 0],
        [31, 0],
      ],
      dark,
      2,
    );
  } finally {
    ctx.restore();
  }
}
