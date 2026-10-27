import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 7;
export const definition = {
  name: "Scorpion",
  zh: "蝎子",
  color: "#cf9a54",
  hp: 170,
  damage: 27,
  radius: 29,
  speed: 65,
  aggro: 270,
  xp: 35,
  drops: ["stinger", "iris"],
};
export const spawns = { desert: 2, antHell: 1 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      t = time,
      dark = "#3e4938",
      walk = Math.sin(t * 9 + (m.x || 0)) * 3;

    for (let side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const x = -15 + i * 10;
        line(
          c,
          [
            [x, side * 8],
            [x + walk - 8, side * (20 + (i % 2) * 4)],
            [x + walk + 2, side * 33],
          ],
          dark,
          2.4,
        );
      }
    ellipse(c, 9, 0, 17, 15, def.color, dark, 2);
    ellipse(c, -12, 0, 12, 11, def.color, dark, 2);
    for (let y of [-5, 0, 5]) ellipse(c, -20, y, 1.5, 1.5, "#eddbb4", null);

    line(
      c,
      [
        [19, 0],
        [31, -4],
        [35, -17],
        [28, -26],
        [18, -25],
      ],
      "#a77c47",
      7,
    );
    ellipse(c, 17, -24, 5, 4, "#514a35", dark, 1);
    for (let s of [-1, 1]) {
      line(
        c,
        [
          [-18, s * 6],
          [-32, s * 14],
        ],
        "#b88d50",
        5,
      );
      ellipse(c, -34, s * 17, 7, 5, "#cf9a54", dark, 1.5);
      line(
        c,
        [
          [-34, s * 17],
          [-42, s * 17],
        ],
        dark,
        1.5,
      );
    }
  } finally {
    ctx.restore();
  }
}
