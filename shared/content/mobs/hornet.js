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
  name: "Hornet",
  zh: "黄蜂",
  color: "#e9b84f",
  hp: 62,
  damage: 20,
  radius: 21,
  speed: 105,
  aggro: 260,
  xp: 23,
  drops: ["stinger", "wing", "dahlia"],
};
export const spawns = { garden: 1, forest: 1, jungle: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "hornet",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    for (const s of [-1, 1]) {
      const flap = Math.sin(time * 26 + phase) * 0.12;
      oval(c, 0, s * 17, 19, 8, "#f3f4d7b8", "#91a78b", 1.4, s * (0.55 + flap));
      line(
        c,
        [
          [-7, s * 11],
          [10, s * 24],
        ],
        "#a8bba2",
        1,
      );
      for (let i = 0; i < 3; i++)
        line(
          c,
          [
            [-10 + i * 9, s * 5],
            [-6 + i * 9 + walk, s * 18],
            [-10 + i * 9 + walk, s * 24],
          ],
          INK,
          1.7,
        );
    }
    polygon(
      c,
      [
        [30, -3],
        [39, 0],
        [30, 3],
      ],
      "#74643c",
      INK,
      1.3,
    );
    oval(c, 19, 0, 15, 9, col || "#e7ba4a", INK, 2);
    for (const x of [13, 22, 29])
      line(
        c,
        [
          [x, -6],
          [x + 1, 6],
        ],
        "#66563a",
        3.3,
      );
    line(
      c,
      [
        [-2, 0],
        [7, 0],
      ],
      "#65573b",
      4,
    );
    oval(c, -7, 0, 10, 10, "#b18f3f", INK, 2);
    oval(c, -21, 0, 10, 11, "#d4ad43", INK, 2);
    eyes(c, -25, 5, 2.6);
    antennae(c, -25, 7, 12, walk * 0.3);
  } finally {
    ctx.restore();
  }
}
