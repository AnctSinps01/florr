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

export const order = 15;
export const definition = {
  name: "Dahlia",
  zh: "大丽花",
  color: "#d982b6",
  damage: 4,
  hp: 18,
  reload: 3.6,
  radius: 11,
  heal: 3.6,
  description: "提供充沛治疗，但较为脆弱，破碎后再生缓慢。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "dahlia",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    for (let layer = 0; layer < 2; layer++)
      for (let i = 0; i < 9; i++) {
        const a = (i * TAU) / 9 + layer * 0.34,
          r = layer ? 3.8 : 6.7;
        oval(
          c,
          Math.cos(a) * r,
          Math.sin(a) * r,
          layer ? 3.7 : 4.4,
          layer ? 2.1 : 2.6,
          layer ? "#f7b4bf" : col || "#dc7a9c",
          BORDER,
          0.9,
          a,
        );
      }
    oval(c, 0, 0, 2.5, 2.5, "#efd18b", BORDER, 0.8);
  } finally {
    ctx.restore();
  }
}
