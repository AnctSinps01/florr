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
  fallbackBody: "#dc7a9c",
  border: "#64745a",
  petalCount: 9,
  layerCount: 2,
  layerRotation: 0.34,
  outerRingRadius: 6.7,
  innerRingRadius: 3.8,
  outerPetalRx: 4.4,
  outerPetalRy: 2.6,
  innerPetalRx: 3.7,
  innerPetalRy: 2.1,
  innerPetal: "#f7b4bf",
  petalStroke: 0.9,
  centerColor: "#efd18b",
  centerRadius: 2.5,
  centerStroke: 0.8,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 15;
export const definition = {
  name: "Dahlia",
  zh: "大丽花",
  color: "#d982b6",
  damage: 4,
  hp: 18,
  reload: 3.6,
  radius: 11,
  heal: 3.6,
  description: "提供充沛治疗，但较为脆弱，破碎后再生缓慢。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "dahlia",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    for (let layer = 0; layer < ART.layerCount; layer++)
      for (let i = 0; i < ART.petalCount; i++) {
        const a = (i * TAU) / ART.petalCount + layer * ART.layerRotation,
          r = layer ? ART.innerRingRadius : ART.outerRingRadius;
        oval(
          c,
          Math.cos(a) * r,
          Math.sin(a) * r,
          layer ? ART.innerPetalRx : ART.outerPetalRx,
          layer ? ART.innerPetalRy : ART.outerPetalRy,
          layer ? ART.innerPetal : col || ART.fallbackBody,
          ART.border,
          ART.petalStroke,
          a,
        );
      }
    oval(
      c,
      0,
      0,
      ART.centerRadius,
      ART.centerRadius,
      ART.centerColor,
      ART.border,
      ART.centerStroke,
    );
  } finally {
    ctx.restore();
  }
}
