import assert from "node:assert/strict";
import test from "node:test";
import { CONTACT_MOTION } from "../shared/config/contact.js";
import { RARITIES } from "../shared/config/rarities.js";
import { resolvePetalStats } from "../shared/content/petal-stats.js";
import { PETAL_STAT_FIELDS, validateNumericStats } from "../shared/content/stat-contract.js";

const definition = {
  name: "Contact weight fixture", zh: "接触权重测试花瓣", color: "#abcdef",
  hp: 10, damage: 2, reload: 1, radius: 6,
};
const moduleFor = (patch = {}, effects) => ({
  id: "contactWeightFixture", definition: { ...definition, ...patch }, effects,
});
const invalidWeights = [
  -1, -Number.MIN_VALUE, NaN, Infinity, -Infinity,
  "1", null, undefined, true, false, {}, [], [1],
];

// 只定义回归；本轮未执行此文件。
test("all eight petal rarities use the shared contact weight without growth", () => {
  assert.equal(RARITIES.length, 8);
  const module = moduleFor();
  for (const [rarity, { scale }] of RARITIES.entries()) {
    const stats = resolvePetalStats(module, rarity, scale);
    assert.equal(stats.contactWeight, CONTACT_MOTION.petalWeight, `rarity ${rarity}`);
    assert.equal(stats.damage, definition.damage * scale);
    assert.equal(Object.hasOwn(module.definition, "contactWeight"), false);
  }
});

test("definition contact weight stays constant across all eight rarity scales", () => {
  for (const contactWeight of [0.25, 1, 6]) {
    const module = moduleFor({ contactWeight });
    for (const [rarity, { scale }] of RARITIES.entries()) {
      const stats = resolvePetalStats(module, rarity, scale);
      assert.equal(stats.contactWeight, contactWeight, `rarity ${rarity}`);
      assert.equal(module.definition.contactWeight, contactWeight);
    }
  }
});

test("explicit zero contact weight is preserved at every rarity", () => {
  for (const [rarity, { scale }] of RARITIES.entries())
    assert.equal(resolvePetalStats(moduleFor({ contactWeight: 0 }), rarity, scale).contactWeight, 0);
});

test("definitions reject nonfinite, negative and nonnumeric contact weights at every rarity", () => {
  for (const contactWeight of invalidWeights)
    for (const [rarity, { scale }] of RARITIES.entries())
      assert.throws(() => resolvePetalStats(moduleFor({ contactWeight }), rarity, scale),
        /petals\/contactWeightFixture\.js: definition\.contactWeight must be nonnegative/);
});

test("resolved stats validate contact weight with the same nonnegative finite contract", () => {
  for (const [rarity, { scale }] of RARITIES.entries()) {
    const stats = resolvePetalStats(moduleFor(), rarity, scale);
    for (const contactWeight of [0, 0.25, 6])
      assert.doesNotThrow(() => validateNumericStats("petals", { ...stats, contactWeight }, "fixture: stats"));
    for (const contactWeight of invalidWeights)
      assert.throws(() => validateNumericStats("petals", { ...stats, contactWeight }, "fixture: stats"),
        /fixture: stats\.contactWeight must be nonnegative/);
  }
});

test("rarity bonuses cannot override contact weight, including an explicit zero", () => {
  assert.equal(PETAL_STAT_FIELDS.includes("contactWeight"), false);
  for (const patch of [{}, { contactWeight: 2.5 }, { contactWeight: 0 }])
    for (const [rarity, { scale }] of RARITIES.entries()) {
      const module = moduleFor(patch, { bonuses: () => ({ contactWeight: rarity }) });
      assert.throws(() => resolvePetalStats(module, rarity, scale),
        /petals\/contactWeightFixture\.js: bonuses cannot override contactWeight/);
    }
});

test("allowed rarity bonuses see the resolved weight and preserve its definition-only value", () => {
  for (const patch of [{}, { contactWeight: 2.5 }, { contactWeight: 0 }])
    for (const [rarity, { scale }] of RARITIES.entries()) {
      const contactWeight = patch.contactWeight ?? CONTACT_MOTION.petalWeight;
      const module = moduleFor(patch, {
        bonuses({ stats, rarity: effectRarity }) {
          assert.equal(Object.isFrozen(stats), true);
          assert.equal(stats.contactWeight, contactWeight);
          assert.equal(effectRarity, rarity);
          return { damage: stats.damage + rarity };
        },
      });
      const stats = resolvePetalStats(module, rarity, scale);
      assert.equal(stats.contactWeight, contactWeight);
      assert.equal(stats.damage, definition.damage * scale + rarity);
    }
});
