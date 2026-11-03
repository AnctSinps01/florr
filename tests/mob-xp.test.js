import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { freshProfile } from "../server/store.js";
import { MOB_XP_TABLE } from "../shared/config/balance.js";
import { rarityStatIndex } from "../shared/config/rarities.js";
import { xpForLevel } from "../shared/config/progression.js";

function totalExperience(profile) {
  let total = profile.xp;
  for (let level = 1; level < profile.level; level++) total += xpForLevel(level);
  return total;
}

function fixture() {
  const events = [],
    world = new GameWorld({ random: () => 0.5, onEvent: event => events.push(event) });
  world.mobs.clear();
  const player = world.addPlayer("xp-owner", freshProfile("经验测试"));
  return { world, player, events };
}

test("current unit-multiplier mobs award the shared XP tier across species and rarities", () => {
  for (const type of ["cactus", "ladybug", "beetle"]) for (const rarity of [0, 3, 7, 8, 9]) {
    const { world, player } = fixture(),
      mob = world.spawnMob(type, rarity, { x: player.x + 500, y: player.y }),
      before = totalExperience(player.profile);
    world.killMob(mob, player);
    const after = totalExperience(player.profile);
    assert.equal(after - before, MOB_XP_TABLE[rarityStatIndex(rarity)], `${type}:${rarity}`);
    assert.equal(player.profile.kills, 1, `${type}:${rarity}`);
  }
});

test("training and zero-XP mobs do not award experience", () => {
  const { world, player } = fixture(),
    training = world.spawnMob("dummy", 3, { x: player.x + 500, y: player.y }),
    before = player.profile.xp;
  world.killMob(training, player);
  assert.equal(player.profile.xp, before);
});
