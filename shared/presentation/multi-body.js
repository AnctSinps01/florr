// Presentation geometry shared by multi-body petals, without content/catalog dependencies.
const positiveCount = value => Number.isSafeInteger(value) && value > 0;

// Stack/inventory `count` is deliberately unrelated to a petal's physical bodies.
// A resolved definition can supply bodyCount; snapshots supply bodyCount/eggCount.
export function resolveBodyCount(definition = {}, entity = {}) {
  for (const value of [entity.bodyCount, entity.eggCount, definition.bodyCount, definition.egg?.count])
    if (positiveCount(value)) return value;
  return 1;
}

// Unit centers start at twelve o'clock. Scale each unit uniformly when the
// requested count would overlap neighbors or leave the type's artwork bounds.
export function radialBodyLayout(count, { orbitRadius, bodyRadius, maxRadius, gap = 0 }) {
  if (!positiveCount(count)) throw new RangeError("body count must be a positive safe integer");
  if (![orbitRadius, bodyRadius, maxRadius, gap].every(Number.isFinite) ||
      orbitRadius < 0 || bodyRadius <= 0 || maxRadius <= 0 || gap < 0)
    throw new RangeError("radial body layout requires valid nonnegative geometry");
  const orbit = count === 1 ? 0 : Math.min(orbitRadius, maxRadius);
  const room = count === 1 ? maxRadius : Math.max(0, maxRadius - orbit);
  const neighborRoom = count === 1 ? bodyRadius : Math.max(0, orbit * Math.sin(Math.PI / count) - gap / 2);
  const scale = Math.min(1, room / bodyRadius, neighborRoom / bodyRadius);
  return Array.from({ length: count }, (_, index) => {
    const angle = -Math.PI / 2 + Math.PI * 2 * index / count;
    return { x: count === 1 ? 0 : Math.cos(angle) * orbit,
      y: count === 1 ? 0 : Math.sin(angle) * orbit, angle, scale };
  });
}

export function drawRadialBodies(ctx, count, geometry, drawBody) {
  for (const pose of radialBodyLayout(count, geometry)) {
    ctx.save();
    try {
      ctx.translate(pose.x, pose.y);
      ctx.scale(pose.scale, pose.scale);
      drawBody(ctx, pose);
    } finally { ctx.restore(); }
  }
}
