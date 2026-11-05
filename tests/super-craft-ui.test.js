import assert from "node:assert/strict";
import test from "node:test";
import { createUIState, uniqueCraftStatus, superCraftTargetState, craftResultMatchesRequest, craftMaterialRemaining } from "../public/ui-state.js";
import { CRAFT_UI, PANEL_THEMES } from "../public/ui-config.js";

const day = 24 * 60 * 60 * 1000;
const serverTime = 1800000000000;
const localTime = serverTime - 9 * 60 * 60 * 1000;
function receive(store, claims, at = serverTime, now = localTime) {
  store.dispatch({ type: "uniqueState", value: { serverTime: at, claims }, now });
}

test("unique protection uses the server wallclock and expires without another message", () => {
  const store = createUIState();
  receive(store, { basic: { ownerName: "另一朵花", owned: false, claimedAt: serverTime,
    protectedUntil: serverTime + day } });
  const afterSecond = uniqueCraftStatus(store.state.unique, "basic", localTime + 1000);
  assert.equal(afterSecond.label, "唯一 · 等待23:59:59");
  assert.equal(afterSecond.available, false);
  assert.equal(uniqueCraftStatus(store.state.unique, "basic", localTime + day - 1).label, "唯一 · 等待00:00:01");
  const expired = uniqueCraftStatus(store.state.unique, "basic", localTime + day);
  assert.equal(expired.remainingMs, 0);
  assert.equal(expired.available, true);
  assert.equal(expired.label, "唯一 · 5换1");
});

test("owning an expired unique still blocks that target", () => {
  const store = createUIState();
  receive(store, { basic: { ownerName: "自己", owned: true, claimedAt: serverTime - day,
    protectedUntil: serverTime } });
  const status = uniqueCraftStatus(store.state.unique, "basic", localTime + day);
  assert.equal(status.owned, true);
  assert.equal(status.remainingMs, 0);
  assert.equal(status.available, false);
  assert.equal(status.label, "唯一 · 已拥有");
});

test("welcome, sync and broadcast snapshots replace ownership and recalibrate time", () => {
  const store = createUIState();
  assert.equal(uniqueCraftStatus(store.state.unique, "basic", localTime).available, false);
  receive(store, {});
  assert.equal(uniqueCraftStatus(store.state.unique, "basic", localTime).available, true);
  receive(store, { basic: { ownerName: "同名玩家", owned: true, protectedUntil: serverTime + day } });
  assert.equal(uniqueCraftStatus(store.state.unique, "basic", localTime).label, "唯一 · 保护24:00:00");
  store.dispatch({ type: "resetUnique" });
  assert.equal(uniqueCraftStatus(store.state.unique, "basic", localTime).label, "唯一 · 同步中");
  receive(store, { basic: { ownerName: "同名玩家", owned: false, protectedUntil: serverTime + day } },
    serverTime + day, localTime + 5000);
  assert.equal(uniqueCraftStatus(store.state.unique, "basic", localTime + 5000).available, true);
});

test("protection only blocks Unique while material and request locks block both targets", () => {
  const store = createUIState();
  receive(store, { basic: { owned: false, protectedUntil: serverTime + day } });
  const unique = uniqueCraftStatus(store.state.unique, "basic", localTime);
  const uniqueRecipe = { targetRarity: 8, chance: 1, unique: true };
  const eternalRecipe = { targetRarity: 9, chance: 0.1, unique: false };
  const state = { count: 5, bulk: false, pendingTargetRarity: undefined, blocked: false, unique };
  assert.equal(superCraftTargetState(uniqueRecipe, state).disabled, true);
  assert.equal(superCraftTargetState(eternalRecipe, state).disabled, false);
  assert.equal(superCraftTargetState(eternalRecipe, state).label, "永恒 · 10%");
  for (const recipe of [uniqueRecipe, eternalRecipe]) {
    assert.equal(superCraftTargetState(recipe, { ...state, count: 4 }).disabled, true);
    assert.equal(superCraftTargetState(recipe, { ...state, blocked: true }).disabled, true);
  }
  assert.equal(superCraftTargetState(eternalRecipe, { ...state, bulk: true }).label, "永恒 · 批量 10%");
  assert.equal(superCraftTargetState(eternalRecipe,
    { ...state, blocked: true, pendingTargetRarity: 9 }).label, "永恒 · 合成中");
  const expired = uniqueCraftStatus(store.state.unique, "basic", localTime + day);
  assert.equal(superCraftTargetState(uniqueRecipe, { ...state, unique: expired }).disabled, false);
  receive(store, { basic: { owned: true, protectedUntil: serverTime - 1 } });
  const owned = uniqueCraftStatus(store.state.unique, "basic", localTime);
  assert.equal(superCraftTargetState(uniqueRecipe, { ...state, unique: owned }).disabled, true);
  assert.equal(superCraftTargetState(eternalRecipe, { ...state, unique: owned }).disabled, false);
});

