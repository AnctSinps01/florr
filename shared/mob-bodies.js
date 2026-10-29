import { accumulateCircleContact, integrateContactMotion } from "./contact-forces.js";

// Reusable circular bodies and linked-circle constraints; no content IDs live here.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function mobCircles(mob) {
  // Read-only compatibility with older snapshots; new chains never create segments.
  return mob.segments?.length ? mob.segments : [mob];
}

export function initializeMobBody(mob, bounds, nextId, { count = 1 } = {}) {
  if (!Number.isSafeInteger(count) || count < 1 || count > 128) throw new RangeError("Invalid circular chain count");
  if (count === 1) return [mob];
  const radius = mob.radius, step = radius * 2;
  const span = step * (count - 1);
  const dx = Math.cos(mob.angle) * span, dy = Math.sin(mob.angle) * span;
  mob.x = clamp(mob.x, radius + Math.max(0, dx), bounds.width - radius + Math.min(0, dx));
  mob.y = clamp(mob.y, radius + Math.max(0, dy), bounds.height - radius + Math.min(0, dy));
  delete mob.segments;
  const chain = [mob];
  for (let index = 1; index < count; index++) {
    // Health, poison, contributions and hit cooldowns belong to each circle.
    chain.push({ ...mob, id: nextId(),
      x: mob.x - Math.cos(mob.angle) * step * index,
      y: mob.y - Math.sin(mob.angle) * step * index,
      hp: mob.maxHp, poison: 0, poisonUntil: 0, poisonOwner: null,
      contributors: new Map(), lastHit: new Map(), hurtAt: -1,
    });
  }
  for (let index = 0; index < chain.length; index++) {
    const body = chain[index];
    body.homeX = body.x; body.homeY = body.y;
    body.previousX = body.x; body.previousY = body.y;
    body.vx = 0; body.vy = 0;
    body.pushVx = 0; body.pushVy = 0;
    body.chainId = mob.id;
    body.chainIndex = index; body.chainLength = chain.length;
    // Appearance belongs to the original body, even when a middle part leads a new chain.
    body.partIndex = index; body.partCount = chain.length;
    body.chainPrev = chain[index - 1]?.id ?? null;
    body.chainNext = chain[index + 1]?.id ?? null;
  }
  return chain;
}

// The caller chooses a surviving root; only forward links are traversed.
export function rebuildMobChain(root, mobs) {
  if (!root) return;
  const chain = [], seen = new Set();
  let current = root;
  while (current && current.chainId !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = current.chainNext ? mobs.get(current.chainNext) : null;
  }
  for (let index = 0; index < chain.length; index++) {
    const body = chain[index];
    body.chainId = root.id; body.chainIndex = index; body.chainLength = chain.length;
    body.chainPrev = chain[index - 1]?.id ?? null;
    body.chainNext = chain[index + 1]?.id ?? null;
  }
}

// Keep the link length even near world edges by sliding the link around its lead.
export function fitLink(lead, target, length, radius, bounds) {
  if (!Number.isFinite(bounds?.width) || !Number.isFinite(bounds?.height)) return target;
  const loX = radius, hiX = bounds.width - radius;
  const loY = radius, hiY = bounds.height - radius;
  const inside = p => p.x >= loX - 1e-6 && p.x <= hiX + 1e-6 &&
    p.y >= loY - 1e-6 && p.y <= hiY + 1e-6;
  if (inside(target)) return target;
  const options = [];
  for (const x of [loX, hiX]) {
    const square = length * length - (x - lead.x) ** 2;
    if (square >= 0) for (const sign of [-1, 1]) {
      const point = { x, y: lead.y + sign * Math.sqrt(square) };
      if (inside(point)) options.push(point);
    }
  }
  for (const y of [loY, hiY]) {
    const square = length * length - (y - lead.y) ** 2;
    if (square >= 0) for (const sign of [-1, 1]) {
      const point = { x: lead.x + sign * Math.sqrt(square), y };
      if (inside(point)) options.push(point);
    }
  }
  options.sort((a, b) => ((a.x - target.x) ** 2 + (a.y - target.y) ** 2) -
    ((b.x - target.x) ** 2 + (b.y - target.y) ** 2));
  return options[0] || { x: clamp(target.x, loX, hiX), y: clamp(target.y, loY, hiY) };
}

export function followMobBody(mob, bounds, mobs) {
  if (mob.chainId === undefined || !mob.chainPrev || !mobs) return;
  const lead = mobs.get(mob.chainPrev);
  if (!lead || lead.chainId !== mob.chainId) return;
  const dx = lead.x - mob.x, dy = lead.y - mob.y, distance = Math.hypot(dx, dy);
  const angle = distance > 1e-6 ? Math.atan2(dy, dx) : lead.angle;
  const length = (lead.radius + mob.radius);
  const target = fitLink(lead, {
    x: lead.x - Math.cos(angle) * length,
    y: lead.y - Math.sin(angle) * length,
  }, length, mob.radius, bounds);
  mob.x = target.x; mob.y = target.y;
  mob.angle = Math.atan2(lead.y - mob.y, lead.x - mob.x);
}

