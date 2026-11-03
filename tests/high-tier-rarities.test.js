import test from "node:test";
import assert from "node:assert/strict";
import {
  RARITIES, RARITY_COLORS, rarityColor, ULTRA_RARITY, SUPER_RARITY,
  UNIQUE_RARITY, ETERNAL_RARITY, rarityStatIndex,
} from "../shared/rarities.js";
import {
  CRAFT_CHANCE, UNIQUE_PROTECTION_MS, getCraftRecipe, craftTargets,
} from "../shared/craft.js";
import {
  MOB_RARITY_TABLE, MOB_ARMOR_TABLE, MOB_XP_TABLE, ALLY_SIZE_TABLE,
  resolveMobStats, resolveMobXp, resolveAllyRadius,
} from "../shared/config/balance.js";
import { PETAL_SPEED_TABLE, PETAL_SPIN_TABLE } from "../shared/config/petals.js";
import { resolvePetalStats } from "../shared/content/petal-stats.js";
import { validateContent } from "../shared/content/registry.js";
import { PETAL_TYPES, MOB_TYPES, petalStats } from "../shared/catalog.js";

const growingFields = ["damage", "hp", "heal", "poison"];
const closeTo = (actual, expected, label) => assert.ok(
  Math.abs(actual - expected) <= Math.max(1, Math.abs(expected)) * 1e-12,
  `${label}: expected ${expected}, received ${actual}`,
);

test("the old eight rarity identities survive and Eternal shares Unique's stat index", () => {
  assert.equal(ULTRA_RARITY, 6);
  assert.equal(SUPER_RARITY, 7);
  assert.equal(UNIQUE_RARITY, 8);
  assert.equal(ETERNAL_RARITY, 9);
  assert.deepEqual(RARITIES.slice(0, 8).map(({ name, scale }) => [name, scale]), [
    ["Common", 1], ["Unusual", 3], ["Rare", 9], ["Epic", 27],
    ["Legendary", 81], ["Mythic", 243], ["Ultra", 729], ["Super", 2187],
  ]);
  assert.deepEqual(RARITY_COLORS.slice(0, 8), [
    "#83bd66", "#ffe66d", "#659cf0", "#b978e8", "#ed6262", "#64ddd2", "#ff78b3", "#81ffa4",
  ]);
  assert.equal(RARITIES.length, 10);
  assert.deepEqual(RARITIES[UNIQUE_RARITY], { name: "Unique", zh: "唯一", scale: 6561, color: RARITY_COLORS[UNIQUE_RARITY] });
  assert.deepEqual(RARITIES[ETERNAL_RARITY], { name: "Eternal", zh: "永恒", scale: 6561, color: RARITY_COLORS[ETERNAL_RARITY] });
  for (let rarity = 0; rarity <= UNIQUE_RARITY; rarity++) assert.equal(rarityStatIndex(rarity), rarity);
  assert.equal(rarityStatIndex(ETERNAL_RARITY), UNIQUE_RARITY);
  assert.equal(rarityColor(UNIQUE_RARITY), RARITY_COLORS[UNIQUE_RARITY]);
  assert.equal(rarityColor(ETERNAL_RARITY), RARITY_COLORS[ETERNAL_RARITY]);
});

test("generic growth tables add exactly one threefold row without changing old values", () => {
  assert.deepEqual(MOB_RARITY_TABLE.slice(0, 8), [
    { hp: 100, damage: 10, size: 0.72 }, { hp: 375, damage: 30, size: 0.83 },
    { hp: 1350, damage: 90, size: 1.02 }, { hp: 5400, damage: 270, size: 1.34 },
    { hp: 32400, damage: 810, size: 2.16 }, { hp: 315900, damage: 2430, size: 3.6 },
    { hp: 14580000, damage: 7290, size: 5.76 }, { hp: 437400000, damage: 21870, size: 9.36 },
  ]);
  const tables = [
    [MOB_ARMOR_TABLE, [1, 2, 7, 22, 65, 194, 583, 583]],
    [MOB_XP_TABLE, [1, 2, 6, 44, 400, 5400, 227000, 14000000]],
    [ALLY_SIZE_TABLE, [0.72, 0.83, 0.95, 1.08, 1.23, 1.41, 1.64, 1.95]],
    [PETAL_SPEED_TABLE, [1, 2, 3, 4, 5, 6, 7, 8]],
    [PETAL_SPIN_TABLE, [1, 2, 3, 4, 5, 6, 7, 8]],
  ];
  assert.equal(MOB_RARITY_TABLE.length, 9);
  for (const field of ["hp", "damage", "size"])
    assert.equal(MOB_RARITY_TABLE[UNIQUE_RARITY][field], MOB_RARITY_TABLE[SUPER_RARITY][field] * 3);
  for (const [table, legacy] of tables) {
    assert.equal(table.length, 9);
    assert.deepEqual(table.slice(0, 8), legacy);
    assert.equal(table[rarityStatIndex(ETERNAL_RARITY)], table[SUPER_RARITY] * 3);
    assert.equal(table[ETERNAL_RARITY], undefined, "Eternal must reuse the shared row");
  }
});

