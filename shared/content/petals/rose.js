import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 3;
export const definition = {
  name: "Rose",
  zh: "玫瑰",
  color: "#f48b9c",
  damage: 6,
  hp: 24,
  reload: 3,
  radius: 10,
  heal: 2.8,
  description: "每秒恢复生命，进攻姿态时治疗减半。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "rose",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    for (let i = 0; i < 5; i++) {
      c.save();
      c.rotate((i * TAU) / 5);
      ellipse(c, 0, -4.5, 5, 6, col, border, 1.3);
      c.restore();
    }
    ellipse(c, 0, 0, 3.5, 3.5, "#ffd7aa", null);
  } finally {
    ctx.restore();
  }
}
