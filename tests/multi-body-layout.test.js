import test from "node:test";
import assert from "node:assert/strict";
import { radialBodyLayout, drawRadialBodies, resolveBodyCount } from "../shared/presentation/multi-body.js";
import * as antEgg from "../shared/content/petals/antEgg.js";
import * as beetleEgg from "../shared/content/petals/beetleEgg.js";
import { GameWorld } from "../server/world.js";

const geometry = { orbitRadius: 7 };
const near = (actual, expected, epsilon = 1e-9) => assert.ok(Math.abs(actual - expected) < epsilon,
  `${actual} should be near ${expected}`);

test("multi-body cards center one body and preserve the configured orbit for every count", () => {
  assert.deepEqual(radialBodyLayout(1, geometry), [{ x: 0, y: 0, angle: -Math.PI / 2 }]);
  for (const count of [2, 3, 4, 5, 8, 20]) {
    const poses = radialBodyLayout(count, geometry);
    assert.equal(poses.length, count);
    near(poses[0].x, 0); near(poses[0].y, -geometry.orbitRadius);
    for (let i = 0; i < poses.length; i++) {
      near(poses[i].angle, -Math.PI / 2 + Math.PI * 2 * i / count);
      near(Math.hypot(poses[i].x, poses[i].y), geometry.orbitRadius);
    }
  }
  for (const orbitRadius of [0, 0.1, 100]) {
    const poses = radialBodyLayout(20, { orbitRadius });
    for (const pose of poses) near(Math.hypot(pose.x, pose.y), orbitRadius);
  }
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

test("egg cards preserve body artwork size for every count and ring charges remain single bodies", () => {
  for (const module of [antEgg, beetleEgg]) {
    const baseline = recordingContext();
    module.draw(baseline.ctx, { bodyCount: 1 }, 0);
    const outline = baseline.calls.find(call => call[0] === "ellipse");
    for (const count of [1, 3, 6, 20]) {
      const card = recordingContext();
      module.draw(card.ctx, { bodyCount: count, count: 100 }, 0);
      // Each body paints its outline and one highlight with ellipse().
      const ellipses = card.calls.filter(call => call[0] === "ellipse");
      assert.equal(ellipses.length, count * 2);
      for (let i = 0; i < ellipses.length; i += 2)
        assert.deepEqual(ellipses[i].slice(3, 5), outline.slice(3, 5));
      assert.equal(card.calls.some(call => call[0] === "scale"), false,
        "layout must not shrink artwork when bodies overlap");
      const ring = recordingContext();
      module.draw(ring.ctx, { ring: true, bodyCount: count }, 0);
      assert.equal(ring.calls.filter(call => call[0] === "ellipse").length, 2);
      const configured = { ...module.definition, egg: { ...module.definition.egg, count } };
      const defaults = recordingContext();
      module.draw(defaults.ctx, { count: 100 }, 0, configured);
      assert.equal(defaults.calls.filter(call => call[0] === "ellipse").length, count * 2);
    }
  }
  const ring = recordingContext();
  antEgg.draw(ring.ctx, { ring: true }, 0);
  assert.ok(ring.calls.some(call => call[0] === "ellipse" && call[3] === 10 && call[4] === 10));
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
