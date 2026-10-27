import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 6;
export const definition = {
  name: "Cactus",
  zh: "仙人掌",
  color: "#71ac70",
  hp: 180,
  damage: 24,
  radius: 32,
  speed: 0,
  aggro: 0,
  xp: 28,
  drops: ["cactus", "rock", "sand", "yucca"],
};
export const spawns = { desert: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      t = time,
      dark = "#3e4938",
      walk = Math.sin(t * 9 + (m.x || 0)) * 3;

    for (let i = 0; i < 9; i++) {
      const a = (i * TAU) / 9;
      line(
        c,
        [
          [Math.cos(a) * 19, Math.sin(a) * 19],
          [Math.cos(a) * 28, Math.sin(a) * 28],
        ],
        "#e1d8a4",
        2,
      );
    }
    ellipse(c, 0, 0, 23, 24, "#70a76f", "#4d7f55", 2.5);
    for (let x = -12; x <= 12; x += 8) {
      c.beginPath();
      c.ellipse(x, 0, 3, 20, 0, 0, TAU);
      c.strokeStyle = "#558b5e";
      c.lineWidth = 1.4;
      c.stroke();
    }
    ellipse(c, -3, -16, 4, 4, "#f0cbd0", null);
    ellipse(c, 4, -17, 4, 4, "#f0cbd0", null);
    ellipse(c, 0, -21, 4, 4, "#f0cbd0", null);
  } finally {
    ctx.restore();
  }
}
