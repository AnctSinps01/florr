import assert from "node:assert/strict";
import test from "node:test";
import { GameWorld } from "../server/world.js";
import { freshProfile, validateProfile } from "../server/store.js";
import { WORLD } from "../shared/catalog.js";
import { FLOWER_RADIUS, mobStats, mobXp } from "../shared/balance.js";
import { playerStatsForLevel, xpForLevel } from "../shared/config/progression.js";
import { petalStats } from "../shared/catalog.js";

function fixture(profile = freshProfile("测试花")) {
  const events = [],
    saves = [];
  const world = new GameWorld({
    random: () => 0.5,
    onProfile: (p) => saves.push(p.id),
    onEvent: (event, target) => events.push({ ...event, target }),
  });
  world.mobs.clear();
  const player = world.addPlayer("one", profile);
  return { world, player, events, saves };
}
function placeFlower(player, x, y, angle) {
  player.x = x;
  player.y = y;
  player.angle = angle;
  for (let i = 0; i < player.petals.length; i++) {
    const petal = player.petals[i];
    if (!petal) continue;
    const a = angle + (Math.PI * 2 * i) / player.petals.length;
    petal.x = x + Math.cos(a) * 68;
    petal.y = y + Math.sin(a) * 68;
    petal.vx = petal.vy = 0;
  }
}

function advance(world, seconds) {
  while (seconds > 1e-9) {
    const dt = Math.min(seconds, 0.05);
    world.update(dt);
    seconds -= dt;
  }
}

test("movement is authoritative: normalized diagonal, clamped values, no client position or speed", () => {
  const { world, player } = fixture();
  const start = { x: player.x, y: player.y };
  assert.equal(
    world.input(player, {
      x: 999,
      y: 999,
      speed: 1e9,
      position: { x: 0, y: 0 },
      stance: "attack",
    }),
    true,
  );
  world.update(0.1);
  assert.ok(
    Math.abs(Math.hypot(player.x - start.x, player.y - start.y) - 16) < 1e-8,
  );
  assert.equal(world.snapshot(player).players[0].stance, "attack");
});

test("invalid input does not poison movement, expired input stops, world edges contain players", () => {
  const { world, player } = fixture();
  world.input(player, { x: 1, y: 0, stance: "defend" });
  for (const x of [NaN, Infinity, -Infinity, "1", null, undefined, {}]) {
    assert.equal(world.input(player, { x, y: 0 }), false);
    assert.deepEqual(player.input, { x: 1, y: 0 });
  }
  world.input(player, { x: 1, y: 0, stance: "teleport" });
  assert.equal(player.stance, "neutral");
  player.x = WORLD.width - FLOWER_RADIUS - 1;
  world.update(0.1);
  assert.equal(player.x, WORLD.width - FLOWER_RADIUS);
  advance(world, 0.75);
  const stopped = player.x;
  world.update(0.1);
  assert.equal(player.x, stopped);
  assert.ok(Number.isFinite(player.y));
  assert.deepEqual(player.input, { x: 0, y: 0 });
});

test("petals take collision damage, break, cannot attack during reload and regenerate at full durability", () => {
  const profile = freshProfile();
  profile.inventory = { "stinger:0": 1 };
  profile.loadout = [{ type: "stinger", rarity: 0 }, null, null, null, null];
  const { world, player, events } = fixture(profile);
  placeFlower(player, 1800, 1500, -1.9 * 0.01);
  const mob = world.spawnMob("cactus", 0, { x: 1868, y: 1500 });
  world.update(0.01);
  const mobStatsAtRarity = mobStats("cactus", 0),
    stingerStats = petalStats("stinger", 0);
  assert.equal(mob.hp, mobStatsAtRarity.hp - Math.max(0, stingerStats.damage - mobStatsAtRarity.armor));
  const petal = world.snapshot(player).players[0].petals[0];
  assert.equal(petal.hp, 0);
  assert.equal(petal.ready, false);
  world.update(0.01);
  assert.equal(mob.hp, mobStatsAtRarity.hp - Math.max(0, stingerStats.damage - mobStatsAtRarity.armor));
  world.mobs.clear();
  advance(world, 3.2);
  assert.equal(player.petals[0].ready, false);
  advance(world, 0.15);
  assert.equal(player.petals[0].ready, true);
  assert.equal(player.petals[0].hp, 10);
  assert.equal(
    events.filter((e) => e.type === "hit" && e.kind === "mob").length,
    1,
  );
  assert.equal(
    events.filter((e) => e.type === "hit" && e.kind === "petal").length,
    1,
  );
});

