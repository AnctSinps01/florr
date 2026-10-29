import test from "node:test";
import assert from "node:assert/strict";
import * as magnet from "../shared/content/petals/magnet.js";
import { resolvePetalStats } from "../shared/content/petal-stats.js";
import { validateNumericStats } from "../shared/content/stat-contract.js";
import { RARITIES } from "../shared/config/rarities.js";

const module = { ...magnet, id: "magnet" };

test("magnet pickup radius grows linearly while combat stats keep rarity growth", () => {
  const additions = RARITIES.map(({ scale }, rarity) => {
    const stats = resolvePetalStats(module, rarity, scale);
    assert.equal(stats.pickupRadius, magnet.definition.pickupRadius + magnet.definition.pickupRadiusPerRarity * rarity);
    assert.equal(stats.hp, magnet.definition.hp * scale);
    assert.equal(stats.damage, magnet.definition.damage * scale);
    assert.equal(stats.extend, false, "orbit metadata survives effect resolution");
    assert.equal(stats.reload, magnet.definition.reload);
    assert.equal(stats.radius, magnet.definition.radius);
    assert.doesNotThrow(() => validateNumericStats("petals", stats, "magnet resolved"));
    return stats.pickupRadius;
  });
  for (let index = 1; index < additions.length; index++)
    assert.equal(additions[index] - additions[index - 1], magnet.definition.pickupRadiusPerRarity);
});

test("magnet pickup bonus is independent of combat scale and preserves its definition", () => {
  const definition = Object.freeze({ ...magnet.definition });
  const frozenModule = { ...module, definition };
  const ordinary = resolvePetalStats(frozenModule, 5, 1);
  const powerful = resolvePetalStats(frozenModule, 5, 1000);
  assert.equal(powerful.pickupRadius, ordinary.pickupRadius);
  assert.equal(powerful.hp, ordinary.hp * 1000);
  assert.equal(powerful.damage, ordinary.damage * 1000);
  assert.equal(definition.pickupRadius, magnet.definition.pickupRadius);
  assert.equal(definition.extend, false);
});

test("magnet pickup bonuses participate in the nonnegative finite stats contract", () => {
  for (const field of ["pickupRadius", "pickupRadiusPerRarity"]) {
    for (const value of [-1, NaN, Infinity, -Infinity]) {
      const invalid = { ...module, definition: { ...magnet.definition, [field]: value } };
      assert.throws(() => resolvePetalStats(invalid, 0, 1), /pickupRadius.*nonnegative/);
    }
  }
  const zero = { ...module, definition: { ...magnet.definition, pickupRadius: 0, pickupRadiusPerRarity: 0 } };
  assert.equal(resolvePetalStats(zero, 7, RARITIES[7].scale).pickupRadius, 0);
  const overflowing = { ...module, definition: { ...magnet.definition, pickupRadiusPerRarity: Number.MAX_VALUE } };
  assert.throws(() => resolvePetalStats(overflowing, 7, 1), /pickupRadius.*nonnegative/);
});
