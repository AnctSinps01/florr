import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { WebSocket } from "ws";
import { createGameServer } from "../server/index.js";
import { ProfileStore } from "../server/store.js";
import { ReliableDelivery, DELIVERY_LIMITS, CommandReceipts, commandFingerprint } from "../server/delivery.js";
import { isValidRequestId, commandResult, RESYNC_CLOSE_CODE } from "../shared/protocol.js";

function fakeSocket() {
  return {
    readyState: 1, bufferedAmount: 0, sent: [], callbacks: [], closes: [],
    send(text, callback) { this.sent.push(JSON.parse(text)); this.callbacks.push(callback); },
    close(code, reason) { this.closes.push({ code, reason }); this.readyState = 2; },
    terminate() { this.readyState = 3; },
    complete(error) { this.callbacks.shift()(error); },
  };
}

test("reliable frames survive backpressure in immutable FIFO order", () => {
  const ws = fakeSocket(), delivery = new ReliableDelivery(ws);
  ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
  const message = { type: "profile", profile: { xp: 3 } };
  assert.equal(delivery.send(message), true);
  message.profile.xp = 9;
  assert.equal(delivery.send({ type: "commandResult", requestId: "one" }), true);
  assert.equal(delivery.send({ type: "state" }, false), false);
  assert.equal(ws.sent.length, 0);
  ws.bufferedAmount = 0;
  delivery.drain();
  assert.equal(ws.sent[0].profile.xp, 3);
  assert.equal(delivery.queue.length, 2); // transport callback owns the head
  ws.complete();
  assert.equal(ws.sent[1].requestId, "one");
  ws.complete();
  assert.equal(delivery.queue.length, 0);
  assert.equal(delivery.bytes, 0);
});

test("visual frames can follow a reliable head while its transport callback is pending", () => {
  const ws = fakeSocket(), delivery = new ReliableDelivery(ws);
  assert.equal(delivery.send({ type: "profile", profile: { xp: 3 } }), true);
  const bytes = delivery.bytes;
  assert.equal(delivery.sending, true);
  assert.equal(delivery.queue.length, 1);
  assert.equal(delivery.send({ type: "events", events: [{ type: "hit", id: "mob" }] }, false), true);
  assert.deepEqual(ws.sent.map(message => message.type), ["profile", "events"]);
  assert.equal(delivery.queue.length, 1, "visual send cannot release the reliable head");
  assert.equal(delivery.bytes, bytes);
  ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
  assert.equal(delivery.send({ type: "state" }, false), false, "socket backpressure still drops visuals");
  ws.bufferedAmount = 0;
  ws.complete();
  assert.equal(delivery.queue.length, 0);
  assert.equal(delivery.bytes, 0);
  assert.equal(delivery.sending, false);
  ws.complete();
  assert.equal(delivery.failed, false);
});

test("unsent reliable backlog retains FIFO priority over expendable visuals", () => {
  const ws = fakeSocket(), delivery = new ReliableDelivery(ws);
  assert.equal(delivery.send({ type: "profile" }), true);
  assert.equal(delivery.send({ type: "commandResult", requestId: "next" }), true);
  assert.equal(delivery.queue.length, 2);
  assert.equal(delivery.send({ type: "state" }, false), false);
  assert.deepEqual(ws.sent.map(message => message.type), ["profile"]);
  ws.complete();
  assert.equal(delivery.queue.length, 1);
  assert.equal(ws.sent[1].requestId, "next");
  assert.equal(delivery.send({ type: "state" }, false), true);
  assert.deepEqual(ws.sent.map(message => message.type), ["profile", "commandResult", "state"]);
  ws.complete();
  ws.complete();
  assert.equal(delivery.queue.length, 0);
  assert.equal(delivery.bytes, 0);
});

