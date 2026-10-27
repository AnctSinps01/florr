import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
});

export const order = 4;
export const definition = {
  name: "Stinger",
  zh: "毒刺",
  color: "#ece6be",
  damage: 37,
  hp: 10,
  reload: 3.3,
  radius: 10,
  description: "伤害极高，但非常脆弱。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "stinger",
      col = p.color,
      border = ART.borderColor;
    c.lineWidth = ART.strokeWidth;

    c.beginPath();
    c.moveTo(0, -11);
    c.lineTo(7, 8);
    c.lineTo(-7, 8);
    c.closePath();
    c.fillStyle = col;
    c.fill();
    c.strokeStyle = border;
    c.stroke();
  } finally {
    ctx.restore();
  }
}
