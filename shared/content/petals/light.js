import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  bodyRadius: 4.5,
  bodyStroke: 1.6,
  highlight: "#ffffffb0",
  highlightRadius: 2,
});

export const order = 1;
export const definition = {
  name: "Light",
  zh: "轻盈",
  color: "#ffffff",
  damage: 8,
  hp: 17,
  reload: 1.1,
  radius: 7,
  bodyCount: 5,
  bodyOrbitRadius: 8,
  spin: 0.14,
  // 0..7为普通至超级，8由唯一/永恒共用；各阶可独立调整。
  spinTable: Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9]),
  description: "快速再生，并提高花瓣旋转速度。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "light",
      col = p.color,
      border = ART.borderColor;
    c.lineWidth = ART.strokeWidth;

    ellipse(
      c,
      0,
      0,
      ART.bodyRadius,
      ART.bodyRadius,
      col,
      border,
      ART.bodyStroke,
    );
    ellipse(
      c,
      -2,
      -3,
      ART.highlightRadius,
      ART.highlightRadius,
      ART.highlight,
      null,
    );
  } finally {
    ctx.restore();
  }
}
