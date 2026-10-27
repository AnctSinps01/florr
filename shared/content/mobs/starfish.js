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

export const order = 13;
export const definition = {
  name: "Starfish",
  zh: "海星",
  color: "#edb18a",
  hp: 100,
  damage: 14,
  radius: 27,
  speed: 28,
  aggro: 150,
  xp: 21,
  drops: ["coral", "shell", "rose"],
};
export const spawns = { ocean: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "starfish",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    const points = [];
    for (let i = 0; i < 10; i++) {
      const a = Math.PI + (i * Math.PI) / 5,
        r = i % 2 ? 10.5 : 28 + Math.sin(time * 2 + i + phase) * 0.5;
      points.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    shape(
      c,
      (p) => {
        p.moveTo(
          (points[0][0] + points[9][0]) / 2,
          (points[0][1] + points[9][1]) / 2,
        );
        for (let i = 0; i < 10; i++) {
          const next = points[(i + 1) % 10];
          p.quadraticCurveTo(
            ...points[i],
            (points[i][0] + next[0]) / 2,
            (points[i][1] + next[1]) / 2,
          );
        }
        p.closePath();
      },
      col || "#dca078",
      "#7e7152",
      2,
    );
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + (i * TAU) / 5;
      for (const r of [7, 12, 17])
        oval(c, Math.cos(a) * r, Math.sin(a) * r, 1.5, 1.5, "#edc59a", null);
    }
    oval(c, 0, 0, 3, 3, "#ba8261", null);
  } finally {
    ctx.restore();
  }
}