test("every current mob and ally resolves Unique and Eternal to identical top-tier stats", () => {
  for (const [id, { definition }] of Object.entries(MOB_TYPES)) {
    const baseline = resolveMobStats(definition, SUPER_RARITY);
    const unique = resolveMobStats(definition, UNIQUE_RARITY);
    assert.deepEqual(resolveMobStats(definition, ETERNAL_RARITY), unique, id);
    for (const field of ["hp", "damage", "radius", "armor"])
      closeTo(unique[field], baseline[field] * 3, `${id}.${field}`);
    const ally = resolveAllyRadius(definition, UNIQUE_RARITY);
    assert.equal(resolveAllyRadius(definition, ETERNAL_RARITY), ally, id);
    closeTo(ally, resolveAllyRadius(definition, SUPER_RARITY) * 3, `${id}.allyRadius`);
    const expectedXp = definition.training || definition.xp === 0 ? 0 : MOB_XP_TABLE[UNIQUE_RARITY];
    assert.equal(resolveMobXp(definition, UNIQUE_RARITY), expectedXp, id);
    assert.equal(resolveMobXp(definition, ETERNAL_RARITY), expectedXp, id);
  }
});

test("private mob short tables keep old fallback and extend its Super value by three", () => {
  const base = { hp: 1, damage: 1, xp: 2, armor: [2, 4], xpTable: [3, 7], baseSize: 12 };
  assert.equal(resolveMobStats(base, SUPER_RARITY).armor, 4);
  assert.equal(resolveMobXp(base, SUPER_RARITY), 14);
  for (const rarity of [UNIQUE_RARITY, ETERNAL_RARITY]) {
    assert.equal(resolveMobStats(base, rarity).armor, 12);
    assert.equal(resolveMobXp(base, rarity), 42);
  }
});

test("current petals share their top rank, preserve base growth and read private ninth multipliers", () => {
  for (const [id, module] of Object.entries(PETAL_TYPES)) {
    const baseline = petalStats(id, SUPER_RARITY);
    const unique = petalStats(id, UNIQUE_RARITY);
    assert.deepEqual(petalStats(id, ETERNAL_RARITY), unique, id);
    for (const field of growingFields)
      if (baseline[field] !== undefined) closeTo(unique[field], baseline[field] * 3, `${id}.${field}`);
    for (const field of ["speed", "spin"]) {
      const table = module.definition[`${field}Table`];
      if (table) {
        assert.equal(table.length, 9, `${id}.${field}Table`);
        closeTo(unique[field], module.definition[field] * table[8], `${id}.${field}`);
      }
    }
    for (const field of ["reload", "radius", "contactWeight", "extend", "egg"])
      assert.deepEqual(unique[field], baseline[field], `${id}.${field}`);
  }
});

test("private ninth values and hooks override generic growth once at the actual stat rank", () => {
  const calls = [], health = [10, 20, 30, 40, 50, 60, 70, 80, 777],
    pickup = [10, 20, 30, 40, 50, 60, 70, 80, 901];
  const module = {
    id: "highTierFixture",
    definition: { name: "Fixture", zh: "夹具", color: "#ffffff",
      damage: 2, hp: 3, reload: 2, radius: 8, bonusHp: 5, heal: 2, poison: 4,
      speed: 2, spin: 3, speedTable: [1, 2, 3, 4, 5, 6, 7, 8, 11],
      spinTable: [1, 2, 3, 4, 5, 6, 7, 8, 13], contactWeight: 0 },
    effects: { bonuses: ({ stats, rarity }) => {
      calls.push(rarity);
      assert.equal(Object.isFrozen(stats), true);
      return { bonusHp: health[rarity], pickupRadius: pickup[rarity] };
    } },
  };
  const baseline = resolvePetalStats(module, SUPER_RARITY, RARITIES[SUPER_RARITY].scale);
  assert.equal(baseline.bonusHp, 80);
  assert.equal(baseline.pickupRadius, 80);
  for (const rarity of [UNIQUE_RARITY, ETERNAL_RARITY]) {
    calls.length = 0;
    const stats = resolvePetalStats(module, rarity, RARITIES[rarity].scale);
    assert.deepEqual(calls, [UNIQUE_RARITY], "do not resolve the private hook at Super or call it twice");
    for (const field of growingFields) closeTo(stats[field], baseline[field] * 3, field);
    assert.equal(stats.speed, 22);
    assert.equal(stats.spin, 39);
    assert.equal(stats.bonusHp, 777);
    assert.equal(stats.pickupRadius, 901);
    assert.equal(stats.contactWeight, 0);
    assert.equal(stats.reload, 2);
    assert.equal(stats.radius, 8);
  }
});

