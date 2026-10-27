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

export const order = 15;
export const definition = {
  name: "Sponge",
  zh: "海绵",
  color: "#dfc96f",
  hp: 200,
  damage: 12,
  radius: 33,
  speed: 0,
  aggro: 0,
  xp: 26,
  drops: ["coral", "pearl", "shell"],
};
export const spawns = { ocean: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "sponge",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    shape(
      c,
      (p) => {
        p.moveTo(-20, 12);
        p.bezierCurveTo(-28, 0, -22, -20, -13, -20);
        p.quadraticCurveTo(-5, -28, 3, -20);
        p.bezierCurveTo(21, -26, 29, -7, 21, 2);
        p.bezierCurveTo(29, 19, 11, 26, 1, 21);
        p.quadraticCurveTo(-12, 27, -20, 12);
        p.closePath();
      },
      col || "#d8c278",
      "#7f8050",
      2,
    );
    for (const [x, y, rx, ry] of [
      [-13, -10, 4, 5],
      [2, -14, 5, 3.8],
      [14, -4, 4, 5],
      [-3, 1, 5, 6],
      [-14, 10, 3, 4],
      [8, 13, 4.5, 3],
      [16, 7, 1.7, 2],
      [-5, 16, 1.8, 2],
    ]) {
      oval(c, x, y, rx, ry, "#9b9258", "#b5a466", 1.5);
      oval(c, x + 0.5, y + 1.2, rx * 0.55, ry * 0.55, "#7a7c4e", null);
    }
  } finally {
    ctx.restore();
  }
}
