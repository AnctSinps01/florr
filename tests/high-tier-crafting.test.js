import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { WebSocket } from "ws";
import { createGameServer } from "../server/index.js";
import { getCraftRecipe, craftTargets, UNIQUE_PROTECTION_MS } from "../shared/craft.js";
import { SUPER_RARITY, UNIQUE_RARITY, ETERNAL_RARITY } from "../shared/rarities.js";

// Source-only regressions: this round does not authorize executing this fixture.
const testsDir = path.dirname(fileURLToPath(import.meta.url));
const superKey = `basic:${SUPER_RARITY}`;
const uniqueKey = `basic:${UNIQUE_RARITY}`;
const eternalKey = `basic:${ETERNAL_RARITY}`;

async function fixture(t) {
  const directory = path.join(testsDir, `.high-tier-crafting-${randomUUID()}`);
  fs.mkdirSync(directory);
  let app;
  t.after(async () => {
    if (app) await app.close();
    const absolute = path.resolve(directory);
    assert.equal(path.dirname(absolute), testsDir);
    assert.match(path.basename(absolute), /^\.high-tier-crafting-[0-9a-f-]{36}$/);
    fs.rmSync(absolute, { recursive: true, force: true });
  });
  const clock = { now: 1_700_000_000_000 };
  const rng = { rolls: [], calls: 0 };
  app = createGameServer({
    dataDir: directory,
    port: 0,
    autoTick: false,
    uniqueNow: () => clock.now,
    random: () => {
      rng.calls++;
      return rng.rolls.length ? rng.rolls.shift() : 0.5;
    },
  });
  const address = await app.listen();
  return { app, clock, rng, url: `ws://127.0.0.1:${address.port}/ws` };
}

async function connect(t, url, name) {
  const socket = new WebSocket(url);
  const messages = [];
  const waiters = new Set();
  socket.on("message", raw => {
    messages.push(JSON.parse(raw.toString()));
    for (const waiter of waiters) waiter();
  });
  t.after(() => socket.terminate());
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  const client = {
    messages,
    send(message) { socket.send(JSON.stringify(message)); },
    next(predicate, from = 0) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(new Error(`Timed out waiting for WebSocket message: ${JSON.stringify(messages)}`));
        }, 2500);
        function check() {
          const found = messages.slice(from).find(predicate);
          if (!found) return;
          clearTimeout(timer);
          waiters.delete(check);
          resolve(found);
        }
        waiters.add(check);
        check();
      });
    },
    async command(message) {
      const from = messages.length;
      client.send(message);
      const reply = await client.next(item =>
        item.type === "commandResult" && item.requestId === message.requestId, from);
      assert.equal(reply.command, message.type);
      return reply;
    },
  };
  client.send({ type: "join", name });
  client.welcome = await client.next(message => message.type === "welcome");
  return client;
}

function seed(app, client, count) {
  const player = app.world.players.get(client.welcome.id);
  assert.equal(player.profile, app.store.records.get(client.welcome.token));
  player.profile.inventory[superKey] = count;
  app.store.mark();
  return player;
}

function craft(requestId, targetRarity, all = false, rarity = SUPER_RARITY) {
  return { type: "craft", petal: "basic", rarity, targetRarity, all, requestId };
}

function assertCraft(reply, { targetRarity, all = false, attempts = 1, successes = 1, consumed = 5 }) {
  assert.equal(reply.ok, true);
  const result = reply.result;
  assert.equal(result.type, "craft");
  assert.equal(result.petal, "basic");
  assert.equal(result.rarity, targetRarity);
  assert.equal(result.sourceRarity, SUPER_RARITY);
  assert.equal(result.targetRarity, targetRarity);
  assert.equal(result.success, successes > 0);
  assert.equal(result.all, all);
  assert.equal(result.attempts, attempts);
  assert.equal(result.successes, successes);
  assert.equal(result.failures, attempts - successes);
  assert.equal(result.consumed, consumed);
}

