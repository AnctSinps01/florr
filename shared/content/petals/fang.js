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

export const order = 13;
export const definition = {
  name: "Fangs",
  zh: "尖牙",
  color: "#eee3c7",
  damage: 24,
  hp: 20,
  reload: 1.8,
  radius: 9,
  description: "尖牙以较快再生换取持续进攻能力，耐久较低。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "fang",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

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
      col || "#f1e7c8",
      BORDER,
      1.5,
    );
    line(
      c,
      [
        [-4, -5],
        [1, -4],
        [2, -1],
      ],
      "#fff9e5",
      1.3,
    );
    oval(c, -5, -6, 2, 2.5, "#bba786", BORDER, 0.8);
  } finally {
    ctx.restore();
  }
}