test("Eternal receipts belong to the stored target and request material", () => {
  const request = { requestId: "craft-eternal", targetRarity: 9,
    material: { type: "basic", rarity: 7, count: 5 } };
  const event = { requestId: "craft-eternal", petal: "basic", rarity: 9, sourceRarity: 7, targetRarity: 9 };
  assert.equal(craftResultMatchesRequest(event, request), true);
  assert.equal(craftResultMatchesRequest({ petal: "basic", rarity: 9 }, request), true);
  assert.equal(craftResultMatchesRequest({ ...event, requestId: "another-request" }, request), false);
  assert.equal(craftResultMatchesRequest({ ...event, rarity: 8, targetRarity: 8 }, request), false);
  assert.equal(craftResultMatchesRequest({ ...event, targetRarity: 8 }, request), false);
  assert.equal(craftResultMatchesRequest({ ...event, sourceRarity: 6 }, request), false);
  assert.equal(craftResultMatchesRequest({ ...event, petal: "light" }, request), false);
  assert.equal(craftResultMatchesRequest(event, null), false);
  const ordinary = { requestId: "ordinary", targetRarity: 3, material: { type: "basic", rarity: 2 } };
  assert.equal(craftResultMatchesRequest({ petal: "basic", rarity: 3 }, ordinary), true);
});

test("failed Eternal returns the actual unconsumed source cards and missing loss stays unknown", () => {
  const material = { type: "basic", rarity: 7, count: 5 };
  for (const consumed of [1, 2, 3, 4]) {
    assert.deepEqual(craftMaterialRemaining(material, { rarity: 9, success: false, consumed }),
      { consumed, remaining: 5 - consumed });
    assert.deepEqual(craftMaterialRemaining(material,
      { rarity: 9, all: true, successes: 0, failures: 1, consumed }),
      { consumed, remaining: 5 - consumed });
  }
  assert.equal(craftMaterialRemaining(material, { rarity: 9, success: false }), null);
  assert.equal(craftMaterialRemaining({ ...material, count: 19 },
    { rarity: 9, all: true, attempts: 3, successes: 2, failures: 1 }), null);
  assert.equal(craftMaterialRemaining({ ...material, count: 19 },
    { rarity: 9, success: true, all: true, attempts: 3, successes: 2 }), null);
  assert.deepEqual(craftMaterialRemaining(material, { rarity: 9, success: true }),
    { consumed: 5, remaining: 0 });
  assert.deepEqual(craftMaterialRemaining({ ...material, count: 19 },
    { rarity: 9, all: true, attempts: 2, successes: 2, failures: 0 }),
    { consumed: 10, remaining: 9 });
  assert.deepEqual(craftMaterialRemaining({ ...material, count: 19 },
    { rarity: 9, all: true, attempts: 3, successes: 2, failures: 1, consumed: 14 }),
    { consumed: 14, remaining: 5 });
  assert.deepEqual(craftMaterialRemaining({ ...material, count: 19 },
    { rarity: 8, success: true, all: true, attempts: 1, successes: 1, failures: 0, consumed: 5 }),
    { consumed: 5, remaining: 14 });
  assert.deepEqual(material, { type: "basic", rarity: 7, count: 5 });
});

test("workshop frame and material well share the configured preview background", () => {
  assert.equal(PANEL_THEMES.craft.fill, CRAFT_UI.background);
  assert.equal(PANEL_THEMES.craft.well, CRAFT_UI.background);
});
