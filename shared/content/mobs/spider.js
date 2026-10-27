import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 5;
export const definition = {
  name: "Spider",
  zh: "蜘蛛",
  color: "#5d526a",
  hp: 90,
  damage: 19,
  radius: 25,
  speed: 85,
  aggro: 270,
  xp: 27,
  drops: ["iris", "stinger", "web"],
};
export const spawns = { forest: 3, jungle: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      t = time,
      dark = "#3e4938",
      walk = Math.sin(t * 9 + (m.x || 0)) * 3;

    for (let side of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const x = -15 + i * 10;
        line(
          c,
          [
            [x, side * 8],
            [x + walk - 8, side * (20 + (i % 2) * 4)],
            [x + walk + 2, side * 33],
          ],
          dark,
          2.4,
        );
      }
    ellipse(c, 9, 0, 17, 15, def.color, dark, 2);
    ellipse(c, -12, 0, 12, 11, def.color, dark, 2);
    for (let y of [-5, 0, 5]) ellipse(c, -20, y, 1.5, 1.5, "#eddbb4", null);
  } finally {
    ctx.restore();
  }
}