test("physical kill awards XP and owner pickup increases inventory once", () => {
  const { world, player, events, saves } = fixture();
  placeFlower(player, 1800, 1500, -1.9 * 0.01);
  const mob = world.spawnMob("cactus", 0, { x: 1868, y: 1500 });
  mob.hp = 1;
  world.update(0.01);
  assert.equal(world.mobs.has(mob.id), false);
  assert.equal(player.profile.xp, mobXp("cactus", 0));
  assert.equal(player.profile.kills, 1);
  assert.equal(world.drops.size, 1);
  assert.equal(events.filter((e) => e.type === "kill").length, 1);
  const drop = [...world.drops.values()][0];
  const key = `${drop.type}:${drop.rarity}`,
    before = player.profile.inventory[key] || 0;
  player.x = drop.x;
  player.y = drop.y;
  advance(world, Math.max(0, drop.availableAt - world.time) + 0.02);
  world.update(0.01);
  assert.equal(player.profile.inventory[key], before + 1);
  assert.equal(world.drops.size, 0);
  assert.equal(events.filter((e) => e.type === "pickup").length, 1);
  assert.ok(saves.length >= 2);
});

test("private loot stays invisible and uncollectable to others until public; expired loot disappears", () => {
  const { world, player } = fixture();
  const other = world.addPlayer("two", freshProfile());
  world.drops.set("private", {
    id: "private",
    type: "rose",
    rarity: 0,
    x: other.x,
    y: other.y,
    owner: player.id,
    publicAt: 18,
    expires: 90,
  });
  player.x += 500;
  assert.equal(world.snapshot(other).drops.length, 0);
  world.update(0.01);
  assert.equal(other.profile.inventory["rose:0"], 2);
  world.time = 18;
  world.update(0.01);
  assert.equal(other.profile.inventory["rose:0"], 3);
  world.drops.set("expired", {
    id: "expired",
    type: "rose",
    rarity: 0,
    x: 4000,
    y: 3000,
    publicAt: 0,
    expires: 18,
  });
  world.update(0.01);
  assert.equal(world.drops.size, 0);
});

test("XP crosses multiple level thresholds and unlocks an equipment slot", () => {
  const { world, player, events } = fixture();
  // Feed exactly the current level 1–5 costs plus eight points.
  const throughLevelFive = Array.from({ length: 5 }, (_, index) => xpForLevel(index + 1))
    .reduce((sum, cost) => sum + cost, 0);
  world.addXp(player, throughLevelFive + 8);
  assert.equal(player.profile.level, 6);
  assert.equal(player.profile.xp, 8);
  assert.equal(player.profile.loadout.length, 6);
  assert.equal(player.hp, playerStatsForLevel(6).health);
  assert.equal(events.filter((e) => e.type === "level").length, 5);
});

test("craft success consumes five unequipped petals and retains equipped copies", () => {
  const { world, player, events } = fixture();
  assert.equal(world.craft(player, { petal: "basic", rarity: 0 }), undefined);
  assert.equal(player.profile.inventory["basic:0"], 2);
  assert.equal(player.profile.inventory["basic:1"], 1);
  assert.equal(
    player.profile.loadout.filter((p) => p?.type === "basic").length,
    2,
  );
  assert.equal(events.at(-1).success, true);
  const before = structuredClone(player.profile);
  assert.match(
    world.craft(player, { petal: "basic", rarity: 0 }),
    /五个未装备/,
  );
  assert.deepEqual(player.profile, before);
});

