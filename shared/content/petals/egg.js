import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 7;
export const definition = {
  name: "Egg",
  zh: "虫卵",
  color: "#e9d9ba",
  damage: 19,
  hp: 48,
  reload: 2.7,
  radius: 11,
  description: "结实的椭圆形花瓣。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "egg",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    ellipse(c, 0, 0, 8, 11, col, border, 1.4);
    ellipse(c, -2, -3, 2, 3, "#faf2dc", null);
  } finally {
    ctx.restore();
  }
}
