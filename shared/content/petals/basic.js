import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 0;
export const definition = {
  name: "Basic",
  zh: "基础",
  color: "#fff8e9",
  damage: 14,
  hp: 32,
  reload: 2.1,
  radius: 9,
  description: "可靠的基础花瓣，均衡的伤害与耐久。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "basic",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    ellipse(c, 0, 0, 9, 9, col, border, 1.6);
    ellipse(c, -2, -3, 2, 2, "#ffffffb0", null);
  } finally {
    ctx.restore();
  }
}