test("craft failure draws an independent loss of one to four unequipped materials", () => {
  for (const [lossRoll, cost] of [[0, 1], [0.125, 1], [0.25 - Number.EPSILON, 1],
    [0.25, 2], [0.375, 2], [0.5 - Number.EPSILON, 2], [0.5, 3], [0.625, 3],
    [0.75 - Number.EPSILON, 3], [0.75, 4], [0.875, 4], [1 - Number.EPSILON, 4]]) {
    const profile = freshProfile();
    profile.inventory["basic:1"] = 7;
    profile.loadout[0] = { type: "basic", rarity: 1 };
    profile.reserve[0] = { type: "basic", rarity: 1 };
    const { world, player, events } = fixture(profile), draws = [0.99, lossRoll];
    const banks = structuredClone([profile.loadout, profile.reserve]);
    let calls = 0;
    world.random = () => {
      assert.ok(calls < draws.length, "one outcome draw plus one independent loss draw");
      return draws[calls++];
    };
    assert.equal(world.craft(player, { petal: "basic", rarity: 1 }), undefined);
    assert.equal(calls, 2);
    assert.equal(profile.inventory["basic:1"], 7 - cost);
    assert.equal(profile.inventory["basic:2"], undefined);
    assert.equal(events.at(-1).success, false);
    assert.equal(events.at(-1).consumed, cost);
    assert.deepEqual([profile.loadout, profile.reserve], banks);
    const before = structuredClone(profile);
    assert.equal(typeof world.craft(player, { petal: "basic", rarity: 1 }), "string");
    assert.deepEqual(profile, before, "remaining free materials below five cannot trigger another attempt");
    for (const rarity of [-1, 0.5, "1", null])
      assert.equal(typeof world.craft(player, { petal: "basic", rarity }), "string");
  }
});

test("all probability recipes, including Super to Eternal, use the same four failure-loss bands", () => {
  for (let rarity = 1; rarity <= 7; rarity++) for (let cost = 1; cost <= 4; cost++) {
    const profile = freshProfile();
    profile.loadout = profile.loadout.map(() => null);
    profile.reserve = profile.reserve.map(() => null);
    profile.inventory[`basic:${rarity}`] = 7;
    profile.loadout[0] = { type: "basic", rarity };
    profile.reserve[0] = { type: "basic", rarity };
    const { world, player, events } = fixture(profile), banks = structuredClone([profile.loadout, profile.reserve]),
      targetRarity = rarity === 7 ? 9 : rarity + 1,
      targetBefore = profile.inventory[`basic:${targetRarity}`] || 0,
      draws = [0.999999, (cost - 1) / 4];
    let calls = 0;
    world.random = () => {
      assert.ok(calls < draws.length);
      return draws[calls++];
    };
    assert.equal(world.craft(player, { petal: "basic", rarity, targetRarity }), undefined);
    assert.equal(calls, 2);
    const result = events.at(-1);
    assert.equal(result.targetRarity, targetRarity);
    assert.equal(result.consumed, cost);
    assert.equal(result.failures, 1);
    assert.equal(result.successes, 0);
    assert.equal(profile.inventory[`basic:${rarity}`], 7 - cost);
    assert.equal(profile.inventory[`basic:${targetRarity}`] || 0, targetBefore);
    assert.deepEqual([profile.loadout, profile.reserve], banks);
  }
});

test("all-failure batches recompute available cards after every independently drawn loss", () => {
  for (let cost = 1; cost <= 4; cost++) {
    const profile = freshProfile();
    profile.inventory["basic:1"] = 11;
    profile.loadout[0] = { type: "basic", rarity: 1 };
    profile.reserve[0] = { type: "basic", rarity: 1 };
    const { world, player, events } = fixture(profile), expectedAttempts = Math.floor((9 - 5) / cost) + 1;
    let calls = 0;
    world.random = () => {
      assert.ok(calls < expectedAttempts * 2, "no draw is allowed once fewer than five free cards remain");
      return calls++ % 2 === 0 ? 0.99 : (cost - 1) / 4;
    };
    assert.equal(world.craft(player, { petal: "basic", rarity: 1, all: true }), undefined);
    const result = events.at(-1);
    assert.equal(calls, expectedAttempts * 2);
    assert.equal(result.attempts, expectedAttempts);
    assert.equal(result.failures, expectedAttempts);
    assert.equal(result.successes, 0);
    assert.equal(result.consumed, expectedAttempts * cost);
    assert.equal(world.available(player, "basic", 1), 9 - result.consumed);
    assert.ok(world.available(player, "basic", 1) < 5);
    assert.equal(profile.inventory["basic:1"], 11 - result.consumed);
    assert.deepEqual(profile.loadout[0], { type: "basic", rarity: 1 });
    assert.deepEqual(profile.reserve[0], { type: "basic", rarity: 1 });
  }
});

