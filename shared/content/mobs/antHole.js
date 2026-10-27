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

export const order = 18;
export const definition = {
  name: "Ant Hole",
  zh: "蚁穴",
  color: "#785340",
  hp: 1250,
  damage: 32,
  radius: 58,
  speed: 0,
  aggro: 0,
  xp: 240,
  drops: ["egg", "heavy", "fang", "pincer"],
  boss: true,
};
export const spawns = {};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "antHole",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    oval(c, 0, 1, 28, 24, col || "#b69a64", "#796c47", 2);
    shape(
      c,
      (p) => {
        p.moveTo(-21, 9);
        p.quadraticCurveTo(-13, -24, 12, -15);
      },
      null,
      "#d3bb83",
      2.5,
    );
    for (const [x, y, rx, ry] of [
      [-9, -5, 9, 6],
      [11, 7, 7, 5],
      [-10, 14, 4, 3],
      [10, -13, 4, 3],
    ]) {
      oval(c, x, y, rx + 2, ry + 2, "#c4aa72", "#8f7a50", 1);
      oval(c, x, y, rx, ry, "#554e35", "#7c6947", 1.3);
      oval(c, x + 1, y + 1, rx * 0.7, ry * 0.65, "#3e422f", null);
    }
    for (const [x, y] of [
      [-21, 1],
      [-4, -18],
      [21, -4],
      [0, 18],
      [19, 15],
      [-21, 13],
    ])
      oval(c, x, y, 1.8, 1.3, "#86794e", null);
    line(
      c,
      [
        [-24, 18],
        [-29, 22],
        [-34, 21],
      ],
      "#a28a58",
      2,
    );
    line(
      c,
      [
        [22, -16],
        [29, -20],
        [33, -17],
      ],
      "#a28a58",
      2,
    );
  } finally {
    ctx.restore();
  }
}

export const encounters = [{ id: "boss", rarity: 4, position: { x: 5420, y: 6500 }, respawn: true }];
