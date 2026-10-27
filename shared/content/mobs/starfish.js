import { oval, shape } from "../drawing.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 2.2,
  fallback: "#edb18a",
  armOuter: 24,
  armInner: 9.5,
  armWave: 0.4,
  armWaveSpeed: 2,
  phaseX: 0.023,
  phaseY: 0.017,
  center: "#f8dcc2",
  centerRadius: 4,
});

export const order = 13;
export const definition = {
  name: "Starfish",
  zh: "海星",
  color: "#edb18a",
  hp: 100,
  damage: 14,
  radius: 27,
  speed: 28,
  aggro: 150,
  xp: 21,
  drops: ["coral", "shell", "rose"],
};
export const spawns = { ocean: 3 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      col = def?.color || ART.fallback,
      points = [];

    for (let i = 0; i < 10; i++) {
      const a = Math.PI + (i * Math.PI) / 5,
        r =
          i % 2
            ? ART.armInner
            : ART.armOuter + Math.sin(t * ART.armWaveSpeed + phase + i) * ART.armWave;
      points.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    shape(
      c,
      (p) => {
        p.moveTo(
          (points[0][0] + points[9][0]) / 2,
          (points[0][1] + points[9][1]) / 2,
        );
        for (let i = 0; i < 10; i++) {
          const next = points[(i + 1) % 10];
          p.quadraticCurveTo(
            ...points[i],
            (points[i][0] + next[0]) / 2,
            (points[i][1] + next[1]) / 2,
          );
        }
        p.closePath();
      },
      col,
      ART.ink,
      ART.edge,
    );
    oval(c, 0, 0, ART.centerRadius, ART.centerRadius, ART.center, null);
  } finally {
    ctx.restore();
  }
}
