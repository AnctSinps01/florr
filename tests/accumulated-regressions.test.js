import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { freshProfile } from "../server/store.js";
import { MOBS, petalStats } from "../shared/catalog.js";
import { FLOWER_RADIUS, MOB_BASE_SIZE, MOB_RARITY_TABLE, mobStats } from "../shared/balance.js";
import { PETAL_MOTION, advancePetal, petalAttraction } from "../shared/petal-physics.js";

const near = (a, b, epsilon = 1e-7) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);
function fixture() {
  const events = [];
  const world = new GameWorld({ random: () => 0.5, onEvent: event => events.push(event) });
  world.mobs.clear();
  const profile = freshProfile("回归检查");
  profile.loadout = [null, { type: "basic", rarity: 0 }, null, { type: "basic", rarity: 0 }, null];
  profile.reserve = Array(5).fill(null);
  const p = world.addPlayer("fixture", profile);
  p.x = 1800; p.y = 1500;
  world.rebuildPetals(p, true);
  return { world, p, events };
}

test("sparse equipped slots occupy two opposite orbit points and retain slot identities", () => {
  const { world, p } = fixture();
  world.update(0.04);
  assert.equal(p.petals[0], null);
  assert.deepEqual(p.petals.filter(Boolean).map(petal => petal.slot), [1, 3]);
  near(p.petals[1].targetX + p.petals[3].targetX, 2 * p.x);
  near(p.petals[1].targetY + p.petals[3].targetY, 2 * p.y);
  near(Math.hypot(p.petals[1].targetX - p.x, p.petals[1].targetY - p.y), 68);
});

test("attraction sensing stays at the orbit point while force follows the physical petal", () => {
  const radius = 4, target = { x: 0, y: 0 }, body = { x: -100, y: 0, vx: 0, vy: 0 };
  const monster = { id: "near-orbit", x: 20, y: 0, radius: 12 };
  const settings = { range: 16, weight: 0.1 };
  const before = structuredClone(monster);
  assert.equal(petalAttraction(body, [monster], radius, settings, 300).id, null);
  assert.equal(petalAttraction(body, [monster], radius, settings, 300, target).id, monster.id);
  const pulled = { ...body }, free = { ...body };
  advancePetal(pulled, target, [monster], radius, 0.04, { ...PETAL_MOTION, attraction: settings });
  advancePetal(free, target, [], radius, 0.04, { ...PETAL_MOTION, attraction: settings });
  assert.ok(pulled.x > free.x, "orbit sensor must activate even when the physical petal is far away");
  const nearBody = { x: 0, y: 0 };
  assert.equal(petalAttraction(nearBody, [monster], radius, settings, 300, { x: -100, y: 0 }).id, null);
  assert.deepEqual(monster, before);
});

test("training dummy contact wears and breaks petals with the normal durability rules", () => {
  const { world, p, events } = fixture();
  const petal = p.petals[1], stats = petalStats(petal.type, petal.rarity);
  const dummyStats = mobStats("dummy", 0);
  const dummy = world.spawnMob("dummy", 0, { x: p.x + 68 + dummyStats.radius + stats.radius - 0.1, y: p.y });
  p.angle = 0;
  petal.x = p.x + 68; petal.y = p.y;
  petal.targetX = petal.x; petal.targetY = petal.y;
  petal.hp = mobStats("dummy", 0).damage * 0.65 * 0.5;
  world.simulatePetals([p], 0.04);
  assert.equal(petal.ready, false);
  assert.equal(petal.hp, 0);
  assert.equal(petal.cooldown, stats.reload);
  assert.ok(events.some(event => event.kind === "petal" && event.slot === 1 && event.damage > 0));
  assert.ok(world.mobs.has(dummy.id));
});

test("bulk crafting consumes all eligible free copies while preserving both equipment banks", () => {
  for (const success of [true, false]) {
    const { world, p, events } = fixture();
    p.profile.reserve[0] = { type: "basic", rarity: 1 };
    p.profile.inventory["basic:1"] = 19;
    world.random = () => success ? 0 : 0.999999;
    const banks = structuredClone([p.profile.loadout, p.profile.reserve]);
    assert.equal(world.craft(p, { petal: "basic", rarity: 1, all: true }), undefined);
    const result = events.find(event => event.type === "craft");
    assert.equal(result.all, true);
    assert.equal(result.attempts, success ? 3 : 7);
    assert.equal(result.consumed, success ? 15 : 14);
    assert.equal(world.available(p, "basic", 1), success ? 3 : 4);
    assert.deepEqual([p.profile.loadout, p.profile.reserve], banks);
    assert.equal(p.profile.inventory["basic:2"] || 0, success ? 3 : 0);
  }
});

test("rarity scaling consistently controls spawned mob health, damage and radius", () => {
  const { world } = fixture();
  for (const type of ["ladybug", "bee", "cactus", "dummy"]) {
    for (const rarity of [0, 1, 4, 7]) {
      const stats = mobStats(type, rarity), mob = world.spawnMob(type, rarity, { x: 2200, y: 1800 });
      const row = MOB_RARITY_TABLE[rarity], base = MOBS[type];
      assert.ok(row, `configured rarity row ${rarity}`);
      near(stats.hp, base.hp * row.hp);
      near(stats.damage, base.damage * row.damage);
      near(stats.radius, (base.baseSize ?? MOB_BASE_SIZE) * row.size / MOB_RARITY_TABLE[0].size);
      near(mob.hp, stats.hp);
      near(mob.radius, stats.radius);
    }
  }
  assert.ok(FLOWER_RADIUS > 0);
});
