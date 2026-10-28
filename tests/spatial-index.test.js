import assert from "node:assert/strict";
import test from "node:test";
import { SpatialIndex } from "../shared/spatial-index.js";

// Saved for an explicitly authorized run; this change does not execute tests.
test("large circular bounds span cells without duplicating an entity", () => {
  const index = new SpatialIndex(10), circle = { x: 0, y: 0, radius: 25 };
  index.insert(circle);
  assert.deepEqual(index.queryCircle(20, 0, 1), [circle]);
  assert.deepEqual(index.queryBounds(-40, -40, 40, 40), [circle]);
  assert.deepEqual(index.queryCircle(100, 100, 1), []);
});

test("negative coordinates and exact cell boundaries retain candidates", () => {
  const circle = { x: -10, y: -10, radius: 0 }, index = new SpatialIndex(10);
  index.insert(circle);
  assert.deepEqual(index.queryCircle(-10, -10, 0), [circle]);
  assert.deepEqual(index.queryBounds(-20, -20, -10, -10), [circle]);
});

test("moving a circle refreshes occupied cells and keeps insertion order", () => {
  const first = { x: 0, y: 0, radius: 1 }, second = { x: 0, y: 0, radius: 1 };
  const index = new SpatialIndex(10).rebuild([first, second]);
  first.x = 100;
  index.update(first);
  assert.deepEqual(index.queryCircle(0, 0, 2), [second]);
  assert.deepEqual(index.queryCircle(100, 0, 2), [first]);
  first.x = 0;
  index.update(first);
  assert.deepEqual(index.queryCircle(0, 0, 2), [first, second]);
  assert.equal(index.remove(first), true);
  assert.equal(index.remove(first), false);
  assert.deepEqual(index.queryCircle(0, 0, 2), [second]);
});

test("record values and independent chain circles preserve entity identity", () => {
  const head = { x: 10, y: 10, radius: 4 }, tail = { x: 18, y: 10, radius: 4 };
  const records = [{ id: "head", circle: head }, { id: "tail", circle: tail }];
  const index = new SpatialIndex(5).rebuild(records, record => record.circle);
  assert.deepEqual(index.queryCircle(14, 10, 1), records);
  index.remove(records[0]);
  assert.deepEqual(index.queryCircle(18, 10, 1), [records[1]]);
  index.clear();
  assert.deepEqual(index.queryCircle(18, 10, 1), []);
});

test("grid candidates require the caller's final circle-circle test", () => {
  const circle = { x: 9, y: 9, radius: 1 }, index = new SpatialIndex(10);
  index.insert(circle);
  const candidates = index.queryCircle(0, 0, 1);
  assert.deepEqual(candidates, [circle]);
  assert.deepEqual(candidates.filter(c => Math.hypot(c.x, c.y) <= c.radius + 1), []);
});

test("invalid cells, circles and bounds are rejected rather than looping", () => {
  for (const size of [0, -1, Infinity, NaN]) assert.throws(() => new SpatialIndex(size), RangeError);
  const index = new SpatialIndex();
  for (const circle of [{ x: NaN, y: 0, radius: 1 }, { x: 0, y: 0, radius: -1 }])
    assert.throws(() => index.insert(circle), RangeError);
  assert.throws(() => index.queryCircle(0, 0, Infinity), RangeError);
  assert.throws(() => index.queryBounds(1, 0, 0, 1), RangeError);
});
