// Orbit springs own free motion; circle contacts add finite normal forces.
// Rendering samples these authoritative positions without overlap projection.
import { PETAL_ATTRACTION, PETAL_MOTION } from "./config/petals.js";
import { accumulateCircleContact, CONTACT_MOTION } from "./contact-forces.js";
export { PETAL_ATTRACTION, PETAL_MOTION } from "./config/petals.js";

function attractionGap(radius, settings) {
  const explicit = Number(settings?.range);
  if (Number.isFinite(explicit)) return Math.max(0, explicit);
  const multiplier = Math.max(1, Number(settings?.radiusMultiplier) || 1);
  return Math.max(0, radius * (multiplier - 1));
}

function candidatesAround(obstacles, center, reach) {
  const candidates = typeof obstacles === "function"
    ? obstacles(center.x, center.y, reach) : obstacles;
  return candidates.filter(obstacle =>
    Math.hypot(center.x - obstacle.x, center.y - obstacle.y) <= obstacle.radius + reach);
}

export function petalAttraction(body, obstacles, radius, settings = PETAL_ATTRACTION,
  stiffness = PETAL_MOTION.stiffness, sensorCenter = body) {
  const range = attractionGap(radius, settings);
  const weight = Math.max(0, Number(settings?.weight) || 0);
  if (!range || !weight) return { x: 0, y: 0, id: null };
  let nearest = null, gap = Infinity;
  for (const obstacle of candidatesAround(obstacles, sensorCenter, radius + range)) {
    const distance = Math.hypot(obstacle.x - sensorCenter.x, obstacle.y - sensorCenter.y);
    const clearance = distance - obstacle.radius - radius;
    if (clearance < range && clearance < gap) { nearest = obstacle; gap = clearance; }
  }
  if (!nearest) return { x: 0, y: 0, id: null };
  const dx = nearest.x - body.x, dy = nearest.y - body.y, distance = Math.hypot(dx, dy);
  if (distance <= 1e-8) return { x: 0, y: 0, id: nearest.id };
  // Sense at the nominal orbit point, then pull the actual physical unit.
  const falloff = Math.max(0, Math.min(1, 1 - Math.max(0, gap) / range));
  const force = stiffness * range * weight * falloff;
  return { x: dx / distance * force, y: dy / distance * force, id: nearest.id };
}

// Static obstacle queries need no response sink. The world supplies one for
// movable mobs, so their reaction is kept for their next single integration.
function contactImpulse(body, obstacle, radius, dt, options = {}, velocity = body) {
  const push = { id: body.id, x: body.x, y: body.y, radius, pushVx: 0, pushVy: 0 };
  const beforeX = Number.isFinite(obstacle.pushVx) ? obstacle.pushVx : 0,
    beforeY = Number.isFinite(obstacle.pushVy) ? obstacle.pushVy : 0,
    other = { id: obstacle.id, x: obstacle.x, y: obstacle.y, radius: obstacle.radius,
      pushVx: beforeX, pushVy: beforeY },
    weight = options.weight ?? CONTACT_MOTION.petalWeight,
    fixedB = typeof options.onObstacleImpulse !== "function" || !!obstacle.fixed || weight === 0;
  const contact = accumulateCircleContact(push, other, {
    radiusA: radius, weightA: weight, fixedB, dt,
    // Petal orbits may extend outside the world; only mobs use its wall limits.
    boundsA: null, boundsB: options.bounds,
    integrationDtB: options.obstacleStep ?? dt,
    velocityA: { x: velocity.vx || 0, y: velocity.vy || 0 },
    velocityB: { x: obstacle.vx || 0, y: obstacle.vy || 0 },
  });
  if (contact && !fixedB) {
    const dx = other.pushVx - beforeX, dy = other.pushVy - beforeY;
    if (dx !== 0 || dy !== 0) options.onObstacleImpulse(obstacle, dx, dy);
  }
  return { contact, push };
}

// Contact queries do not move positions or cancel total velocity.
// dt=0 reports an overlap without generating a response.
export function resolvePetalContact(body, obstacle, radius, contacts, dt = 0, contactOptions = {}) {
  const { contact, push } = contactImpulse(body, obstacle, radius, dt, contactOptions);
  if (!contact) return false;
  contacts?.add(obstacle.id);
  // Keep contact momentum in the existing world velocity, never in a second
  // persistent carry channel that would be counted again by the moving frame.
  body.vx = (body.vx || 0) + push.pushVx;
  body.vy = (body.vy || 0) + push.pushVy;
  return true;
}

