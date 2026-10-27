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
  fallbackBody: "#e9c6ac",
  border: "#64745a",
  bodyStroke: 1.4,
  ribColor: "#b4917c",
  ribStroke: 0.9,
  hingeColor: "#f1d6b6",
  hingeRx: 3.5,
  hingeRy: 2,
  hingeStroke: 1,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 10;
export const definition = {
  name: "Shell",
  zh: "贝壳",
  color: "#eacbb1",
  damage: 11,
  hp: 118,
  reload: 4.6,
  radius: 12,
  description: "坚厚的贝壳拥有出色耐久，但伤害较低且再生缓慢。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "shell",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    shape(
      c,
      (p) => {
        p.moveTo(-3, 9);
        p.bezierCurveTo(-15, 1, -9, -11, -3, -9);
        p.bezierCurveTo(1, -13, 5, -9, 6, -7);
        p.bezierCurveTo(13, -6, 12, 3, 3, 9);
        p.closePath();
      },
      col || ART.fallbackBody,
      ART.border,
      ART.bodyStroke,
    );
    for (const x of [-7, -3, 2, 7])
      shape(
        c,
        (p) => {
          p.moveTo(0, 8);
          p.quadraticCurveTo(x, 0, x, -6);
        },
        null,
        ART.ribColor,
        ART.ribStroke,
      );
    oval(
      c,
      0,
      8,
      ART.hingeRx,
      ART.hingeRy,
      ART.hingeColor,
      ART.border,
      ART.hingeStroke,
    );
  } finally {
    ctx.restore();
  }
}
