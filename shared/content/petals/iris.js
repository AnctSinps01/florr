import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  petalCount: 5,
  petalOffsetY: -4.5,
  petalRx: 5,
  petalRy: 6,
  petalStroke: 1.3,
  coreColor: "#e5d49a",
  coreRadius: 3.5,
});

export const order = 8;
export const definition = {
  name: "Iris",
  zh: "鸢尾",
  color: "#aa87d9",
  damage: 11,
  hp: 21,
  reload: 2.8,
  radius: 10,
  poison: 7,
  description: "命中后施加持续三秒的毒素。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "iris",
      col = p.color,
      border = ART.borderColor;
    c.lineWidth = ART.strokeWidth;

    for (let i = 0; i < ART.petalCount; i++) {
      c.save();
      c.rotate((i * TAU) / ART.petalCount);
      ellipse(
        c,
        0,
        ART.petalOffsetY,
        ART.petalRx,
        ART.petalRy,
        col,
        border,
        ART.petalStroke,
      );
      c.restore();
    }
    ellipse(c, 0, 0, ART.coreRadius, ART.coreRadius, ART.coreColor, null);
  } finally {
    ctx.restore();
  }
}
