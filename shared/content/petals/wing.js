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

export const order = 20;
export const definition = {
  name: "Wing",
  zh: "翅翼",
  color: "#bfdfeb",
  damage: 6,
  hp: 14,
  reload: 1.9,
  radius: 9,
  spin: 0.09,
  speed: 5,
  description: "轻薄翅翼略微提高移动与旋转速度，伤害和耐久较低。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "wing",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    shape(
      c,
      (p) => {
        p.moveTo(-7, 8);
        p.bezierCurveTo(-12, -1, -6, -12, 6, -10);
        p.bezierCurveTo(13, -8, 9, 0, -7, 8);
        p.closePath();
      },
      col || "#e1eddf",
      BORDER,
      1.3,
    );
    line(
      c,
      [
        [-7, 8],
        [0, -1],
        [6, -7],
      ],
      "#91ab96",
      1,
    );
    line(
      c,
      [
        [-2, 1],
        [-4, -5],
      ],
      "#91ab96",
      0.8,
    );
    line(
      c,
      [
        [1, -2],
        [7, -2],
      ],
      "#91ab96",
      0.8,
    );
  } finally {
    ctx.restore();
  }
}
