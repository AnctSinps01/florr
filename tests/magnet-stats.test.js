import test from "node:test";
import assert from "node:assert/strict";
import * as magnet from "../shared/content/petals/magnet.js";
import { resolvePetalStats } from "../shared/content/petal-stats.js";
import { validateNumericStats } from "../shared/content/stat-contract.js";
import { RARITIES, UNIQUE_RARITY, ETERNAL_RARITY } from "../shared/config/rarities.js";

const module = { ...magnet, id: "magnet" };
const pickupByStatTier = [160, 280, 400, 520, 640, 760, 880, 1000, 3000];

test("magnet resolves all nine private pickup tiers while combat stats keep rarity growth", () => {
  for (let rarity = 0; rarity <= UNIQUE_RARITY; rarity++) {
    const { scale } = RARITIES[rarity], stats = resolvePetalStats(module, rarity, scale);
    assert.equal(stats.pickupRadius, pickupByStatTier[rarity]);
    assert.equal(stats.hp, magnet.definition.hp * scale);
    assert.equal(stats.damage, magnet.definition.damage * scale);
    assert.equal(stats.extend, false, "orbit metadata survives effect resolution");
    assert.equal(stats.reload, magnet.definition.reload);
    assert.equal(stats.radius, magnet.definition.radius);
    assert.doesNotThrow(() => validateNumericStats("petals", stats, "magnet resolved"));
  }
  assert.deepEqual(resolvePetalStats(module, ETERNAL_RARITY, RARITIES[ETERNAL_RARITY].scale),
    resolvePetalStats(module, UNIQUE_RARITY, RARITIES[UNIQUE_RARITY].scale));
});

test("magnet private pickup values are independent of combat scale and preserve the definition", () => {
  const definition = Object.freeze({ ...magnet.definition });
  const frozenModule = { ...module, definition };
  for (let rarity = 0; rarity < RARITIES.length; rarity++) {
    const ordinary = resolvePetalStats(frozenModule, rarity, 1);
    const powerful = resolvePetalStats(frozenModule, rarity, 1000);
    assert.equal(powerful.pickupRadius, ordinary.pickupRadius);
    assert.equal(ordinary.pickupRadius, pickupByStatTier[Math.min(rarity, UNIQUE_RARITY)]);
    assert.equal(powerful.hp, ordinary.hp * 1000);
    assert.equal(powerful.damage, ordinary.damage * 1000);
  }
  assert.deepEqual(definition, magnet.definition);
  assert.equal(Object.hasOwn(definition, "pickupRadius"), false);
  assert.equal(Object.hasOwn(definition, "pickupRadiusPerRarity"), false);
  assert.equal(definition.extend, false);
});

test("private pickup hook overrides run once at the actual tier without a second high-tier multiplier", () => {
  for (let rarity = 0; rarity < RARITIES.length; rarity++) {
    const calls = [];
    const custom = { ...module, effects: { bonuses({ rarity: statTier, stats }) {
      calls.push(statTier);
      assert.equal(stats.hp, magnet.definition.hp * RARITIES[rarity].scale);
      return { pickupRadius: statTier === UNIQUE_RARITY ? 17 : 4 };
    } } };
    const stats = resolvePetalStats(custom, rarity, RARITIES[rarity].scale);
    const expectedTier = Math.min(rarity, UNIQUE_RARITY);
    assert.deepEqual(calls, [expectedTier]);
    assert.equal(stats.pickupRadius, expectedTier === UNIQUE_RARITY ? 17 : 4);
  }
});

test("private pickup hook output keeps the nonnegative finite stats contract at every tier", () => {
  for (let rarity = 0; rarity < RARITIES.length; rarity++) {
    const { scale } = RARITIES[rarity];
    const zero = { ...module, effects: { bonuses: () => ({ pickupRadius: 0 }) } };
    assert.equal(resolvePetalStats(zero, rarity, scale).pickupRadius, 0);
    for (const value of [-1, NaN, Infinity, -Infinity, "5", null, undefined]) {
      const invalid = { ...module, effects: { bonuses: () => ({ pickupRadius: value }) } };
      assert.throws(() => resolvePetalStats(invalid, rarity, scale), /pickupRadius.*nonnegative/);
    }
  }
});