function assertState(state, { now, ownerName = null, owned = false, claimedAt = null }, tokens) {
  assert.equal(state.serverTime, now);
  assert.deepEqual(state.claims.basic, {
    ownerName,
    owned,
    claimedAt,
    protectedUntil: claimedAt === null ? null : claimedAt + UNIQUE_PROTECTION_MS,
  });
  for (const claim of Object.values(state.claims)) {
    assert.deepEqual(Object.keys(claim).sort(), ["claimedAt", "owned", "ownerName", "protectedUntil"]);
  }
  const serialized = JSON.stringify(state);
  assert.doesNotMatch(serialized, /token/i);
  for (const token of tokens) assert.equal(serialized.includes(token), false);
}

test("Unique protects for 24h, transfers to the first valid claimant, clears the online owner and replays without extra mutations", async t => {
  const { app, url, clock, rng } = await fixture(t);
  assert.equal(UNIQUE_PROTECTION_MS, 24 * 60 * 60 * 1000);
  const owner = await connect(t, url, "原主人");
  const challenger = await connect(t, url, "先到者");
  const ownerPlayer = seed(app, owner, 15);
  const challengerPlayer = seed(app, challenger, 10);
  const start = clock.now;
  const tokens = [owner.welcome.token, challenger.welcome.token];
  assertState(owner.welcome.uniqueState, { now: start }, tokens);
  assertState(challenger.welcome.uniqueState, { now: start }, tokens);

  // Shift-all must claim exactly one Unique and leave the other ten Super cards.
  const original = craft("unique-original", UNIQUE_RARITY, true);
  const callsBefore = rng.calls;
  const first = await owner.command(original);
  assertCraft(first, { targetRarity: UNIQUE_RARITY, all: true });
  assert.equal(rng.calls, callsBefore, "guaranteed Unique must not roll probability");
  assert.equal(first.profile.inventory[superKey], 10);
  assert.equal(first.profile.inventory[uniqueKey], 1);
  assert.equal(first.result.protectedUntil, start + UNIQUE_PROTECTION_MS);
  assertState(first.uniqueState, { now: start, ownerName: "原主人", owned: true, claimedAt: start }, tokens);
  const duplicateFirst = await owner.command(original);
  assert.deepEqual(duplicateFirst.result, first.result);
  assert.deepEqual(duplicateFirst.profile, first.profile);

  const contender = await connect(t, url, "后到者");
  const contenderPlayer = seed(app, contender, 10);
  tokens.push(contender.welcome.token);
  assertState(contender.welcome.uniqueState,
    { now: start, ownerName: "原主人", claimedAt: start }, tokens);

  clock.now = start + 1;
  const selfBefore = await owner.command(craft("unique-self-before", UNIQUE_RARITY));
  assert.equal(selfBefore.ok, false);
  assert.equal(selfBefore.profile.inventory[superKey], 10);
  assertState(selfBefore.uniqueState,
    { now: clock.now, ownerName: "原主人", owned: true, claimedAt: start }, tokens);

  clock.now = start + UNIQUE_PROTECTION_MS - 1;
  for (const [index, client] of [challenger, contender].entries()) {
    const rejected = await client.command(craft(`unique-protected-${index}`, UNIQUE_RARITY));
    assert.equal(rejected.ok, false);
    assert.equal(rejected.profile.inventory[superKey], 10);
    assert.equal(rejected.profile.inventory[uniqueKey] || 0, 0);
    assertState(rejected.uniqueState,
      { now: clock.now, ownerName: "原主人", claimedAt: start }, tokens);
  }

  const equipped = await owner.command({ type: "equip", bank: "main", slot: 0,
    petal: "basic", rarity: UNIQUE_RARITY, requestId: "unique-equip" });
  assert.equal(equipped.ok, true);
  // Finish reload in fixture state so takeover must remove an active world unit.
  const active = ownerPlayer.petals[0];
  assert.equal(active.rarity, UNIQUE_RARITY);
  Object.assign(active, { ready: true, hp: active.maxHp, cooldown: 0 });
  assert.ok(app.world.ringSnapshot(ownerPlayer).some(item => item.rarity === UNIQUE_RARITY));

  clock.now = start + UNIQUE_PROTECTION_MS;
  const selfAfter = await owner.command(craft("unique-self-expired", UNIQUE_RARITY));
  assert.equal(selfAfter.ok, false, "the owner cannot renew its own expired claim");
  assertState(selfAfter.uniqueState,
    { now: clock.now, ownerName: "原主人", owned: true, claimedAt: start }, tokens);
  const ownerFrom = owner.messages.length;
  const challengerFrom = challenger.messages.length;
  const contenderFrom = contender.messages.length;
  const takeoverRequest = craft("unique-takeover", UNIQUE_RARITY);
  // Observe this result before sending the next socket's request, fixing server arrival order.
  const takeover = await challenger.command(takeoverRequest);
  assertCraft(takeover, { targetRarity: UNIQUE_RARITY });
  assert.equal(takeover.profile.inventory[superKey], 5);
  assert.equal(takeover.profile.inventory[uniqueKey], 1);
  const later = await contender.command(craft("unique-too-late", UNIQUE_RARITY));
  assert.equal(later.ok, false);
  assert.equal(later.profile.inventory[superKey], 10);
  assert.equal(later.profile.inventory[uniqueKey] || 0, 0);

  const removed = await owner.next(message => message.type === "profile" &&
    !message.profile.inventory[uniqueKey], ownerFrom);
  assert.equal(removed.profile.inventory[superKey], 14);
  assert.equal(removed.profile.loadout[0], null);
  assert.equal(removed.profile.reserve.some(item => item?.type === "basic" && item.rarity === UNIQUE_RARITY), false);
  assert.equal(ownerPlayer.petals[0], null);
  assert.equal(app.world.ringSnapshot(ownerPlayer).some(item => item.rarity === UNIQUE_RARITY), false);

  for (const [client, from, owned] of [
    [owner, ownerFrom, false], [challenger, challengerFrom, true], [contender, contenderFrom, false],
  ]) {
    const broadcast = await client.next(message => message.type === "uniqueState" &&
      message.claims.basic.ownerName === "先到者", from);
    assertState(broadcast,
      { now: clock.now, ownerName: "先到者", owned, claimedAt: clock.now }, tokens);
  }

  const takeoverAt = clock.now;
  clock.now++;
  const duplicateTakeover = await challenger.command(takeoverRequest);
  assert.deepEqual(duplicateTakeover.result, takeover.result);
  assert.equal(duplicateTakeover.profile.inventory[superKey], 5);
  assert.equal(duplicateTakeover.profile.inventory[uniqueKey], 1);
  assertState(duplicateTakeover.uniqueState,
    { now: clock.now, ownerName: "先到者", owned: true, claimedAt: takeoverAt }, tokens);
  const replayOldOwner = await owner.command(original);
  assert.deepEqual(replayOldOwner.result, first.result);
  assert.equal(replayOldOwner.profile.inventory[superKey], 14, "replay must not refund the previous owner again");
  assert.equal(replayOldOwner.profile.inventory[uniqueKey] || 0, 0, "old success must not regrant Unique");
  assert.equal(replayOldOwner.profile.loadout[0], null);
  assertState(replayOldOwner.uniqueState,
    { now: clock.now, ownerName: "先到者", claimedAt: takeoverAt }, tokens);
  const synced = await challenger.command({ type: "syncProfile", requestId: "unique-sync" });
  assert.equal(synced.ok, true);
  assertState(synced.uniqueState,
    { now: clock.now, ownerName: "先到者", owned: true, claimedAt: takeoverAt }, tokens);
  assert.equal([ownerPlayer, challengerPlayer, contenderPlayer].reduce(
    (sum, player) => sum + (player.profile.inventory[uniqueKey] || 0), 0), 1);
});

