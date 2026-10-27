import assert from "node:assert/strict";
import test from "node:test";
import { GameWorld } from "../server/world.js";
import { freshProfile, validateProfile } from "../server/store.js";
import { WORLD } from "../shared/catalog.js";
import { FLOWER_RADIUS } from "../shared/balance.js";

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
    Math.abs(Math.hypot(player.x - start.x, player.y - start.y) - 16.5) < 1e-8,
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
  assert.equal(mob.hp, 143);
  const petal = world.snapshot(player).players[0].petals[0];
  assert.equal(petal.hp, 0);
  assert.equal(petal.ready, false);
  world.update(0.01);
  assert.equal(mob.hp, 143);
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

test("physical kill awards XP and quest credit once; owner pickup increases inventory once", () => {
  const { world, player, events, saves } = fixture();
  placeFlower(player, 1800, 1500, -1.9 * 0.01);
  const mob = world.spawnMob("cactus", 0, { x: 1868, y: 1500 });
  mob.hp = 1;
  world.update(0.01);
  assert.equal(world.mobs.has(mob.id), false);
  assert.equal(player.profile.xp, 28);
  assert.equal(player.profile.kills, 1);
  assert.equal(player.profile.quest.kills, 1);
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
  // Levels 1–5 require 60 + 164 + 295 + 448 + 619 = 1586 XP.
  world.addXp(player, 1594);
  assert.equal(player.profile.level, 6);
  assert.equal(player.profile.xp, 8);
  assert.equal(player.profile.loadout.length, 6);
  assert.equal(player.hp, 160);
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

test("craft failure consumes only two unequipped materials and creates no upgrade", () => {
  const profile = freshProfile();
  profile.inventory["basic:1"] = 6;
  profile.loadout[0] = { type: "basic", rarity: 1 };
  const { world, player, events } = fixture(profile);
  world.random = () => 0.99;
  assert.equal(world.craft(player, { petal: "basic", rarity: 1 }), undefined);
  assert.equal(profile.inventory["basic:1"], 4);
  assert.equal(profile.inventory["basic:2"], undefined);
  assert.equal(events.at(-1).success, false);
  assert.deepEqual(profile.loadout[0], { type: "basic", rarity: 1 });
  for (const rarity of [-1, 0.5, 6, "1", null])
    assert.equal(
      typeof world.craft(player, { petal: "basic", rarity }),
      "string",
    );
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

test("quest requires completion, grants exactly the reward, resets progress and prevents duplicate claims", () => {
  const { world, player, events, saves } = fixture();
  const total = () =>
    Object.values(player.profile.inventory).reduce((a, b) => a + b, 0);
  const before = total();
  assert.equal(typeof world.claimQuest(player), "string");
  assert.equal(total(), before);
  assert.equal(saves.length, 0);
  player.profile.quest.kills = 5;
  assert.equal(world.claimQuest(player), undefined);
  assert.equal(total(), before + 3);
  assert.deepEqual(player.profile.quest, {
    kills: 0,
    target: 8,
    reward: 4,
    completed: 1,
  });
  assert.equal(events.at(-1).target, player.id);
  assert.equal(typeof world.claimQuest(player), "string");
  assert.equal(total(), before + 3);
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
