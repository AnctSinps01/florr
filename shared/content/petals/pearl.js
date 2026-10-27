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
  name: "Pearl",
  zh: "珍珠",
  color: "#e9f3f0",
  damage: 3,
  hp: 38,
  reload: 4.2,
  radius: 10,
  bonusHp: 18,
  heal: 1.3,
  description: "温润的珍珠增加生命上限并缓慢治疗，攻击力很低。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "pearl",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    oval(c, 0, 0, 9.7, 9.7, col || "#eeeade", BORDER, 1.5);
    shape(c, (p) => p.arc(0, 0, 7.1, 0.15, 1.9), null, "#b9cddd", 2.7);
    shape(c, (p) => p.arc(0, 0, 7.4, 2.4, 4.5), null, "#efd4dd", 2.2);
    oval(c, -3, -3.5, 3.7, 2.8, "#fffdf2", null, 1, -0.5);
    oval(c, 3.5, 3, 1.6, 1.3, "#f9f2e9", null);
  } finally {
    ctx.restore();
  }
}
