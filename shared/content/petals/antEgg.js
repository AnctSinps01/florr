import { ellipse } from "../drawing.js";
import { drawRadialBodies, resolveBodyCount } from "../../presentation/multi-body.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  cardRadius: 6.3,
  cardOrbitRadius: 6.3,
  ringRadius: 10,
  bodyStroke: 1.4,
  highlight: "#faf2dc",
  highlightRx: 1.6,
  highlightRy: 2,
});

// Single base count; resolved bodyCount may override it for future bonuses.
const BASE_BODY_COUNT = 4;

export const order = 7;
export const definition = {
  name: "Ant Egg",
  zh: "蚂蚁蛋",
  color: "#e9d9ba",
  damage: 19,
  hp: 48,
  reload: 15,
  radius: 13,
  egg: { count: BASE_BODY_COUNT, mob: "ant", popDelay: 0.7 },
  description: "多枚蚂蚁蛋独立孵化；孵化后变成同阶低一级的蚂蚁。",
};

// Cards use the resolved body count; every physical ring charge draws one egg.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    ctx.lineWidth = ART.strokeWidth;
    if (entity.ring === true) {
      ellipse(ctx, 0, 0, ART.ringRadius, ART.ringRadius, def.color, ART.borderColor, ART.bodyStroke);
      ellipse(ctx, -2, -3, ART.highlightRx, ART.highlightRy, ART.highlight, null);
      return;
    }
    drawRadialBodies(ctx, resolveBodyCount(def, entity), {
      orbitRadius: ART.cardOrbitRadius,
    }, c => {
      ellipse(c, 0, 0, ART.cardRadius, ART.cardRadius, def.color, ART.borderColor, ART.bodyStroke);
      ellipse(c, -1.2, -1.4, 1.2, 1.5, ART.highlight, null);
    });
  } finally { ctx.restore(); }
}
