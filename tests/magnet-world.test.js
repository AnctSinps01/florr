import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { petalStats, MOBS } from "../shared/catalog.js";
import { PLAYER_PICKUP_RADIUS } from "../shared/balance.js";
import { PETAL_ORBIT } from "../shared/config/petals.js";
import { talentState } from "../shared/talents.js";
import { validateContent } from "../shared/content/registry.js";
import * as magnet from "../shared/content/petals/magnet.js";

const card = (type, rarity = 0) => ({ type, rarity });
function fixture(main = [], reserve = [], talents = []) {
  const events = [], world = new GameWorld({ random: () => 0.5,
    onEvent: event => events.push(event) });
  world.mobs.clear();
  world.drops.clear();
  world.encounters = [];
  world.spawnTimer = -Infinity;
  const inventory = {};
  for (const item of [...main, ...reserve].filter(Boolean)) {
    const key = `${item.type}:${item.rarity}`;
    inventory[key] = (inventory[key] || 0) + 1;
  }
  const player = world.addPlayer("magnet-owner", { name: "magnet tester", level: 50,
    xp: 0, kills: 0, talents, inventory, loadout: main, reserve });
  player.x = player.y = 1000;
  return { world, player, events };
}
function drop(world, player, id, distance, extra = {}) {
  const item = { id, type: "basic", rarity: 0, x: player.x + distance, y: player.y,
    born: world.time - 1, availableAt: world.time, expires: world.time + 60, ...extra };
  world.drops.set(id, item);
  return item;
}

test("pickup radius keeps the baseline and adds only main-slot magnet bonuses", () => {
  for (const example of [
    { main: [], reserve: [] },
    { main: [], reserve: [card("magnet", 7)] },
    { main: [card("magnet")], reserve: [] },
    { main: [card("magnet"), card("magnet", 3)], reserve: [card("magnet", 7)] },
    { main: [card("magnet")], reserve: [], reloading: true },
    { main: [card("magnet", 8)], reserve: [card("magnet", 9)] },
    { main: [card("magnet", 9)], reserve: [card("magnet", 8)], reloading: true },
  ]) {
    const { world, player } = fixture(example.main, example.reserve);
    if (example.reloading) Object.assign(player.petals[0], { ready: false, hp: 0, cooldown: 2 });
    const range = PLAYER_PICKUP_RADIUS + example.main.reduce((sum, item) =>
      sum + (item ? petalStats(item.type, item.rarity).pickupRadius || 0 : 0), 0);
    drop(world, player, "inside", range - 1);
    drop(world, player, "outside", range + 1);
    world.update(0);
    assert.equal(world.drops.has("inside"), false);
    assert.equal(world.drops.has("outside"), true);
    assert.equal(player.profile.inventory["basic:0"], 1);
  }
});

test("moving a magnet to reserve removes its bonus and swapping back restores it", () => {
  const { world, player } = fixture([card("magnet")]);
  drop(world, player, "beyond-base", PLAYER_PICKUP_RADIUS + petalStats("magnet", 0).pickupRadius / 2);
  assert.equal(world.swap(player, { slot: 0 }), undefined);
  world.update(0);
  assert.equal(world.drops.has("beyond-base"), true);
  assert.equal(world.swap(player, { slot: 0 }), undefined);
  world.update(0);
  assert.equal(world.drops.has("beyond-base"), false);
});

test("larger pickup radius preserves ownership, availability and expiry gates", () => {
  const { world, player, events } = fixture([card("magnet", 7)]);
  const distance = PLAYER_PICKUP_RADIUS + petalStats("magnet", 7).pickupRadius / 2;
  drop(world, player, "available", distance);
  drop(world, player, "protected", distance, { owner: "another-player", publicAt: world.time + 10 });
  drop(world, player, "in-flight", distance, { availableAt: world.time + 1 });
  drop(world, player, "expired", distance, { expires: world.time });
  world.update(0);
  assert.equal(player.profile.inventory["basic:0"], 1);
  assert.equal(world.drops.has("protected"), true);
  assert.equal(world.drops.has("in-flight"), true);
  assert.deepEqual(events.filter(event => event.type === "pickup").map(event => event.dropId), ["available"]);
});

test("magnet stays at normal attack radius while ordinary petals and eggs still extend", () => {
  const { world, player } = fixture([card("magnet"), card("basic"), card("antEgg")], [],
    ["root", "range1", "range2", "range3"]);
  const bonus = talentState(player.profile).rangeBonus;
  assert.ok(bonus > 0);
  const distance = body => Math.hypot(body.targetX - player.x, body.targetY - player.y);
  for (const stance of ["neutral", "attack", "defend"]) {
    player.stance = stance;
    player.inputAt = world.time;
    world.update(0);
    const ordinary = stance === "attack" ? PETAL_ORBIT.attack + bonus
      : stance === "defend" ? PETAL_ORBIT.defend : PETAL_ORBIT.normal;
    const magnetic = stance === "defend" ? PETAL_ORBIT.defend : PETAL_ORBIT.normal;
    assert.ok(Math.abs(distance(player.petals[0]) - magnetic) < 1e-8);
    assert.ok(Math.abs(distance(player.petals[1]) - ordinary) < 1e-8);
    for (const charge of player.petals[2].charges)
      assert.ok(Math.abs(distance(charge) - ordinary) < 1e-8);
  }
});

test("extend is a boolean capability and beetles make magnets obtainable", () => {
  for (const invalid of [0, 1, "false", null])
    assert.throws(() => validateContent("petals", "magnet", {
      ...magnet, definition: { ...magnet.definition, extend: invalid },
    }), /extend must be boolean/);
  assert.doesNotThrow(() => validateContent("petals", "magnet", magnet));
  assert.ok(MOBS.beetle.drops.includes("magnet"));
});