// Only guard displacements that would cross the circle's closest point. Normal
// shallow compression and pre-existing overlaps are resolved over time by force.
function sweep(body, dx, dy, obstacles, radius, contacts) {
  for (let impact = 0; impact < 4; impact++) {
    const a = dx * dx + dy * dy;
    if (a < 1e-14) return;
    let first = null, time = 1;
    for (const obstacle of obstacles) {
      const x = body.x - obstacle.x, y = body.y - obstacle.y;
      const r = obstacle.radius + radius;
      const b = x * dx + y * dy, c = x * x + y * y - r * r;
      if (b >= -1e-9 || -b / a > 1) continue;
      const discriminant = b * b - a * c;
      if (discriminant < 0) continue;
      const t = c <= 0 ? 0 : (-b - Math.sqrt(discriminant)) / a;
      if (t >= -1e-7 && t <= time) { time = Math.max(0, t); first = obstacle; }
    }
    body.x += dx * time; body.y += dy * time;
    if (!first) return;
    const x = body.x - first.x, y = body.y - first.y, length = Math.hypot(x, y);
    const nx = length > 1e-8 ? x / length : 1, ny = length > 1e-8 ? y / length : 0;
    contacts.add(first.id);
    dx *= 1 - time; dy *= 1 - time;
    const inward = dx * nx + dy * ny;
    if (inward < 0) { dx -= inward * nx; dy -= inward * ny; }
  }
}

function springAxis(position, velocity, target, dt, stiffness, damping) {
  if (stiffness <= 1e-8) {
    if (damping <= 1e-8) return [position + velocity * dt, velocity];
    const decay = Math.exp(-damping * dt);
    return [position + velocity * (1 - decay) / damping, velocity * decay];
  }
  const error = position - target, a = damping / 2;
  const discriminant = stiffness - a * a, decay = Math.exp(-a * dt);
  if (discriminant > 1e-8) {
    const w = Math.sqrt(discriminant), c = Math.cos(w * dt), s = Math.sin(w * dt);
    return [target + decay * (error * c + (velocity + a * error) / w * s),
      decay * (velocity * c - (a * velocity + stiffness * error) / w * s)];
  }
  if (discriminant >= -1e-8) {
    const b = velocity + a * error;
    return [target + decay * (error + b * dt), decay * (velocity - a * b * dt)];
  }
  const w = Math.sqrt(-discriminant), r1 = -a + w, r2 = -a - w;
  const c1 = (velocity - r2 * error) / (r1 - r2), c2 = error - c1;
  return [target + c1 * Math.exp(r1 * dt) + c2 * Math.exp(r2 * dt),
    r1 * c1 * Math.exp(r1 * dt) + r2 * c2 * Math.exp(r2 * dt)];
}

function hasTargetMotion(target, dt) {
  const frame = target.motion;
  return dt > 0 && frame && ["startX", "startY", "startVx", "startVy", "endVx", "endVy"]
    .every(field => Number.isFinite(frame[field]));
}

// Evolve world-axis error; nominal translation and circular motion are uncapped.
function movingTargetDelta(body, target, dt, options, offsetX = 0, offsetY = 0) {
  const frame = target.motion;
  const errorX = body.x - frame.startX, errorY = body.y - frame.startY;
  const [x, vx] = springAxis(errorX, body.vx - frame.startVx, offsetX,
    dt, options.stiffness, options.damping);
  const [y, vy] = springAxis(errorY, body.vy - frame.startVy, offsetY,
    dt, options.stiffness, options.damping);
  let relativeVx = vx, relativeVy = vy;
  const speed = Math.hypot(relativeVx, relativeVy);
  if (speed > options.maxSpeed) { relativeVx *= options.maxSpeed / speed; relativeVy *= options.maxSpeed / speed; }
  let dx = x - errorX, dy = y - errorY;
  const length = Math.hypot(dx, dy), maximum = options.maxSpeed * dt;
  if (length > maximum && length > 0) { dx *= maximum / length; dy *= maximum / length; }
  return { dx: target.x - frame.startX + dx, dy: target.y - frame.startY + dy,
    vx: frame.endVx + relativeVx, vy: frame.endVy + relativeVy };
}

export function petalMotionDelta(body, target, dt, options = PETAL_MOTION) {
  body.vx ||= 0; body.vy ||= 0;
  if (hasTargetMotion(target, dt)) return movingTargetDelta(body, target, dt, options);
  const [x, vx] = springAxis(body.x, body.vx, target.x, dt, options.stiffness, options.damping);
  const [y, vy] = springAxis(body.y, body.vy, target.y, dt, options.stiffness, options.damping);
  let nextVx = vx, nextVy = vy;
  const speed = Math.hypot(nextVx, nextVy);
  if (speed > options.maxSpeed) { nextVx *= options.maxSpeed / speed; nextVy *= options.maxSpeed / speed; }
  let dx = x - body.x, dy = y - body.y;
  const length = Math.hypot(dx, dy), maximum = options.maxSpeed * dt;
  if (length > maximum && length > 0) { dx *= maximum / length; dy *= maximum / length; }
  return { dx, dy, vx: nextVx, vy: nextVy };
}