test("queue count, byte and age limits explicitly disconnect for resync", () => {
  for (const limits of [
    { ...DELIVERY_LIMITS, queuedMessages: 1 },
    { ...DELIVERY_LIMITS, queuedBytes: 30 },
  ]) {
    const ws = fakeSocket(), delivery = new ReliableDelivery(ws, { limits });
    ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
    delivery.send({ type: "first" });
    assert.equal(delivery.send({ type: "second" }), false);
    assert.equal(ws.closes[0].code, RESYNC_CLOSE_CODE);
    assert.equal(delivery.failed, true);
    assert.equal(delivery.bytes, 0);
  }
  let now = 0;
  const ws = fakeSocket(), delivery = new ReliableDelivery(ws, { now: () => now });
  ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
  delivery.send({ type: "receipt" });
  now = DELIVERY_LIMITS.stalledMs;
  delivery.drain();
  assert.equal(ws.closes[0].code, RESYNC_CLOSE_CODE);
});

test("synchronous, callback and serialization failures close instead of losing receipts", () => {
  const ws = fakeSocket(), delivery = new ReliableDelivery(ws);
  ws.send = () => { throw new Error("socket write failed"); };
  assert.equal(delivery.send({ type: "receipt" }), false);
  assert.equal(ws.closes[0].code, RESYNC_CLOSE_CODE);
  const asyncWs = fakeSocket(), asyncDelivery = new ReliableDelivery(asyncWs);
  assert.equal(asyncDelivery.send({ type: "receipt" }), true);
  asyncWs.complete(new Error("async socket failure"));
  assert.equal(asyncDelivery.failed, true);
  assert.equal(asyncWs.closes[0].code, RESYNC_CLOSE_CODE);
  const circular = {}; circular.self = circular;
  const circularWs = fakeSocket(), circularDelivery = new ReliableDelivery(circularWs);
  assert.equal(circularDelivery.send(circular), false);
  assert.equal(circularWs.closes[0].code, RESYNC_CLOSE_CODE);
});

test("request identities, canonical fingerprints and bounded receipts have explicit contracts", () => {
  assert.equal(isValidRequestId(""), false);
  assert.equal(isValidRequestId(123), false);
  assert.equal(isValidRequestId("x".repeat(65)), false);
  assert.equal(isValidRequestId("x".repeat(64)), true);
  const a = { type: "craft", requestId: "one", petal: "basic", rarity: 0 },
    b = { rarity: 0, petal: "basic", requestId: "one", type: "craft" };
  assert.equal(commandFingerprint(a), commandFingerprint(b));
  const cache = new CommandReceipts({ limit: 2 }), fingerprint = commandFingerprint(a);
  const response = commandResult({ requestId: "one", command: "craft", ok: true,
    profile: { xp: 2 }, result: { type: "craft", successes: 1 } });
  cache.remember("one", fingerprint, response);
  response.profile.xp = 30;
  assert.equal(cache.lookup("one", fingerprint).response.profile.xp, 2);
  assert.equal(cache.lookup("one", "different").conflict, true);
  cache.remember("two", "2", { ok: true });
  cache.lookup("one", fingerprint); // one is now most recently used
  cache.remember("three", "3", { ok: true });
  assert.equal(cache.lookup("two", "2"), null);
  assert.equal(cache.entries.size, 2);
  const small = new CommandReceipts({ maxBytes: 500 });
  small.remember("one", fingerprint, { ...response, profile: { name: "x".repeat(2000) } });
  assert.equal(small.lookup("one", fingerprint).response.error.code, "RESULT_EXPIRED");
  assert.ok(small.bytes <= 500);
});

