// Shared geometry keeps interpolated rendering outside the same solid circles
// that the authoritative simulation uses. Damping belongs to the spring only;
// contacts remove inward normal velocity and preserve tangent velocity.
import { PETAL_ATTRACTION, PETAL_MOTION } from "./config/petals.js";
export { PETAL_ATTRACTION, PETAL_MOTION } from "./config/petals.js";

function attractionGap(radius, settings) {
  const explicit = Number(settings?.range);
  if (Number.isFinite(explicit)) return Math.max(0, explicit);
  const multiplier = Math.max(1, Number(settings?.radiusMultiplier) || 1);
  return Math.max(0, radius * (multiplier - 1));
}

// Spatial queries return broad-phase candidates; the exact circular checks below
// remain authoritative. Arrays keep the same API for callers without an index.
function candidatesAround(obstacles, center, reach) {
  const candidates = typeof obstacles === "function"
    ? obstacles(center.x, center.y, reach)
    : obstacles;
  return candidates.filter((obstacle) =>
    Math.hypot(center.x - obstacle.x, center.y - obstacle.y) <= obstacle.radius + reach,
  );
}

export function petalAttraction(
  body,
  obstacles,
  radius,
  settings = PETAL_ATTRACTION,
  stiffness = PETAL_MOTION.stiffness,
  sensorCenter = body,
) {
  const range = attractionGap(radius, settings);
  const weight = Math.max(0, Number(settings?.weight) || 0);
  if (!range || !weight) return { x: 0, y: 0, id: null };
  let nearest = null,
    gap = Infinity;
  for (const obstacle of candidatesAround(obstacles, sensorCenter, radius + range)) {
    const distance = Math.hypot(obstacle.x - sensorCenter.x, obstacle.y - sensorCenter.y);
    const clearance = distance - obstacle.radius - radius;
    if (clearance < range && clearance < gap) {
      nearest = obstacle;
      gap = clearance;
    }
  }
  if (!nearest) return { x: 0, y: 0, id: null };
  const dx = nearest.x - body.x,
    dy = nearest.y - body.y,
    distance = Math.hypot(dx, dy);
  if (distance <= 1e-8) return { x: 0, y: 0, id: nearest.id };
  // Sense around the intended orbit point, then pull the actual petal toward
  // that monster. Moving the petal never moves the sensing circle or monster.
  const falloff = Math.max(0, Math.min(1, 1 - Math.max(0, gap) / range));
  const force = stiffness * range * weight * falloff;
  return {
    x: (dx / distance) * force,
    y: (dy / distance) * force,
    id: nearest.id,
  };
}

function cancelInwardVelocity(body, obstacle, nx, ny) {
  if (!Number.isFinite(body.vx) || !Number.isFinite(body.vy)) return;
  const inward =
    (body.vx - (obstacle.vx || 0)) * nx + (body.vy - (obstacle.vy || 0)) * ny;
  if (inward < 0) {
    body.vx -= inward * nx;
    body.vy -= inward * ny;
  }
}

export function resolvePetalContact(body, obstacle, radius, contacts) {
  const reach = obstacle.radius + radius + PETAL_MOTION.skin;
  const dx = body.x - obstacle.x,
    dy = body.y - obstacle.y;
  const distance = Math.hypot(dx, dy);
  if (distance > reach + 1e-7) return false;
  let nx, ny;
  if (distance > 1e-8) {
    nx = dx / distance;
    ny = dy / distance;
  } else {
    const speed = Math.hypot(body.vx || 0, body.vy || 0);
    nx = speed > 1e-8 ? -body.vx / speed : 1;
    ny = speed > 1e-8 ? -body.vy / speed : 0;
  }
  if (distance < reach) {
    body.x = obstacle.x + nx * reach;
    body.y = obstacle.y + ny * reach;
  }
  cancelInwardVelocity(body, obstacle, nx, ny);
  contacts?.add(obstacle.id);
  return true;
}

