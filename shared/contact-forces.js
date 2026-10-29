import { CONTACT_MOTION } from "./config/contact.js";

export { CONTACT_MOTION } from "./config/contact.js";

const finite = value => Number.isFinite(value) ? value : 0;
const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const velocity = (body, supplied) => supplied
  ? { x: finite(supplied.x), y: finite(supplied.y) }
  : { x: finite(body.vx) + finite(body.pushVx), y: finite(body.vy) + finite(body.pushVy) };
const decayTime = (dt, drag) => drag > 0 ? -Math.expm1(-drag * dt) / drag : dt;

// Maximum travel along a unit normal while keeping the full circle in bounds.
function travel(body, nx, ny, radius, bounds) {
  let room = Infinity;
  if (Number.isFinite(bounds?.width) && nx !== 0)
    room = Math.min(room, Math.max(0, ((nx > 0 ? bounds.width - radius : radius) - body.x) / nx));
  if (Number.isFinite(bounds?.height) && ny !== 0)
    room = Math.min(room, Math.max(0, ((ny > 0 ? bounds.height - radius : radius) - body.y) / ny));
  return room;
}

function impulseRoom(body, nx, ny, radius, bounds, seconds) {
  // Predict each coordinate before adding this pair's normal impulse. Tangent
  // drift can also consume wall room, so subtracting only a normal dot product
  // would overestimate capacity near corners.
  const predicted = {
    x: body.x + finite(body.pushVx) * seconds,
    y: body.y + finite(body.pushVy) * seconds,
  };
  const room = travel(predicted, nx, ny, radius, bounds);
  return room === Infinity ? Infinity : room / seconds;
}

/**
 * Add one circle pair's normal response to persistent pushVx/pushVy only.
 * vx/vy are this step's control/constraint velocities, excluding push velocity;
 * velocityA/B may instead provide complete world velocities as {x,y}.
 * The caller samples each pair once per simulation step, then integrates each
 * body once. Later impulses remain in push state until that body's next step.
 */
export function accumulateCircleContact(a, b, {
  radiusA = a.radius, radiusB = b.radius,
  fixedA = false, fixedB = false, bounds, boundsA = bounds, boundsB = bounds, dt = 0,
  integrationDtA = dt, integrationDtB = dt,
  velocityA, velocityB, weightA = 1, weightB = 1, settings = CONTACT_MOTION,
} = {}) {
  const dx = a.x - b.x, dy = a.y - b.y;
  const distance = Math.hypot(dx, dy), reach = radiusA + radiusB;
  if (!Number.isFinite(distance) || !(radiusA > 0) || !(radiusB > 0) || distance > reach) return null;
  const fallback = String(a.id ?? "a") < String(b.id ?? "b") ? 1 : -1;
  const nx = distance > 1e-8 ? dx / distance : fallback;
  const ny = distance > 1e-8 ? dy / distance : 0;
  const overlap = Math.max(0, reach - distance);
  const contact = { contact: true, nx, ny, overlap };
  if (!(dt > 0) || !Number.isFinite(dt) || (fixedA && fixedB)) return contact;
  if (!(integrationDtA > 0) || !Number.isFinite(integrationDtA) ||
      !(integrationDtB > 0) || !Number.isFinite(integrationDtB)) return contact;

  const va = velocityA ? velocity(a, velocityA) : fixedA ? { x: 0, y: 0 } : velocity(a);
  const vb = velocityB ? velocity(b, velocityB) : fixedB ? { x: 0, y: 0 } : velocity(b);
  const vn = (va.x - vb.x) * nx + (va.y - vb.y) * ny;
  const { stiffness, normalDamping, drag, maxImpulse } = settings;
  const impulse = Math.min(maxImpulse, Math.max(0,
    (stiffness * overlap - normalDamping * Math.min(0, vn)) * dt /
      (1 + normalDamping * dt + stiffness * dt * dt)));
  if (!(impulse > 0)) return contact;

  // Effective mass is area times an optional coefficient; normalize both
  // dimensions before multiplication so finite large weights cannot overflow.
  if (!Number.isFinite(weightA) || weightA < 0 || !Number.isFinite(weightB) || weightB < 0)
    return contact;
  const largest = Math.max(radiusA, radiusB), largestWeight = Math.max(weightA, weightB);
  if (!(largestWeight > 0)) return contact;
  const massA = (radiusA / largest) ** 2 * (weightA / largestWeight),
    massB = (radiusB / largest) ** 2 * (weightB / largestWeight),
    mass = massA + massB;
  if (!(mass > 0)) return contact;
  const shareA = fixedA ? 0 : fixedB ? 1 : massB / mass;
  const shareB = fixedB ? 0 : fixedA ? 1 : massA / mass;
  // Impulse sampling can be substepped while one body integrates next tick.
  // Its complete pending push must fit the actual integration window at walls.
  const secondsA = decayTime(integrationDtA, drag),
    secondsB = integrationDtB === integrationDtA ? secondsA : decayTime(integrationDtB, drag);
  const capA = fixedA ? 0 : impulseRoom(a, nx, ny, radiusA, boundsA, secondsA);
  const capB = fixedB ? 0 : impulseRoom(b, -nx, -ny, radiusB, boundsB, secondsB);
  let amountA = Math.min(impulse * shareA, capA), amountB = Math.min(impulse * shareB, capB);
  let remaining = Math.max(0, impulse - amountA - amountB);
  const extraA = Math.min(remaining, Math.max(0, capA - amountA));
  amountA += extraA; remaining -= extraA;
  amountB += Math.min(remaining, Math.max(0, capB - amountB));
  if (!fixedA) {
    a.pushVx = finite(a.pushVx) + nx * amountA;
    a.pushVy = finite(a.pushVy) + ny * amountA;
  }
  if (!fixedB) {
    b.pushVx = finite(b.pushVx) - nx * amountB;
    b.pushVy = finite(b.pushVy) - ny * amountB;
  }
  return contact;
}

/** Integrate only persistent push motion, with exact exponential drag. */
export function integrateContactMotion(body, dt, bounds, radius = body.radius, {
  fixed = false, settings = CONTACT_MOTION,
} = {}) {
  if (fixed) {
    body.pushVx = 0; body.pushVy = 0;
    return { dx: 0, dy: 0 };
  }
  if (!(dt > 0) || !Number.isFinite(dt)) return { dx: 0, dy: 0 };
  let vx = finite(body.pushVx), vy = finite(body.pushVy);
  const speed = Math.hypot(vx, vy), limit = settings.maxSpeed;
  if (speed > limit) { vx *= limit / speed; vy *= limit / speed; }
  const seconds = decayTime(dt, settings.drag), decay = Math.exp(-settings.drag * dt);
  const oldX = body.x, oldY = body.y;
  const x = oldX + vx * seconds, y = oldY + vy * seconds;
  body.x = Number.isFinite(bounds?.width) ? clamp(x, radius, bounds.width - radius) : x;
  body.y = Number.isFinite(bounds?.height) ? clamp(y, radius, bounds.height - radius) : y;
  body.pushVx = vx * decay; body.pushVy = vy * decay;
  // Do not store outward energy against a wall for a later release.
  if (Number.isFinite(bounds?.width) &&
      ((body.x <= radius && vx < 0) || (body.x >= bounds.width - radius && vx > 0))) body.pushVx = 0;
  if (Number.isFinite(bounds?.height) &&
      ((body.y <= radius && vy < 0) || (body.y >= bounds.height - radius && vy > 0))) body.pushVy = 0;
  return { dx: body.x - oldX, dy: body.y - oldY };
}
