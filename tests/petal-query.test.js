import test from "node:test";
import assert from "node:assert/strict";
import { advancePetal, petalAttraction } from "../shared/petal-physics.js";
import { SpatialIndex } from "../shared/spatial-index.js";

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8,
  `${actual} differs from ${expected}`);

test("indexed circular candidates preserve swept petal contacts and motion", () => {
  const obstacles = [
    { id: "near", x: 28, y: 0, radius: 9 },
    { id: "large", x: 400, y: 200, radius: 370 },
    { id: "far", x: 2500, y: 2500, radius: 10 },
  ];
  const index = new SpatialIndex(32);
  index.rebuild(obstacles);
  const query = (x, y, radius) => index.queryCircle(x, y, radius);
  const indexed = { x: 0, y: 0, vx: 0, vy: 0 },
    linear = { ...indexed };
  let touched = false;
  for (let tick = 0; tick < 30; tick++) {
    const target = { x: 55, y: Math.sin(tick * 0.1) * 3 };
    const actual = advancePetal(indexed, target, query, 4, 0.04),
      expected = advancePetal(linear, target, obstacles, 4, 0.04);
    assert.deepEqual([...actual].sort(), [...expected].sort());
    near(indexed.x, linear.x);
    near(indexed.y, linear.y);
    near(indexed.vx, linear.vx);
    near(indexed.vy, linear.vy);
    touched ||= actual.size > 0;
    for (const obstacle of obstacles)
      assert.ok(Math.hypot(indexed.x - obstacle.x, indexed.y - obstacle.y)
        >= obstacle.radius - 4 - 1e-6,
      "soft contact must not swallow the whole unit while indexed and linear motion stay equivalent");
  }
  assert.equal(touched, true, "fixture must actually reach a circular contact");
});

test("attraction queries around the orbit sensor instead of the moving body", () => {
  const obstacle = { id: "sensor-target", x: 106, y: 0, radius: 2 },
    body = { x: 0, y: 0 }, target = { x: 100, y: 0 };
  const requests = [];
  const pull = petalAttraction(body, (x, y, reach) => {
    requests.push({ x, y, reach });
    return Math.hypot(x - obstacle.x, y - obstacle.y) <= reach + obstacle.radius
      ? [obstacle] : [];
  }, 2, { range: 10, weight: 1 }, 300, target);
  assert.equal(pull.id, obstacle.id);
  assert.ok(pull.x > 0);
  assert.equal(pull.y, 0);
  assert.deepEqual(requests, [{ x: target.x, y: target.y, reach: 12 }]);
  assert.deepEqual(body, { x: 0, y: 0 });
  assert.deepEqual(obstacle, { id: "sensor-target", x: 106, y: 0, radius: 2 });
});
