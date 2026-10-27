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

export const order = 12;
export const definition = {
  name: "Crab",
  zh: "螃蟹",
  color: "#da8668",
  hp: 155,
  damage: 22,
  radius: 29,
  speed: 40,
  aggro: 190,
  xp: 28,
  drops: ["shell", "claw", "sand"],
};
export const spawns = { ocean: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "crab",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;

    // Four paired legs attach along the broad Y sides and sweep backward toward +X.
    const velocity = Math.hypot(m.vx || 0, m.vy || 0);
    const gaitStrength =
      time === 0 ? 0 : 0.18 + Math.min(1, velocity / 32) * 0.82;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const rootX = 5 - i * 3,
          rootY = s * (9 + i * 4);
        const gaitPhase =
          time * 10 + phase + i * Math.PI + (s < 0 ? Math.PI : 0);
        const stride = Math.sin(gaitPhase) * 5 * gaitStrength;
        const lift = Math.max(0, Math.cos(gaitPhase)) * 4 * gaitStrength;
        const kneeX = rootX + 9 + stride * 0.6;
        const kneeY = s * (19 + i * 2 - lift * 0.35);
        const footX = rootX + 18 + stride;
        const footY = s * (29 + i * 1.5 - lift);
        line(
          c,
          [
            [rootX, rootY],
            [kneeX, kneeY],
            [footX, footY],
          ],
          "#8d644e",
          3,
        );
        line(
          c,
          [
            [rootX, rootY],
            [kneeX, kneeY],
            [footX, footY],
          ],
          col || "#cc8a6c",
          1.8,
        );
      }
      // Front claws remain on the -X face and mirror across the body.
      line(
        c,
        [
          [-10, s * 10],
          [-20, s * 16],
          [-29, s * 15],
        ],
        INK,
        7,
      );
      line(
        c,
        [
          [-10, s * 10],
          [-20, s * 16],
          [-29, s * 15],
        ],
        col || "#cc8a6c",
        4.7,
      );
      shape(
        c,
        (p) => {
          p.moveTo(-27, s * 17);
          p.bezierCurveTo(-37, s * 25, -44, s * 18, -40, s * 10);
          p.lineTo(-34, s * 15);
          p.lineTo(-31, s * 9);
          p.quadraticCurveTo(-25, s * 11, -27, s * 17);
          p.closePath();
        },
        col || "#d99373",
        INK,
        1.8,
      );
    }
    oval(c, 0, 0, 17, 24, col || "#d99373", INK, 2.3);
    shape(
      c,
      (p) => {
        p.moveTo(-11, -13);
        p.quadraticCurveTo(-4, -19, 3, -16);
      },
      null,
      "#edb396",
      2,
    );
    for (const s of [-1, 1]) {
      line(
        c,
        [
          [-9, s * 7],
          [-14, s * 9],
        ],
        INK,
        2.2,
      );
      oval(c, -15, s * 9, 3.1, 3.1, "#eee3bb", INK, 1.2);
      oval(c, -15.8, s * 9, 1.3, 1.6, INK, null);
    }
  } finally {
    ctx.restore();
  }
}
