import test from "node:test";
import assert from "node:assert/strict";
import { accumulateCircleContact, integrateContactMotion, CONTACT_MOTION } from "../shared/contact-forces.js";
import { TICK_SECONDS } from "../shared/config/simulation.js";

const bounds = { width: 1000, height: 1000 }, dt = TICK_SECONDS;
const body = (id, x, y, radius = 10, extra = {}) => ({ id, x, y, radius, ...extra });
const near = (actual, expected, epsilon = 1e-8) => assert.ok(Math.abs(actual - expected) <= epsilon,
  `${actual} should be near ${expected}`);

// Regression source only; this task does not authorize execution.
test("contact sampling adds normal push velocity without moving circles or rewriting control velocity", () => {
  const a = body("a", 100, 100, 20, { vx: 25, vy: 6 });
  const b = body("b", 120, 100, 10, { vx: -5, vy: 6 });
  const contact = accumulateCircleContact(a, b, { dt, bounds });
  assert.ok(contact?.contact);
  near(contact.overlap, 10);
  near(a.x, 100); near(b.x, 120); near(a.y, 100); near(b.y, 100);
  near(a.vx, 25); near(b.vx, -5); near(a.vy, 6); near(b.vy, 6);
  assert.ok(a.pushVx < 0 && b.pushVx > 0);
  near(a.pushVy, 0); near(b.pushVy, 0);
  near(-a.pushVx / b.pushVx, 0.25);
});

test("zero dt reports current contact but cannot inject impulse or move positions", () => {
  const a = body("a", 100, 100, 10, { pushVx: 20, pushVy: 3 }), b = body("b", 110, 100);
  const before = structuredClone([a, b]);
  assert.ok(accumulateCircleContact(a, b, { bounds, dt: 0 }));
  integrateContactMotion(a, 0, bounds);
  assert.deepEqual([a, b], before);
});

test("normal damping responds to closing but never damps tangential or separating motion", () => {
  const sample = (vx, vy) => {
    const a = body("a", 100, 100, 10, { vx, vy }), b = body("b", 110, 100);
    accumulateCircleContact(a, b, { dt, fixedB: true });
    return a;
  };
  const resting = sample(0, 0), tangent = sample(0, 500), closing = sample(100, 0), separating = sample(-100, 0);
  near(tangent.pushVx, resting.pushVx);
  near(tangent.pushVy, 0);
  assert.ok(closing.pushVx < resting.pushVx);
  near(separating.pushVx, resting.pushVx);
  near(tangent.vy, 500);
});

test("explicit complete obstacle velocity applies even when that obstacle is fixed for this pair", () => {
  const a = body("a", 100, 100), b = body("b", 110, 100, 10, { pushVx: 31, pushVy: 7 });
  accumulateCircleContact(a, b, { dt, fixedB: true, velocityA: { x: 0, y: 0 }, velocityB: { x: -100, y: 0 } });
  const resting = body("c", 100, 100);
  accumulateCircleContact(resting, body("d", 110, 100), { dt, fixedB: true });
  assert.ok(a.pushVx < resting.pushVx, "a moving obstacle increases the closing response");
  near(b.pushVx, 31); near(b.pushVy, 7);
  near(b.x, 110);
});

test("push integration has exact exponential decay and composes across free-motion time steps", () => {
  const a = body("a", 500, 500, 10, { pushVx: 100, pushVy: -50 });
  const b = structuredClone(a);
  const moved = integrateContactMotion(a, 0.2, bounds);
  for (let i = 0; i < 20; i++) integrateContactMotion(b, 0.01, bounds);
  near(a.x, b.x); near(a.y, b.y); near(a.pushVx, b.pushVx); near(a.pushVy, b.pushVy);
  near(a.pushVx, 100 * Math.exp(-CONTACT_MOTION.drag * 0.2));
  near(moved.dx, a.x - 500); near(moved.dy, a.y - 500);
});

