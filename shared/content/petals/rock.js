import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 2;
export const definition = {
  name: "Rock",
  zh: "岩石",
  color: "#a1a7ad",
  damage: 27,
  hp: 95,
  reload: 4.0,
  radius: 12,
  description: "坚固而沉重，适合正面战斗。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "rock",
      col = p.color,
      border = "#64745a";
    c.lineWidth = 1.6;

    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      c.lineTo(Math.cos(a) * (10 + (i % 2)), Math.sin(a) * (10 + (i % 2)));
    }
    c.closePath();
    c.fillStyle = col;
    c.fill();
    c.strokeStyle = border;
    c.stroke();
    line(
      c,
      [
        [-5, -4],
        [0, -7],
        [5, -3],
      ],
      "#c0c5c7",
      2,
    );
  } finally {
    ctx.restore();
  }
}
