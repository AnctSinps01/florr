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
  const sway = Math.sin(time * 9 + phase + index * 0.72) * 2.2;
  const col = def?.color || "#b29860";
  const head = index <= 0;
  const tail = index >= count - 1;
  c.save();
  try {
    // Legs sweep toward local +X (backward); all endpoints stay inside the flash-safe bounds.
    for (const s of [-1, 1]) {
      const pairs = head ? 1 : 2;
      for (let leg = 0; leg < pairs; leg++) {
        const rootX = 5 + leg * 5;
        const rootY = s * (10 + leg * 5);
        const kneeX = rootX + 8 + sway * (leg ? -0.35 : 0.35);
        const kneeY = s * (23 + leg * 2);
        const footX = rootX + 17 + sway * (leg ? 0.25 : -0.2);
        const footY = s * (31 + leg * 3);
        line(
          c,
          [
            [rootX, rootY],
            [kneeX, kneeY],
            [footX, footY],
          ],
          "#806344",
          1.8,
        );
      }
    }
    oval(
      c,
      0,
      0,
      24,
      24,
      head ? (col ? shadeCentipedeColor(col) : "#9f6e4e") : col,
      INK,
      1.8,
    );
    oval(c, -7, -8, 5.5, 3.2, "#d9c48e88", null, 1, -0.45);
    if (head) {
      eyes(c, -15, 8, 2.4);
      antennae(c, -17, 9, 24, sway * 0.45, "#6d5b3e");
    }
    if (tail) {
      for (const s of [-1, 1])
        line(
          c,
          [
            [19, s * 5],
            [29, s * (9 + sway * 0.25)],
          ],
          "#6d5b3e",
          1.6,
        );
    }
    return true;
  } finally {
    c.restore();
  }
}
function shadeCentipedeColor(color) {
  // Keep the head a little darker while preserving arbitrary catalog colors.
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return color;
  const n = parseInt(color.slice(1), 16);
  const r = Math.max(0, ((n >> 16) & 255) * 0.86) | 0;
  const g = Math.max(0, ((n >> 8) & 255) * 0.86) | 0;
  const b = Math.max(0, (n & 255) * 0.86) | 0;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
export const showLabel = (entity) => !(entity.chainIndex > 0);

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      m = entity,
      type = "centipede",
      col = def?.color;
    time = Number.isFinite(time) ? time : 0;
    const phase = (m.x || 0) * 0.023 + (m.y || 0) * 0.017,
      walk = Math.sin(time * 8 + phase) * 2.4;
    return drawSegment(
      ctx,
      entity.partIndex ?? entity.chainIndex ?? 0,
      entity.partCount ?? entity.chainLength ?? 1,
      time,
      def,
      (entity.x || 0) * 0.023 + (entity.y || 0) * 0.017,
    );
  } finally {
    ctx.restore();
  }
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
