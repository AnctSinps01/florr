import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 6;
export const definition = {
  name: "Cactus",
  zh: "仙人掌",
  color: "#63b77e",
  damage: 15,
  hp: 70,
  reload: 3.5,
  radius: 12,
  bonusHp: 28,
  description: "增加花朵最大生命值。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "cactus",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    ellipse(c, 0, 0, 8, 10, col, border, 1.5);
    for (let i = -1; i <= 1; i++)
      line(
        c,
        [
          [i * 4, -5],
          [i * 4, 5],
        ],
        "#418656",
        0.8,
      );
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5;
      line(
        c,
        [
          [Math.cos(a) * 7, Math.sin(a) * 8],
          [Math.cos(a) * 11, Math.sin(a) * 12],
        ],
        border,
        1.2,
      );
    }
  } finally {
    ctx.restore();
  }
}
