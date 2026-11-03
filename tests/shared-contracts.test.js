import test from "node:test";
import assert from "node:assert/strict";
import {
  equippedCounts, freePetalCount, projectEquipmentMove,
} from "../shared/equipment.js";
import {
  FLOWER_RADIUS, MOB_RARITY_TABLE, MOB_XP_TABLE, resolveMobStats, resolveMobXp,
} from "../shared/config/balance.js";
import { mobStats, mobXp } from "../shared/balance.js";
import { MOBS } from "../shared/catalog.js";
import { validateContent } from "../shared/content/registry.js";
import { resolvePetalStats } from "../shared/content/petal-stats.js";
import * as antHole from "../shared/content/mobs/antHole.js";
import * as queen from "../shared/content/mobs/queen.js";

const basic = Object.freeze({ type: "basic", rarity: 0 });
const rose = Object.freeze({ type: "rose", rarity: 1 });
const equipmentProfile = () => Object.freeze({
  level: 30,
  inventory: Object.freeze({ "basic:0": 4, "rose:1": 1 }),
  loadout: Object.freeze([basic, null]),
  reserve: Object.freeze([basic, rose]),
});
const petalModule = (definition = {}, effects) => ({
  id: "contract",
  definition: {
    name: "Contract", zh: "契约", color: "#fff", damage: 5,
    hp: 10, reload: 2, radius: 3, heal: 2, ...definition,
  },
  draw() {},
  ...(effects ? { effects } : {}),
});
const mobModule = () => ({
  definition: { name: "Contract", zh: "契约", color: "#fff", hp: 10, damage: 5, drops: [] },
  draw() {},
});

test("equipment counts both banks and excludes only the requested physical slot", () => {
  const profile = equipmentProfile();
  assert.deepEqual(equippedCounts(profile), { "basic:0": 2, "rose:1": 1 });
  assert.equal(Object.getPrototypeOf(equippedCounts(profile)), Object.prototype);
  assert.deepEqual(equippedCounts(profile, { exclude: { bank: "reserve", slot: 0 } }),
    { "basic:0": 1, "rose:1": 1 });
  assert.equal(freePetalCount(profile, "basic", 0), 2);
  assert.equal(freePetalCount(profile, "basic", 0, { exclude: { bank: "main", slot: 0 } }), 3);
  assert.equal(freePetalCount(profile, "rose", 1), 0);
  assert.equal(freePetalCount({ ...profile, inventory: {} }, "basic", 0), 0);
  assert.equal(freePetalCount(undefined, "basic", 0), 0);
  assert.deepEqual(equippedCounts(), {});
});

test("equipment projection replaces from inventory without changing ownership", () => {
  const profile = equipmentProfile();
  const next = projectEquipmentMove(profile,
    { bank: "inventory", petal: "basic", rarity: 0 }, { bank: "reserve", slot: 1 });
  assert.notEqual(next, profile);
  assert.notEqual(next.loadout, profile.loadout);
  assert.notEqual(next.reserve, profile.reserve);
  assert.equal(next.inventory, profile.inventory);
  assert.equal(next.level, profile.level);
  assert.deepEqual(next.reserve, [basic, basic]);
  assert.deepEqual(profile.reserve, [basic, rose]);
  assert.equal(freePetalCount(next, "basic", 0), 1);
  assert.equal(freePetalCount(next, "rose", 1), 1);
});

