// Presentation geometry shared by multi-body petals, without content/catalog dependencies.
const positiveCount = value => Number.isSafeInteger(value) && value > 0;

// Stack/inventory `count` is deliberately unrelated to a petal's physical bodies.
// A resolved definition can supply bodyCount; snapshots supply bodyCount/eggCount.
export function resolveBodyCount(definition = {}, entity = {}) {
  for (const value of [entity.bodyCount, entity.eggCount, definition.bodyCount, definition.egg?.count])
    if (positiveCount(value)) return value;
  return 1;
}

// Resolved runtime counts already include bonuses. Inventory stack counts never do.
export function resolvePetalBodyCount(definition = {}, entity = {}, bonuses = {}) {
  for (const value of [entity.bodyCount, entity.eggCount])
    if (positiveCount(value)) return value;
  const base = resolveBodyCount(definition),
    extra = Number.isSafeInteger(bonuses.duplicateBonus) && bonuses.duplicateBonus > 0
      ? bonuses.duplicateBonus : 0,
    count = base >= 2 ? base + extra : base;
  return positiveCount(count) ? count : base;
}

// Unit centers start at twelve o'clock. Artwork owns each body's radius;
// layout uses the configured orbit distance directly, including overlaps.
export function radialBodyLayout(count, { orbitRadius }) {
  if (!positiveCount(count)) throw new RangeError("body count must be a positive safe integer");
  if (!Number.isFinite(orbitRadius) || orbitRadius < 0)
    throw new RangeError("radial body layout requires a finite nonnegative orbit radius");
  const orbit = count === 1 ? 0 : orbitRadius;
  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + Math.PI * 2 * index / count;
    return { x: count === 1 ? 0 : Math.cos(angle) * orbit,
      y: count === 1 ? 0 : Math.sin(angle) * orbit, angle };
  });
}

export function drawRadialBodies(ctx, count, geometry, drawBody) {
  const poses = radialBodyLayout(count, geometry);
  // Paint the twelve-o'clock body last so it stays in front of overlaps.
  for (let i = 1; i <= poses.length; i++) {
    const pose = poses[i % poses.length];
    ctx.save();
    try {
      ctx.translate(pose.x, pose.y);
      drawBody(ctx, pose);
    } finally { ctx.restore(); }
  }
}
