import { shape } from "../drawing.js";
import { limb } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  bell: "#cbbcead6",
  accent: "#8a76b0",
  bellEdge: 2,
  tentacleWidth: 1.8,
  tentacleCount: 4,
  tentacleTop: -14,
  tentacleGap: 9.3,
  swayAmp: 3,
  swaySpeed: 2.5,
  tentacleSway: Object.freeze({ shoulder: 0.4, middle: 1, tip: 0.5 }),
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 14;
export const definition = {
  name: "Jellyfish",
  zh: "水母",
  color: "#b9a7dd",
  hp: 78,
  damage: 24,
  radius: 27,
  speed: 36,
  aggro: 220,
  xp: 26,
  drops: ["iris", "pearl", "web"],
};
export const spawns = { ocean: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY;

    for (let i = 0; i < ART.tentacleCount; i++) {
      const y = ART.tentacleTop + i * ART.tentacleGap,
        sway = Math.sin(t * ART.swaySpeed + phase + i) * ART.swayAmp;
      limb(
        c,
        [
          [2, y],
          [10, y + sway * ART.tentacleSway.shoulder],
          [19, y + sway * ART.tentacleSway.middle],
          [26, y + sway * ART.tentacleSway.tip],
        ],
        ART.accent,
        ART.tentacleWidth,
      );
    }

    shape(
      c,
      (p) => {
        p.moveTo(2, -20);
        p.bezierCurveTo(-25, -20, -25, 20, 2, 20);
        p.quadraticCurveTo(8, 14, 3, 10);
        p.quadraticCurveTo(9, 5, 4, 0);
        p.quadraticCurveTo(9, -5, 3, -10);
        p.quadraticCurveTo(8, -15, 2, -20);
        p.closePath();
      },
      ART.bell,
      ART.accent,
      ART.bellEdge,
    );
  } finally {
    ctx.restore();
  }
}
