import { TAU, ellipse, legacyLine as line } from "../drawing.js";

export const order = 8;
export const definition = {
  name: "Queen Ant",
  zh: "蚁后",
  color: "#b87c54",
  hp: 900,
  damage: 36,
  radius: 52,
  speed: 30,
  aggro: 330,
  xp: 200,
  drops: ["egg", "rose", "rock"],
  boss: true,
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

    const queen = m.type === "queen";
    for (let side of [-1, 1])
      for (let i = 0; i < 3; i++) {
        const x = -12 + i * 12;
        line(
          c,
          [
            [x, side * 6],
            [x + walk - 4, side * 17],
            [x + walk + 5, side * 24],
          ],
          dark,
          2,
        );
      }

    ellipse(c, 3, -13, 19, 9, "#f9efd58a", "#c9b58b", 1);
    ellipse(c, 3, 13, 19, 9, "#f9efd58a", "#c9b58b", 1);

    ellipse(c, 15, 0, 22, 15, def.color, dark, 2);
    ellipse(c, -5, 0, 9, 8, def.color, dark, 2);
    ellipse(c, -19, 0, 11, 11, def.color, dark, 2);
    for (const side of [-1, 1]) {
      line(
        c,
        [
          [-23, side * 6],
          [-31, side * 12],
          [-34, side * 8],
        ],
        dark,
        1.7,
      );
      ellipse(c, -24, side * 4, 1.7, 1.7, "#fff0cc", null);
    }

    c.fillStyle = "#f0ce6b";
    c.beginPath();
    c.moveTo(-26, -9);
    c.lineTo(-29, -19);
    c.lineTo(-22, -16);
    c.lineTo(-19, -23);
    c.lineTo(-15, -16);
    c.lineTo(-9, -20);
    c.lineTo(-12, -9);
    c.fill();
  } finally {
    ctx.restore();
  }
}

export const encounters = [{ id: "boss", rarity: 3, position: { x: 5520, y: 2200 }, respawn: { x: 5500, y: 2100 } }];
