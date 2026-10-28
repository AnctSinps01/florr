import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { freshProfile } from "../server/store.js";
import { mobStats } from "../shared/balance.js";

function fixture() {
  const events = [];
  const world = new GameWorld({ random: () => 0.5, onEvent: event => events.push(event) });
  world.mobs.clear();
  const player = world.addPlayer("one", freshProfile("测试花"));
  player.petals = [];
  return { world, player, events };
}
function chainAt(world, x = 1000, y = 1000) {
  const head = world.spawnMob("centipede", 0, { x, y });
  return { head, parts: [...world.mobs.values()].filter(mob => mob.chainId === head.id)
    .sort((a, b) => a.chainIndex - b.chainIndex) };
}

test("each circular segment has independent health, contribution credit and drops", () => {
  const { world, player, events } = fixture();
  const { parts } = chainAt(world);
  assert.equal(parts.length, 7);
  const previous = parts.map(body => body.hp);
  const target = parts[3];
  world.damageMob(target, 1, player);
  assert.equal(target.hp, previous[3] - 1);
  for (const [index, body] of parts.entries()) if (index !== 3) {
    assert.equal(body.hp, previous[index]);
    assert.equal(body.contributors.has(player.id), false);
  }
  world.damageMob(target, target.hp, player);
  assert.equal(world.mobs.size, 6);
  assert.equal(player.profile.kills, 1);
  assert.equal(events.filter(event => event.type === "kill").length, 1);
  assert.equal(events.find(event => event.type === "kill").id, target.id);
  assert.ok(world.drops.size > 0);
  for (const drop of world.drops.values()) {
    assert.equal(drop.fromX, target.x);
    assert.equal(drop.fromY, target.y);
    assert.equal(drop.owner, player.id);
  }
});

test("cutting a middle segment creates two chains and preserves every surviving original appearance", () => {
  const { world, player } = fixture();
  const { parts } = chainAt(world);
  world.damageMob(parts[3], parts[3].hp, player);
  const heads = [...world.mobs.values()].filter(body => body.chainIndex === 0);
  assert.equal(heads.length, 2);
  assert.deepEqual(heads.map(head => head.chainLength), [3, 3]);
  assert.equal(parts[2].chainNext, null);
  assert.equal(parts[4].chainPrev, null);
  assert.equal(parts[4].chainIndex, 0);
  for (const [index, body] of parts.entries()) if (index !== 3) {
    assert.equal(body.partIndex, index);
    assert.equal(body.partCount, 7);
  }
  const snapshot = world.snapshot().mobs;
  assert.equal(snapshot.find(body => body.id === parts[4].id).partIndex, 4);
  world.damageMob(parts[4], parts[4].hp, player);
  assert.equal(parts[5].chainIndex, 0);
  assert.equal(parts[5].partIndex, 5);
  assert.equal(parts[5].chainLength, 2);
});

test("only a chain head senses a player, and its active aggro faces the player directly", () => {
  const { world, player } = fixture();
  const { head, parts } = chainAt(world);
  head.angle = 0;
  head.walkAngle = 0;
  head.walkUntil = 100;
  // Place a straight chain behind the head, with the tail near the player.
  for (const [index, body] of parts.entries()) {
    body.x = 1000 - index * 60;
    body.y = 1000;
    body.angle = 0;
  }
  player.x = 640;
  player.y = 1100;
  world.update(0.04);
  assert.equal(head.angle, 0, "a player near the tail must not trigger head aggro");
  for (const body of parts.slice(1)) assert.equal(body.walkUntil, 0, "followers have no wandering AI");
  player.x = head.x;
  player.y = head.y - 200;
  const expected = Math.atan2(player.y - head.y, player.x - head.x);
  world.update(0.04);
  assert.ok(Math.abs(head.angle - expected) < 1e-8, "aggro must not be constrained by wander turning speed");
});

test("antHole and queen use ordinary mob lifecycle without fixed encounters or boss notices", () => {
  const { world, player, events } = fixture();
  assert.equal(world.encounters.some(encounter => ["queen", "antHole"].includes(encounter.type)), false);
  for (const type of ["queen", "antHole"]) {
    const mob = world.spawnMob(type, 0, { x: 5400, y: 6500 });
    const stats = mobStats(type, 0), before = events.length;
    world.damageMob(mob, mob.hp + stats.armor + 1, player);
    assert.equal(world.mobs.has(mob.id), false, `${type}: ordinary damage kills after armor`);
    assert.equal(events.slice(before).some(event => event.type === "notice"), false, `${type}: no boss notice`);
    assert.ok(events.slice(before).some(event => event.type === "kill" && event.id === mob.id));
  }
  const positions = [...world.mobs.values()].filter(mob => ["queen", "antHole"].includes(mob.type));
  assert.equal(positions.some(mob => mob.x === 5400 && mob.y === 6500 && mob.encounterId), false);
});
