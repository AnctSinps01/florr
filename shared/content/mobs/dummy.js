import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 0;
export const definition = {
  name: "Training Dummy",
  zh: "训练假人",
  color: "#d6bd8c",
  hp: 1000000,
  damage: 12,
  radius: 40,
  speed: 0,
  aggro: 0,
  xp: 0,
  drops: [],
  training: true,
};
export const spawns = {};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      t = time,
      dark = "#3e4938",
      walk = Math.sin(t * 9 + (m.x || 0)) * 3;

    ellipse(c, 0, 0, 24, 24, "#d6bd8c", dark, 2);
    ellipse(c, 0, 0, 17, 17, "#f2e5c4", "#826d49", 1.5);
    ellipse(c, 0, 0, 10, 10, "#c67c66", "#826d49", 1.5);
    ellipse(c, 0, 0, 3, 3, "#f9f0dc", dark, 1);
    line(
      c,
      [
        [-7, 0],
        [7, 0],
      ],
      "#674d3e",
      1,
    );
    line(
      c,
      [
        [0, -7],
        [0, 7],
      ],
      "#674d3e",
      1,
    );
  } finally {
    ctx.restore();
  }
}

export const encounters = bounds => [{ id: "practice", rarity: 0, position: { x: bounds.spawn.x + 180, y: bounds.spawn.y }, respawn: false }];
