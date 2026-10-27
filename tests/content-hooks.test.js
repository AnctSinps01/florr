import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { MOB_TYPES, PETAL_TYPES, MOBS, WORLD } from "../shared/catalog.js";
import { initializeMobBody, followMobChains } from "../shared/mob-bodies.js";
import { resolvePetalStats } from "../shared/content/petal-stats.js";

test("type lookup contains registered modules only, without inherited prototype entries", () => {
  for (const registry of [MOB_TYPES, PETAL_TYPES]) {
    assert.equal(registry.toString, undefined);
    assert.equal(registry.constructor, undefined);
    assert.equal(Object.getPrototypeOf(registry), null);
  }
});

function worldFixture() {
  const events = [];
  const world = new GameWorld({ random: () => 0.5, onEvent: event => events.push(event) });
  world.mobs.clear();
  world.encounters = [];
  return { world, events };
}

test("all mob lifecycle hooks receive the same documented services in real world execution", () => {
  const { world } = worldFixture(), hooks = MOB_TYPES.centipede.behavior;
  const originals = { ...hooks }, seen = new Set();
  try {
    for (const [name, original] of Object.entries(originals)) hooks[name] = ctx => {
      seen.add(name);
      assert.equal(ctx.bounds, WORLD);
      assert.equal(ctx.definition, MOBS.centipede);
      assert.ok(ctx.entities instanceof Map);
      assert.equal(ctx.players, world.players);
      assert.equal(ctx.time, world.time);
      for (const service of ["random", "nextId", "emit", "spawnMob", "damageMob"])
        assert.equal(typeof ctx[service], "function", `${name}: ${service}`);
      if (name === "constraints") assert.equal(ctx.allEntities, world.mobs);
      else assert.equal(ctx.mob.type, "centipede");
      if (name === "beforeDeath") assert.equal(world.mobs.has(ctx.mob.id), false);
      return original(ctx);
    };
    const head = world.spawnMob("centipede", 0, { x: 2000, y: 2000 });
    world.spawnTimer = 1.99;
    world.update(0.04);
    const state = world.snapshot();
    assert.ok(state.mobs.some(mob => mob.id === head.id && mob.partIndex === 0));
    world.killMob(head);
    assert.deepEqual([...seen].sort(), Object.keys(originals).sort());
  } finally { Object.assign(hooks, originals); }
});

test("snapshot metadata cannot silently replace authoritative entity identity or pose", () => {
  const { world } = worldFixture(), hooks = MOB_TYPES.centipede.behavior;
  const original = hooks.snapshot;
  world.spawnMob("centipede", 0, { x: 2000, y: 2000 });
  try {
    for (const metadata of [{ id: "wrong" }, { x: NaN }, { type: "other" }, []]) {
      hooks.snapshot = () => metadata;
      assert.throws(() => world.snapshot(), /mobs\/centipede\.js: snapshot/);
    }
  } finally { hooks.snapshot = original; }
});

test("a valid no-loot monster produces no undefined card or dropSpawn event", () => {
  const { world, events } = worldFixture(), original = MOBS.ladybug.drops;
  try {
    MOBS.ladybug.drops = [];
    world.killMob(world.spawnMob("ladybug", 0, { x: 1000, y: 1000 }));
    assert.equal(world.drops.size, 0);
    assert.equal(events.filter(event => event.type === "dropSpawn").length, 0);
    assert.equal(events.filter(event => event.type === "kill").length, 1);
  } finally { MOBS.ladybug.drops = original; }
});

test("the linked-circle component supports a new species without a species-name branch", () => {
  const root = { id: "root", type: "differentWorm", x: 500, y: 500,
    radius: 10, angle: 0, hp: 10, maxHp: 10, contributors: new Map(), lastHit: new Map() };
  let id = 0;
  const bodies = initializeMobBody(root, WORLD, () => `part${++id}`, { count: 4 });
  root.x += 7; root.y += 8;
  followMobChains(new Map(bodies.map(body => [body.id, body])), WORLD);
  for (let index = 1; index < bodies.length; index++) {
    const a = bodies[index - 1], b = bodies[index];
    assert.ok(Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius) < 1e-8);
    assert.notEqual(a.contributors, b.contributors);
    assert.notEqual(a.lastHit, b.lastHit);
  }
});

test("a type-owned fixed encounter is created without modifying the world constructor", () => {
  const encounters = MOB_TYPES.antHole.encounters;
  encounters.push({ id: "annex", rarity: 1, position: { x: 5100, y: 7100 }, respawn: false });
  try {
    const world = new GameWorld({ random: () => 0.5 });
    const annex = [...world.mobs.values()].filter(mob => mob.encounterId === "antHole:annex");
    assert.equal(annex.length, 1);
    assert.equal(annex[0].x, 5100);
    assert.equal(annex[0].rarity, 1);
    world.killMob(annex[0]);
    world.spawnTimer = 1.99;
    world.update(0.04);
    assert.equal([...world.mobs.values()].some(mob => mob.encounterId === "antHole:annex"), false);
  } finally { encounters.pop(); }
});

test("a petal can calculate custom bonuses independently of the global registry", () => {
  const definition = { name: "Dew", zh: "露珠", color: "#abc", damage: 4, hp: 8, reload: 1, radius: 6, heal: 2 };
  const module = { id: "dew", definition, effects: { bonuses(ctx) {
    assert.equal(ctx.definition, definition);
    assert.equal(ctx.rarity, 2);
    assert.equal(ctx.stats.damage, 16);
    return { speed: 7, spin: 0.3, bonusHp: 12 };
  } } };
  const stats = resolvePetalStats(module, 2, 4);
  assert.equal(stats.hp, 32);
  assert.equal(stats.heal, 4);
  assert.equal(stats.speed, 7);
  assert.equal(stats.spin, 0.3);
  assert.equal(stats.bonusHp, 12);
  assert.equal(definition.damage, 4);
});

test("invalid petal bonus results fail at the module boundary before reaching physics", () => {
  const definition = { damage: 1, hp: 1, reload: 1, radius: 1 };
  for (const result of [[], 3, { speed: NaN }, { radius: 0 }, { hp: Infinity }])
    assert.throws(() => resolvePetalStats({ id: "bad", definition, effects: { bonuses: () => result } }), /petals\/bad\.js:/);
});
