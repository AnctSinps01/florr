import test from "node:test";
import assert from "node:assert/strict";
import { radialBodyLayout, drawRadialBodies, resolveBodyCount } from "../shared/presentation/multi-body.js";
import * as antEgg from "../shared/content/petals/antEgg.js";
import * as beetleEgg from "../shared/content/petals/beetleEgg.js";
import { GameWorld } from "../server/world.js";

const geometry = { orbitRadius: 8.2, bodyRadius: 5.7, maxRadius: 14, gap: 0.1 };
const near = (actual, expected, epsilon = 1e-9) => assert.ok(Math.abs(actual - expected) < epsilon,
  `${actual} should be near ${expected}`);

test("multi-body cards center one body and divide the circle starting at the top", () => {
  assert.deepEqual(radialBodyLayout(1, geometry), [{ x: 0, y: 0, angle: -Math.PI / 2, scale: 1 }]);
  for (const count of [2, 3, 4, 5, 8, 20]) {
    const poses = radialBodyLayout(count, geometry);
    assert.equal(poses.length, count);
    near(poses[0].x, 0); near(poses[0].y, -geometry.orbitRadius);
    for (let i = 0; i < poses.length; i++) {
      const pose = poses[i], next = poses[(i + 1) % poses.length];
      near(pose.angle, -Math.PI / 2 + Math.PI * 2 * i / count);
      assert.ok(Math.hypot(pose.x, pose.y) + geometry.bodyRadius * pose.scale <= geometry.maxRadius + 1e-9);
      assert.ok(Math.hypot(next.x - pose.x, next.y - pose.y) + 1e-9 >=
        geometry.bodyRadius * (pose.scale + next.scale) + geometry.gap);
    }
  }
  assert.ok(radialBodyLayout(20, geometry)[0].scale < radialBodyLayout(4, geometry)[0].scale);
});

test("body count resolves actual snapshot then definition and never treats inventory count as bodies", () => {
  const definition = antEgg.definition;
  assert.equal(resolveBodyCount(definition, { count: 100 }), definition.egg.count);
  assert.equal(resolveBodyCount(definition, { bodyCount: 6, count: 100 }), 6);
  assert.equal(resolveBodyCount({ ...definition, bodyCount: 5 }, { eggCount: 7 }), 7);
  assert.equal(resolveBodyCount({ ...definition, bodyCount: 6 }), 6);
  assert.equal(resolveBodyCount({}, { count: 100 }), 1);
  for (const value of [0, -1, 1.5, NaN, Infinity, "6"])
    assert.equal(resolveBodyCount(definition, { bodyCount: value, eggCount: value }), definition.egg.count);
});

function recordingContext() {
  const calls = [], ctx = new Proxy({}, { get(target, key) {
    return target[key] ??= (...args) => calls.push([key, ...args]);
  } });
  return { ctx, calls };
}

test("egg card draw consumes resolved count and every ring charge remains a single body", () => {
  for (const module of [antEgg, beetleEgg]) for (const count of [1, 3, 6]) {
    const card = recordingContext();
    module.draw(card.ctx, { bodyCount: count, count: 100 }, 0);
    // Each body paints its outline and one highlight with ellipse().
    assert.equal(card.calls.filter(call => call[0] === "ellipse").length, count * 2);
    const ring = recordingContext();
    module.draw(ring.ctx, { ring: true, bodyCount: count }, 0);
    assert.equal(ring.calls.filter(call => call[0] === "ellipse").length, 2);
    const configured = { ...module.definition, egg: { ...module.definition.egg, count } };
    const defaults = recordingContext();
    module.draw(defaults.ctx, { count: 100 }, 0, configured);
    assert.equal(defaults.calls.filter(call => call[0] === "ellipse").length, count * 2);
  }
  const ring = recordingContext();
  antEgg.draw(ring.ctx, { ring: true }, 0);
  assert.ok(ring.calls.some(call => call[0] === "ellipse" && call[3] === 10 && call[4] === 10));
  const card = recordingContext();
  antEgg.draw(card.ctx, {}, 0);
  assert.ok(card.calls.some(call => call[0] === "ellipse" && call[3] === 5 && call[4] === 5));
  assert.ok(card.calls.filter(call => call[0] === "scale").every(call => call[1] === 1 && call[2] === 1));
});

test("radial drawing restores the canvas even when an individual body painter throws", () => {
  const { ctx, calls } = recordingContext();
  assert.throws(() => drawRadialBodies(ctx, 3, geometry, () => { throw new Error("paint failed"); }), /paint failed/);
  assert.equal(calls.filter(call => call[0] === "save").length, 1);
  assert.equal(calls.filter(call => call[0] === "restore").length, 1);
});

test("antEgg declared count is the single source for server charges and slot card metadata", () => {
  const world = new GameWorld({ random: () => 0.5 });
  world.mobs.clear();
  const player = world.addPlayer("egg-count-owner", { name: "count", level: 50, xp: 0, kills: 0,
    talents: [], inventory: { "antEgg:0": 1 }, loadout: [{ type: "antEgg", rarity: 0 }], reserve: [] });
  const petal = player.petals[0], expected = resolveBodyCount(antEgg.definition);
  assert.equal(petal.charges.length, expected);
  assert.equal(petal.eggCount, expected);
  const slot = world.snapshot(player).players.find(item => item.id === player.id).petals[0];
  assert.equal(slot.bodyCount, expected);
  assert.equal(resolveBodyCount(antEgg.definition, slot), expected);
  assert.equal(antEgg.definition.radius, 13);
});
