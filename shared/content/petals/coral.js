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

export const order = 11;
export const definition = {
  name: "Coral",
  zh: "珊瑚",
  color: "#f28b7b",
  damage: 18,
  hp: 52,
  reload: 3.2,
  radius: 11,
  bonusHp: 10,
  description: "结实的珊瑚提供少量生命上限，再生需要一些时间。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "coral",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    const branches = [
      [
        [0, 8],
        [0, -8],
      ],
      [
        [0, 2],
        [-6, -2],
        [-7, -7],
      ],
      [
        [1, 0],
        [7, -3],
        [8, -8],
      ],
      [
        [-5, -2],
        [-9, -2],
      ],
      [
        [1, 6],
        [7, 3],
        [9, 0],
      ],
    ];
    for (const b of branches) line(c, b, BORDER, 4.5);
    for (const b of branches) line(c, b, col || "#e58e82", 2.7);
    oval(c, 0, 9, 5, 1.5, col || "#e58e82", BORDER, 1);
  } finally {
    ctx.restore();
  }
}
