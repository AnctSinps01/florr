import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { CONTENT_MANIFEST, MOBS, PETALS, WORLD } from "../shared/catalog.js";
import { mobStats } from "../shared/balance.js";
import { DROP_FLIGHT_SECONDS } from "../shared/simulation.js";

// Regression source only: no test execution is authorized for this change.
function fixture() {
  const events = [], world = new GameWorld({ random: () => 0.5,
    onEvent: (event, target) => events.push({ event, target }) });
  world.mobs.clear();
  world.drops.clear();
  world.encounters = [];
  world.spawnTimer = -Infinity;
  const profile = name => ({ name, level: 60, xp: 0, kills: 0,
    talents: [], inventory: {}, loadout: [], reserve: [] });
  const owner = world.addPlayer("magnet-killer", profile("killer"));
  const stranger = world.addPlayer("magnet-stranger", profile("stranger"));
  owner.x = owner.y = stranger.x = stranger.y = 1000;
  return { world, owner, stranger, events };
}

function killForMagnet(world, owner, rarity = 3) {
  const beetle = world.spawnMob("beetle", rarity, { x: owner.x, y: owner.y });
  const choices = MOBS.beetle.drops, index = choices.indexOf("magnet");
  assert.ok(index >= 0, "registered beetle drops must contain the discovered magnet");
  // One drop, magnet's bin, no rarity downgrade, scatter angle 0, scatter radius 18.
  // Set this only after initialization so unrelated random draws cannot shift the kill outcome.
  const draws = [0.5, (index + 0.5) / choices.length, 0.8, 0, 0];
  let consumed = 0;
  world.random = () => {
    assert.ok(consumed < draws.length, "unexpected extra random draw during the real kill");
    return draws[consumed++];
  };
  world.damageMob(beetle, beetle.hp + mobStats("beetle", rarity).armor + 1, owner, "petal");
  assert.equal(consumed, draws.length);
  world.random = () => 0.5;
  assert.equal(world.mobs.has(beetle.id), false, "the hostile beetle must actually die");
  assert.equal(world.drops.size, 1, "the deterministic kill must create exactly one drop");
  const drop = [...world.drops.values()][0];
  assert.equal(drop.type, "magnet");
  assert.equal(drop.rarity, rarity);
  return { beetle, drop };
}

test("a real hostile beetle kill creates a visible magnet and awards it only after landing", () => {
  const { world, owner, stranger, events } = fixture();
  assert.ok(CONTENT_MANIFEST.petals.includes("magnet"));
  assert.ok(PETALS.magnet);
  const { drop } = killForMagnet(world, owner);
  assert.equal(drop.owner, owner.id);
  assert.equal(drop.availableAt, world.time + DROP_FLIGHT_SECONDS);
  const spawned = events.filter(({ event }) => event.type === "dropSpawn");
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].target, owner.id);
  assert.equal(spawned[0].event.id, drop.id);
  assert.equal(spawned[0].event.petal, "magnet");
  assert.equal(spawned[0].event.rarity, drop.rarity);
  assert.equal(spawned[0].event.duration, DROP_FLIGHT_SECONDS);
  assert.equal(world.snapshot(owner).drops.find(item => item.id === drop.id)?.type, "magnet");
  assert.equal(world.snapshot(stranger).drops.some(item => item.id === drop.id), false,
    "another player cannot see the private drop before publicAt");
  world.update(0);
  assert.equal(world.drops.has(drop.id), true, "standing on a flying card cannot collect it early");
  assert.equal(owner.profile.inventory[`magnet:${drop.rarity}`], undefined);
  world.time = drop.availableAt;
  world.update(0);
  assert.equal(world.drops.has(drop.id), false);
  assert.equal(owner.profile.inventory[`magnet:${drop.rarity}`], 1);
  assert.equal(stranger.profile.inventory[`magnet:${drop.rarity}`], undefined);
  assert.equal(owner.profile.kills, 1);
  const picked = events.filter(({ event }) => event.type === "pickup");
  assert.equal(picked.length, 1);
  assert.equal(picked[0].target, owner.id);
  assert.equal(picked[0].event.dropId, drop.id);
  assert.equal(picked[0].event.petal, "magnet");
  assert.equal(world.snapshot(owner).drops.some(item => item.id === drop.id), false);
});

test("a beetle magnet remains private after landing and becomes collectible when public", () => {
  const { world, owner, stranger } = fixture();
  const { drop } = killForMagnet(world, owner, 0);
  owner.x = owner.y = 4000;
  stranger.x = drop.x;
  stranger.y = drop.y;
  world.time = drop.availableAt;
  world.update(0);
  assert.equal(world.drops.has(drop.id), true);
  assert.equal(stranger.profile.inventory["magnet:0"], undefined);
  assert.equal(world.snapshot(stranger).drops.some(item => item.id === drop.id), false);
  world.time = drop.publicAt;
  assert.equal(world.snapshot(stranger).drops.find(item => item.id === drop.id)?.type, "magnet");
  world.update(0);
  assert.equal(world.drops.has(drop.id), false);
  assert.equal(stranger.profile.inventory["magnet:0"], 1);
  assert.equal(owner.profile.inventory["magnet:0"], undefined);
});

test("friendly beetles do not drop magnets, while hostile beetles remain in their natural biomes", () => {
  const { world, owner, events } = fixture();
  const friendly = world.spawnMob("beetle", 3, { x: 1000, y: 1000 }, { eggOwner: owner.id });
  assert.equal(friendly.ally, true);
  world.killMob(friendly, owner);
  assert.equal(world.mobs.has(friendly.id), false);
  assert.equal(world.drops.size, 0);
  assert.equal(events.some(({ event }) => event.type === "dropSpawn"), false);
  assert.equal(owner.profile.kills, 0);
  assert.equal(owner.profile.xp, 0);
  const biomes = WORLD.biomes.filter(biome => biome.mobs.includes("beetle")).map(biome => biome.id);
  assert.deepEqual(biomes.sort(), ["desert", "forest", "jungle"]);
});
