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
  fallbackBody: "#eeeade",
  border: "#64745a",
  band: "#b9cddd",
  accentBand: "#efd4dd",
  highlight: "#fffdf2",
  glint: "#f9f2e9",
  bodyRadius: 9.7,
  bodyStroke: 1.5,
  bandRadius: 7.1,
  bandStart: 0.15,
  bandEnd: 1.9,
  bandStroke: 2.7,
  accentBandRadius: 7.4,
  accentBandStart: 2.4,
  accentBandEnd: 4.5,
  accentBandStroke: 2.2,
  highlightRx: 3.7,
  highlightRy: 2.8,
  highlightStroke: 1,
  highlightAngle: -0.5,
  glintRx: 1.6,
  glintRy: 1.3,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 14;
export const definition = {
  name: "Pearl",
  zh: "珍珠",
  color: "#e9f3f0",
  damage: 3,
  hp: 38,
  reload: 4.2,
  radius: 10,
  bonusHp: 18,
  heal: 1.3,
  description: "温润的珍珠增加生命上限并缓慢治疗，攻击力很低。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "pearl",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    oval(
      c,
      0,
      0,
      ART.bodyRadius,
      ART.bodyRadius,
      col || ART.fallbackBody,
      ART.border,
      ART.bodyStroke,
    );
    shape(
      c,
      (p) => p.arc(0, 0, ART.bandRadius, ART.bandStart, ART.bandEnd),
      null,
      ART.band,
      ART.bandStroke,
    );
    shape(
      c,
      (p) =>
        p.arc(
          0,
          0,
          ART.accentBandRadius,
          ART.accentBandStart,
          ART.accentBandEnd,
        ),
      null,
      ART.accentBand,
      ART.accentBandStroke,
    );
    oval(
      c,
      -3,
      -3.5,
      ART.highlightRx,
      ART.highlightRy,
      ART.highlight,
      null,
      ART.highlightStroke,
      ART.highlightAngle,
    );
    oval(c, 3.5, 3, ART.glintRx, ART.glintRy, ART.glint, null);
  } finally {
    ctx.restore();
  }
}
