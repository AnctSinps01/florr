import assert from "node:assert/strict";
import test from "node:test";
import { GameWorld } from "../server/world.js";
import { freshProfile } from "../server/store.js";
import { petalStats } from "../shared/catalog.js";

function fixture(type, rarity = 0, talents = ["root"]) {
  const profile = freshProfile("重复主体测试");
  profile.level = 20;
  profile.talents = talents;
  profile.loadout = [{ type, rarity }, null, null, null, null];
  const events = [];
  const world = new GameWorld({ random: () => 0.5, onEvent: event => events.push(event) });
  world.mobs.clear();
  const player = world.addPlayer("duplicate-owner", profile);
  return { world, player, events };
}

function petal(player) {
  return player.petals[0];
}

test("light keeps five bodies, then duplicate1 and duplicate2 add one body each", () => {
  const { world, player } = fixture("light");
  const item = petal(player);
  assert.equal(item.bodyCount, 5);
  assert.equal(item.bodies.length, 5);
  assert.ok(item.bodies.every(body => body.ready && body.hp === body.maxHp));
  const first = item.bodies[0];
  player.profile.talents = ["root", "duplicate1"];
  world.syncPetalBodyCounts(player);
  assert.equal(item.bodies.length, 6);
  assert.strictEqual(item.bodies[0], first);
  player.profile.talents = ["root", "duplicate1", "duplicate2"];
  world.syncPetalBodyCounts(player);
  assert.equal(item.bodies.length, 7);
  assert.strictEqual(item.bodies[0], first);
});

test("unlock and refund preserve existing bodies while only new bodies reload", () => {
  const { world, player } = fixture("light");
  const item = petal(player), first = item.bodies[0];
  first.hp = first.maxHp / 2;
  first.x = 321;
  first.y = 654;
  first.cooldown = 0;
  const before = { hp: first.hp, x: first.x, y: first.y, cooldown: first.cooldown };
  assert.equal(world.unlockTalent(player, { node: "duplicate1" }), undefined);
  assert.equal(item.bodies.length, 6);
  assert.strictEqual(item.bodies[0], first);
  assert.deepEqual({ hp: first.hp, x: first.x, y: first.y, cooldown: first.cooldown }, before);
  const added = item.bodies[5];
  assert.equal(added.ready, false);
  assert.ok(added.cooldown > 0);
  assert.equal(Object.hasOwn(added, "bodies"), false);
  assert.equal(Object.hasOwn(added, "charges"), false);
  assert.doesNotThrow(() => JSON.stringify(added));
  assert.equal(world.unlockTalent(player, { node: "duplicate2" }), undefined);
  assert.equal(item.bodies.length, 7);
  assert.equal(world.refundTalent(player, { node: "root" }), undefined);
  assert.equal(item.bodies.length, 5);
  assert.strictEqual(item.bodies[0], first);
  assert.deepEqual({ hp: first.hp, x: first.x, y: first.y, cooldown: first.cooldown }, before);
  player.alive = false;
  assert.equal(typeof world.unlockTalent(player, { node: "duplicate1" }), "string");
  assert.equal(typeof world.refundTalent(player, { node: "root" }), "string");
  assert.equal(item.bodies.length, 5);
});

test("respawning a duplicate light card reloads every body", () => {
  const { world, player } = fixture("light", 0, ["root", "duplicate1"]);
  const item = petal(player);
  assert.equal(item.bodies.length, 6);
  player.alive = false;
  world.respawn(player);
  const reloaded = petal(player);
  assert.equal(reloaded.bodies.length, 6);
  assert.ok(reloaded.bodies.every(body => !body.ready && body.hp === 0 && body.cooldown > 0));
});

test("egg bodies use base count plus duplicate bonus and removing a bonus kills removed allies", () => {
  const { world, player } = fixture("antEgg");
  const item = petal(player);
  assert.equal(item.eggCount, 4);
  player.profile.talents = ["root", "duplicate1"];
  world.syncPetalBodyCounts(player);
  assert.equal(item.charges.length, 5);
  player.profile.talents = ["root", "duplicate1", "duplicate2"];
  world.syncPetalBodyCounts(player);
  assert.equal(item.charges.length, 6);
  assert.ok(item.charges.slice(4).every(charge => !Object.hasOwn(charge, "charges")));
  assert.doesNotThrow(() => JSON.stringify(item.charges.slice(4)));
  const removed = item.charges[5];
  removed.state = "ant";
  const ally = world.spawnMob("ant", 0, { x: player.x, y: player.y }, {
    eggOwner: player.id, eggSlot: 0, eggCharge: removed.index,
    eggType: "antEgg", eggRarity: 0,
  });
  removed.mobId = ally.id;
  player.profile.talents = ["root"];
  world.syncPetalBodyCounts(player);
  assert.equal(item.charges.length, 4);
  assert.equal(world.mobs.has(ally.id), false);
});

