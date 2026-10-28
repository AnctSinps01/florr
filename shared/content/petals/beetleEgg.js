import { ellipse } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  bodyRx: 7.5,
  bodyRy: 10.5,
  bodyStroke: 1.4,
  highlight: "#faf2dc",
  highlightRx: 1.8,
  highlightRy: 2.4,
});

export const order = 8;
export const definition = {
  name: "Beetle Egg",
  zh: "甲虫蛋",
  color: "#e6d6b8",
  damage: 19,
  hp: 48,
  reload: 15,
  radius: 10,
  egg: { count: 1, mob: "beetle", popDelay: 0.7 },
  description: "单枚甲虫蛋；孵化后变成同阶低一级的甲虫。",
};

export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      col = def.color;
    c.lineWidth = ART.strokeWidth;
    ellipse(c, 0, 0, ART.bodyRx, ART.bodyRy, col, ART.borderColor, ART.bodyStroke);
    ellipse(c, -2, -3, ART.highlightRx, ART.highlightRy, ART.highlight, null);
  } finally {
    ctx.restore();
  }
}