export function projectPetalOutside(body, obstacles, radius, contacts) {
  for (let pass = 0; pass < PETAL_MOTION.iterations; pass++) {
    let overlap = false;
    for (const obstacle of obstacles) {
      const reach = obstacle.radius + radius;
      const penetrating =
        Math.hypot(body.x - obstacle.x, body.y - obstacle.y) < reach;
      if (resolvePetalContact(body, obstacle, radius, contacts) && penetrating)
        overlap = true;
    }
    if (!overlap) return;
  }
  // Inflated neighboring circles may overlap. Choose a free point on their
  // union boundary instead of oscillating between conflicting projections.
  if (
    !obstacles.some(
      (o) => Math.hypot(body.x - o.x, body.y - o.y) < o.radius + radius - 1e-6,
    )
  )
    return;
  const origin = { x: body.x, y: body.y };
  let best = null,
    bestDistance = Infinity;
  const consider = (x, y) => {
    if (
      obstacles.some(
        (o) =>
          Math.hypot(x - o.x, y - o.y) <
          o.radius + radius + PETAL_MOTION.skin - 1e-6,
      )
    )
      return;
    const d = (x - origin.x) ** 2 + (y - origin.y) ** 2;
    if (d < bestDistance) {
      best = { x, y };
      bestDistance = d;
    }
  };
  for (let i = 0; i < obstacles.length; i++) {
    const a = obstacles[i],
      ar = a.radius + radius + PETAL_MOTION.skin;
    const angle = Math.atan2(origin.y - a.y, origin.x - a.x);
    consider(a.x + Math.cos(angle) * ar, a.y + Math.sin(angle) * ar);
    for (let step = 0; step < 16; step++) {
      const t = (step * Math.PI) / 8;
      consider(a.x + Math.cos(t) * ar, a.y + Math.sin(t) * ar);
    }
    for (let j = 0; j < i; j++) {
      const b = obstacles[j],
        br = b.radius + radius + PETAL_MOTION.skin;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        d = Math.hypot(dx, dy);
      if (d < 1e-8 || d > ar + br || d < Math.abs(ar - br)) continue;
      const along = (ar * ar - br * br + d * d) / (2 * d),
        height = Math.sqrt(Math.max(0, ar * ar - along * along));
      const x = a.x + (dx * along) / d,
        y = a.y + (dy * along) / d;
      consider(x - (dy * height) / d, y + (dx * height) / d);
      consider(x + (dy * height) / d, y - (dx * height) / d);
    }
  }
  if (best) {
    body.x = best.x;
    body.y = best.y;
    for (const obstacle of obstacles)
      resolvePetalContact(body, obstacle, radius, contacts);
  }
}

function sweep(body, dx, dy, obstacles, radius, contacts) {
  for (let impact = 0; impact < 4; impact++) {
    const a = dx * dx + dy * dy;
    if (a < 1e-14) return;
    let first = null,
      time = 1;
    for (const obstacle of obstacles) {
      const x = body.x - obstacle.x,
        y = body.y - obstacle.y;
      const r = obstacle.radius + radius + PETAL_MOTION.skin;
      const b = x * dx + y * dy,
        c = x * x + y * y - r * r;
      if (b >= -1e-9 || c < -1e-6) continue;
      const discriminant = b * b - a * c;
      if (discriminant < 0) continue;
      const t = (-b - Math.sqrt(discriminant)) / a;
      if (t >= -1e-7 && t <= time) {
        time = Math.max(0, t);
        first = obstacle;
      }
    }
    body.x += dx * time;
    body.y += dy * time;
    if (!first) return;
    const reach = first.radius + radius + PETAL_MOTION.skin;
    const nx = (body.x - first.x) / reach,
      ny = (body.y - first.y) / reach;
    cancelInwardVelocity(body, first, nx, ny);
    contacts.add(first.id);
    dx *= 1 - time;
    dy *= 1 - time;
    const inward = dx * nx + dy * ny;
    if (inward < 0) {
      dx -= inward * nx;
      dy -= inward * ny;
    }
  }
}

// Closed-form integration keeps the spring smooth without extra collision ticks.
function springAxis(position, velocity, target, dt, stiffness, damping) {
  if (stiffness <= 1e-8) {
    if (damping <= 1e-8) return [position + velocity * dt, velocity];
    const decay = Math.exp(-damping * dt);
    return [position + (velocity * (1 - decay)) / damping, velocity * decay];
  }
  const error = position - target,
    a = damping / 2;
  const discriminant = stiffness - a * a,
    decay = Math.exp(-a * dt);
  if (discriminant > 1e-8) {
    const w = Math.sqrt(discriminant),
      c = Math.cos(w * dt),
      s = Math.sin(w * dt);
    return [
      target + decay * (error * c + ((velocity + a * error) / w) * s),
      decay * (velocity * c - ((a * velocity + stiffness * error) / w) * s),
    ];
  }
  if (discriminant >= -1e-8) {
    const b = velocity + a * error;
    return [target + decay * (error + b * dt), decay * (velocity - a * b * dt)];
  }
  const w = Math.sqrt(-discriminant),
    r1 = -a + w,
    r2 = -a - w;
  const c1 = (velocity - r2 * error) / (r1 - r2),
    c2 = error - c1;
  return [
    target + c1 * Math.exp(r1 * dt) + c2 * Math.exp(r2 * dt),
    r1 * c1 * Math.exp(r1 * dt) + r2 * c2 * Math.exp(r2 * dt),
  ];
}

