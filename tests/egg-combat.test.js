import assert from "node:assert/strict";
import test from "node:test";
import { GameWorld } from "../server/world.js";
import { PETALS, petalStats } from "../shared/catalog.js";
import { mobStats, mobXp, MOB_AGGRO_RADIUS } from "../shared/balance.js";
import { PETAL_COMBAT_HITS } from "../shared/simulation.js";
import { CONTACT_MOTION } from "../shared/contact-forces.js";
import { talentState } from "../shared/talents.js";

// These regression cases are saved only; no execution is authorized this round.
function fixture(type = "antEgg", { rarity = 0, talents = [] } = {}) {
  const events = [], world = new GameWorld({ random: () => 0.5,
    onEvent: event => events.push(event) });
  world.mobs.clear();
  const profile = { name: "egg tester", level: 50, xp: 0, kills: 0, talents,
    inventory: { [`${type}:${rarity}`]: 1 },
    loadout: [{ type, rarity }], reserve: [] };
  const player = world.addPlayer("owner", profile);
  player.x = 1000; player.y = 1000;
  return { world, player, events, petal: player.petals[0], stats: petalStats(type, rarity) };
}
function pop(petal, stats, index = 0, overrides = {}) {
  const charge = petal.charges[index];
  Object.assign(charge, { state: "pop", cooldown: 0, popTimer: 1,
    hp: stats.hp, maxHp: stats.hp, hurtAt: -1,
    x: 1400, y: 1000, vx: 0, vy: 0, targetX: 1400, targetY: 1000 }, overrides);
  return charge;
}

test("reload initializes every egg's real durability using current definition and talents", () => {
  for (const type of ["antEgg", "beetleEgg"]) {
    const { world, player, petal, stats } = fixture(type, {
      rarity: 2, talents: ["root", "petalHealth1", "reload1"],
    });
    const talent = talentState(player.profile);
    assert.equal(petal.charges.length, PETALS[type].egg.count);
    for (const charge of petal.charges) {
      assert.equal(charge.hp, 0);
      assert.equal(charge.cooldown, stats.reload * (1 - talent.reloadBonus));
      charge.cooldown = 0;
    }
    world.update(0);
    for (const charge of petal.charges) {
      assert.equal(charge.state, "pop");
      assert.equal(charge.hp, stats.hp * (1 + talent.petalHealthBonus));
      assert.equal(charge.maxHp, charge.hp);
      assert.equal(charge.hurtAt, -1);
    }
  }
});

test("egg contacts apply definition damage and real wear through ordinary combat", () => {
  const { world, player, petal, stats, events } = fixture();
  const charge = pop(petal, stats);
  const dummy = world.spawnMob("dummy", 0, { x: charge.x, y: charge.y });
  const wear = mobStats(dummy.type, dummy.rarity).damage * 0.65;
  const hits = Math.min(Math.max(1, Math.floor(PETAL_COMBAT_HITS)), Math.ceil(stats.hp / wear));
  world.simulatePetals([player], 0);
  const mobHits = events.filter(event => event.type === "hit" && event.kind === "mob");
  const petalHits = events.filter(event => event.type === "hit" && event.kind === "petal");
  assert.equal(mobHits.length, hits);
  assert.ok(mobHits.every(event => event.damage === Math.round(stats.damage * 10) / 10));
  assert.equal(petalHits.length, hits);
  assert.ok(petalHits.every(event => event.unitKey === "0:0" && event.petal === petal.type));
  assert.equal(charge.hp, Math.max(0, stats.hp - wear * hits));
  assert.equal(charge.hurtAt, world.time);
  assert.equal(dummy.hp, dummy.maxHp);
});

test("a broken final-tick egg reloads only itself and never hatches", () => {
  const { world, player, petal, stats, events } = fixture();
  const charge = pop(petal, stats, 0, { hp: 0.01, popTimer: 0 });
  const sibling = pop(petal, stats, 1, { x: 1900, targetX: 1900 });
  world.spawnMob("dummy", 0, { x: charge.x, y: charge.y });
  world.simulatePetals([player], 0);
  assert.equal(charge.state, "reload");
  assert.equal(charge.hp, 0);
  assert.equal(charge.cooldown, stats.reload);
  assert.equal(charge.mobId, null);
  assert.equal(sibling.state, "pop");
  assert.equal(sibling.hp, stats.hp);
  assert.equal([...world.mobs.values()].filter(mob => mob.ally).length, 0);
  const destroyed = events.filter(event => event.kind === "petal" && event.destroyed);
  assert.equal(destroyed.length, 1);
  assert.equal(destroyed[0].unitKey, "0:0");
});

