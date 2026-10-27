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

export const order = 9;
export const definition = {
  name: "Sand",
  zh: "沙粒",
  color: "#e8d29b",
  damage: 5,
  hp: 12,
  reload: 0.65,
  radius: 6,
  description: "细小而脆弱的沙粒，破碎后能很快再生。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "sand",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    polygon(
      c,
      [
        [-10, 6],
        [-7, -3],
        [-2, -7],
        [5, -5],
        [10, 5],
        [4, 9],
        [-4, 9],
      ],
      col || "#dfca8e",
      BORDER,
      1.4,
    );
    for (const [x, y, r] of [
      [-5, 3, 1.5],
      [1, -2, 1.8],
      [5, 4, 1.4],
      [-1, 6, 1],
    ])
      oval(c, x, y, r, r, "#b99e65", null);
    line(
      c,
      [
        [-5, -1],
        [-2, -4],
        [2, -3],
      ],
      "#f8e6b3",
      1.4,
    );
  } finally {
    ctx.restore();
  }
}
