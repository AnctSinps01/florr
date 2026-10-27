import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 8;
export const definition = {
  name: "Iris",
  zh: "鸢尾",
  color: "#aa87d9",
  damage: 11,
  hp: 21,
  reload: 2.8,
  radius: 10,
  poison: 7,
  description: "命中后施加持续三秒的毒素。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "iris",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    for (let i = 0; i < 5; i++) {
      c.save();
      c.rotate((i * TAU) / 5);
      ellipse(c, 0, -4.5, 5, 6, col, border, 1.3);
      c.restore();
    }
    ellipse(c, 0, 0, 3.5, 3.5, "#e5d49a", null);
  } finally {
    ctx.restore();
  }
}
