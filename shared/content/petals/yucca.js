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

export const order = 16;
export const definition = {
  name: "Yucca",
  zh: "丝兰",
  color: "#d2dfaa",
  damage: 5,
  hp: 9,
  reload: 1.7,
  radius: 9,
  heal: 2,
  description: "纤细的丝兰持续恢复生命，耐久很低但再生较快。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "yucca",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7;
      polygon(
        c,
        [
          [Math.cos(a + 1) * 2.5, Math.sin(a + 1) * 2.5],
          [Math.cos(a) * 11, Math.sin(a) * 11],
          [Math.cos(a - 1) * 2.5, Math.sin(a - 1) * 2.5],
        ],
        col || "#8da967",
        BORDER,
        1,
      );
    }
    oval(c, 0, 0, 3, 3, "#e9dfb7", BORDER, 1);
  } finally {
    ctx.restore();
  }
}
