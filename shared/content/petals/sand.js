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
  fallbackBody: "#dfca8e",
  border: "#64745a",
  bodyStroke: 1.4,
  speck: "#b99e65",
  highlight: "#f8e6b3",
  highlightStroke: 1.4,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 9;
export const definition = {
  name: "Sand",
  zh: "沙粒",
  color: "#e8d29b",
  damage: 5,
  hp: 12,
  reload: 0.65,
  radius: 6,
  description: "细小而脆弱的沙粒，破碎后能很快再生。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "sand",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    polygon(
      c,
      [
        [-10, 6],
        [-7, -3],
        [-2, -7],
        [5, -5],
        [10, 5],
        [4, 9],
        [-4, 9],
      ],
      col || ART.fallbackBody,
      ART.border,
      ART.bodyStroke,
    );
    for (const [x, y, r] of [
      [-5, 3, 1.5],
      [1, -2, 1.8],
      [5, 4, 1.4],
      [-1, 6, 1],
    ])
      oval(c, x, y, r, r, ART.speck, null);
    line(
      c,
      [
        [-5, -1],
        [-2, -4],
        [2, -3],
      ],
      ART.highlight,
      ART.highlightStroke,
    );
  } finally {
    ctx.restore();
  }
}
