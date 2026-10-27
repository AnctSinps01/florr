import test from "node:test";
import assert from "node:assert/strict";
import { SnapshotBuffer } from "../public/snapshot-buffer.js";
import { reconcileCircleChains } from "../shared/presentation/linked-circles.js";

const bounds = { width: 6400, height: 8400 };
const circle = (id, index, x, y, extra = {}) => ({
  id, type: "centipede", chainId: "head", chainIndex: index, chainLength: 7,
  partIndex: index, partCount: 7, radius: 30, angle: 0, x, y, ...extra,
});
const state = (time, mobs) => ({ time, players: [], mobs });
function sample(left, right, fraction = 0.5) {
  const timeline = new SnapshotBuffer({ delay: 0 });
  timeline.push(left, left.time * 1000);
  timeline.push(right, right.time * 1000);
  return timeline.sample((left.time + (right.time - left.time) * fraction) * 1000);
}
const near = (actual, expected, epsilon = 1e-3) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} should be within ${epsilon} of ${expected}`);
const separation = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test("type presentation preserves circular link distance through a ninety degree snapshot turn", () => {
  const left = state(1, [circle("head", 0, 100, 100), circle("body", 1, 40, 100)]);
  const right = state(1.1, [circle("head", 0, 100, 100), circle("body", 1, 100, 40)]);
  const snapshots = structuredClone([left, right]);
  const result = sample(left, right);
  near(separation(...result.mobs), 60);
  near(result.mobs[1].x, 100 - 60 / Math.sqrt(2));
  near(result.mobs[1].y, 100 - 60 / Math.sqrt(2));
  assert.deepEqual([left, right], snapshots, "presentation must not mutate stored snapshots");
});

test("small turns preserve the same exact link distance", () => {
  const angle = Math.PI / 18;
  const left = state(1, [circle("head", 0, 500, 500), circle("body", 1, 440, 500)]);
  const right = state(1.1, [circle("head", 0, 500, 500),
    circle("body", 1, 500 - Math.cos(angle) * 60, 500 - Math.sin(angle) * 60)]);
  for (const fraction of [0, 0.1, 0.5, 0.9, 1])
    near(separation(...sample(left, right, fraction).mobs), 60);
});

test("invisible gaps are never bridged and disconnected chains remain separate", () => {
  const entities = [circle("head", 0, 500, 500), circle("third", 2, 150, 500),
    circle("new-head", 0, 900, 500, { chainId: "new-head", partIndex: 4 }),
    circle("new-tail", 1, 840, 500, { chainId: "new-head", partIndex: 5 })];
  const before = structuredClone(entities);
  reconcileCircleChains({ entities, previous: new Map(), next: new Map(), t: 0.5, bounds });
  assert.deepEqual(entities, before);
  near(separation(entities[2], entities[3]), 60);
  assert.equal(entities[2].partIndex, 4, "a surviving body never changes its original artwork");
});

test("a newly split chain does not interpolate a link from its former root", () => {
  const previous = new Map([
    ["body", circle("body", 3, 300, 400)],
    ["tail", circle("tail", 4, 240, 400)],
  ]);
  const entities = [circle("body", 0, 300, 400, { chainId: "body", partIndex: 3 }),
    circle("tail", 1, 300, 340, { chainId: "body", partIndex: 4 })];
  const next = new Map(entities.map(entity => [entity.id, structuredClone(entity)]));
  reconcileCircleChains({ entities, previous, next, t: 0.1, bounds });
  near(entities[1].x, 300);
  near(entities[1].y, 340);
  assert.deepEqual(entities.map(entity => entity.partIndex), [3, 4]);
});

test("same-chain nonadjacent circles separate without breaking adjacent links", () => {
  const entities = [circle("head", 0, 500, 500), circle("body", 1, 560, 500),
    circle("tail", 2, 500, 500)];
  reconcileCircleChains({ entities, previous: new Map(), next: new Map(), t: 0.5, bounds });
  for (let i = 0; i < entities.length; i++) for (let j = i + 1; j < entities.length; j++)
    assert.ok(separation(entities[i], entities[j]) >= 60 - 0.01, `circles ${i}/${j} intersect`);
  near(separation(entities[0], entities[1]), 60, 0.01);
  near(separation(entities[1], entities[2]), 60, 0.01);
  near(entities[0].x, 500);
  near(entities[0].y, 500);
});

test("world-edge link reconstruction preserves both boundaries and circular distance", () => {
  const entities = [circle("head", 0, 30, 300), circle("body", 1, 0, 300)];
  reconcileCircleChains({ entities, previous: new Map(), next: new Map(), t: 0.5, bounds });
  near(separation(...entities), 60);
  for (const entity of entities) {
    assert.ok(entity.x >= entity.radius - 1e-6);
    assert.ok(entity.y >= entity.radius - 1e-6);
  }
});