test("private ninth zero values stay zero and eight-row multiplier tables are rejected", () => {
  const module = { id: "zeroFixture", draw() {},
    definition: { name: "Fixture", zh: "夹具", color: "#ffffff", damage: 2, hp: 3, reload: 2, radius: 8,
      speed: 2, spin: 3, speedTable: [1, 2, 3, 4, 5, 6, 7, 8, 0],
      spinTable: [1, 2, 3, 4, 5, 6, 7, 8, 0] },
    effects: { bonuses: () => ({ bonusHp: 0, pickupRadius: 0 }) } };
  for (const rarity of [UNIQUE_RARITY, ETERNAL_RARITY]) {
    const stats = resolvePetalStats(module, rarity, RARITIES[rarity].scale);
    for (const field of ["speed", "spin", "bonusHp", "pickupRadius"]) assert.equal(stats[field], 0, field);
  }
  assert.doesNotThrow(() => validateContent("petals", module.id, module));
  for (const field of ["speedTable", "spinTable"]) {
    const short = { ...module, definition: { ...module.definition, [field]: module.definition[field].slice(0, 8) } };
    assert.throws(() => validateContent("petals", module.id, short), /nine.*multipliers/);
    const sparseTable = module.definition[field].slice(0, 8);
    sparseTable.length = 9;
    const sparse = { ...module, definition: { ...module.definition, [field]: sparseTable } };
    assert.throws(() => validateContent("petals", module.id, sparse), /nine.*multipliers/);
  }
});

test("craft recipes retain old odds, branch at Super, and terminate at both new rarities", () => {
  const legacy = [1, 0.8, 0.6, 0.4, 0.25, 0.15, 0.1];
  assert.deepEqual(CRAFT_CHANCE.slice(0, 7), legacy);
  assert.equal(CRAFT_CHANCE.length, 8);
  assert.equal(CRAFT_CHANCE[SUPER_RARITY], legacy[6]);
  assert.equal(UNIQUE_PROTECTION_MS, 24 * 60 * 60 * 1000);
  for (let rarity = 0; rarity < SUPER_RARITY; rarity++) {
    const expected = { sourceRarity: rarity, targetRarity: rarity + 1, chance: legacy[rarity], unique: false };
    assert.deepEqual(getCraftRecipe(rarity), expected);
    assert.deepEqual(getCraftRecipe(rarity, rarity + 1), expected);
    assert.deepEqual(craftTargets(rarity), [expected]);
    for (let target = 0; target <= ETERNAL_RARITY; target++)
      if (target !== rarity + 1) assert.equal(getCraftRecipe(rarity, target), null);
  }
  const unique = { sourceRarity: 7, targetRarity: 8, chance: 1, unique: true };
  const eternal = { sourceRarity: 7, targetRarity: 9, chance: legacy[6], unique: false };
  assert.deepEqual(getCraftRecipe(SUPER_RARITY), unique);
  assert.deepEqual(getCraftRecipe(SUPER_RARITY, UNIQUE_RARITY), unique);
  assert.deepEqual(getCraftRecipe(SUPER_RARITY, ETERNAL_RARITY), eternal);
  assert.deepEqual(craftTargets(SUPER_RARITY), [unique, eternal]);
  for (const rarity of [-1, 1.5, NaN, Infinity, "7", null, UNIQUE_RARITY, ETERNAL_RARITY, 10]) {
    assert.equal(getCraftRecipe(rarity), null);
    assert.deepEqual(craftTargets(rarity), []);
    for (const target of [UNIQUE_RARITY, ETERNAL_RARITY]) assert.equal(getCraftRecipe(rarity, target), null);
  }
  for (const target of [0, SUPER_RARITY, 10, "8", null, NaN])
    assert.equal(getCraftRecipe(SUPER_RARITY, target), null);
});