test("an impulse delivered after a body's integration survives until its next step", () => {
  const a = body("a", 100, 100, 10, { pushVx: 0, pushVy: 0 }), b = body("b", 110, 100);
  integrateContactMotion(a, dt, bounds);
  accumulateCircleContact(a, b, { dt, fixedB: true });
  near(a.x, 100);
  assert.ok(a.pushVx < 0);
  integrateContactMotion(a, dt, bounds);
  assert.ok(a.x < 100);
});

test("global fixed integration clears only that body's accumulated push", () => {
  const fixed = body("fixed", 100, 100, 10, { pushVx: 200, pushVy: -30 });
  const result = integrateContactMotion(fixed, dt, bounds, fixed.radius, { fixed: true });
  assert.deepEqual(result, { dx: 0, dy: 0 });
  near(fixed.x, 100); near(fixed.y, 100);
  near(fixed.pushVx, 0); near(fixed.pushVy, 0);
});

test("clipping push motion against walls removes stored outward energy", () => {
  const a = body("a", 10.1, 10.1, 10, { pushVx: -200, pushVy: -200 });
  integrateContactMotion(a, dt, bounds);
  near(a.x, 10); near(a.y, 10);
  near(a.pushVx, 0); near(a.pushVy, 0);
  const before = structuredClone(a);
  integrateContactMotion(a, dt, bounds);
  assert.deepEqual(a, before);
});

test("tangent drift into a wall consumes diagonal contact capacity before impulse allocation", () => {
  const seconds = -Math.expm1(-CONTACT_MOTION.drag * dt) / CONTACT_MOTION.drag;
  const n = Math.SQRT1_2, margin = 1, tangentSpeed = margin / seconds;
  const a = body("a", 20 + margin, 100, 20, { pushVx: -tangentSpeed, pushVy: tangentSpeed });
  const b = body("b", a.x + 20 * n, a.y + 20 * n, 10);
  const freeA = structuredClone(a), freeB = structuredClone(b);
  const oldPush = { x: a.pushVx, y: a.pushVy };
  near(oldPush.x * -n + oldPush.y * -n, 0);
  accumulateCircleContact(freeA, freeB, { dt });
  const freeBudget = Math.hypot(freeA.pushVx - oldPush.x, freeA.pushVy - oldPush.y) +
    Math.hypot(freeB.pushVx, freeB.pushVy);
  assert.ok(freeBudget > 0);

  accumulateCircleContact(a, b, { dt, bounds });
  near(a.pushVx, oldPush.x);
  near(a.pushVy, oldPush.y);
  near(Math.hypot(b.pushVx, b.pushVy), freeBudget, 1e-7);
  const beforeB = { x: b.x, y: b.y };
  integrateContactMotion(a, dt, bounds);
  integrateContactMotion(b, dt, bounds);
  near(a.x, a.radius);
  near(a.y, 100 + margin);
  near(a.pushVx, 0);
  near(b.x - beforeB.x, freeBudget * seconds * n, 1e-7);
  near(b.y - beforeB.y, freeBudget * seconds * n, 1e-7);
});

test("deep coincident contacts and long timesteps remain finite and do not snap to tangent", () => {
  for (const seconds of [CONTACT_MOTION.maxStep / 5, CONTACT_MOTION.maxStep, dt, dt * 5, dt * 50]) {
    const a = body("a", 500, 500, 20), b = body("b", 500, 500, 20);
    accumulateCircleContact(a, b, { dt: seconds, bounds });
    integrateContactMotion(a, seconds, bounds);
    integrateContactMotion(b, seconds, bounds);
    const separation = Math.hypot(a.x - b.x, a.y - b.y);
    assert.ok(separation > 0 && separation < 40);
    for (const value of [a.x, a.y, b.x, b.y, a.pushVx, b.pushVx]) assert.ok(Number.isFinite(value));
    assert.ok(Math.hypot(a.pushVx, a.pushVy) <= CONTACT_MOTION.maxSpeed);
  }
});