function hasTargetMotion(target, dt) {
  const frame = target.motion;
  return dt > 0 && frame && ["startX", "startY", "startVx", "startVy", "endVx", "endVy"]
    .every(field => Number.isFinite(frame[field]));
}

// Evolve world-axis error in a translating/accelerating orbit frame. The frame
// carries normal translation and circular motion; only extra error is capped.
// Attraction is a spring offset, never part of the frame's carried displacement.
function movingTargetDelta(body, target, dt, options, offsetX = 0, offsetY = 0) {
  const frame = target.motion;
  const errorX = body.x - frame.startX, errorY = body.y - frame.startY;
  const [x, vx] = springAxis(errorX, body.vx - frame.startVx, offsetX,
    dt, options.stiffness, options.damping);
  const [y, vy] = springAxis(errorY, body.vy - frame.startVy, offsetY,
    dt, options.stiffness, options.damping);
  let relativeVx = vx, relativeVy = vy;
  const speed = Math.hypot(relativeVx, relativeVy);
  if (speed > options.maxSpeed) {
    relativeVx *= options.maxSpeed / speed;
    relativeVy *= options.maxSpeed / speed;
  }
  let dx = x - errorX, dy = y - errorY;
  const length = Math.hypot(dx, dy), maximum = options.maxSpeed * dt;
  if (length > maximum && length > 0) {
    dx *= maximum / length;
    dy *= maximum / length;
  }
  return {
    dx: target.x - frame.startX + dx,
    dy: target.y - frame.startY + dy,
    vx: frame.endVx + relativeVx,
    vy: frame.endVy + relativeVy,
  };
}

export function petalMotionDelta(body, target, dt, options = PETAL_MOTION) {
  body.vx ||= 0;
  body.vy ||= 0;
  if (hasTargetMotion(target, dt)) return movingTargetDelta(body, target, dt, options);
  const k = options.stiffness;
  const [x, vx] = springAxis(body.x, body.vx, target.x, dt, k, options.damping);
  const [y, vy] = springAxis(body.y, body.vy, target.y, dt, k, options.damping);
  let nextVx = vx,
    nextVy = vy;
  const speed = Math.hypot(nextVx, nextVy);
  if (speed > options.maxSpeed) {
    nextVx *= options.maxSpeed / speed;
    nextVy *= options.maxSpeed / speed;
  }
  let dx = x - body.x,
    dy = y - body.y;
  const length = Math.hypot(dx, dy),
    maximum = options.maxSpeed * dt;
  if (length > maximum && length > 0) {
    dx *= maximum / length;
    dy *= maximum / length;
  }
  return { dx, dy, vx: nextVx, vy: nextVy };
}

export function stepPetalMotion(body, target, dt, options = PETAL_MOTION) {
  const motion = petalMotionDelta(body, target, dt, options);
  body.vx = motion.vx;
  body.vy = motion.vy;
  body.x += motion.dx;
  body.y += motion.dy;
}

export function advancePetal(
  body,
  target,
  obstacles,
  radius,
  dt,
  options = PETAL_MOTION,
) {
  body.vx ||= 0;
  body.vy ||= 0;
  body.targetX = target.x;
  body.targetY = target.y;
  const contacts = new Set();
  const attraction = options.attraction || PETAL_ATTRACTION;
  const reach =
    options.maxSpeed * dt + radius + attractionGap(radius, attraction) + 2;
  let nearby = candidatesAround(obstacles, body, reach);
  projectPetalOutside(body, nearby, radius, contacts);
  const pull = petalAttraction(
    body,
    obstacles,
    radius,
    attraction,
    options.stiffness,
    target,
  );
  const k = options.stiffness, moving = hasTargetMotion(target, dt);
  const motion = moving
    ? movingTargetDelta(body, target, dt, options, k ? pull.x / k : 0, k ? pull.y / k : 0)
    : petalMotionDelta(body, {
      x: target.x + (k ? pull.x / k : 0),
      y: target.y + (k ? pull.y / k : 0),
    }, dt, options);
  if (moving) {
    // Frame transport can exceed the relative catch-up limit. Query from the
    // projected start for the full sweep, including all subsequent slide paths.
    nearby = candidatesAround(obstacles, body,
      Math.hypot(motion.dx, motion.dy) + radius + PETAL_MOTION.skin + 2);
  }
  body.vx = motion.vx;
  body.vy = motion.vy;
  sweep(body, motion.dx, motion.dy, nearby, radius, contacts);
  projectPetalOutside(body, nearby, radius, contacts);
  return contacts;
}
