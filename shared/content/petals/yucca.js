import {
  TAU,
  INK,
  BORDER,
  shape,
  oval,
  line,
  polygon,
  eyes,
  antennae,
} from "../drawing.js";

const ART = Object.freeze({
  fallbackBody: "#8da967",
  border: "#64745a",
  bladeStroke: 1,
  bladeCount: 7,
  bladeLength: 11,
  bladeBaseRadius: 2.5,
  bladeSpread: 1,
  coreRadius: 3,
  coreColor: "#e9dfb7",
  coreStroke: 1,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 16;
export const definition = {
  name: "Yucca",
  zh: "丝兰",
  color: "#d2dfaa",
  damage: 5,
  hp: 9,
  reload: 1.7,
  radius: 9,
  heal: 2,
  description: "纤细的丝兰持续恢复生命，耐久很低但再生较快。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "yucca",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    for (let i = 0; i < ART.bladeCount; i++) {
      const a = (i * TAU) / ART.bladeCount;
      polygon(
        c,
        [
          [
            Math.cos(a + ART.bladeSpread) * ART.bladeBaseRadius,
            Math.sin(a + ART.bladeSpread) * ART.bladeBaseRadius,
          ],
          [
            Math.cos(a) * ART.bladeLength,
            Math.sin(a) * ART.bladeLength,
          ],
          [
            Math.cos(a - ART.bladeSpread) * ART.bladeBaseRadius,
            Math.sin(a - ART.bladeSpread) * ART.bladeBaseRadius,
          ],
        ],
        col || ART.fallbackBody,
        ART.border,
        ART.bladeStroke,
      );
    }
    oval(
      c,
      0,
      0,
      ART.coreRadius,
      ART.coreRadius,
      ART.coreColor,
      ART.border,
      ART.coreStroke,
    );
  } finally {
    ctx.restore();
  }
}
