import test from "node:test";
import assert from "node:assert/strict";
import { validateProfile } from "../server/store.js";
import { CONTENT_MANIFEST, PETALS } from "../shared/catalog.js";

const item = (type, rarity = 0) => ({ type, rarity });
const saved = overrides => ({ name: "saved flower", level: 50, xp: 7, kills: 9,
  talents: ["root"], inventory: {}, loadout: [], reserve: [], ...overrides });

test("old egg inventory and both banks migrate and merge with existing antEgg ownership", () => {
  const raw = saved({ inventory: { "egg:0": 3, "antEgg:0": 2, "egg:3": 4, "rock:0": 1 },
    loadout: [item("egg"), null, item("antEgg"), item("egg", 3)],
    reserve: [item("antEgg"), item("egg"), null, item("egg", 3)] });
  const before = structuredClone(raw), profile = validateProfile(raw);
  assert.deepEqual(profile.inventory, { "antEgg:0": 5, "antEgg:3": 4, "rock:0": 1 });
  for (const bank of ["loadout", "reserve"]) {
    for (let index = 0; index < raw[bank].length; index++) {
      const original = raw[bank][index];
      assert.deepEqual(profile[bank][index], original && { ...original, type: "antEgg" });
    }
  }
  assert.equal(profile.xp, 7);
  assert.equal(profile.kills, 9);
  assert.deepEqual(profile.talents, ["root"]);
  assert.deepEqual(raw, before, "validation must not rewrite the caller's save in place");
  assert.deepEqual(validateProfile(profile), profile, "the migration is idempotent");
});

test("migration covers every rarity and preserves merged counts above the former per-key cap", () => {
  const inventory = {};
  for (let rarity = 0; rarity < 8; rarity++) {
    inventory[`egg:${rarity}`] = 1000000;
    inventory[`antEgg:${rarity}`] = 1000000;
  }
  const profile = validateProfile(saved({ inventory }));
  for (let rarity = 0; rarity < 8; rarity++) {
    assert.equal(profile.inventory[`antEgg:${rarity}`], 2000000);
    assert.equal(Object.hasOwn(profile.inventory, `egg:${rarity}`), false);
  }
  assert.deepEqual(validateProfile(profile), profile);
});

test("migration retains existing ownership checks and does not register a duplicate alias", () => {
  const profile = validateProfile(saved({ inventory: { "egg:0": 1, "antEgg:0": 1,
    "egg:99": 3, "egg:-1": 4, "egg:1": -1, "egg:2": Infinity },
    loadout: [item("egg"), item("antEgg")], reserve: [item("egg")] }));
  assert.deepEqual(profile.inventory, { "antEgg:0": 2 });
  assert.deepEqual(profile.loadout.slice(0, 2), [item("antEgg"), item("antEgg")]);
  assert.equal(profile.reserve[0], null, "migration cannot fabricate a third owned card");
  assert.ok(PETALS.antEgg);
  assert.equal(Object.hasOwn(PETALS, "egg"), false);
  assert.ok(CONTENT_MANIFEST.petals.includes("antEgg"));
  assert.equal(CONTENT_MANIFEST.petals.includes("egg"), false);
});
