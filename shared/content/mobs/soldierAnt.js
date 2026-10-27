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
  name: "Soldier Ant",
  zh: "兵蚁",
  color: "#96634d",
  hp: 145,
  damage: 23,
  radius: 28,
  speed: 61,
  aggro: 260,
  xp: 30,
  drops: ["egg", "heavy", "fang"],
};
export const spawns = { antHell: 4 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "soldierAnt",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    const soldier = type === "soldierAnt",
      body = col || "#8e7654",
      head = body;
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const x = -10 + i * 10,
          stride = walk * (i % 2 ? -1 : 1);
        line(
          c,
          [
            [x, s * 5],
            [x + stride - 5, s * 17],
            [x + stride + 3, s * 27],
          ],
          "#66583f",
          2.3,
        );
      }
    oval(c, 19, 0, 14, 11, body, INK, 2);
    line(
      c,
      [
        [17, -8],
        [20, 8],
      ],
      "#766344",
      1.4,
    );
    oval(c, -1, 0, 10, 7, body, INK, 1.8);
    oval(c, -19, 0, 13, 15, head, INK, 2);
    antennae(c, -24, 10, 13, walk * 0.3, "#66583f");
    for (const s of [-1, 1])
      shape(
        c,
        (p) => {
          p.moveTo(-27, s * 9);
          p.quadraticCurveTo(-44, s * 12, -40, s * 2);
          p.lineTo(-31, s * 4);
          p.closePath();
        },
        "#66573f",
        INK,
        1.4,
      );
    eyes(c, -24, 8, 1.8);
    oval(c, 18, -4, 5, 2, "#ac956c", null);
  } finally {
    ctx.restore();
  }
}
