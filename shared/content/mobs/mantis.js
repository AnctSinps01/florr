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

export const order = 10;
export const definition = {
  name: "Mantis",
  zh: "螳螂",
  color: "#7eae6b",
  hp: 115,
  damage: 25,
  radius: 28,
  speed: 76,
  aggro: 270,
  xp: 30,
  drops: ["leaf", "claw", "fang"],
};
export const spawns = { jungle: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "mantis",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    for (const s of [-1, 1]) {
      for (let i = 0; i < 2; i++)
        line(
          c,
          [
            [5 + i * 12, s * 5],
            [9 + i * 12 + walk, s * 22],
            [2 + i * 13 + walk, s * 31],
          ],
          "#506e43",
          2.4,
        );
      line(
        c,
        [
          [-11, s * 5],
          [-17 + walk, s * 23],
          [-32, s * 28],
        ],
        INK,
        6,
      );
      line(
        c,
        [
          [-11, s * 5],
          [-17 + walk, s * 23],
          [-32, s * 28],
        ],
        col || "#8cb66c",
        3.6,
      );
      polygon(
        c,
        [
          [-32, s * 28],
          [-36, s * 13],
          [-26, s * 22],
        ],
        "#c5ce8b",
        INK,
        1.4,
      );
      for (let i = 0; i < 3; i++)
        line(
          c,
          [
            [-30 + i, s * (17 + i * 3)],
            [-26 + i, s * (18 + i * 3)],
          ],
          INK,
          1,
        );
    }
    oval(c, 14, 0, 19, 9, col || "#8cb66c", INK, 2);
    line(
      c,
      [
        [2, 0],
        [29, 0],
      ],
      "#5d8955",
      1.3,
    );
    oval(c, -9, 0, 13, 5.5, "#a1bf75", INK, 1.8);
    polygon(
      c,
      [
        [-16, -12],
        [-31, 0],
        [-16, 12],
      ],
      "#a6c37a",
      INK,
      2,
    );
    eyes(c, -20, 9, 2.8);
    antennae(c, -23, 6, 16, walk * 0.2, "#526747");
  } finally {
    ctx.restore();
  }
}
