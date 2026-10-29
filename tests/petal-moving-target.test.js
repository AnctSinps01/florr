import test from "node:test";
import assert from "node:assert/strict";
import { advancePetal, petalAttraction, petalMotionDelta, stepPetalMotion,
  PETAL_MOTION } from "../shared/petal-physics.js";

const near = (actual, expected, epsilon = 1e-8) => assert.ok(
  Math.abs(actual - expected) <= epsilon, `${actual} should be near ${expected}`);
const orbit = (time, radius = 272, omega = 8, speedX = 0, speedY = 0) => ({
  x: 1000 + speedX * time + radius * Math.cos(omega * time),
  y: 1000 + speedY * time + radius * Math.sin(omega * time),
  vx: speedX - radius * omega * Math.sin(omega * time),
  vy: speedY + radius * omega * Math.cos(omega * time),
});
const targetFrame = (start, end) => ({ x: end.x, y: end.y, motion: {
  startX: start.x, startY: start.y, startVx: start.vx, startVy: start.vy,
  endVx: end.vx, endVy: end.vy,
} });

test("large fast orbits retain radius and endpoint velocity above the catch-up limit", () => {
  const radius = 272, omega = 8, dt = 1 / 25;
  assert.ok(radius * omega > PETAL_MOTION.maxSpeed);
  const body = orbit(0, radius, omega);
  for (let index = 0; index < 250; index++) {
    const start = orbit(index * dt, radius, omega), end = orbit((index + 1) * dt, radius, omega);
    advancePetal(body, targetFrame(start, end), [], 8, dt);
    near(body.x, end.x); near(body.y, end.y);
    near(body.vx, end.vx); near(body.vy, end.vy);
    near(Math.hypot(body.x - 1000, body.y - 1000), radius);
  }
});

test("translation and orbital acceleration are carried while relative spring error is timestep consistent", () => {
  const simulate = frequency => {
    const dt = 1 / frequency, body = orbit(0, 272, 8, 1800, -900);
    body.x += 8; body.y -= 5; body.vx += 12; body.vy -= 7;
    for (let index = 0; index < frequency * 2; index++)
      stepPetalMotion(body, targetFrame(orbit(index * dt, 272, 8, 1800, -900),
        orbit((index + 1) * dt, 272, 8, 1800, -900)), dt);
    return body;
  };
  const a = simulate(25), b = simulate(100);
  for (const field of ["x", "y", "vx", "vy"]) near(a[field], b[field], 1e-7);
  const target = orbit(2, 272, 8, 1800, -900);
  assert.ok(Math.hypot(a.x - target.x, a.y - target.y) < 0.01);
});

test("changing flower velocity carries acceleration without manufacturing relative error", () => {
  const state = time => ({ x: 1500 * time + 800 * time * time, y: -400 * time * time,
    vx: 1500 + 1600 * time, vy: -800 * time });
  const body = state(0), dt = 0.04;
  for (let index = 0; index < 25; index++) {
    const end = state((index + 1) * dt);
    stepPetalMotion(body, targetFrame(state(index * dt), end), dt);
    for (const field of ["x", "y", "vx", "vy"]) near(body[field], end[field]);
  }
});

test("radius changes remain spring transitions instead of carried teleports", () => {
  for (const [before, after] of [[68, 272], [272, 42]]) {
    const body = { x: before, y: 0, vx: 0, vy: 0 };
    const frame = targetFrame({ x: after, y: 0, vx: 0, vy: 0 },
      { x: after, y: 0, vx: 0, vy: 0 });
    stepPetalMotion(body, frame, 0.04);
    assert.ok(body.x > Math.min(before, after) && body.x < Math.max(before, after));
    assert.ok(Math.abs(body.x - before) < Math.abs(after - before) / 2);
  }
});

test("1200 caps extra error displacement and velocity without capping frame transport", () => {
  const dt = 0.04, transportSpeed = 10000, body = { x: 0, y: 0, vx: 20000, vy: 0 };
  const frame = targetFrame({ x: 0, y: 0, vx: transportSpeed, vy: 0 },
    { x: transportSpeed * dt, y: 0, vx: transportSpeed, vy: 0 });
  const motion = petalMotionDelta(body, frame, dt,
    { ...PETAL_MOTION, stiffness: 0, damping: 0 });
  near(motion.dx, transportSpeed * dt + PETAL_MOTION.maxSpeed * dt);
  near(motion.vx, transportSpeed + PETAL_MOTION.maxSpeed);
  near(motion.dy, 0); near(motion.vy, 0);
});

