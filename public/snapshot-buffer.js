import { MOB_TYPES, WORLD } from "../shared/catalog.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const finite = Number.isFinite;

function position(a, b, t, seconds) {
  if (![a.vx, a.vy, b.vx, b.vy].every(finite) || seconds > 0.3)
    return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
  const t2 = t * t,
    t3 = t2 * t,
    pad = Math.max(2, distance(a, b) * 0.25);
  const axis = (key, velocity) =>
    clamp(
      (2 * t3 - 3 * t2 + 1) * a[key] +
        (t3 - 2 * t2 + t) * seconds * a[velocity] +
        (-2 * t3 + 3 * t2) * b[key] +
        (t3 - t2) * seconds * b[velocity],
      Math.min(a[key], b[key]) - pad,
      Math.max(a[key], b[key]) + pad,
    );
  return { x: axis("x", "vx"), y: axis("y", "vy") };
}
function pose(latest, a, b, t, seconds) {
  if (
    !a ||
    !b ||
    distance(a, b) > 500 ||
    distance(b, latest) > 500 ||
    (a.alive === false && latest.alive === true)
  )
    return { ...latest };
  const p = position(a, b, t, seconds);
  const angle =
    finite(a.angle) && finite(b.angle)
      ? a.angle +
        Math.atan2(Math.sin(b.angle - a.angle), Math.cos(b.angle - a.angle)) * t
      : latest.angle;
  return { ...latest, ...p, angle };
}

// Draw one continuous server-time playhead behind incoming packets. In
// particular, 80/120ms packet intervals must never become animation durations.
export class SnapshotBuffer {
  constructor({ delay = 0.14, capacity = 64 } = {}) {
    this.delay = delay;
    this.capacity = capacity;
    this.reset();
  }
  reset() {
    this.samples = [];
    this.offset = null;
    this.lastTime = -Infinity;
    this.stats = { underrunFrames: 0, frames: 0, buffered: 0, renderTime: 0 };
  }
  push(snapshot, receivedMs) {
    if (!finite(snapshot.time) || !finite(receivedMs)) return false;
    if (this.samples.length && snapshot.time <= this.samples.at(-1).time)
      return false;
    const measured = snapshot.time - receivedMs / 1000;
    if (this.offset === null) this.offset = measured;
    else this.offset += clamp(measured - this.offset, -0.02, 0.02) * 0.02;
    this.samples.push(snapshot);
    if (this.samples.length > this.capacity) this.samples.shift();
    return true;
  }
  sample(nowMs) {
    if (!this.samples.length) return null;
    const latest = this.samples.at(-1),
      first = this.samples[0];
    const wanted = nowMs / 1000 + this.offset - this.delay;
    const time = clamp(
      Math.max(this.lastTime, wanted),
      first.time,
      latest.time,
    );
    this.lastTime = time;
    let i = 0;
    while (i + 1 < this.samples.length && this.samples[i + 1].time < time) i++;
    const left = this.samples[i],
      right = this.samples[Math.min(i + 1, this.samples.length - 1)];
    const seconds = right.time - left.time,
      t = seconds > 0 ? clamp((time - left.time) / seconds, 0, 1) : 1;
    const entities = (key) => {
      const a = new Map((left[key] || []).map((e) => [e.id, e]));
      const b = new Map((right[key] || []).map((e) => [e.id, e]));
      const result = (latest[key] || []).map((entity) => {
        const old = a.get(entity.id),
          next = b.get(entity.id);
        const result = pose(entity, old, next, t, seconds);
        if (entity.segments) result.segments = entity.segments.map((circle, index) =>
          pose(circle, old?.segments?.[index], next?.segments?.[index], t, seconds));
        if (entity.petals)
          result.petals = entity.petals.map((petal, slot) => {
            if (!petal) return null;
            const pa = old?.petals?.[slot],
              pb = next?.petals?.[slot];
            const matching =
              pa &&
              pb &&
              [pa, pb].every(
                (p) => p.type === petal.type && p.rarity === petal.rarity,
              );
            const sampled = matching ? pose(petal, pa, pb, t, seconds) : { ...petal };
            return sampled;
          });
        if (entity.ring) {
          const oldRing = new Map((old?.ring || []).map((item) => [item.key, item])),
            nextRing = new Map((next?.ring || []).map((item) => [item.key, item]));
          result.ring = entity.ring.map((item) => {
            const pa = oldRing.get(item.key),
              pb = nextRing.get(item.key);
            return pa && pb ? pose(item, pa, pb, t, seconds) : { ...item };
          });
        }
        return result;
      });
      if (key === "mobs") {
        const byType = new Map();
        for (const entity of result) {
          const hook = MOB_TYPES[entity.type]?.presentation?.afterSample;
          if (typeof hook !== "function") continue;
          if (!byType.has(entity.type)) byType.set(entity.type, { hook, entities: [] });
          byType.get(entity.type).entities.push(entity);
        }
        for (const { hook, entities } of byType.values())
          hook({ entities, previous: a, next: b, t, seconds, bounds: WORLD });
      }
      return result;
    };
    this.stats = {
      frames: this.stats.frames + 1,
      underrunFrames:
        this.stats.underrunFrames + (wanted > latest.time + 1e-6 ? 1 : 0),
      buffered: latest.time - time,
      renderTime: time,
    };
    return {
      ...latest,
      time,
      players: entities("players"),
      mobs: entities("mobs"),
    };
  }
}
