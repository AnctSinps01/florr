import { ellipse } from "../drawing.js";
import { drawRadialBodies, resolveBodyCount } from "../../presentation/multi-body.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  bodyRx: 7.5,
  bodyRy: 10.5,
  cardOrbitRadius: 7.2,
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
  damage: 0,
  hp: 1,
  reload: 15,
  radius: 10,
  egg: { count: 1, mob: "beetle" },
  description: "单枚甲虫蛋独立存在；受到伤害时破壳孵化为同阶低一级的甲虫。",
};

export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      col = def.color;
    c.lineWidth = ART.strokeWidth;
    const drawBody = body => {
      ellipse(body, 0, 0, ART.bodyRx, ART.bodyRy, col, ART.borderColor, ART.bodyStroke);
      ellipse(body, -2, -3, ART.highlightRx, ART.highlightRy, ART.highlight, null);
    };
    if (entity.ring === true) drawBody(c);
    else drawRadialBodies(c, resolveBodyCount(def, entity), {
      orbitRadius: ART.cardOrbitRadius,
    }, drawBody);
  } finally {
    ctx.restore();
  }
}
