import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  sides: 6,
  radius: 10,
  jag: 1,
  highlight: "#c0c5c7",
  highlightStroke: 2,
});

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
      border = ART.borderColor;
    c.lineWidth = ART.strokeWidth;

    c.beginPath();
    for (let i = 0; i < ART.sides; i++) {
      const a = (i * TAU) / ART.sides,
        r = ART.radius + (i % 2) * ART.jag;
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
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
      ART.highlight,
      ART.highlightStroke,
    );
  } finally {
    ctx.restore();
  }
}
