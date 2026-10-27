import { TAU, ellipse, legacyLine as line } from "../drawing.js";

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  petalCount: 5,
  petalOffsetY: -4.5,
  petalRx: 5,
  petalRy: 6,
  petalStroke: 1.3,
  coreRadius: 3.5,
  coreColor: "#ffd7aa",
});

export const order = 3;
export const definition = {
  name: "Rose",
  zh: "玫瑰",
  color: "#f48b9c",
  damage: 6,
  hp: 24,
  reload: 3,
  radius: 10,
  heal: 2.8,
  description: "每秒恢复生命，进攻姿态时治疗减半。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "rose",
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