test("attraction remains the same relative spring force around the nominal end target", () => {
  const dt = 0.04, body = { x: 0, y: 0, vx: 2000, vy: 0 };
  const frame = targetFrame({ x: 0, y: 0, vx: 2000, vy: 0 },
    { x: 80, y: 0, vx: 2000, vy: 0 });
  const options = { ...PETAL_MOTION, attraction: { range: 40, weight: 0.2 } };
  const obstacle = { id: "attractor", x: 80, y: 40, radius: 5 };
  const pull = petalAttraction(body, [obstacle], 8, options.attraction, options.stiffness, frame);
  assert.equal(pull.id, obstacle.id);
  const expected = petalMotionDelta({ x: 0, y: 0, vx: 0, vy: 0 },
    { x: pull.x / options.stiffness, y: pull.y / options.stiffness }, dt, options);
  const free = { ...body }, pulled = { ...body };
  advancePetal(free, frame, [], 8, dt, options);
  advancePetal(pulled, frame, [obstacle], 8, dt, options);
  near(pulled.x, 80 + expected.dx); near(pulled.y, expected.dy);
  near(pulled.vx, 2000 + expected.vx); near(pulled.vy, expected.vy);
  assert.ok(pulled.y > free.y, "feedforward must not remove attraction");
  assert.equal(pulled.targetX, 80); assert.equal(pulled.targetY, 0);
});

test("a spatial query covers total carried displacement before swept collision", () => {
  const dt = 0.04, obstacle = { id: "far-solid", x: 250, y: 0, radius: 20 };
  const calls = [];
  const query = (x, y, reach) => {
    calls.push({ x, y, reach });
    return Math.hypot(obstacle.x - x, obstacle.y - y) <= reach + obstacle.radius ? [obstacle] : [];
  };
  const frame = targetFrame({ x: 0, y: 0, vx: 10000, vy: 0 },
    { x: 400, y: 0, vx: 10000, vy: 0 });
  const options = { ...PETAL_MOTION, attraction: { range: 0, weight: 0 } };
  const indexed = { x: 0, y: 0, vx: 10000, vy: 0 }, linear = { ...indexed };
  const indexedHits = advancePetal(indexed, frame, query, 8, dt, options);
  const linearHits = advancePetal(linear, frame, [obstacle], 8, dt, options);
  assert.ok(calls.some(call => call.reach >= 400 + 8));
  assert.ok(indexedHits.has(obstacle.id));
  assert.deepEqual([...indexedHits], [...linearHits]);
  for (const field of ["x", "y", "vx", "vy"]) near(indexed[field], linear[field]);
  assert.ok(indexed.x < obstacle.x);
  assert.ok(indexed.vx < 10000);
});

test("contact applies finite response to world velocity without capping free transport", () => {
  const dt = 0.04, obstacle = { id: "solid", x: 250, y: 0, radius: 20 };
  const frame = targetFrame({ x: 0, y: 0, vx: 10000, vy: 500 },
    { x: 400, y: 0, vx: 10000, vy: 500 });
  const body = { x: 0, y: 0, vx: 10000, vy: 500 };
  const hits = advancePetal(body, frame, [obstacle], 8, dt,
    { ...PETAL_MOTION, attraction: { range: 0, weight: 0 } });
  assert.ok(hits.has(obstacle.id));
  assert.ok(body.x < obstacle.x);
  assert.ok(body.vx < 10000);
  assert.ok([body.x, body.y, body.vx, body.vy].every(Number.isFinite));
});

test("legacy point targets keep their original spring and cap behavior", () => {
  const dt = 0.04, body = { x: -30, y: 15, vx: 40, vy: -10 }, point = { x: 15, y: 25 };
  const legacy = petalMotionDelta({ ...body }, point, dt);
  const fixedFrame = targetFrame({ ...point, vx: 0, vy: 0 }, { ...point, vx: 0, vy: 0 });
  const moving = petalMotionDelta({ ...body }, fixedFrame, dt);
  for (const field of ["dx", "dy", "vx", "vy"]) near(moving[field], legacy[field]);
  const invalid = petalMotionDelta({ ...body }, { ...point, motion: { startX: 0 } }, dt);
  assert.deepEqual(invalid, legacy);
  const noTime = petalMotionDelta({ ...body }, fixedFrame, 0);
  near(noTime.dx, 0); near(noTime.dy, 0);
});
