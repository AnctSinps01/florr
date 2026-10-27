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
  fallbackBody: "#e58e82",
  border: "#64745a",
  outlineStroke: 4.5,
  branchStroke: 2.7,
  baseRx: 5,
  baseRy: 1.5,
  baseStroke: 1,
  phaseX: 0.023,
  phaseY: 0.017,
  bobSpeed: 8,
  bobAmplitude: 2.4,
});

export const order = 11;
export const definition = {
  name: "Coral",
  zh: "珊瑚",
  color: "#f28b7b",
  damage: 18,
  hp: 52,
  reload: 3.2,
  radius: 11,
  bonusHp: 10,
  description: "结实的珊瑚提供少量生命上限，再生需要一些时间。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "coral",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * ART.phaseX + (m.y || 0) * ART.phaseY,
      walk = Math.sin(time * ART.bobSpeed + phase) * ART.bobAmplitude;

    const branches = [
      [
        [0, 8],
        [0, -8],
      ],
      [
        [0, 2],
        [-6, -2],
        [-7, -7],
      ],
      [
        [1, 0],
        [7, -3],
        [8, -8],
      ],
      [
        [-5, -2],
        [-9, -2],
      ],
      [
        [1, 6],
        [7, 3],
        [9, 0],
      ],
    ];
    for (const b of branches) line(c, b, ART.border, ART.outlineStroke);
    for (const b of branches)
      line(c, b, col || ART.fallbackBody, ART.branchStroke);
    oval(
      c,
      0,
      9,
      ART.baseRx,
      ART.baseRy,
      col || ART.fallbackBody,
      ART.border,
      ART.baseStroke,
    );
  } finally {
    ctx.restore();
  }
}
