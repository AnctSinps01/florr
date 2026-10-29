import test from "node:test";
import assert from "node:assert/strict";
import { MOBS } from "../shared/catalog.js";
import {
  ALLY_SIZE_TABLE, BASE_MOB_SIZE, MOB_BASE_RADIUS, MOB_BASE_SIZE,
  resolveAllyRadius, resolveMobStats,
} from "../shared/config/balance.js";
import { allyRadius, mobStats } from "../shared/balance.js";
import { GameWorld } from "../server/world.js";

const near = (actual, expected) => assert.ok(
  Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)),
  `${actual} should be close to ${expected}`,
);

test("allied size rows retain the original species scale, defaulting to one", () => {
  const ordinary = Object.freeze({ hp: 1, damage: 1 });
  const custom = Object.freeze({ hp: 1, damage: 1, baseSize: 10 });
  for (let rarity = 0; rarity < ALLY_SIZE_TABLE.length; rarity++) {
    const expected = MOB_BASE_RADIUS * BASE_MOB_SIZE * ALLY_SIZE_TABLE[rarity];
    near(resolveAllyRadius(ordinary, rarity), expected);
    near(resolveAllyRadius(custom, rarity), custom.baseSize * ALLY_SIZE_TABLE[rarity] / ALLY_SIZE_TABLE[0]);
    near(resolveMobStats(custom, rarity).radius,
      resolveMobStats(ordinary, rarity).radius * custom.baseSize / MOB_BASE_SIZE);
  }
  for (const invalid of [undefined, 0, -1, NaN, Infinity])
    near(resolveAllyRadius({ ...ordinary, baseSize: invalid }, 0), resolveAllyRadius(ordinary, 0));
  near(resolveAllyRadius(ordinary, -1), resolveAllyRadius(ordinary, 0));
  near(resolveAllyRadius(ordinary, Infinity), resolveAllyRadius(ordinary, 0));
  near(resolveAllyRadius(ordinary, 1.9), resolveAllyRadius(ordinary, 1));
  near(resolveAllyRadius(ordinary, ALLY_SIZE_TABLE.length + 3),
    MOB_BASE_RADIUS * BASE_MOB_SIZE * ALLY_SIZE_TABLE.at(-1));
});

test("every species enters the allied size path without changing hostile stats", () => {
  const world = new GameWorld({ random: () => 0.5 });
  world.mobs.clear();
  const position = { x: 3000, y: 3000 };
  for (const type of Object.keys(MOBS)) {
    const enemy = world.spawnMob(type, 2, position);
    const ally = world.spawnMob(type, 2, position, { eggOwner: "size-owner" });
    near(enemy.radius, mobStats(type, 2).radius);
    near(ally.radius, allyRadius(type, 2));
    assert.equal(ally.hp, enemy.hp);
    assert.equal(ally.maxHp, enemy.maxHp);
    assert.equal(ally.ally, true);
    assert.equal(enemy.ally, false);
    world.mobs.clear();
  }
  // Out-of-table allies hold the last friendly row instead of falling back to
  // hostile growth. This also distinguishes the two spawn paths with equal initial tables.
  const overflow = world.spawnMob("ant", ALLY_SIZE_TABLE.length + 3, position, { eggOwner: "size-owner" });
  near(overflow.radius, allyRadius("ant", overflow.rarity));
  assert.notEqual(overflow.radius, mobStats("ant", overflow.rarity).radius);
});

test("allied linked bodies use their final radius before spacing and snapshot creation", () => {
  const events = [];
  const world = new GameWorld({ random: () => 0.5, onEvent: event => events.push(event) });
  world.mobs.clear();
  const head = world.spawnMob("centipede", 3, { x: 3000, y: 3000 }, { eggOwner: "size-owner" });
  const bodies = [...world.mobs.values()].sort((a, b) => a.partIndex - b.partIndex);
  assert.ok(bodies.length > 1);
  for (let index = 0; index < bodies.length; index++) {
    const body = bodies[index];
    near(body.radius, allyRadius("centipede", 3));
    assert.equal(body.ally, true);
    if (index > 0) near(Math.hypot(body.x - bodies[index - 1].x, body.y - bodies[index - 1].y),
      body.radius + bodies[index - 1].radius);
  }
  for (const model of world.snapshot().mobs)
    assert.equal(model.radius, Math.round(allyRadius("centipede", 3) * 10) / 10);
  world.killMob(head, null);
  near(events.find(event => event.type === "kill" && event.id === head.id).radius, head.radius);
});