test("craft success takes one outcome draw and never draws a failure loss", () => {
  const { world, player, events } = fixture();
  let calls = 0;
  world.random = () => {
    assert.equal(calls++, 0, "success must not consume a loss draw");
    return 0;
  };
  assert.equal(world.craft(player, { petal: "basic", rarity: 0 }), undefined);
  assert.equal(calls, 1);
  assert.equal(events.at(-1).consumed, 5);
});

test("mixed bulk crafting sums actual losses and stops when fewer than five free cards remain", () => {
  const profile = freshProfile();
  profile.inventory["basic:1"] = 22;
  profile.loadout[0] = { type: "basic", rarity: 1 };
  profile.reserve[0] = { type: "basic", rarity: 1 };
  const { world, player, events } = fixture(profile), banks = structuredClone([profile.loadout, profile.reserve]),
    // 20 free -> fail1 -> success5 -> fail2 -> fail3 -> fail4 -> success5 -> zero.
    draws = [0.99, 0, 0, 0.99, 0.25, 0.99, 0.5, 0.99, 0.75, 0];
  let calls = 0;
  world.random = () => {
    assert.ok(calls < draws.length, "bulk must stop immediately when fewer than five remain");
    return draws[calls++];
  };
  assert.equal(world.craft(player, { petal: "basic", rarity: 1, all: true }), undefined);
  const result = events.at(-1);
  assert.equal(calls, draws.length);
  assert.equal(result.attempts, 6);
  assert.equal(result.successes, 2);
  assert.equal(result.failures, 4);
  assert.equal(result.consumed, 20);
  assert.equal(world.available(player, "basic", 1), 0);
  assert.equal(profile.inventory["basic:1"], 2, "equipped copies cannot be spent");
  assert.equal(profile.inventory["basic:2"], 2);
  assert.deepEqual([profile.loadout, profile.reserve], banks);
});

test("equipment cannot exceed owned quantities or unlocked slots; unequipping frees one copy", () => {
  const { world, player } = fixture();
  const before = structuredClone(player.profile);
  assert.equal(
    typeof world.equip(player, { slot: 0, petal: "rock", rarity: 0 }),
    "string",
  );
  for (const slot of [-1, 5, 1.2, "0", null])
    assert.equal(typeof world.equip(player, { slot, petal: null }), "string");
  assert.deepEqual(player.profile, before);
  assert.equal(world.equip(player, { slot: 4, petal: null }), undefined);
  assert.equal(
    world.equip(player, { slot: 0, petal: "rock", rarity: 0 }),
    undefined,
  );
  assert.equal(
    player.profile.loadout.filter((p) => p?.type === "rock").length,
    1,
  );
  assert.equal(
    typeof world.equip(player, { slot: 1, petal: "missing", rarity: 0 }),
    "string",
  );
});

test("health-bonus equipment preserves the owner's health ratio across equip, unload and swaps", () => {
  for (const [type, rarity] of [["cactus", 0], ["cactus", 8], ["coral", 7], ["pearl", 9]]) {
    for (const ratio of [0.01, 0.5, 1]) {
      const profile = freshProfile("比例换装");
      profile.inventory[`${type}:${rarity}`] = 1;
      profile.loadout = profile.loadout.map(() => null);
      profile.reserve = profile.reserve.map(() => null);
      const { world, player } = fixture(profile), baseMax = player.maxHp,
        bonus = petalStats(type, rarity).bonusHp;
      player.hp = baseMax * ratio;
      const check = maxHp => {
        assert.equal(player.maxHp, maxHp);
        assert.ok(Math.abs(player.hp / player.maxHp - ratio) < 1e-12, `${type}:${rarity} ${ratio}`);
      };
      assert.equal(world.equip(player, { slot: 0, petal: type, rarity }), undefined);
      check(baseMax + bonus);
      assert.equal(world.equip(player, { slot: 0, petal: null }), undefined);
      check(baseMax);
      assert.equal(world.movePetal(player, { from: { bank: "inventory", petal: type, rarity },
        to: { bank: "main", slot: 0 } }), undefined);
      check(baseMax + bonus);
      assert.equal(world.movePetal(player, { from: { bank: "main", slot: 0 },
        to: { bank: "inventory" } }), undefined);
      check(baseMax);
      assert.equal(world.equip(player, { bank: "reserve", slot: 0, petal: type, rarity }), undefined);
      check(baseMax);
      for (let i = 0; i < 8; i++) {
        assert.equal(world.swap(player, { slot: 0 }), undefined);
        check(i % 2 === 0 ? baseMax + bonus : baseMax);
      }
      assert.equal(world.movePetal(player, { from: { bank: "reserve", slot: 0 },
        to: { bank: "main", slot: 1 } }), undefined);
      check(baseMax + bonus);
      assert.equal(world.movePetal(player, { from: { bank: "main", slot: 1 },
        to: { bank: "main", slot: 2 } }), undefined);
      check(baseMax + bonus);
    }
  }
});

