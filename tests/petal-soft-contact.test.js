import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { advancePetal, PETAL_MOTION } from "../shared/petal-physics.js";
import { CONTACT_MOTION } from "../shared/contact-forces.js";

// Regression source only: no execution is authorized by this task.
test("strong configured attraction settles with consistent position and world velocity", () => {
  for (const radius of [4, 13]) {
    const obstacle = { id: "fixed", x: 0, y: 0, radius: 40, vx: 0, vy: 0 };
    const original = { ...obstacle };
    const body = { x: -(obstacle.radius + radius - 1), y: 0, vx: 0, vy: 0 };
    const target = { x: body.x, y: 0 }, positions = [], velocities = [];
    for (let tick = 0; tick < 250; tick++) {
      const previousX = body.x;
      const contacts = advancePetal(body, target, [obstacle], radius, 0.04,
        { ...PETAL_MOTION, attraction: { radiusMultiplier: 4.5, weight: 32 } });
      assert.ok(body.x < 0, "strong attraction cannot carry a unit through the circle");
      assert.ok(Math.hypot(body.x, body.y) > obstacle.radius / 2);
      assert.ok([body.x, body.y, body.vx, body.vy].every(Number.isFinite));
      if (tick > 200) {
        assert.ok(contacts.has(obstacle.id));
        positions.push(body.x); velocities.push(Math.abs(body.vx));
        assert.ok(Math.abs(body.vx - (body.x - previousX) / 0.04) < 40,
          "stationary contact must not publish a large fictitious inward speed");
      }
    }
    assert.ok(Math.max(...positions) - Math.min(...positions) < 1);
    assert.ok(Math.max(...velocities) < 40);
    assert.deepEqual(obstacle, original, "petal contact remains one-way");
    // Removing the obstacle leaves ordinary spring motion and no hidden push carry.
    assert.equal(Object.hasOwn(body, "pushVx"), false);
    advancePetal(body, { x: -100, y: 0 }, [], radius, CONTACT_MOTION.maxStep);
    assert.ok(body.x < 0);
  }
});

test("death remnants preserve actual compressed contact offsets without client projection", () => {
  const source = fs.readFileSync(new URL("../public/client.js", import.meta.url), "utf8");
  const start = source.indexOf("function updatePetalDeaths("), end = source.indexOf("function petalDeath(", start);
  assert.ok(start >= 0 && end > start);
  const scope = vm.createContext({
    petalDeaths: new Map(), petalHp: new Map(), visibleMobs: new Map(), mobDeaths: new Map(),
    snapshot: { tick: 1 }, MOB_DEATH: { duration: 240 }, PETAL_DEATH: { contactTravelRatio: 0.5 },
    PETALS: { basic: {} }, prefs: { motion: false }, sceneTime: 0,
    petalStats: () => ({ radius: 8 }),
    clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)),
    lerp: (a, b, t) => a + (b - a) * t,
    effectIdentity: (kind, owner, key) => `${kind}:${owner}:${key}`,
  });
  vm.runInContext(source.slice(start, end), scope);
  const contact = { id: "mob", x: 100, y: 100, radius: 30 };
  scope.queuePetalDeath("petal", { type: "basic", rarity: 0, x: 60, y: 100 }, 0,
    { x: 68, y: 100, contact });
  scope.visibleMobs.set("mob", { ...contact, x: 110, y: 105 });
  scope.updatePetalDeaths([], 120);
  const death = scope.petalDeaths.get("petal");
  assert.equal(death.x, 78); assert.equal(death.y, 105);
  assert.equal(death.targetX, 68);
  assert.equal(death.contactOffsetX, -32);
  assert.ok(Math.hypot(death.x - 110, death.y - 105) < 30 + 8,
    "a compressed authoritative hit must not be projected back to tangency");
});
