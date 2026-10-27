import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 1;
export const definition = {
  name: "Light",
  zh: "轻盈",
  color: "#fffbd7",
  damage: 8,
  hp: 17,
  reload: 1.1,
  radius: 7,
  spin: 0.14,
  description: "快速再生，并提高花瓣旋转速度。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "light",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    ellipse(c, 0, 0, 6, 6, col, border, 1.6);
    ellipse(c, -2, -3, 2, 2, "#ffffffb0", null);
  } finally {
    ctx.restore();
  }
}