test("equipment projection swaps banks, moves into empty slots, and unequips", () => {
  const profile = equipmentProfile();
  const swapped = projectEquipmentMove(profile,
    { bank: "main", slot: 0 }, { bank: "reserve", slot: 1 });
  assert.deepEqual(swapped.loadout, [rose, null]);
  assert.deepEqual(swapped.reserve, [basic, basic]);
  const moved = projectEquipmentMove(profile,
    { bank: "reserve", slot: 1 }, { bank: "main", slot: 1 });
  assert.deepEqual(moved.loadout, [basic, rose]);
  assert.deepEqual(moved.reserve, [basic, null]);
  const removed = projectEquipmentMove(profile,
    { bank: "main", slot: 0 }, { bank: "inventory" });
  assert.deepEqual(removed.loadout, [null, null]);
  assert.equal(freePetalCount(removed, "basic", 0), 3);
  const same = projectEquipmentMove(profile,
    { bank: "main", slot: 0 }, { bank: "main", slot: 0 });
  assert.deepEqual(same, profile);
  const withinBank = projectEquipmentMove(profile,
    { bank: "reserve", slot: 0 }, { bank: "reserve", slot: 1 });
  assert.deepEqual(withinBank.reserve, [rose, basic]);
});

test("empty main slots can swap reserve cards in and back out", () => {
  const profile = equipmentProfile();
  const from = { bank: "main", slot: 1 }, to = { bank: "reserve", slot: 1 };
  const restored = projectEquipmentMove(profile, from, to);
  assert.deepEqual(restored.loadout, [basic, rose]);
  assert.deepEqual(restored.reserve, [basic, null]);
  assert.equal(restored.inventory, profile.inventory);
  assert.deepEqual(equippedCounts(restored), equippedCounts(profile));
  assert.deepEqual(projectEquipmentMove(restored, from, to), profile);
  assert.deepEqual(profile.loadout, [basic, null]);
  assert.deepEqual(profile.reserve, [basic, rose]);
  assert.deepEqual(projectEquipmentMove(profile, from, { bank: "inventory" }), profile);
});

test("malformed move endpoints are no-ops", () => {
  const profile = equipmentProfile();
  for (const from of [null, { bank: "unknown", slot: 0 },
    { bank: "main", slot: -1 }, { bank: "main", slot: 0.5 },
    { bank: "main", slot: 2 },
    { bank: "inventory", petal: "basic", rarity: -1 }]) {
    assert.deepEqual(projectEquipmentMove(profile, from, { bank: "reserve", slot: 1 }), profile);
  }
  assert.deepEqual(projectEquipmentMove(profile,
    { bank: "main", slot: 0 }, { bank: "unknown", slot: 0 }), profile);
});

test("mob XP resolvers multiply public/private baseline XP by the species multiplier", () => {
  const privateDefinition = { hp: 3, damage: 2, baseSize: 10, armor: [0, 4], xp: 7, xpTable: [2, 5] },
    publicA = { hp: 1, damage: 1, xp: 1 },
    publicB = { hp: 1, damage: 1, xp: 3 };
  const row = MOB_RARITY_TABLE[1];
  assert.ok(FLOWER_RADIUS > 0);
  assert.deepEqual(resolveMobStats(privateDefinition, 1), {
    hp: 3 * row.hp, damage: 2 * row.damage,
    radius: 10 * (row.size / MOB_RARITY_TABLE[0].size), armor: 4,
  });
  assert.equal(resolveMobStats(privateDefinition, 3).armor, 4);
  assert.equal(resolveMobXp(privateDefinition, 0), 14);
  assert.equal(resolveMobXp(privateDefinition, 3), 35);
  assert.equal(resolveMobXp(publicA, 0), MOB_XP_TABLE[0]);
  assert.equal(resolveMobXp(publicB, 0), MOB_XP_TABLE[0] * 3);
  assert.equal(resolveMobXp(publicA, 3), MOB_XP_TABLE[3]);
  assert.equal(resolveMobXp(publicB, 3), MOB_XP_TABLE[3] * 3);
  assert.equal(resolveMobXp({ xp: 1.5, xpTable: [3] }, 0), 5);
  assert.equal(resolveMobXp({ xp: 999, training: true }, 3), 0);
  assert.equal(resolveMobXp({ xp: 0 }, 3), 0);
  assert.deepEqual(resolveMobStats(privateDefinition, -1), resolveMobStats(privateDefinition, 0));
  assert.deepEqual(resolveMobStats(privateDefinition, NaN), resolveMobStats(privateDefinition, 0));
});

