import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { petalStats } from "../shared/catalog.js";
import { PLAYER_BASE_SPEED } from "../shared/balance.js";
import { PETAL_MOTION, PETAL_ORBIT } from "../shared/config/petals.js";
import { advancePetal } from "../shared/petal-physics.js";
import { talentState } from "../shared/talents.js";

const near = (actual, expected, epsilon = 1e-7) => assert.ok(
  Math.abs(actual - expected) <= epsilon, `${actual} should be near ${expected}`);
const physicalUnits = player => player.petals.filter(Boolean).flatMap(item => item.egg
  ? item.charges.filter(charge => charge.state === "pop" && charge.hp > 0).map(body => ({ item, body }))
  : item.ready && item.hp > 0 ? [{ item, body: item }] : []);

function fixture() {
  const world = new GameWorld({ random: () => 0.5 });
  world.mobs.clear(); world.drops.clear(); world.encounters = []; world.spawnTimer = -Infinity;
  const loadout = [
    ...Array.from({ length: 5 }, () => ({ type: "wing", rarity: 7 })),
    { type: "basic", rarity: 0 }, { type: "magnet", rarity: 0 }, { type: "antEgg", rarity: 1 },
  ];
  const inventory = {};
  for (const item of loadout) {
    const key = `${item.type}:${item.rarity}`;
    inventory[key] = (inventory[key] || 0) + 1;
  }
  const talents = ["root", "range1", "range2", "range3", ...Array.from({ length: 6 }, (_, i) => `spin${i + 1}`)];
  const player = world.addPlayer("orbit-follow", {
    name: "orbit follower", level: 60, xp: 0, kills: 0, inventory, talents, loadout, reserve: [],
  });
  player.x = player.y = 1000; player.angle = 0;
  const egg = player.petals.find(item => item?.egg);
  assert.equal(egg.type, "antEgg");
  assert.ok(egg.charges.length > 0);
  for (const charge of egg.charges) Object.assign(charge,
    { state: "pop", cooldown: 0, popTimer: 1000, hp: charge.maxHp });
  const stats = player.petals.filter(Boolean).map(item => petalStats(item.type, item.rarity));
  const speed = PLAYER_BASE_SPEED + stats.reduce((sum, entry) => sum + (entry.speed || 0), 0);
  const spin = 1.9 + stats.reduce((sum, entry) => sum + (entry.spin || 0), 0) + talentState(player.profile).spinBonus;
  return { world, player, egg, speed, spin };
}

function settleExactly({ world, player, speed, spin }, stance = "attack", moving = true) {
  world.input(player, { x: moving ? 1 : 0, y: 0, stance });
  world.update(0);
  const flowerVx = moving ? speed : 0;
  player.vx = flowerVx; player.vy = 0;
  for (const { body } of physicalUnits(player)) {
    body.x = body.targetX; body.y = body.targetY;
    body.vx = flowerVx - spin * (body.targetY - player.y);
    body.vy = spin * (body.targetX - player.x);
  }
}

test("world carries extended ordinary petals and each ant egg charge while magnets keep normal orbit", () => {
  const state = fixture(), { world, player, egg, speed, spin } = state;
  settleExactly(state);
  const extended = PETAL_ORBIT.attack + talentState(player.profile).rangeBonus;
  assert.ok(extended * spin > PETAL_MOTION.maxSpeed);
  const units = physicalUnits(player), expectedCount = 7 + egg.charges.length;
  assert.equal(units.length, expectedCount);
  for (let frame = 0; frame < 100; frame++) {
    world.input(player, { x: 1, y: 0, stance: "attack" });
    world.update(0.04);
    near(player.vx, speed); near(player.vy, 0);
    for (const { item, body } of units) {
      const radius = item.type === "magnet" ? PETAL_ORBIT.normal : extended;
      near(body.x, body.targetX); near(body.y, body.targetY);
      near(Math.hypot(body.x - player.x, body.y - player.y), radius);
      near(body.vx, speed - spin * (body.targetY - player.y));
      near(body.vy, spin * (body.targetX - player.x));
      assert.equal(Object.hasOwn(body, "motion"), false);
    }
    assert.ok(units.some(({ item, body }) => item.type !== "magnet" &&
      Math.hypot(body.vx, body.vy) > PETAL_MOTION.maxSpeed));
  }
  const snapshot = world.snapshot(player).players.find(entry => entry.id === player.id);
  assert.equal(snapshot.ring.length, expectedCount);
  for (const { item, body } of units) {
    const key = item.egg ? `${item.slot}:${body.index}` : `${item.slot}`;
    const entry = snapshot.ring.find(row => row.unitKey === key);
    assert.ok(entry);
    near(entry.vx, Math.round(body.vx * 100) / 100);
    near(entry.vy, Math.round(body.vy * 100) / 100);
    assert.equal(Object.hasOwn(entry, "motion"), false);
    assert.equal(Object.hasOwn(entry, "startX"), false);
    assert.equal(Object.hasOwn(entry, "endVx"), false);
  }
});

test("world stance switches preserve gradual spring expansion and contraction", () => {
  const state = fixture(), { world, player } = state;
  for (const [before, after] of [["neutral", "attack"], ["attack", "defend"]]) {
    settleExactly(state, before, false);
    const petal = player.petals.find(item => item?.type === "basic");
    const oldRadius = Math.hypot(petal.x - player.x, petal.y - player.y);
    world.input(player, { x: 0, y: 0, stance: after });
    world.update(0.04);
    const targetRadius = Math.hypot(petal.targetX - player.x, petal.targetY - player.y);
    const actualRadius = Math.hypot(petal.x - player.x, petal.y - player.y);
    assert.ok(Math.abs(actualRadius - oldRadius) < Math.abs(targetRadius - oldRadius) / 2);
    assert.ok(Math.hypot(petal.x - petal.targetX, petal.y - petal.targetY) > 1,
      "the orbit radius change must remain spring error rather than transport");
  }
});

test("direct simulatePetals without a frame does not reuse previous update transport", () => {
  const state = fixture(), { world, player } = state;
  settleExactly(state);
  world.input(player, { x: 1, y: 0, stance: "attack" });
  world.update(0.04);
  const { item, body } = physicalUnits(player).find(unit => unit.item.type === "basic");
  const expected = { ...body };
  advancePetal(expected, { x: body.targetX, y: body.targetY }, [], petalStats(item.type, item.rarity).radius, 0.04);
  world.simulatePetals([player], 0.04);
  for (const field of ["x", "y", "vx", "vy"]) near(body[field], expected[field]);
});
