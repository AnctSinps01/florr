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
  fallbackBody: "#bc9b71",
  border: "#64745a",
  bodyStroke: 1.5,
  ridge: "#dfc69a",
  ridgeStroke: 1.3,
  crease: "#796849",
  creaseStroke: 1,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 12;
export const definition = {
  name: "Claw",
  zh: "螯钳",
  color: "#d97557",
  damage: 33,
  hp: 15,
  reload: 2.9,
  radius: 11,
  description: "锋利的螯钳造成高额伤害，自身却很容易破碎。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "claw",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    shape(
      c,
      (p) => {
        p.moveTo(-6, -8);
        p.quadraticCurveTo(12, -7, 5, 3);
        p.quadraticCurveTo(1, 8, -5, 11);
        p.quadraticCurveTo(0, 2, -3, -1);
        p.quadraticCurveTo(-8, -3, -6, -8);
        p.closePath();
      },
      col || ART.fallbackBody,
      ART.border,
      ART.bodyStroke,
    );
    line(
      c,
      [
        [-4, -5],
        [1, -4],
        [2, -1],
      ],
      ART.ridge,
      ART.ridgeStroke,
    );
    line(
      c,
      [
        [-5, -4],
        [-2, -1],
      ],
      ART.crease,
      ART.creaseStroke,
    );
  } finally {
    ctx.restore();
  }
}
