import {
  TAU,
  INK,
  BORDER,
  shape,
  oval,
  line,
  polygon,
  eyes,
  antennae,
} from "../drawing.js";

export const order = 14;
export const definition = {
  name: "Jellyfish",
  zh: "水母",
  color: "#b9a7dd",
  hp: 78,
  damage: 24,
  radius: 27,
  speed: 36,
  aggro: 220,
  xp: 26,
  drops: ["iris", "pearl", "web"],
};
export const spawns = { ocean: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "jellyfish",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    for (let i = 0; i < 7; i++) {
      const y = -18 + i * 6,
        sway = Math.sin(time * 3 + phase + i) * 3;
      shape(
        c,
        (p) => {
          p.moveTo(3, y);
          p.bezierCurveTo(
            16,
            y - 5 + sway,
            22,
            y + 6 + sway,
            40 - (i % 3) * 4,
            y + sway,
          );
        },
        null,
        i % 2 ? "#bfb5ce" : "#8ea9b4",
        i % 2 ? 2.6 : 1.7,
      );
    }
    shape(
      c,
      (p) => {
        p.moveTo(5, -23);
        p.bezierCurveTo(-30, -25, -30, 25, 5, 23);
        for (let i = 0; i < 5; i++) {
          const y = 23 - i * 9.2;
          p.quadraticCurveTo(11, y - 4.6, 5, y - 9.2);
        }
        p.closePath();
      },
      col || "#b7d5dc",
      "#65898d",
      1.8,
    );
    shape(
      c,
      (p) => {
        p.moveTo(-8, -15);
        p.bezierCurveTo(-22, -10, -22, 9, -9, 15);
      },
      null,
      "#e4f1e7a0",
      2.4,
    );
    oval(c, -5, -7, 3.5, 2.5, "#d4bfdb", null);
    oval(c, -5, 7, 3.5, 2.5, "#d4bfdb", null);
  } finally {
    ctx.restore();
  }
}
