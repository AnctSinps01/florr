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
  spokeCount: 6,
  webRadius: 11,
  spokeColor: "#64745a",
  spokeStroke: 1.5,
  ringRadii: [4, 8],
  ringBulge: 0.68,
  ringColor: "#e3e5ce",
  ringStroke: 1.3,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 19;
export const definition = {
  name: "Web",
  zh: "蛛网",
  color: "#d8dce5",
  damage: 7,
  hp: 19,
  reload: 2,
  radius: 11,
  poison: 3.5,
  description: "带毒的蛛丝命中后施加少量持续毒素，自身较脆弱。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "web",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    for (let i = 0; i < ART.spokeCount; i++) {
      const a = (i * TAU) / ART.spokeCount;
      line(
        c,
        [
          [0, 0],
          [Math.cos(a) * ART.webRadius, Math.sin(a) * ART.webRadius],
        ],
        ART.spokeColor,
        ART.spokeStroke,
      );
    }
    for (const r of ART.ringRadii)
      shape(
        c,
        (p) => {
          p.moveTo(r, 0);
          for (let i = 0; i < ART.spokeCount; i++) {
            const a = (i * TAU) / ART.spokeCount,
              b = ((i + 1) * TAU) / ART.spokeCount;
            p.quadraticCurveTo(
              Math.cos((a + b) / 2) * r * ART.ringBulge,
              Math.sin((a + b) / 2) * r * ART.ringBulge,
              Math.cos(b) * r,
              Math.sin(b) * r,
            );
          }
        },
        null,
        col || ART.ringColor,
        ART.ringStroke,
      );
  } finally {
    ctx.restore();
  }
}
