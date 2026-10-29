import assert from "node:assert/strict";
import test from "node:test";
import { GameWorld } from "../server/world.js";
import { PETALS, MOB_TYPES, RARITIES, petalStats } from "../shared/catalog.js";
import { mobXp, MOB_AGGRO_RADIUS } from "../shared/balance.js";
import { CONTACT_MOTION } from "../shared/contact-forces.js";
import { talentState } from "../shared/talents.js";

// These regression cases are saved only; no execution is authorized this round.
function fixture(type = "antEgg", { rarity = 0, talents = [] } = {}) {
  const events = [], world = new GameWorld({ random: () => 0.5,
    onEvent: event => events.push(event) });
  world.mobs.clear();
  world.spawnTimer = -Infinity;
  const profile = { name: "egg tester", level: 50, xp: 0, kills: 0, talents,
    inventory: { [`${type}:${rarity}`]: 1 },
    loadout: [{ type, rarity }], reserve: [] };
  const player = world.addPlayer("owner", profile);
  player.x = 1000; player.y = 1000;
  return { world, player, events, petal: player.petals[0], stats: petalStats(type, rarity) };
}
function pop(petal, stats, index = 0, overrides = {}) {
  const charge = petal.charges[index];
  Object.assign(charge, { state: "pop", cooldown: 0,
    hp: stats.hp, maxHp: stats.hp, hurtAt: -1,
    x: 1400, y: 1000, vx: 0, vy: 0, targetX: 1400, targetY: 1000 }, overrides);
  return charge;
}

test("egg bases stay at hp1 and damage0 while rarity and health talent growth remain", () => {
  for (const type of ["antEgg", "beetleEgg"]) {
    assert.equal(PETALS[type].hp, 1);
    assert.equal(PETALS[type].damage, 0);
    assert.equal(Object.hasOwn(PETALS[type], "hpTable"), false);
    assert.equal(Object.hasOwn(PETALS[type].egg, "popDelay"), false);
    for (const rarity of [0, 3, 7]) {
      const { world, player, petal, stats } = fixture(type, {
        rarity, talents: ["root", "petalHealth1", "reload1"],
      });
      const talent = talentState(player.profile);
      assert.equal(stats.damage, 0);
      assert.equal(stats.hp, RARITIES[rarity].scale);
      for (const charge of petal.charges) charge.cooldown = 0;
      world.update(0);
      for (const charge of petal.charges) {
        assert.equal(charge.state, "pop");
        assert.equal(charge.hp, stats.hp * (1 + talent.petalHealthBonus));
        assert.equal(charge.maxHp, charge.hp);
        assert.equal(charge.hurtAt, -1);
        assert.equal(Object.hasOwn(charge, "popTimer"), false);
      }
    }
  }
});

test("a ready egg stays in pop indefinitely without damage or a countdown", () => {
  const { world, player, petal, stats } = fixture();
  const charge = petal.charges[0];
  for (const sibling of petal.charges.slice(1)) sibling.cooldown = Infinity;
  charge.cooldown = 0;
  world.update(0);
  assert.equal(charge.state, "pop");
  for (let i = 0; i < 100; i++) world.update(0.1);
  assert.equal(charge.state, "pop");
  assert.equal(charge.hp, stats.hp);
  assert.equal(charge.mobId, null);
  assert.equal([...world.mobs.values()].filter(mob => mob.ally).length, 0);
  assert.equal(world.ringSnapshot(player).length, 1);
});

test("zero-damage contact leaves the egg unhatched and does not call damageMob", () => {
  const { world, player, petal, stats, events } = fixture();
  const charge = pop(petal, stats);
  world.spawnMob("dummy", 0, { x: charge.x, y: charge.y });
  const definition = MOB_TYPES.dummy.definition,
    descriptor = Object.getOwnPropertyDescriptor(definition, "damage");
  let damageCalls = 0;
  const damageMob = world.damageMob;
  world.damageMob = (...args) => {
    damageCalls++;
    return damageMob.apply(world, args);
  };
  try {
    Object.defineProperty(definition, "damage", { ...descriptor, value: 0 });
    world.simulatePetals([player], 0);
    assert.equal(damageCalls, 0);
    assert.equal(charge.state, "pop");
    assert.equal(charge.hp, stats.hp);
    assert.equal(charge.hurtAt, -1);
    assert.equal(events.some(event => event.kind === "petal"), false);
    assert.equal([...world.mobs.values()].some(mob => mob.ally), false);
  } finally {
    Object.defineProperty(definition, "damage", descriptor);
  }
});