const testsDir = path.dirname(fileURLToPath(import.meta.url));
async function fixture(t) {
  const directory = fs.mkdtempSync(path.join(testsDir, ".tmp-reliable-"));
  const app = createGameServer({ dataDir: directory, port: 0, autoTick: false, random: () => 0 });
  let expectedCloseFailure = false;
  t.after(async () => {
    try {
      try { await app.close(); }
      catch (error) { if (!expectedCloseFailure) throw error; }
    } finally {
      const absolute = path.resolve(directory);
      assert.equal(path.dirname(absolute), testsDir);
      assert.ok(path.basename(absolute).startsWith(".tmp-reliable-"));
      fs.rmSync(absolute, { recursive: true, force: true });
    }
  });
  const address = await app.listen();
  return { app, directory, url: `ws://127.0.0.1:${address.port}/ws`,
    expectCloseFailure: () => { expectedCloseFailure = true; } };
}
async function client(t, url) {
  const ws = new WebSocket(url), messages = [], waiters = new Set();
  ws.on("message", raw => {
    messages.push(JSON.parse(raw.toString()));
    for (const check of [...waiters]) check();
  });
  const closed = new Promise(resolve => ws.once("close", code => resolve(code)));
  t.after(() => ws.terminate());
  await new Promise((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
  const next = (predicate, from = 0) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiters.delete(check); reject(new Error("Timed out waiting for protocol response")); }, 2500);
    function check() {
      const found = messages.slice(from).find(predicate);
      if (!found) return;
      clearTimeout(timer); waiters.delete(check); resolve(found);
    }
    waiters.add(check); check();
  });
  return { ws, messages, next, closed, send: value => ws.send(JSON.stringify(value)) };
}
async function join(c, token) {
  c.send({ type: "join", token });
  return c.next(message => message.type === "welcome");
}
function broadcast(app) { for (let i = 0; i < 3; i++) app.step(); }

test("modern craft settles once, deduplicates across takeover and never emits a legacy craft receipt", { timeout: 5000 }, async t => {
  const { app, url } = await fixture(t), a = await client(t, url), welcome = await join(a);
  let executions = 0;
  const original = app.world.craft.bind(app.world);
  app.world.craft = (...args) => { executions++; return original(...args); };
  const command = { type: "craft", requestId: "craft-one", petal: "basic", rarity: 0 };
  a.send(command);
  const result = await a.next(m => m.type === "commandResult" && m.requestId === "craft-one");
  assert.equal(result.ok, true);
  assert.equal(result.result.successes, 1);
  assert.equal(result.profile.inventory["basic:0"], 2);
  for (let i = 0; i < 250; i++) app.world.emit({ type: "hit", kind: "mob", id: `v${i}`, damage: 1 });
  broadcast(app);
  a.send({ type: "ping", at: "after-visual" });
  await a.next(m => m.type === "pong" && m.at === "after-visual");
  assert.equal(a.messages.some(m => m.type === "events" && m.events.some(e => e.type === "craft")), false);
  let from = a.messages.length;
  a.send({ rarity: 0, petal: "basic", requestId: "craft-one", type: "craft" });
  assert.equal((await a.next(m => m.type === "commandResult", from)).ok, true);
  assert.equal(executions, 1);
  from = a.messages.length;
  a.send({ ...command, petal: "rose" });
  assert.equal((await a.next(m => m.type === "commandResult", from)).error.code, "REQUEST_ID_CONFLICT");
  assert.equal(executions, 1);
  const b = await client(t, url);
  await join(b, welcome.token);
  assert.equal(await a.closed, 4001);
  b.send(command);
  assert.equal((await b.next(m => m.type === "commandResult")).result.successes, 1);
  assert.equal(executions, 1);
  b.send({ type: "syncProfile", requestId: "sync-one" });
  const sync = await b.next(m => m.type === "commandResult" && m.command === "syncProfile");
  assert.equal(sync.profile.inventory["basic:0"], 2);
});

test("equipment, talents, respawn and explicit resync share commandResult", { timeout: 5000 }, async t => {
  const { url } = await fixture(t), c = await client(t, url);
  await join(c);
  const commands = [
    { type: "equip", slot: 0, petal: null },
    { type: "movePetal", from: { bank: "main", slot: 1 }, to: { bank: "reserve", slot: 0 } },
    { type: "swap", slot: 0 },
    { type: "unlockTalent", node: "root" },
    { type: "refundTalent", node: "root" },
    { type: "respawn" },
    { type: "syncProfile" },
  ];
  for (const [index, command] of commands.entries()) {
    const requestId = `command-${index}`;
    c.send({ ...command, requestId });
    const response = await c.next(m => m.type === "commandResult" && m.requestId === requestId);
    assert.equal(response.command, command.type);
    assert.equal(response.ok, true);
    assert.ok(response.profile.inventory);
  }
  assert.equal(c.messages.some(m => m.type === "moveResult"), false);
});