export function followMobChains(mobs, bounds) {
  const byId = mobs instanceof Map ? mobs : new Map(mobs.map(mob => [mob.id, mob]));
  for (const root of byId.values()) {
    if (root.chainId === undefined || root.chainPrev) continue;
    let body = root;
    const seen = new Set([root.id]);
    while (body.chainNext) {
      const next = byId.get(body.chainNext);
      if (!next || seen.has(next.id) || next.chainId !== root.chainId) break;
      seen.add(next.id);
      followMobBody(next, bounds, byId);
      body = next;
    }
  }
}

// Retained for imports from older callers; new entities use their own velocity.
export function rememberMobBody(mob) {
  for (const body of mob.segments || []) {
    body.previousX = body.x; body.previousY = body.y;
  }
}
export function finishMobBody(mob, dt) {
  for (const body of mob.segments || []) {
    body.vx = dt > 0 ? (body.x - (body.previousX ?? body.x)) / dt : 0;
    body.vy = dt > 0 ? (body.y - (body.previousY ?? body.y)) / dt : 0;
  }
}

// Maximum distance along a ray that keeps the complete circle inside the world.
function circleTravel(circle, dx, dy, bounds) {
  let available = Infinity;
  if (Number.isFinite(bounds?.width) && dx !== 0) {
    const edge = dx > 0 ? bounds.width - circle.radius : circle.radius;
    available = Math.min(available, Math.max(0, (edge - circle.x) / dx));
  }
  if (Number.isFinite(bounds?.height) && dy !== 0) {
    const edge = dy > 0 ? bounds.height - circle.radius : circle.radius;
    available = Math.min(available, Math.max(0, (edge - circle.y) / dy));
  }
  return available;
}

// Positional correction for rigid links only, never for circular contacts.
// Positive correction moves A along the normal and B against it; negative
// correction reverses both directions. Fixed circles never move.
export function moveCirclePair(a, b, nx, ny, correction, bounds, fixedA = false, fixedB = false) {
  if (!Number.isFinite(correction) || correction === 0 || (fixedA && fixedB)) return 0;
  const sign = Math.sign(correction), total = Math.abs(correction);
  nx *= sign; ny *= sign;
  // Normalize first so squaring a large radius cannot overflow the weights.
  const largest = Math.max(a.radius, b.radius);
  const massA = (a.radius / largest) ** 2, massB = (b.radius / largest) ** 2;
  const shareA = fixedA ? 0 : fixedB ? 1 : massB / (massA + massB);
  const shareB = fixedB ? 0 : fixedA ? 1 : massA / (massA + massB);
  const capA = fixedA ? 0 : circleTravel(a, nx, ny, bounds);
  const capB = fixedB ? 0 : circleTravel(b, -nx, -ny, bounds);
  let movedA = Math.min(total * shareA, capA), movedB = Math.min(total * shareB, capB);
  // A wall can consume either body's share. Transfer only the missing amount
  // into the other body's remaining room, without changing the collision normal.
  let remaining = Math.max(0, total - movedA - movedB);
  const extraA = Math.min(remaining, Math.max(0, capA - movedA));
  movedA += extraA; remaining -= extraA;
  movedB += Math.min(remaining, Math.max(0, capB - movedB));
  if (movedA > 0) { a.x += nx * movedA; a.y += ny * movedA; }
  if (movedB > 0) { b.x -= nx * movedB; b.y -= ny * movedB; }
  return movedA + movedB;
}

// Only links are position constraints. Contact response must never be injected
// inside these iterations, nor may nonadjacent circles be projected apart here.
export function solveMobLinks(mobs, bounds, isFixed = () => false) {
  const byId = new Map(mobs.map(mob => [mob.id, mob]));
  const links = mobs.filter(mob => mob.chainId !== undefined && mob.chainPrev)
    .sort((a, b) => a.chainIndex - b.chainIndex);
  const solveLink = body => {
    const lead = byId.get(body.chainPrev);
    if (!lead || lead.chainId !== body.chainId) return 0;
    const dx = body.x - lead.x, dy = body.y - lead.y;
    const distance = Math.hypot(dx, dy), rest = lead.radius + body.radius;
    const error = distance - rest;
    const nx = distance > 1e-6 ? dx / distance : -Math.cos(lead.angle);
    const ny = distance > 1e-6 ? dy / distance : -Math.sin(lead.angle);
    moveCirclePair(lead, body, nx, ny, error, bounds,
      !lead.chainPrev || isFixed(lead), isFixed(body));
    return Math.abs(error);
  };
  for (let iteration = 0; iteration < 32 && links.length; iteration++) {
    let error = 0;
    for (const body of links) error = Math.max(error, solveLink(body));
    for (let index = links.length - 1; index >= 0; index--)
      error = Math.max(error, solveLink(links[index]));
    if (error < 0.001) break;
  }
  for (const body of links) {
    const lead = byId.get(body.chainPrev);
    if (lead) body.angle = Math.atan2(lead.y - body.y, lead.x - body.x);
  }
}

