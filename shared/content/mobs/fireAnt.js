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

export const order = 17;
export const definition = {
  name: "Fire Ant",
  zh: "火蚁",
  color: "#ce6b43",
  hp: 105,
  damage: 25,
  radius: 24,
  speed: 79,
  aggro: 280,
  xp: 29,
  drops: ["stinger", "pincer", "sand"],
};
export const spawns = { antHell: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "fireAnt",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    const soldier = type === "soldierAnt",
      body = col || "#b25938",
      head = "#a4472f";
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
          "#7c432e",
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
      "#843e2b",
      1.4,
    );
    oval(c, -1, 0, 10, 7, body, INK, 1.8);
    oval(c, -19, 0, 10, 10, head, INK, 2);
    antennae(c, -24, 7, 13, walk * 0.3, "#7c432e");
    for (const s of [-1, 1])
      shape(
        c,
        (p) => {
          p.moveTo(-27, s * 5);
          p.quadraticCurveTo(-36, s * 12, -34, s * 2);
          p.lineTo(-31, s * 4);
          p.closePath();
        },
        "#713c2a",
        INK,
        1.4,
      );
    eyes(c, -24, 5, 1.8);
    oval(c, 18, -4, 5, 2, "#d88048", null);
  } finally {
    ctx.restore();
  }
}