test("Eternal uses the Ultra-to-Super 10% boundary, draws failure losses independently and batches actual leftovers", async t => {
  const { app, url, rng } = await fixture(t);
  const client = await connect(t, url, "永恒测试");
  const player = seed(app, client, 5);
  assert.deepEqual([SUPER_RARITY, UNIQUE_RARITY, ETERNAL_RARITY], [7, 8, 9]);
  assert.deepEqual(craftTargets(SUPER_RARITY).map(recipe => recipe.targetRarity), [8, 9]);
  assert.equal(getCraftRecipe(SUPER_RARITY, UNIQUE_RARITY).chance, 1);
  assert.equal(getCraftRecipe(SUPER_RARITY, ETERNAL_RARITY).chance, 0.1);
  assert.equal(getCraftRecipe(6, SUPER_RARITY).chance, 0.1);

  rng.rolls.push(0.1 - Number.EPSILON);
  let before = rng.calls;
  const successfulRequest = craft("eternal-success", ETERNAL_RARITY);
  const success = await client.command(successfulRequest);
  assertCraft(success, { targetRarity: ETERNAL_RARITY });
  assert.equal(rng.calls - before, 1);
  assert.equal(success.profile.inventory[superKey] || 0, 0);
  assert.equal(success.profile.inventory[eternalKey], 1);
  assert.equal(success.profile.inventory[uniqueKey] || 0, 0);
  const replay = await client.command(successfulRequest);
  assert.deepEqual(replay.result, success.result);
  assert.equal(replay.profile.inventory[eternalKey], 1);
  assert.equal(rng.calls - before, 1, "receipt replay cannot roll or consume again");

  seed(app, client, 5);
  rng.rolls.push(0.1, 0.25);
  before = rng.calls;
  const failure = await client.command(craft("eternal-failure", ETERNAL_RARITY));
  assertCraft(failure, { targetRarity: ETERNAL_RARITY, successes: 0, consumed: 2 });
  assert.equal(rng.calls - before, 2);
  assert.equal(rng.rolls.length, 0);
  assert.equal(failure.profile.inventory[superKey], 3, "failed five-card preview returns three materials");
  assert.equal(failure.profile.inventory[eternalKey], 1);
  assert.equal(failure.profile.inventory[uniqueKey] || 0, 0);

  // 14 -> success leaves 9 -> failure loses four, leaving 5 -> success leaves zero.
  seed(app, client, 14);
  rng.rolls.push(0, 0.9, 0.75, 0.05);
  before = rng.calls;
  const batchRequest = craft("eternal-all", ETERNAL_RARITY, true);
  const batch = await client.command(batchRequest);
  assertCraft(batch, { targetRarity: ETERNAL_RARITY, all: true, attempts: 3, successes: 2, consumed: 14 });
  assert.equal(rng.calls - before, 4);
  assert.equal(rng.rolls.length, 0);
  assert.equal(batch.profile.inventory[superKey] || 0, 0);
  assert.equal(batch.profile.inventory[eternalKey], 3);
  assert.equal(batch.profile.inventory[uniqueKey] || 0, 0);
  const batchReplay = await client.command(batchRequest);
  assert.deepEqual(batchReplay.profile, batch.profile);
  assert.equal(rng.calls - before, 4);

  // Eternal has five materials; Unique keeps its legal one-card ownership limit.
  // Recipe assertions establish that neither tier has an outgoing craft path.
  player.profile.inventory[uniqueKey] = 1;
  player.profile.inventory[eternalKey] = 5;
  app.store.mark();
  for (const rarity of [UNIQUE_RARITY, ETERNAL_RARITY]) {
    assert.equal(getCraftRecipe(rarity), null);
    assert.deepEqual(craftTargets(rarity), []);
    const snapshot = JSON.stringify(player.profile.inventory);
    before = rng.calls;
    const rejected = await client.command(craft(`terminal-${rarity}`, rarity + 1, true, rarity));
    assert.equal(rejected.ok, false);
    assert.equal(JSON.stringify(player.profile.inventory), snapshot);
    assert.equal(rng.calls, before);
  }
});
