import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PETALS } from "../shared/catalog.js";
import {
  ETERNAL_RARITY,
  SUPER_RARITY,
  UNIQUE_RARITY,
} from "../shared/config/rarities.js";
import { UNIQUE_PROTECTION_MS } from "../shared/config/craft.js";
import { ProfileStore, validateProfile } from "../server/store.js";

const type = "rose";
const key = (rarity) => `${type}:${rarity}`;

function temporaryStore(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "florr-unique-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return new ProfileStore(directory);
}

function giveSuper(profile, count = 5) {
  profile.inventory[key(SUPER_RARITY)] = count;
}

function giveUnique(profile, bank = "loadout", slot = 0) {
  profile.inventory[key(UNIQUE_RARITY)] = 1;
  profile[bank][slot] = { type, rarity: UNIQUE_RARITY };
}

test("Unique protects for 24 hours, expires exactly at the boundary, and cannot refresh by its owner", (t) => {
  const store = temporaryStore(t);
  const first = store.acquire("", "旧主"), second = store.acquire("", "新主");
  giveSuper(first.profile);
  giveSuper(second.profile);
  store.mark();
  store.flush();

  const claimedAt = 10_000;
  const firstClaim = store.claimUnique(first.token, type, claimedAt);
  assert.equal(firstClaim.ok, true);
  first.profile.loadout[1] = { type, rarity: UNIQUE_RARITY };
  store.mark();
  store.flush();
  const blocked = store.claimUnique(second.token, type, claimedAt + UNIQUE_PROTECTION_MS - 1);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, "UNIQUE_PROTECTED");

  // The first attempted claim above must not consume material or alter the old owner.
  assert.equal(second.profile.inventory[key(SUPER_RARITY)], 5);
  const atBoundary = store.claimUnique(second.token, type, claimedAt + UNIQUE_PROTECTION_MS);
  assert.equal(atBoundary.ok, true);
  assert.equal(atBoundary.previousOwnerToken, first.token);
  assert.equal(atBoundary.claimedAt, claimedAt + UNIQUE_PROTECTION_MS);
  assert.equal(atBoundary.protectedUntil, claimedAt + 2 * UNIQUE_PROTECTION_MS);
  assert.deepEqual(atBoundary.removedMainSlots, [1]);
  assert.equal(first.profile.inventory[key(UNIQUE_RARITY)], undefined);
  assert.equal(first.profile.loadout[1], null);
  assert.equal(first.profile.inventory[key(SUPER_RARITY)], 4);
  assert.equal(second.profile.inventory[key(SUPER_RARITY)], undefined);
  assert.equal(second.profile.inventory[key(UNIQUE_RARITY)], 1);

  const ownRefresh = store.claimUnique(second.token, type, atBoundary.protectedUntil);
  assert.equal(ownRefresh.ok, false);
  assert.equal(ownRefresh.code, "ALREADY_OWNED");
  const state = store.uniqueState(second.token, atBoundary.protectedUntil);
  assert.equal(state[type].ownerName, "新主");
  assert.equal(state[type].owned, true);
  assert.equal(Object.hasOwn(state[type], "ownerToken"), false);
});

test("the earliest valid claimant wins and returns an offline owner's refund and affected slots", (t) => {
  const store = temporaryStore(t);
  const oldOwner = store.acquire("", "离线旧主"), first = store.acquire("", "先到"), second = store.acquire("", "后到");
  giveUnique(oldOwner.profile, "reserve", 2);
  giveSuper(first.profile);
  giveSuper(second.profile);
  store.mark();
  store.flush();

  const claimedAt = 50_000;
  const firstClaim = store.claimUnique(first.token, type, claimedAt);
  assert.equal(firstClaim.ok, true);
  assert.equal(firstClaim.previousOwnerToken, oldOwner.token);
  assert.deepEqual(firstClaim.removedMainSlots, []);
  assert.equal(oldOwner.profile.reserve[2], null);
  assert.equal(oldOwner.profile.inventory[key(SUPER_RARITY)], 4);

  const secondClaim = store.claimUnique(second.token, type, claimedAt + UNIQUE_PROTECTION_MS);
  assert.equal(secondClaim.ok, false);
  assert.equal(secondClaim.code, "UNIQUE_PROTECTED");
  assert.equal(first.profile.inventory[key(UNIQUE_RARITY)], 1);
  assert.equal(second.profile.inventory[key(SUPER_RARITY)], 5);
});

