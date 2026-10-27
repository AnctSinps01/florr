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

export const order = 19;
export const definition = {
  name: "Web",
  zh: "蛛网",
  color: "#d8dce5",
  damage: 7,
  hp: 19,
  reload: 2,
  radius: 11,
  poison: 3.5,
  description: "带毒的蛛丝命中后施加少量持续毒素，自身较脆弱。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "web",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      line(
        c,
        [
          [0, 0],
          [Math.cos(a) * 11, Math.sin(a) * 11],
        ],
        BORDER,
        1.5,
      );
    }
    for (const r of [4, 8])
      shape(
        c,
        (p) => {
          p.moveTo(r, 0);
          for (let i = 0; i < 6; i++) {
            const a = (i * TAU) / 6,
              b = ((i + 1) * TAU) / 6;
            p.quadraticCurveTo(
              Math.cos((a + b) / 2) * r * 0.68,
              Math.sin((a + b) / 2) * r * 0.68,
              Math.cos(b) * r,
              Math.sin(b) * r,
            );
          }
        },
        null,
        col || "#e3e5ce",
        1.3,
      );
  } finally {
    ctx.restore();
  }
}
