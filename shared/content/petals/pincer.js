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
  fallbackBody: "#cf8669",
  border: "#64745a",
  bodyStroke: 1.4,
  seam: "#9b654f",
  seamStroke: 1.1,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 18;
export const definition = {
  name: "Pincer",
  zh: "毒钳",
  color: "#a68cbd",
  damage: 17,
  hp: 26,
  reload: 3.4,
  radius: 10,
  poison: 5,
  description: "毒钳兼具直接伤害和持续三秒的毒素，再生较慢。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "pincer",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    shape(
      c,
      (p) => {
        p.moveTo(-5, 9);
        p.lineTo(-7, 0);
        p.bezierCurveTo(-13, -5, -7, -11, -2, -10);
        p.lineTo(-4, -3);
        p.lineTo(0, -1);
        p.lineTo(5, -10);
        p.bezierCurveTo(13, -4, 10, 3, 4, 4);
        p.lineTo(4, 9);
        p.closePath();
      },
      col || ART.fallbackBody,
      ART.border,
      ART.bodyStroke,
    );
    line(
      c,
      [
        [-2, 3],
        [3, 1],
        [5, -4],
      ],
      ART.seam,
      ART.seamStroke,
    );
  } finally {
    ctx.restore();
  }
}