test("Unique metadata and both profiles survive restart in one players file", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "florr-unique-restart-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = new ProfileStore(directory);
  const owner = store.acquire("", "持久主"), challenger = store.acquire("", "挑战者");
  giveSuper(owner.profile);
  const claimedAt = 900_000;
  assert.equal(store.claimUnique(owner.token, type, claimedAt).ok, true);
  // The owner started with no Unique, so the first claim is unopposed.
  const raw = JSON.parse(fs.readFileSync(path.join(directory, "players.json"), "utf8"));
  assert.ok(raw.__unique?.[type]);
  assert.ok(raw[owner.token]);
  assert.ok(raw[challenger.token]);
  assert.equal(JSON.stringify(raw).includes("ownerName"), false);

  const restarted = new ProfileStore(directory);
  const state = restarted.uniqueState(challenger.token, claimedAt);
  assert.equal(state[type].ownerName, "持久主");
  assert.equal(state[type].owned, false);
  assert.equal(restarted.records.get(owner.token).inventory[key(UNIQUE_RARITY)], 1);
});

test("a failed save rolls back both profiles, slot arrays, and the previous claim in place", (t) => {
  const store = temporaryStore(t);
  const oldOwner = store.acquire("", "旧主"), challenger = store.acquire("", "挑战者");
  giveUnique(oldOwner.profile, "loadout", 1);
  giveSuper(challenger.profile);
  store.mark();
  store.flush();
  const oldProfileObject = oldOwner.profile;
  const challengerProfileObject = challenger.profile;
  const beforeOld = structuredClone(oldOwner.profile);
  const beforeChallenger = structuredClone(challenger.profile);
  const beforeClaims = new Map(store.uniqueClaims);
  const originalFlush = store.flush;
  store.flush = () => { throw new Error("injected save failure"); };

  assert.throws(() => store.claimUnique(challenger.token, type, 1_000_000), /injected save failure/);
  assert.equal(oldOwner.profile, oldProfileObject);
  assert.equal(challenger.profile, challengerProfileObject);
  assert.deepEqual(oldOwner.profile, beforeOld);
  assert.deepEqual(challenger.profile, beforeChallenger);
  assert.deepEqual([...store.uniqueClaims], [...beforeClaims]);

  store.flush = originalFlush;
});

test("Unique legacy records recover one global owner when __unique metadata is absent", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "florr-unique-legacy-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const store = new ProfileStore(directory);
  const first = store.acquire("", "先存档"), second = store.acquire("", "重复存档");
  giveUnique(first.profile);
  giveUnique(second.profile, "reserve", 1);
  store.mark();
  store.flush();
  const file = path.join(directory, "players.json");
  const raw = JSON.parse(fs.readFileSync(file, "utf8"));
  delete raw.__unique;
  raw[second.token].inventory[key(UNIQUE_RARITY)] = 1;
  raw[second.token].reserve[1] = { type, rarity: UNIQUE_RARITY };
  fs.writeFileSync(file, JSON.stringify(raw));

  const restarted = new ProfileStore(directory);
  assert.equal(restarted.uniqueState(second.token)[type].ownerName, "先存档");
  assert.equal(restarted.records.get(first.token).inventory[key(UNIQUE_RARITY)], 1);
  assert.equal(restarted.records.get(second.token).inventory[key(UNIQUE_RARITY)], undefined);
  assert.equal(restarted.records.get(second.token).reserve[1], null);
});

test("Eternal and Super inventories keep safe integer counts beyond the legacy million cap", () => {
  const eternal = Number.MAX_SAFE_INTEGER - 4;
  const profile = validateProfile({
    name: "大库存",
    inventory: {
      [key(SUPER_RARITY)]: 2_000_000,
      [key(ETERNAL_RARITY)]: eternal,
      "antEgg:0": 2_000_000,
      "rose:08": 1,
      [key(UNIQUE_RARITY)]: 1,
    },
    loadout: [],
    reserve: [],
  });
  assert.equal(profile.inventory[key(SUPER_RARITY)], 2_000_000);
  assert.equal(profile.inventory[key(ETERNAL_RARITY)], eternal);
  assert.equal(profile.inventory["antEgg:0"], 2_000_000);
  assert.equal(profile.inventory[key(UNIQUE_RARITY)], 1);
  assert.equal(Object.hasOwn(profile.inventory, "rose:08"), false);
  assert.equal(Object.keys(PETALS).includes(type), true);
});
