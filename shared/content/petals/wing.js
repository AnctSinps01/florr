import { shape, line } from "../drawing.js";

const ART = Object.freeze({
  fallbackBody: "#e1eddf",
  border: "#64745a",
  bodyStroke: 1.3,
  veinColor: "#91ab96",
  veinStroke: 1,
  veinFineStroke: 0.8,
});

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
  // 0..7为普通至超级，8由唯一/永恒共用；两张表独立调整。
  spinTable: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9]),
  speed: 5,
  speedTable: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9]),
  description: "轻薄翅翼略微提高移动与旋转速度，伤害和耐久较低。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, _entity, _time, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      col = def?.color;

    shape(
      c,
      (p) => {
        p.moveTo(-7, 8);
        p.bezierCurveTo(-12, -1, -6, -12, 6, -10);
        p.bezierCurveTo(13, -8, 9, 0, -7, 8);
        p.closePath();
      },
      col || ART.fallbackBody,
      ART.border,
      ART.bodyStroke,
    );
    line(
      c,
      [
        [-7, 8],
        [0, -1],
        [6, -7],
      ],
      ART.veinColor,
      ART.veinStroke,
    );
    line(
      c,
      [
        [-2, 1],
        [-4, -5],
      ],
      ART.veinColor,
      ART.veinFineStroke,
    );
    line(
      c,
      [
        [1, -2],
        [7, -2],
      ],
      ART.veinColor,
      ART.veinFineStroke,
    );
  } finally {
    ctx.restore();
  }
}