test("legacy craft and profile remain queued through socket backpressure", { timeout: 5000 }, async t => {
  const { app, url } = await fixture(t), c = await client(t, url), welcome = await join(c);
  const session = app.sessions.get(welcome.id), original = app.world.craft.bind(app.world);
  let crafted;
  const executed = new Promise(resolve => { crafted = resolve; });
  app.world.craft = (...args) => { const result = original(...args); crafted(); return result; };
  Object.defineProperty(session.ws, "bufferedAmount", { configurable: true, writable: true, value: DELIVERY_LIMITS.bufferedBytes });
  c.send({ type: "craft", petal: "basic", rarity: 0 });
  await executed;
  assert.ok(session.delivery.queue.some(entry => JSON.parse(entry.text).events?.some(e => e.type === "craft")));
  assert.equal(session.profileDirty, true);
  broadcast(app);
  assert.equal(session.profileDirty, false); // the complete profile is owned by the reliable queue
  session.ws.bufferedAmount = 0;
  session.delivery.drain();
  const receipt = await c.next(m => m.type === "events" && m.events.some(e => e.type === "craft"));
  assert.equal(receipt.events.find(e => e.type === "craft").successes, 1);
  assert.equal((await c.next(m => m.type === "profile")).profile.inventory["basic:0"], 2);
  delete session.ws.bufferedAmount;
  const from = c.messages.length;
  c.send({ type: "craft", petal: "missing", rarity: 0, requestId: "" });
  const error = await c.next(m => m.type === "error", from);
  assert.equal(error.command, "craft");
  assert.equal(Object.hasOwn(error, "requestId"), false);
});

test("pickup and its inventory profile survive backpressure and visual batch trimming", { timeout: 5000 }, async t => {
  const { app, url } = await fixture(t), c = await client(t, url), welcome = await join(c);
  const session = app.sessions.get(welcome.id), player = session.player;
  app.world.mobs.clear();
  app.world.encounters = [];
  app.world.spawnTimer = Infinity;
  const drop = { id: "reliable-pickup", type: "basic", rarity: 0,
    x: player.x, y: player.y, born: app.world.time - 1,
    availableAt: app.world.time, expires: app.world.time + 60,
    owner: player.id, publicAt: app.world.time + 10 };
  const before = player.profile.inventory["basic:0"] || 0, from = c.messages.length;
  app.world.drops.set(drop.id, drop);
  Object.defineProperty(session.ws, "bufferedAmount", {
    configurable: true, writable: true, value: DELIVERY_LIMITS.bufferedBytes,
  });
  try {
    app.step(); // pickup marks profile dirty and precedes the following visual flood
    assert.equal(player.profile.inventory["basic:0"], before + 1);
    assert.equal(app.world.drops.has(drop.id), false);
    assert.equal(session.profileDirty, true);
    for (let index = 0; index < 250; index++)
      app.world.emit({ type: "hit", kind: "mob", id: `after-pickup-${index}`, damage: 1 });
    app.step();
    app.step();
    const queued = session.delivery.queue.map(entry => JSON.parse(entry.text));
    assert.ok(queued.some(message => message.type === "profile" &&
      message.profile.inventory["basic:0"] === before + 1));
    assert.ok(queued.some(message => message.type === "events" &&
      message.events.some(event => event.type === "pickup" && event.dropId === drop.id)),
    "pickup must bypass expendable visual trimming and remain in the reliable queue");
    assert.equal(session.profileDirty, false, "queued profile owns the inventory update");
    session.ws.bufferedAmount = 0;
    session.delivery.drain();
    const profile = await c.next(message => message.type === "profile" &&
      message.profile.inventory["basic:0"] === before + 1, from);
    const receipt = await c.next(message => message.type === "events" &&
      message.events.some(event => event.type === "pickup" && event.dropId === drop.id), from);
    assert.equal(profile.profile.inventory["basic:0"], before + 1);
    assert.deepEqual(receipt.events.find(event => event.type === "pickup"), {
      type: "pickup", dropId: drop.id, x: drop.x, y: drop.y, petal: drop.type, rarity: drop.rarity,
    });
    assert.equal(c.messages.slice(from).filter(message => message.type === "events")
      .flatMap(message => message.events).filter(event => event.type === "pickup").length, 1);
  } finally { delete session.ws.bufferedAmount; }
});

