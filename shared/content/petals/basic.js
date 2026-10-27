import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  bodyRadius: 9,
  bodyStroke: 1.6,
  highlight: "#ffffffb0",
  highlightRadius: 2,
});

export const order = 0;
export const definition = {
  name: "Basic",
  zh: "基础",
  color: "#fff8e9",
  damage: 14,
  hp: 32,
  reload: 2.1,
  radius: 9,
  description: "可靠的基础花瓣，均衡的伤害与耐久。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "basic",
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
