import test from "node:test";
import assert from "node:assert/strict";
import { accumulateCircleContact, integrateContactMotion, CONTACT_MOTION } from "../shared/contact-forces.js";

// Controlled solver fixtures; changing live tuning must not rewrite these contracts.
const settings = { ...CONTACT_MOTION, stiffness: 1000, normalDamping: 0,
  drag: 1, maxImpulse: 1000, maxSpeed: 1000 };
const bounds = { width: 1000, height: 1000 };
const body = (id, x, pushVx = 0) => ({ id, x, y: 100, radius: 10, pushVx, pushVy: 0 });
const near = (actual, expected, epsilon = 1e-8) => assert.ok(Math.abs(actual - expected) <= epsilon,
  `${actual} should be near ${expected}`);

// Regression source only: no execution is authorized by this change.
test("a larger contact coefficient transfers more of the same pair response to the other circle", () => {
  const a = body("a", 100), b = body("b", 110);
  accumulateCircleContact(a, b, { dt: 0.01, weightA: 4, settings });
  assert.ok(a.pushVx < 0 && b.pushVx > 0);
  near(-a.pushVx / b.pushVx, 1 / 4);
  near(a.x, 100); near(b.x, 110);

  const swappedA = body("a", 100), swappedB = body("b", 110);
  accumulateCircleContact(swappedB, swappedA, { dt: 0.01, weightB: 4, settings });
  near(swappedA.pushVx, a.pushVx); near(swappedB.pushVx, b.pushVx);
});

test("very large finite contact coefficients preserve their ratio without overflowing", () => {
  const a = body("a", 100), b = body("b", 110);
  accumulateCircleContact(a, b, { dt: 0.01, weightA: 1e308, weightB: 5e307, settings });
  assert.ok(a.pushVx < 0 && b.pushVx > 0);
  assert.ok(Number.isFinite(a.pushVx) && Number.isFinite(b.pushVx));
  near(-a.pushVx / b.pushVx, 1 / 2);
});

test("an unbounded petal side can retreat outside the map while the mob retains world bounds", () => {
  const a = body("petal", 0), b = body("mob", 10);
  accumulateCircleContact(a, b, { dt: 0.01, bounds, boundsA: null, settings });
  assert.ok(a.pushVx < 0 && b.pushVx > 0);
  near(-a.pushVx, b.pushVx);
  near(a.x, 0); near(b.x, 10);
});

test("near-wall capacity uses the mob integration window and includes its existing pending push", () => {
  const sampleDt = 0.01, worldDt = 0.1;
  for (const initialPush of [0, 0.25]) {
    const a = body("petal", 979.9), b = body("mob", 989.9, initialPush);
    const freeA = structuredClone(a), freeB = structuredClone(b);
    accumulateCircleContact(freeA, freeB, { dt: sampleDt, settings });
    const budget = -freeA.pushVx + freeB.pushVx - initialPush;

    accumulateCircleContact(a, b, { dt: sampleDt, boundsA: null, boundsB: bounds,
      integrationDtB: worldDt, settings });
    const travelTime = -Math.expm1(-settings.drag * worldDt) / settings.drag;
    const capacity = (bounds.width - b.radius - b.x) / travelTime;
    assert.ok(b.pushVx > initialPush);
    near(b.pushVx, capacity);
    near(-a.pushVx + b.pushVx - initialPush, budget);
    near(a.x, 979.9); near(b.x, 989.9);

    const pending = b.pushVx, firstPetalPush = a.pushVx;
    accumulateCircleContact(a, b, { dt: sampleDt, boundsA: null, boundsB: bounds,
      integrationDtB: worldDt, settings });
    near(b.pushVx, pending);
    assert.ok(a.pushVx < firstPetalPush, "the next contact redirects the unavailable mob share to the petal");

    integrateContactMotion(b, worldDt, bounds, b.radius, { settings });
    near(b.x, bounds.width - b.radius);
    near(b.pushVx, 0);
  }
});
