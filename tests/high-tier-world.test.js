import assert from "node:assert/strict";
import test from "node:test";
import { GameWorld } from "../server/world.js";
import { WORLD, PETALS, petalStats } from "../shared/catalog.js";
import { SUPER_RARITY, UNIQUE_RARITY, ETERNAL_RARITY, rarityStatIndex } from "../shared/rarities.js";
import { NATURAL_SPAWN_RARITY_CHANCES } from "../shared/balance.js";

// Source only: no world simulation or other check is executed while adding these tests.
function fixture() {
  const world = new GameWorld({ random: () => 0.5 });
  world.mobs.clear();
  world.spawnTimer = -Infinity;
  return world;
}

test("new inventory rarities do not raise natural spawn or drop rarity above Super", () => {
  const world = fixture();
  const position = { x: WORLD.width - 200, y: WORLD.height - 200 };
  const { super: superChance, ultra } = NATURAL_SPAWN_RARITY_CHANCES;
  for (const [roll, expected] of [
    [0, SUPER_RARITY],
    [superChance + ultra / 2, SUPER_RARITY - 1],
    [1 - Number.EPSILON, null],
  ]) {
    world.random = () => roll;
    const mob = world.spawnMob("ladybug", undefined, position);
    if (expected !== null) assert.equal(mob.rarity, expected);
    assert.ok(mob.rarity <= SUPER_RARITY);
  }

  // Also exercise the drop clamp with an explicitly seeded, non-natural tier.
  world.random = () => 0.9;
  for (const rarity of [SUPER_RARITY, UNIQUE_RARITY, ETERNAL_RARITY]) {
    world.drops.clear();
    const mob = world.spawnMob("ladybug", rarity, position);
    world.killMob(mob, null);
    assert.ok(world.drops.size > 0, "the chosen mob must actually exercise drop generation");
    for (const drop of world.drops.values()) assert.equal(drop.rarity, SUPER_RARITY);
  }
});

test("Unique and Eternal share triple-Super attributes and both egg types hatch Super allies", () => {
  const world = fixture();
  assert.equal(rarityStatIndex(UNIQUE_RARITY), UNIQUE_RARITY);
  assert.equal(rarityStatIndex(ETERNAL_RARITY), UNIQUE_RARITY);
  // Include private bonuses and short tables as well as ordinary HP/damage growth.
  for (const type of ["basic", "rose", "magnet", "light", "antEgg", "beetleEgg"]) {
    const superStats = petalStats(type, SUPER_RARITY);
    const uniqueStats = petalStats(type, UNIQUE_RARITY);
    const eternalStats = petalStats(type, ETERNAL_RARITY);
    assert.deepEqual(eternalStats, uniqueStats, `${type}: both terminal tiers must share attributes`);
    for (const field of ["hp", "damage", "heal", "bonusHp", "poison", "speed", "spin", "pickupRadius"]) {
      if (superStats[field] !== undefined)
        assert.equal(uniqueStats[field], superStats[field] * 3, `${type}.${field}`);
    }
  }

  for (const type of ["antEgg", "beetleEgg"]) {
    for (const rarity of [UNIQUE_RARITY, ETERNAL_RARITY]) {
      const player = world.addPlayer(`${type}-${rarity}`, {
        name: "高阶蛋", level: 1, xp: 0, kills: 0, talents: [],
        inventory: { [`${type}:${rarity}`]: 1 },
        loadout: [{ type, rarity }], reserve: [],
      });
      const petal = player.petals[0];
      const charge = petal.charges[0];
      Object.assign(charge, { state: "pop", cooldown: 0, hp: charge.maxHp,
        x: player.x + 100, y: player.y, vx: 0, vy: 0 });
      const ally = world.hatchEggCharge(player, petal, charge);
      assert.ok(ally);
      assert.equal(ally.type, PETALS[type].egg.mob);
      assert.equal(ally.rarity, SUPER_RARITY, `${type}:${rarity} must hatch Super, never Unique/Eternal`);
      assert.equal(ally.ally, true);
      assert.equal(ally.eggOwner, player.id);
      assert.equal(ally.eggRarity, rarity, "the source card keeps its real inventory rarity");
      assert.equal(charge.state, "ant");
      assert.equal(charge.mobId, ally.id);
      world.removePlayer(player.id);
      assert.equal(world.mobs.has(ally.id), false);
    }
  }
});