export function stepPetalMotion(body, target, dt, options = PETAL_MOTION) {
  const motion = petalMotionDelta(body, target, dt, options);
  body.vx = motion.vx; body.vy = motion.vy;
  body.x += motion.dx; body.y += motion.dy;
}

// Interpolate the supplied nominal frame, including its endpoint derivatives.
// This changes only the contact integration cadence, not the carried motion.
function frameAt(target, dt, fraction) {
  const f = target.motion, s = fraction, s2 = s * s, s3 = s2 * s;
  const sample = (start, end, v0, v1) => ({
    p: (2 * s3 - 3 * s2 + 1) * start + (s3 - 2 * s2 + s) * dt * v0 +
      (-2 * s3 + 3 * s2) * end + (s3 - s2) * dt * v1,
    v: ((6 * s2 - 6 * s) * start + (-6 * s2 + 6 * s) * end) / dt +
      (3 * s2 - 4 * s + 1) * v0 + (3 * s2 - 2 * s) * v1,
  });
  const x = sample(f.startX, target.x, f.startVx, f.endVx);
  const y = sample(f.startY, target.y, f.startVy, f.endVy);
  return { x: x.p, y: y.p, vx: x.v, vy: y.v };
}

export function advancePetal(body, target, obstacles, radius, dt, options = PETAL_MOTION, contactOptions = {}) {
  body.vx ||= 0; body.vy ||= 0;
  body.targetX = target.x; body.targetY = target.y;
  const contacts = new Set(), attraction = options.attraction || PETAL_ATTRACTION;
  const pull = petalAttraction(body, obstacles, radius, attraction, options.stiffness, target);
  const k = options.stiffness, offsetX = k ? pull.x / k : 0, offsetY = k ? pull.y / k : 0;
  const moving = hasTargetMotion(target, dt);
  const free = (unit, point, seconds) => moving
    ? movingTargetDelta(unit, point, seconds, options, offsetX, offsetY)
    : petalMotionDelta(unit, { x: target.x + offsetX, y: target.y + offsetY }, seconds, options);
  const motion = free(body, target, dt);
  // Include nominal transport as well as spring travel in the broad phase.
  const reach = Math.max(options.maxSpeed * dt, Math.hypot(motion.dx, motion.dy)) + radius + 2;
  const nearby = candidatesAround(obstacles, body, reach);
  if (!(dt > 0)) {
    for (const obstacle of nearby) resolvePetalContact(body, obstacle, radius, contacts);
    return contacts;
  }
  if (!nearby.length) {
    body.vx = motion.vx; body.vy = motion.vy;
    body.x += motion.dx; body.y += motion.dy;
    return contacts;
  }
  const steps = Math.max(1, Math.ceil(dt / CONTACT_MOTION.maxStep)), h = dt / steps;
  for (let index = 0; index < steps; index++) {
    let point = target;
    if (moving) {
      const start = frameAt(target, dt, index / steps), end = frameAt(target, dt, (index + 1) / steps);
      point = { x: end.x, y: end.y, motion: { startX: start.x, startY: start.y,
        startVx: start.vx, startVy: start.vy, endVx: end.vx, endVy: end.vy } };
    }
    const next = free(body, point, h);
    const push = { id: body.id, x: body.x, y: body.y, radius, pushVx: 0, pushVy: 0 };
    const candidates = candidatesAround(obstacles, body,
      Math.hypot(next.dx, next.dy) + radius + CONTACT_MOTION.maxSpeed * h + 2);
    for (const obstacle of candidates) {
      const { contact, push: response } = contactImpulse(body, obstacle, radius, h, contactOptions, next);
      push.pushVx += response.pushVx;
      push.pushVy += response.pushVy;
      if (contact) contacts.add(obstacle.id);
    }
    const impulseSpeed = Math.hypot(push.pushVx, push.pushVy);
    if (impulseSpeed > CONTACT_MOTION.maxSpeed) {
      push.pushVx *= CONTACT_MOTION.maxSpeed / impulseSpeed;
      push.pushVy *= CONTACT_MOTION.maxSpeed / impulseSpeed;
    }
    // This impulse is a force accrued over h, not a pre-existing drift speed.
    // Its midpoint displacement matches the spring's acceleration quadrature;
    // momentum persists solely in world vx/vy on subsequent substeps.
    body.vx = next.vx + push.pushVx; body.vy = next.vy + push.pushVy;
    sweep(body, next.dx + push.pushVx * h / 2, next.dy + push.pushVy * h / 2,
      candidates, radius, contacts);
    // Newly compressed bodies damage normally, with force starting next substep.
    for (const obstacle of candidates) resolvePetalContact(body, obstacle, radius, contacts);
  }
  return contacts;
}