test("ordinary multi bodies reload independently and keep base flower healing once", () => {
  const { world, player } = fixture("light");
  const item = petal(player);
  for (const body of item.bodies) {
    body.ready = true;
    body.hp = body.maxHp;
    body.cooldown = 0;
  }
  const first = item.bodies[0], second = item.bodies[1];
  player.hp = 50;
  first.hp = 0;
  first.ready = false;
  first.cooldown = 0.2;
  second.hp = second.maxHp / 2;
  const before = player.hp;
  world.update(0.1);
  assert.equal(first.ready, false);
  assert.equal(second.ready, true);
  assert.equal(second.hp, second.maxHp / 2);
  assert.ok(player.hp > before);
  const healOnce = (1 + (petalStats("light", 0).heal || 0)) * 0.1;
  assert.ok(player.hp - before <= healOnce + 0.01);
  assert.ok(player.hp - before >= healOnce - 0.01);
  world.update(0.2);
  assert.equal(first.ready, true);
  assert.equal(first.hp, first.maxHp);
});

test("light passive spin is counted once for six and seven physical bodies", () => {
  const { world, player } = fixture("light", 0, ["root", "duplicate1"]);
  const item = petal(player);
  assert.equal(item.bodies.length, 6);
  player.profile.talents = ["root", "duplicate1", "duplicate2"];
  world.syncPetalBodyCounts(player);
  assert.equal(item.bodies.length, 7);
  const snapshot = world.snapshot(player).players[0];
  assert.equal(snapshot.petals[0].bodyCount, 7);
  const before = player.angle;
  const spin = petalStats("light", 0).spin;
  world.update(0.1);
  const delta = (player.angle - before + Math.PI * 2) % (Math.PI * 2);
  assert.ok(Math.abs(delta - (1.9 + spin) * 0.1) < 0.01);
});

test("ordinary multi-body combat damages only the contacted body and emits its stable key", () => {
  const { world, player, events } = fixture("light");
  const item = petal(player);
  for (const [index, body] of item.bodies.entries()) {
    body.ready = true;
    body.hp = body.maxHp;
    body.targetX = body.x = index ? player.x + 300 + index * 30 : player.x;
    body.targetY = body.y = index ? player.y + 300 + index * 30 : player.y;
  }
  const first = item.bodies[0], second = item.bodies[1];
  const mob = world.spawnMob("dummy", 0, { x: first.x, y: first.y });
  const firstHp = first.hp, secondHp = second.hp;
  world.simulatePetals([player], 0.05, world.rebuildMobIndex(), new Map());
  assert.ok(first.hp < firstHp);
  assert.equal(second.hp, secondHp);
  const hits = events.filter(event => event.type === "hit" && event.kind === "petal");
  assert.ok(hits.some(event => event.unitKey === "0:body:0"));
  assert.ok(hits.every(event => event.unitKey !== "0:body:1"));
});

test("single-body petals and one-body eggs remain unchanged under duplicate talents", () => {
  const stinger = fixture("stinger", 0, ["root", "duplicate1", "duplicate2"]);
  assert.equal(petal(stinger.player).bodies, undefined);
  assert.equal(stinger.world.snapshot(stinger.player).players[0].petals[0].bodyCount, 1);
  const beetleEgg = fixture("beetleEgg", 0, ["root", "duplicate1", "duplicate2"]);
  assert.equal(petal(beetleEgg.player).charges.length, 1);
});

test("multi-body ring snapshots expose one drawable unit per physical body with stable keys", () => {
  for (const rarity of [8, 9]) {
    const { world, player } = fixture("light", rarity, ["root", "duplicate1"]);
    const item = petal(player);
    for (const body of item.bodies) {
      body.ready = true;
      body.hp = body.maxHp;
    }
    const snapshot = world.snapshot(player).players[0];
    assert.equal(snapshot.petals[0].bodyCount, 6);
    assert.equal(snapshot.ring.length, 6);
    assert.equal(new Set(snapshot.ring.map(unit => unit.unitKey)).size, 6);
    assert.ok(snapshot.ring.every(unit => unit.bodyCount === 1 && unit.ring === false));
  }
});
