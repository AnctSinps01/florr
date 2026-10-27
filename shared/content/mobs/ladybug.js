import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 1;
export const definition = {
  name: "Ladybug",
  zh: "瓢虫",
  color: "#ed6262",
  hp: 65,
  damage: 12,
  radius: 24,
  speed: 38,
  aggro: 170,
  xp: 14,
  drops: ["basic", "rose"],
};
export const spawns = { garden: 4 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      t = time,
      dark = "#3e4938",
      walk = Math.sin(t * 9 + (m.x || 0)) * 3;

    ellipse(c, -17, 0, 10, 14, "#434d3c", dark, 2);
    line(
      c,
      [
        [-20, -9],
        [-28, -16],
        [-31, -16],
      ],
      dark,
      2,
    );
    line(
      c,
      [
        [-20, 9],
        [-28, 16],
        [-31, 16],
      ],
      dark,
      2,
    );
    for (let i = -1; i <= 1; i++) {
      line(
        c,
        [
          [i * 13, -14],
          [i * 14 + walk, -24],
        ],
        dark,
        2,
      );
      line(
        c,
        [
          [i * 13, 14],
          [i * 14 - walk, 24],
        ],
        dark,
        2,
      );
    }
    ellipse(c, 2, 0, 23, 21, def.color, dark, 2.5);
    line(
      c,
      [
        [-18, 0],
        [24, 0],
      ],
      dark,
      2,
    );
    for (const [x, y] of [
      [-5, -10],
      [12, -11],
      [-5, 10],
      [12, 11],
    ])
      ellipse(c, x, y, 4.5, 4.5, "#424c3d", null);
    ellipse(c, -21, -5, 2, 2, "#f5f3d1", null);
    ellipse(c, -21, 5, 2, 2, "#f5f3d1", null);
  } finally {
    ctx.restore();
  }
}