test("healing with a health-bonus petal unloaded keeps the recovered percentage when reequipped", () => {
  const profile = freshProfile("卸下回血");
  profile.inventory["cactus:8"] = 1;
  profile.inventory["rose:0"] = 1;
  profile.loadout = profile.loadout.map(() => null);
  profile.reserve = profile.reserve.map(() => null);
  profile.loadout[0] = { type: "cactus", rarity: 8 };
  profile.loadout[1] = { type: "rose", rarity: 0 };
  const { world, player } = fixture(profile), boostedMax = player.maxHp;
  world.encounters = [];
  world.spawnTimer = -Infinity;
  player.hp = boostedMax * 0.5;
  assert.equal(world.equip(player, { slot: 0, petal: null }), undefined);
  const beforeHeal = player.hp;
  world.update(0.05);
  assert.ok(player.hp > beforeHeal);
  const recoveredRatio = player.hp / player.maxHp;
  assert.equal(world.equip(player, { slot: 0, petal: "cactus", rarity: 8 }), undefined);
  assert.equal(player.maxHp, boostedMax);
  assert.ok(Math.abs(player.hp / player.maxHp - recoveredRatio) < 1e-12);
  assert.ok(player.hp > boostedMax * 0.5);
});

function killPlayer(world, player) {
  world.mobs.clear();
  player.x = 1800;
  player.y = 1500;
  player.hp = 1;
  player.invulnerableUntil = 0;
  world.spawnMob("cactus", 0, { x: player.x, y: player.y });
  world.update(0.01);
  assert.equal(player.alive, false);
}

test("death stops movement and equipment changes; respawn preserves progress without invulnerability", () => {
  const { world, player, events } = fixture();
  const before = structuredClone(player.profile);
  killPlayer(world, player);
  assert.equal(player.hp, 0);
  assert.equal(events.at(-1).type, "death");
  assert.equal(typeof world.equip(player, { slot: 0, petal: null }), "string");
  const position = { x: player.x, y: player.y };
  world.input(player, { x: 1, y: 0 });
  world.update(0.1);
  assert.equal(player.x, position.x);
  world.respawn(player);
  assert.equal(player.alive, true);
  assert.equal(player.hp, player.maxHp);
  assert.equal(player.x, WORLD.spawn.x);
  assert.equal(player.y, WORLD.spawn.y);
  assert.deepEqual(player.input, { x: 0, y: 0 });
  assert.deepEqual(player.profile, before);
  assert.equal(world.snapshot(player).players[0].invulnerable, false);
});

test("respawn restores broken petals immediately at full durability", () => {
  const { world, player } = fixture();
  player.petals[0].hp = 0;
  player.petals[0].ready = false;
  player.petals[0].cooldown = 2;
  killPlayer(world, player);
  world.respawn(player);
  const petal = world.snapshot(player).players[0].petals[0];
  assert.equal(petal.ready, true);
  assert.equal(petal.hp, petal.maxHp);
});

test("saved profile rejects inherited Object prototype names as petal types", () => {
  const profile = validateProfile({
    inventory: { "toString:0": 1 },
    loadout: [{ type: "toString", rarity: 0 }],
  });
  const { world, player } = fixture(profile);
  const state = world.snapshot(player);
  assert.ok(
    state.players[0].petals
      .filter(Boolean)
      .every((p) => Number.isFinite(p.hp) && Number.isFinite(p.maxHp)),
  );
});