test("any positive contact damage hatches only the hit high-hp charge", () => {
  const { world, player, petal, stats, events } = fixture("antEgg", { rarity: 7 });
  const charge = pop(petal, stats);
  const sibling = pop(petal, stats, 1, { x: 1900, targetX: 1900 });
  const dummy = world.spawnMob("dummy", 0, { x: charge.x, y: charge.y });
  let damageCalls = 0;
  const damageMob = world.damageMob;
  world.damageMob = (...args) => {
    damageCalls++;
    return damageMob.apply(world, args);
  };
  world.simulatePetals([player], 0);
  assert.equal(damageCalls, 0);
  assert.equal(charge.state, "ant");
  assert.equal(charge.hp, 0);
  assert.equal(charge.mobId, [...world.mobs.values()].find(mob => mob.ally)?.id);
  assert.equal(sibling.state, "pop");
  assert.equal(sibling.hp, stats.hp);
  const ally = world.mobs.get(charge.mobId);
  assert.equal(ally.type, PETALS[petal.type].egg.mob);
  assert.equal(ally.rarity, 6);
  assert.equal(ally.ally, true);
  assert.equal(ally.eggCharge, charge.index);
  const hit = events.find(event => event.kind === "petal" && event.unitKey === "0:0");
  assert.equal(hit.destroyed, true);
  assert.ok(hit.damage > 0);
  assert.equal(hit.contact.id, dummy.id);
  assert.equal(hit.contact.x, dummy.x);
  assert.equal(hit.contact.y, dummy.y);
  assert.equal(hit.contact.radius, dummy.radius);
});

test("a lethal positive contact also hatches instead of reloading the charge", () => {
  const { world, player, petal, stats, events } = fixture("beetleEgg", { rarity: 3 });
  const charge = pop(petal, stats, 0, { hp: 0.01 });
  const dummy = world.spawnMob("dummy", 0, { x: charge.x, y: charge.y });
  world.simulatePetals([player], 0);
  assert.equal(charge.state, "ant");
  assert.equal(charge.cooldown, 0);
  assert.equal(charge.mobId, [...world.mobs.values()].find(mob => mob.ally)?.id);
  const ally = world.mobs.get(charge.mobId);
  assert.equal(ally.rarity, 2);
  assert.equal(ally.eggCharge, charge.index);
  const hit = events.find(event => event.kind === "petal" && event.unitKey === "0:0");
  assert.equal(hit.destroyed, true);
  assert.equal(hit.contact.id, dummy.id);
});

test("ally death reloads only its charge, and owner removal cleans the remaining ally", () => {
  const { world, player, petal, stats } = fixture();
  const charge = pop(petal, stats, 0), sibling = pop(petal, stats, 1, { x: 1900, targetX: 1900 });
  const ally = world.hatchEggCharge(player, petal, charge);
  assert.equal(charge.state, "ant");
  assert.equal(sibling.state, "pop");
  world.killMob(ally, null);
  assert.equal(charge.state, "reload");
  assert.equal(charge.cooldown, stats.reload);
  assert.equal(charge.mobId, null);
  assert.equal(sibling.state, "pop");

  charge.cooldown = 0;
  world.update(0);
  assert.equal(charge.state, "pop");
  const remaining = world.hatchEggCharge(player, petal, sibling);
  assert.equal(sibling.state, "ant");
  world.removePlayer(player.id);
  assert.equal(world.players.has(player.id), false);
  assert.equal(world.mobs.has(remaining.id), false);
  assert.equal(sibling.state, "reload");
  assert.equal(sibling.cooldown, stats.reload);
  assert.equal(sibling.mobId, null);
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
  const charge = pop(petal, stats, 0);
  world.hatchEggCharge(player, petal, charge);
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
    world.spawnTimer = -Infinity;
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
  const charge = pop(petal, stats, 0);
  world.hatchEggCharge(player, petal, charge);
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
