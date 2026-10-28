import { ellipse } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  cardRadius: 4.1,
  ringRadius: 8,
  bodyStroke: 1.4,
  highlight: "#faf2dc",
  highlightRx: 1.6,
  highlightRy: 2,
});

export const order = 7;
export const definition = {
  name: "Ant Egg",
  zh: "蚂蚁蛋",
  color: "#e9d9ba",
  damage: 19,
  hp: 48,
  reload: 15,
  radius: 11,
  egg: { count: 4, mob: "ant", popDelay: 0.7 },
  description: "四枚蚂蚁蛋独立孵化；孵化后变成同阶低一级的蚂蚁。",
};

// 卡面画四枚圆蛋；环上每个充能只画一枚蛋。
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      col = def.color,
      ring = entity.ring === true;
    c.lineWidth = ART.strokeWidth;
    if (ring) {
      ellipse(c, 0, 0, ART.ringRadius, ART.ringRadius, col, ART.borderColor, ART.bodyStroke);
      ellipse(c, -2, -3, ART.highlightRx, ART.highlightRy, ART.highlight, null);
      return;
    }
    const count = Math.max(1, Math.floor(def.egg?.count || 4));
    if (count <= 1) {
      ellipse(c, 0, 0, ART.ringRadius, ART.ringRadius, col, ART.borderColor, ART.bodyStroke);
      ellipse(c, -2, -3, ART.highlightRx, ART.highlightRy, ART.highlight, null);
      return;
    }
    const columns = count >= 4 ? 2 : count,
      rows = Math.ceil(count / columns),
      gap = 8.4,
      startX = -((columns - 1) * gap) / 2,
      startY = -((rows - 1) * gap) / 2;
    for (let i = 0; i < count; i++) {
      const x = startX + (i % columns) * gap,
        y = startY + Math.floor(i / columns) * gap;
      ellipse(c, x, y, ART.cardRadius, ART.cardRadius, col, ART.borderColor, ART.bodyStroke);
      ellipse(c, x - 1.2, y - 1.4, 1.2, 1.5, ART.highlight, null);
    }
  } finally {
    ctx.restore();
  }
}