test("a surviving charge hatches only after its normal pop timer and ally death reloads it", () => {
  const { world, player, petal, stats, events } = fixture("beetleEgg", { rarity: 2 });
  const charge = pop(petal, stats, 0, { popTimer: 0.02 });
  world.update(0.01);
  assert.equal(charge.state, "pop");
  world.update(0.01);
  const ally = world.mobs.get(charge.mobId);
  assert.equal(charge.state, "ant");
  assert.equal(ally.type, PETALS[petal.type].egg.mob);
  assert.equal(ally.rarity, 1);
  assert.equal(ally.ally, true);
  assert.equal(ally.eggCharge, charge.index);
  assert.equal(events.filter(event => event.kind === "petal" && event.destroyed).length, 0);
  world.killMob(ally, null);
  assert.equal(charge.state, "reload");
  assert.equal(charge.cooldown, stats.reload);
  assert.equal(charge.mobId, null);
});

test("ring publishes per-unit HP and velocity while slots retain discrete charge metadata", () => {
  const { world, player, petal, stats } = fixture();
  const charge = pop(petal, stats, 2, { hp: stats.hp / 2, vx: 12.5, vy: -7.5, hurtAt: 0 });
  const snapshot = world.snapshot(player).players[0], unit = snapshot.ring[0], slot = snapshot.petals[0];
  assert.equal(unit.key, "0:2");
  assert.equal(unit.unitKey, unit.key);
  assert.equal(unit.hp, charge.hp);
  assert.equal(unit.maxHp, stats.hp);
  assert.equal(unit.hurtAt, 0);
  assert.equal(unit.vx, charge.vx);
  assert.equal(unit.vy, charge.vy);
  assert.equal(slot.hp, 1);
  assert.equal(slot.maxHp, petal.eggCount);
  assert.equal(slot.cardDurability, 1 / petal.eggCount);
  assert.equal(slot.cardDurabilityDiscrete, true);
  for (const field of ["x", "y", "vx", "vy"]) assert.equal(Object.hasOwn(slot, field), false);
  charge.hp = 0;
  assert.equal(world.ringSnapshot(player).length, 0);
  const ordinary = fixture("basic");
  const normalUnit = ordinary.world.ringSnapshot(ordinary.player)[0];
  assert.equal(normalUnit.unitKey, "0");
  assert.equal(normalUnit.maxHp, ordinary.stats.hp);
  assert.equal(Object.hasOwn(ordinary.petal, "hits"), false);
});

test("ordinary petals and pop units share gradual force-driven circular contacts", () => {
  for (const type of ["basic", "antEgg"]) {
    const { world, player, petal, stats } = fixture(type);
    const body = petal.egg ? pop(petal, stats, 0, { hp: 10000 }) : petal;
    Object.assign(body, { hp: 10000, x: 1400, y: 1000, vx: 100, vy: 0,
      targetX: 1450, targetY: 1000 });
    const mob = world.spawnMob("dummy", 0, { x: 1400, y: 1000 });
    world.simulatePetals([player], CONTACT_MOTION.maxStep);
    const separation = Math.hypot(body.x - mob.x, body.y - mob.y);
    assert.ok(separation > 0 && separation < mob.radius + stats.radius,
      "one force substep must move a coincident unit gradually, without projecting it to the surface");
    assert.ok(Number.isFinite(body.vx) && Number.isFinite(body.vy));
    assert.ok(body.hp < 10000);
  }
});

test("training mobs damage flowers and remain hostile ally targets", () => {
  const { world, player, petal, stats, events } = fixture();
  const charge = pop(petal, stats, 0, { popTimer: 0 });
  world.simulatePetals([player], 0);
  const ally = world.mobs.get(charge.mobId);
  const range = MOB_AGGRO_RADIUS;
  const dummy = world.spawnMob("dummy", 0, { x: ally.x + range / 2, y: ally.y });
  const oldX = ally.x;
  world.simulateAlly(ally, 0.01);
  assert.equal(ally.aggro, true);
  assert.ok(ally.x > oldX);
  const oldHp = ally.hp;
  world.resolveAllyCombats(new Map([["pair", [ally, dummy]]]));
  assert.ok(ally.hp < oldHp || !world.mobs.has(ally.id));
  assert.ok(events.some(event => event.kind === "mob" && event.id === dummy.id && event.cause === "ally"));
  player.x = dummy.x; player.y = dummy.y;
  const flowerHp = player.hp;
  world.resolveBodyContacts([player]);
  assert.ok(player.hp < flowerHp);
});