test("legacy mob type adapters retain the same current numerical results", () => {
  for (const [type, definition] of Object.entries(MOBS)) {
    for (const rarity of [0, 3, MOB_RARITY_TABLE.length - 1]) {
      assert.deepEqual(mobStats(type, rarity), resolveMobStats(definition, rarity));
      assert.equal(mobXp(type, rarity), resolveMobXp(definition, rarity));
    }
  }
  assert.deepEqual(mobStats("unknown"), mobStats("ladybug"));
});

test("definitions and effect output share positive and nonnegative constraints", () => {
  for (const field of ["damage", "heal", "bonusHp", "poison", "speed", "spin"])
    for (const value of [-1, Infinity, NaN]) {
      assert.throws(() => validateContent("petals", "contract", petalModule({ [field]: value })),
        /petals\/contract\.js.*nonnegative/);
      assert.throws(() => resolvePetalStats(petalModule({}, { bonuses: () => ({ [field]: value }) })),
        /petals\/contract\.js.*nonnegative/);
    }
  for (const field of ["hp", "reload", "radius"])
    for (const value of [0, -1, Infinity, NaN]) {
      assert.throws(() => validateContent("petals", "contract", petalModule({ [field]: value })), /positive/);
      assert.throws(() => resolvePetalStats(petalModule({}, { bonuses: () => ({ [field]: value }) })), /positive/);
    }
  const stats = resolvePetalStats(petalModule({}, { bonuses: ({ stats }) => {
    assert.ok(Object.isFrozen(stats));
    return { damage: 0, bonusHp: 9 };
  } }), 2, 4);
  assert.equal(stats.damage, 0);
  assert.equal(stats.hp, 40);
  assert.equal(stats.heal, 8);
  assert.equal(stats.bonusHp, 9);
});

test("bonuses cannot replace definition metadata or add unconsumed fields", () => {
  for (const field of ["name", "color", "egg", "speedTable", "unknown", "__proto__"])
    assert.throws(() => resolvePetalStats(petalModule({}, {
      bonuses: () => Object.fromEntries([[field, 1]]),
    })), /bonuses cannot override/);
  assert.throws(() => resolvePetalStats(petalModule({}, { bonuses: () => [] })), /partial stats object/);
  assert.throws(() => resolvePetalStats(petalModule({}, { bonuses: () => ({ [Symbol("stat")]: 1 }) })),
    /bonuses cannot override/);
});

test("registration rejects hooks and ecology placed in the wrong content group", () => {
  const mobOnly = {
    spawns: {}, showLabel() {}, behavior: {}, presentation: {}, encounters: [],
  };
  for (const [field, value] of Object.entries(mobOnly))
    assert.throws(() => validateContent("petals", "contract", { ...petalModule(), [field]: value }),
      /petals\/contract\.js.*not supported for petals/);
  assert.throws(() => validateContent("mobs", "contract", { ...mobModule(), effects: {} }),
    /mobs\/contract\.js.*not supported for mobs/);
  assert.doesNotThrow(() => validateContent("petals", "contract", petalModule({}, { bonuses: () => ({ hp: 20 }) })));
  assert.doesNotThrow(() => validateContent("mobs", "contract", {
    ...mobModule(), spawns: { garden: 1 }, behavior: { update() {} },
    presentation: { afterSample() {} }, encounters: [],
  }));
});

test("ant hole and queen participate in natural ecology without boss encounters", () => {
  for (const [type, module] of [["antHole", antHole], ["queen", queen]]) {
    assert.notEqual(module.definition.boss, true);
    assert.equal(module.encounters, undefined);
    assert.ok(Object.values(module.spawns).some(weight => weight > 0));
    assert.doesNotThrow(() => validateContent("mobs", type, module));
  }
});
