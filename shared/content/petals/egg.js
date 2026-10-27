import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  bodyRx: 8,
  bodyRy: 11,
  bodyStroke: 1.4,
  highlight: "#faf2dc",
  highlightRx: 2,
  highlightRy: 3,
});

export const order = 7;
export const definition = {
  name: "Egg",
  zh: "虫卵",
  color: "#e9d9ba",
  damage: 19,
  hp: 48,
  reload: 2.7,
  radius: 11,
  description: "结实的椭圆形花瓣。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "egg",
      col = p.color,
      border = ART.borderColor;
    c.lineWidth = ART.strokeWidth;

    ellipse(c, 0, 0, ART.bodyRx, ART.bodyRy, col, border, ART.bodyStroke);
    ellipse(c, -2, -3, ART.highlightRx, ART.highlightRy, ART.highlight, null);
  } finally {
    ctx.restore();
  }
}
