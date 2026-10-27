import { oval, polygon } from "../drawing.js";
import { simpleAntennae } from "./_minimal.js";

// Per-type art config; this file owns every visual value its draw uses.
const ART = Object.freeze({
  ink: "#55604a",
  edge: 1.8,
  fallback: "#b77b58",
  bodyRadius: 23.5,
  headShade: 0.86,
  headCoreX: -6,
  headCoreRadius: 12,
  tailWidth: 1.6,
  antenna: Object.freeze({
    color: "#55604a",
    width: 1.6,
    bend: 0.55,
    rise1: 4,
    rise2: 7,
  }),
  antennaX: -18,
  antennaSpread: 6,
  antennaLength: 20,
  antennaSwayScale: 0.4,
  swayAmp: 2.2,
  swaySpeed: 9,
  segmentWave: 0.72,
  phaseX: 0.023,
  phaseY: 0.017,
});

export const order = 11;
export const definition = {
  name: "Centipede",
  zh: "蜈蚣",
  color: "#b77b58",
  hp: 145,
  damage: 22,
  radius: 30,
  speed: 68,
  aggro: 240,
  xp: 31,
  drops: ["fang", "iris", "pincer"],
};
export const spawns = { jungle: 2, antHell: 1 };

export function drawSegment(
  ctx,
  segmentIndex,
  segmentCount,
  t,
  def,
  phase = 0,
) {
  const c = ctx;
  const index = Number.isFinite(segmentIndex) ? segmentIndex : 0;
  const count = Math.max(1, Number.isFinite(segmentCount) ? segmentCount : 1);
  const time = Number.isFinite(t) ? t : 0;
  const sway =
    Math.sin(time * ART.swaySpeed + phase + index * ART.segmentWave) * ART.swayAmp;
  const col = def?.color || ART.fallback;
  const head = index <= 0;
  const tail = index >= count - 1;
  c.save();
  try {
    oval(
      c,
      0,
      0,
      ART.bodyRadius,
      ART.bodyRadius,
      head ? shadeCentipedeColor(col) : col,
      ART.ink,
      ART.edge,
    );
    if (head) {
      oval(c, ART.headCoreX, 0, ART.headCoreRadius, ART.headCoreRadius, col, null);
      simpleAntennae(
        c,
        ART.antennaX,
        ART.antennaSpread,
        ART.antennaLength,
        sway * ART.antennaSwayScale,
        ART.antenna,
      );
    }
    if (tail)
      polygon(
        c,
        [
          [20, -7],
          [30, 0],
          [20, 7],
        ],
        col,
        ART.ink,
        ART.tailWidth,
      );
    return true;
  } finally {
    c.restore();
  }
}
function shadeCentipedeColor(color) {
  // Keep the head a little darker while preserving arbitrary catalog colors.
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return color;
  const n = parseInt(color.slice(1), 16);
  const r = Math.max(0, ((n >> 16) & 255) * ART.headShade) | 0;
  const g = Math.max(0, ((n >> 8) & 255) * ART.headShade) | 0;
  const b = Math.max(0, (n & 255) * ART.headShade) | 0;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
export const showLabel = (entity) => !(entity.chainIndex > 0);

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  return drawSegment(
    ctx,
    entity.partIndex ?? entity.chainIndex ?? 0,
    entity.partCount ?? entity.chainLength ?? 1,
    time,
    def,
    (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
  );
}

// Type-owned gameplay; the world only knows the lifecycle contracts.
import { initializeMobBody, rebuildMobChain, followMobChains } from "../../mob-bodies.js";
import { reconcileCircleChains } from "../../presentation/linked-circles.js";
export const body = Object.freeze({ count: 7 });
export const presentation = { afterSample: reconcileCircleChains };
export const behavior = {
  initialize({ mob, bounds, nextId }) { return initializeMobBody(mob, bounds, nextId, body); },
  update({ mob }) { return !!mob.chainPrev; },
  steer({ previousAngle, desiredAngle, speed, dt, target, mob }) {
    if (target) return desiredAngle;
    const turn = Math.atan2(Math.sin(desiredAngle - previousAngle), Math.cos(desiredAngle - previousAngle));
    const limit = speed / Math.max(1, mob.radius * 2.5) * dt;
    return previousAngle + Math.max(-limit, Math.min(limit, turn));
  },
  beforeDeath({ mob, entities, time }) {
    const previous = entities.get(mob.chainPrev), next = entities.get(mob.chainNext);
    if (previous) {
      previous.chainNext = null;
      let root = previous;
      const seen = new Set();
      while (root.chainPrev && !seen.has(root.id)) {
        seen.add(root.id);
        const lead = entities.get(root.chainPrev);
        if (!lead) break;
        root = lead;
      }
      rebuildMobChain(root, entities);
    }
    if (next) {
      next.chainPrev = null; next.walkAngle = next.angle; next.walkUntil = time + 2;
      rebuildMobChain(next, entities);
    }
  },
  snapshot({ mob }) {
    return { chainId: mob.chainId, chainIndex: mob.chainIndex, chainLength: mob.chainLength,
      partIndex: mob.partIndex, partCount: mob.partCount };
  },
  constraints({ entities, bounds }) { followMobChains(entities, bounds); },
  countsForPopulation({ mob }) { return !mob.chainPrev; },
};
