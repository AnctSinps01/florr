import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 5;
export const definition = {
  name: "Leaf",
  zh: "叶片",
  color: "#90d36b",
  damage: 10,
  hp: 30,
  reload: 2.2,
  radius: 10,
  heal: 1.2,
  speed: 8,
  description: "轻微治疗并提高移动速度。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "leaf",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    c.rotate(-0.5);
    ellipse(c, 0, 0, 6, 11, col, border, 1.5);
    line(
      c,
      [
        [0, 8],
        [0, -8],
      ],
      "#609849",
      1,
    );
  } finally {
    ctx.restore();
  }
}