test("failed response enqueue leaves dirty and a cached craft outcome for reconnect", { timeout: 5000 }, async t => {
  const { app, url } = await fixture(t), a = await client(t, url), welcome = await join(a);
  const session = app.sessions.get(welcome.id);
  session.delivery.limits = { ...DELIVERY_LIMITS, queuedMessages: 0 };
  const command = { type: "craft", requestId: "queue-full", petal: "basic", rarity: 0 };
  a.send(command);
  assert.equal(await a.closed, RESYNC_CLOSE_CODE);
  assert.equal(session.profileDirty, true);
  assert.equal(session.player.profile.inventory["basic:0"], 2);
  const b = await client(t, url);
  await join(b, welcome.token);
  b.send(command);
  const replay = await b.next(m => m.type === "commandResult");
  assert.equal(replay.ok, true);
  assert.equal(replay.result.successes, 1);
  assert.equal(replay.profile.inventory["basic:0"], 2);
});

test("join save failure retains its token, reports pending persistence and can be retried", { timeout: 5000 }, async t => {
  const { app, url } = await fixture(t), original = app.store.flush.bind(app.store);
  app.store.flush = () => { app.store.dirty = true; throw new Error("injected disk failure"); };
  try {
    const c = await client(t, url), welcome = await join(c);
    assert.equal(welcome.savePending, true);
    assert.equal(app.store.records.has(welcome.token), true);
    assert.equal(app.store.dirty, true);
    const error = await c.next(m => m.type === "error" && m.code === "SAVE_FAILED");
    assert.equal(error.command, "join");
    assert.equal(Object.hasOwn(error, "requestId"), false);
    app.store.flush = original;
    app.store.flush();
    assert.equal(app.store.dirty, false);
  } finally { app.store.flush = original; }
});

test("atomic save replacement failure retains the original save and dirty retry", { timeout: 5000 }, async t => {
  const { directory } = await fixture(t), store = new ProfileStore(directory);
  const { token, profile } = store.acquire();
  store.flush();
  const saved = fs.readFileSync(store.file, "utf8"), target = store.file;
  profile.xp = 4; store.mark();
  const blockedTarget = path.join(directory, "occupied-directory");
  fs.mkdirSync(blockedTarget);
  store.file = blockedTarget;
  assert.throws(() => store.flush(), /存档未保存/);
  assert.equal(store.dirty, true);
  assert.equal(fs.readFileSync(target, "utf8"), saved);
  store.file = path.join(directory, "missing-parent", "players.json");
  assert.throws(() => store.flush(), /存档未保存/);
  assert.equal(store.dirty, true);
  assert.equal(fs.readFileSync(target, "utf8"), saved);
  store.file = target;
  store.flush();
  assert.equal(new ProfileStore(directory).acquire(token).profile.xp, 4);
});

test("shutdown still closes sockets and HTTP when persistence fails", { timeout: 5000 }, async t => {
  const { app, url, expectCloseFailure } = await fixture(t), c = await client(t, url);
  expectCloseFailure();
  await join(c);
  const original = app.store.flush.bind(app.store);
  app.store.mark();
  app.store.flush = () => { throw new Error("injected shutdown disk failure"); };
  try {
    await assert.rejects(app.close(), error => error instanceof AggregateError);
    await c.closed;
    assert.equal(app.server.listening, false);
    assert.equal(app.sessions.size, 0);
    assert.equal(app.store.dirty, true);
  } finally { app.store.flush = original; }
  app.store.flush();
  assert.equal(app.store.dirty, false);
});