test("hostile and allied aggro boundaries stay fixed across rarity and body size", () => {
  for (const allied of [false, true]) for (const rarity of [0, 7]) for (const radius of [2, 60]) {
    const { world, player } = fixture();
    world.encounters = [];
    world.spawnTimer = Infinity;
    const mob = world.spawnMob("ant", rarity, { x: 1000, y: 1000 },
      allied ? { eggOwner: player.id } : {});
    mob.radius = radius;
    mob.walkUntil = 100;
    const target = allied
      ? world.spawnMob("dummy", 0, { x: 1000, y: 1000 })
      : player;
    for (const offset of [-1, 1]) {
      target.x = mob.x + MOB_AGGRO_RADIUS + offset;
      target.y = mob.y;
      if (allied) world.simulateAlly(mob, 0);
      else world.update(0);
      assert.equal(mob.aggro, offset < 0,
        `${allied ? "ally" : "hostile"} rarity ${rarity}, radius ${radius}, offset ${offset}`);
    }
  }
});

test("spatial target candidates refresh after moving an entity", () => {
  const { world, player, petal, stats } = fixture();
  const charge = pop(petal, stats, 0, { popTimer: 0 });
  world.simulatePetals([player], 0);
  const ally = world.mobs.get(charge.mobId);
  const dummy = world.spawnMob("dummy", 0, { x: 5000, y: 5000 });
  const spatial = world.rebuildMobIndex();
  dummy.x = ally.x + MOB_AGGRO_RADIUS / 2;
  dummy.y = ally.y;
  world.refreshMobIndex(spatial, dummy);
  world.simulateAlly(ally, 0, spatial);
  assert.equal(ally.aggro, true);
});

test("a dead connected poison caster retains kill, XP and protected drop ownership", () => {
  const { world, player } = fixture();
  player.alive = false;
  const mob = world.spawnMob("ant", 0, { x: 3000, y: 3000 });
  Object.assign(mob, { hp: 1, poison: 100, poisonUntil: 100, poisonOwner: player.id });
  mob.contributors.set(player.id, world.time);
  const xp = player.profile.xp, kills = player.profile.kills;
  world.update(0.02);
  assert.equal(world.mobs.has(mob.id), false);
  assert.equal(player.profile.kills, kills + 1);
  assert.equal(player.profile.xp, xp + mobXp(mob.type, mob.rarity));
  assert.ok(world.drops.size > 0);
  for (const drop of world.drops.values()) assert.equal(drop.owner, player.id);
});

test("a dead assist alone receives no reward and a disconnected poison caster has no attribution", () => {
  for (const disconnected of [false, true]) {
    const { world, player } = fixture();
    player.alive = false;
    const mob = world.spawnMob("ant", 0, { x: 3000, y: 3000 });
    mob.contributors.set(player.id, world.time);
    if (disconnected) {
      Object.assign(mob, { hp: 1, poison: 100, poisonUntil: 100, poisonOwner: player.id });
      world.removePlayer(player.id);
      world.update(0.02);
    } else world.killMob(mob, null);
    assert.equal(player.profile.kills, 0);
    assert.equal(player.profile.xp, 0);
    for (const drop of world.drops.values()) assert.equal(drop.owner, undefined);
  }
});

test("drop expiry at equality removes it and excludes pickup and snapshots", () => {
  const { world, player } = fixture();
  world.drops.set("edge", { id: "edge", type: "basic", rarity: 0,
    x: player.x, y: player.y, availableAt: 0, publicAt: 0, expires: world.time });
  const before = player.profile.inventory["basic:0"] || 0;
  assert.equal(world.snapshot(player).drops.length, 0);
  world.update(0);
  assert.equal(world.drops.has("edge"), false);
  assert.equal(player.profile.inventory["basic:0"] || 0, before);
});
