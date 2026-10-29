import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  rotation: -0.5,
  bodyRx: 6,
  bodyRy: 11,
  bodyStroke: 1.5,
  vein: "#609849",
  veinStroke: 1,
});

export const order = 5;
export const definition = {
  name: "Leaf",
  zh: "叶片",
  color: "#90d36b",
  damage: 10,
  hp: 30,
  reload: 2.2,
  radius: 10,
  heal: 1.2,
  speed: 8,
  // 0..7为普通至超级，8由唯一/永恒共用；各阶可独立调整。
  speedTable: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9]),
  description: "轻微治疗并提高移动速度。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "leaf",
      col = p.color,
      border = ART.borderColor;
    c.lineWidth = ART.strokeWidth;

    c.rotate(ART.rotation);
    ellipse(c, 0, 0, ART.bodyRx, ART.bodyRy, col, border, ART.bodyStroke);
    line(
      c,
      [
        [0, 8],
        [0, -8],
      ],
      ART.vein,
      ART.veinStroke,
    );
  } finally {
    ctx.restore();
  }
}