// Joint position correction cannot leave a cancelled stretch/compression stored
// in push velocity. Preserve head drive and tangent motion, projecting only the
// relative normal push component between adjacent links.
function projectMobLinkPush(mobs, isFixed) {
  const byId = new Map(mobs.map(mob => [mob.id, mob]));
  const links = mobs.filter(mob => mob.chainId !== undefined && mob.chainPrev)
    .sort((a, b) => a.chainIndex - b.chainIndex);
  const project = body => {
    const lead = byId.get(body.chainPrev);
    if (!lead || lead.chainId !== body.chainId) return 0;
    const fixedLead = !lead.chainPrev || isFixed(lead), fixedBody = isFixed(body);
    if (fixedLead && fixedBody) return 0;
    const dx = body.x - lead.x, dy = body.y - lead.y, distance = Math.hypot(dx, dy);
    if (distance < 1e-8) return 0;
    const nx = dx / distance, ny = dy / distance;
    const normal = ((body.pushVx || 0) - (lead.pushVx || 0)) * nx +
      ((body.pushVy || 0) - (lead.pushVy || 0)) * ny;
    const largest = Math.max(lead.radius, body.radius);
    const massLead = (lead.radius / largest) ** 2, massBody = (body.radius / largest) ** 2;
    const shareLead = fixedLead ? 0 : fixedBody ? 1 : massBody / (massLead + massBody);
    const shareBody = fixedBody ? 0 : fixedLead ? 1 : massLead / (massLead + massBody);
    if (!fixedLead) {
      lead.pushVx = (lead.pushVx || 0) + nx * normal * shareLead;
      lead.pushVy = (lead.pushVy || 0) + ny * normal * shareLead;
    }
    if (!fixedBody) {
      body.pushVx = (body.pushVx || 0) - nx * normal * shareBody;
      body.pushVy = (body.pushVy || 0) - ny * normal * shareBody;
    }
    return Math.abs(normal);
  };
  for (let iteration = 0; iteration < 32 && links.length; iteration++) {
    let error = 0;
    for (const body of links) error = Math.max(error, project(body));
    for (let index = links.length - 1; index >= 0; index--)
      error = Math.max(error, project(links[index]));
    if (error < 1e-6) break;
  }
}

// Grid bounds select candidates; actual contact tests always use circles.
// Every pair injects at most one impulse, independent of joint iteration count.
export function resolveMobCrowds(mobs, bounds, isFixed = () => false, onContact = null, {
  dt = 0, integrate = true,
} = {}) {
  const records = mobs.flatMap(mob => mobCircles(mob).map(circle => ({ mob, circle })));
  const cellSize = 160, grid = new Map();
  const cells = circle => ({
    x0: Math.floor((circle.x - circle.radius) / cellSize),
    x1: Math.floor((circle.x + circle.radius) / cellSize),
    y0: Math.floor((circle.y - circle.radius) / cellSize),
    y1: Math.floor((circle.y + circle.radius) / cellSize),
  });
  for (const record of records) {
    const { mob, circle } = record, range = cells(circle), seen = new Set();
    for (let x = range.x0; x <= range.x1; x++) for (let y = range.y0; y <= range.y1; y++)
      for (const other of grid.get(`${x},${y}`) || []) {
        if (other.mob === mob || seen.has(other)) continue;
        seen.add(other);
        const sameChain = mob.chainId != null && mob.chainId === other.mob.chainId;
        const adjacent = sameChain && (mob.chainPrev === other.mob.id || other.mob.chainPrev === mob.id);
        const contact = accumulateCircleContact(circle, other.circle, {
          fixedA: isFixed(mob) || (sameChain && !mob.chainPrev),
          fixedB: isFixed(other.mob) || (sameChain && !other.mob.chainPrev),
          bounds, dt: adjacent ? 0 : dt,
        });
        if (contact) onContact?.(mob, other.mob);
      }
    for (let x = range.x0; x <= range.x1; x++) for (let y = range.y0; y <= range.y1; y++) {
      const key = `${x},${y}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(record);
    }
  }
  if (integrate) for (const { mob, circle } of records)
    integrateContactMotion(circle, dt, bounds, circle.radius, { fixed: isFixed(mob) });
  solveMobLinks(mobs, bounds, isFixed);
  if (integrate && dt > 0 && Number.isFinite(dt)) projectMobLinkPush(mobs, isFixed);
}

