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

// Grid bounds select candidates; actual collision tests always use circles.
export function resolveMobCrowds(mobs, bounds, isFixed, onContact = null) {
  const records = mobs.flatMap(mob => mobCircles(mob).map(circle => ({ mob, circle })));
  const cellSize = 160;
  const cells = circle => ({
    x0: Math.floor((circle.x - circle.radius) / cellSize),
    x1: Math.floor((circle.x + circle.radius) / cellSize),
    y0: Math.floor((circle.y - circle.radius) / cellSize),
    y1: Math.floor((circle.y + circle.radius) / cellSize),
  });
  const move = (circle, x, y) => {
    circle.x = clamp(circle.x + x, circle.radius, bounds.width - circle.radius);
    circle.y = clamp(circle.y + y, circle.radius, bounds.height - circle.radius);
  };
  const byId = new Map(mobs.map(mob => [mob.id, mob]));
  const links = mobs.filter(mob => mob.chainId !== undefined && mob.chainPrev)
    .sort((a, b) => a.chainIndex - b.chainIndex);
  const iterations = links.length ? 32 : 3;
  const solveLink = body => {
    const lead = byId.get(body.chainPrev);
    if (!lead || lead.chainId !== body.chainId) return 0;
    const dx = body.x - lead.x, dy = body.y - lead.y;
    const distance = Math.hypot(dx, dy);
    const rest = (lead.radius + body.radius);
    const error = distance - rest;
    const nx = distance > 1e-6 ? dx / distance : -Math.cos(lead.angle);
    const ny = distance > 1e-6 ? dy / distance : -Math.sin(lead.angle);
    // The head supplies movement; the following circles share positional correction.
    const leadShare = !lead.chainPrev || isFixed(lead) ? 0 : 0.5;
    move(lead, nx * error * leadShare, ny * error * leadShare);
    move(body, -nx * error * (1 - leadShare), -ny * error * (1 - leadShare));
    return Math.abs(error);
  };
  for (let iteration = 0; iteration < iterations; iteration++) {
    let maxError = 0;
    // Symmetric sweeps distribute bends along the chain instead of moving a tail alone.
    for (const body of links) maxError = Math.max(maxError, solveLink(body));
    for (let index = links.length - 1; index >= 0; index--)
      maxError = Math.max(maxError, solveLink(links[index]));
    const grid = new Map();
    for (const record of records) {
      const { mob, circle } = record, range = cells(circle), seen = new Set();
      for (let x = range.x0; x <= range.x1; x++) for (let y = range.y0; y <= range.y1; y++)
        for (const other of grid.get(`${x},${y}`) || []) {
          if (other.mob === mob || seen.has(other)) continue;
          seen.add(other);
          const dx = circle.x - other.circle.x, dy = circle.y - other.circle.y;
          const distance = Math.hypot(dx, dy), reach = circle.radius + other.circle.radius;
          if (distance >= reach) continue;
          onContact?.(mob, other.mob);
          const nx = distance > 1e-6 ? dx / distance : 1;
          const ny = distance > 1e-6 ? dy / distance : 0;
          const sameChain = mob.chainId && mob.chainId === other.mob.chainId;
          const fixed = isFixed(mob) || (sameChain && !mob.chainPrev);
          const otherFixed = isFixed(other.mob) || (sameChain && !other.mob.chainPrev);
          const share = fixed ? 0 : otherFixed ? 1 : 0.5;
          const otherShare = otherFixed ? 0 : fixed ? 1 : 0.5;
          const overlap = reach - distance;
          if (!fixed || !otherFixed) maxError = Math.max(maxError, overlap);
          move(circle, nx * overlap * share, ny * overlap * share);
          move(other.circle, -nx * overlap * otherShare, -ny * overlap * otherShare);
        }
      const updated = cells(circle);
      for (let x = updated.x0; x <= updated.x1; x++) for (let y = updated.y0; y <= updated.y1; y++) {
        const key = `${x},${y}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(record);
      }
    }
    if (iteration >= 2 && maxError < 0.01) break;
  }
  // Update only follower facing after the joint solve; don't overwrite head aggro facing.
  for (const body of links) {
    const lead = byId.get(body.chainPrev);
    if (lead) body.angle = Math.atan2(lead.y - body.y, lead.x - body.x);
  }
}
