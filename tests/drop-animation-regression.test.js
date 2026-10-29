import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GameEffects, DROP_DURATION, dropPose } from "../public/game-effects.js";
import { ReliableDelivery, DELIVERY_LIMITS } from "../server/delivery.js";
import { createGameServer } from "../server/index.js";

// Regression source only; this change does not authorize executing these tests.
const state = (time, drops = []) => ({ time, drops, players: [], mobs: [] });
const launch = (born = 10.04) => ({ id: "fresh-drop", type: "rose", rarity: 3,
  fromX: 100, fromY: 100, x: 140, y: 120, born, availableAt: born + DROP_DURATION });
const spawn = drop => ({ ...drop, type: "dropSpawn", petal: drop.type });
const pose = (effects, drop, local) => effects.dropPose(drop, effects.worldNow(local));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8,
  `${actual} should equal ${expected}`);

function stalledEffects() {
  const effects = new GameEffects();
  effects.syncSnapshot(state(10), 1000);
  assert.equal(effects.worldNow(11000), 20, "the global flash clock advanced during a pause");
  return effects;
}

test("pickup flights preserve the actual multi-body card count", () => {
  const effects = stalledEffects(), drop = { ...launch(), type: "antEgg", bodyCount: 6 };
  effects.syncSnapshot(state(drop.born, [drop]), 11000);
  assert.equal(effects.pickupDrop({ dropId: drop.id, petal: drop.type, rarity: drop.rarity,
    x: drop.x, y: drop.y }, {}, 11500), true);
  const flight = effects.getPickupFlights({ x: 200, y: 100 }, 11500)[0];
  assert.equal(flight.type, "antEgg");
  assert.equal(flight.bodyCount, 6);
  near(flight.x, drop.x);
  near(flight.y, drop.y);
});

test("a fresh snapshot drop still launches when the global effects clock is far ahead", () => {
  const effects = stalledEffects(), drop = launch();
  effects.syncSnapshot(state(drop.born, [drop]), 11000);
  assert.ok(effects.worldNow(11000) - drop.born > DROP_DURATION);
  const first = effects.getDrops(11000)[0];
  assert.equal(pose(effects, first, 11000).active, true);
  assert.equal(pose(effects, first, 11000).progress, 0);
  for (const elapsed of [0, 80, 180, 320, 500]) {
    const actual = pose(effects, first, 11000 + elapsed);
    const expected = dropPose(drop, drop.born + elapsed / 1000);
    for (const field of ["x", "y", "angle", "scale", "alpha", "age", "progress", "duration"])
      near(actual[field], expected[field]);
    assert.equal(actual.active, expected.active, "the original curve is unchanged");
  }
});

test("snapshot-first spawn events and subsequent states do not restart or rewind a card", () => {
  const effects = stalledEffects(), drop = launch();
  effects.syncSnapshot(state(drop.born + 0.08, [drop]), 11000);
  const before = pose(effects, effects.getDrops(11000)[0], 11000);
  near(before.age, 0.08);
  assert.equal(effects.dropSpawn(spawn(drop), 11000), false);
  near(pose(effects, effects.getDrops(11000)[0], 11000).age, before.age);
  effects.syncSnapshot(state(drop.born + 0.12, [drop]), 11080);
  const after = pose(effects, effects.getDrops(11080)[0], 11080);
  near(after.age, 0.16);
  assert.ok(after.progress > before.progress);
  assert.equal(effects.getDrops(11080).length, 1);
});

test("a spawn arriving before fresh state after a long pause starts from its birth", () => {
  const effects = stalledEffects(), drop = launch();
  assert.equal(effects.dropSpawn(spawn(drop), 11000), true);
  const first = effects.getDrops(11000)[0];
  assert.equal(pose(effects, first, 11000).progress, 0);
  effects.syncSnapshot(state(drop.born + 0.04, [drop]), 11040);
  near(pose(effects, effects.getDrops(11040)[0], 11040).age, 0.04);
  assert.equal(effects.dropSpawn(spawn(drop), 11080), false);
  near(pose(effects, effects.getDrops(11080)[0], 11080).age, 0.08);
});

test("only explicit event server time may advance a new spawn past its birth", () => {
  const effects = stalledEffects(), drop = launch();
  effects.dropSpawn({ ...spawn(drop), time: drop.born + 0.2 }, 11000);
  near(pose(effects, effects.getDrops(11000)[0], 11000).age, 0.2);
  for (const pause of [130, 490]) {
    effects.reset();
    effects.syncSnapshot(state(10), 1000);
    // The server advances only one 40ms tick during the local pause. Its new
    // event is newer authoritative evidence than the previous state; local
    // elapsed time is not evidence that this card has already flown.
    assert.equal(effects.dropSpawn(spawn(drop), 1000 + pause), true);
    const first = pose(effects, effects.getDrops(1000 + pause)[0], 1000 + pause);
    near(first.age, 0);
    near(first.x, drop.fromX);
    near(first.y, drop.fromY);
    effects.syncSnapshot(state(drop.born + 0.04, [drop]), 1040 + pause);
    near(pose(effects, effects.getDrops(1040 + pause)[0], 1040 + pause).age, 0.04);
  }
});

test("late joins and newly public private drops stay landed instead of replaying", () => {
  for (const time of [15, 28.04]) {
    const effects = stalledEffects(), drop = launch();
    effects.syncSnapshot(state(time, [drop]), 11000);
    const first = pose(effects, effects.getDrops(11000)[0], 11000);
    assert.equal(first.active, false);
    assert.deepEqual([first.x, first.y, first.angle, first.scale], [drop.x, drop.y, 0, 1]);
    assert.equal(effects.dropSpawn(spawn(drop), 11010), false);
    assert.equal(pose(effects, effects.getDrops(11010)[0], 11010).active, false);
  }
});

test("split snapshot metadata retains the existing flight without replay and omission removes it", () => {
  const effects = stalledEffects(), drop = launch();
  effects.dropSpawn(spawn(drop), 11000);
  const partial = { id: drop.id, type: drop.type, rarity: drop.rarity, x: drop.x, y: drop.y };
  effects.syncSnapshot(state(drop.born + 0.08, [partial]), 11080);
  effects.syncSnapshot(state(drop.born + 0.12, [partial]), 11120);
  const merged = effects.getDrops(11120)[0];
  assert.equal(merged.fromX, drop.fromX);
  assert.equal(merged.fromY, drop.fromY);
  near(pose(effects, merged, 11120).age, 0.12);
  effects.syncSnapshot(state(drop.born + 0.16), 11160);
  assert.equal(effects.getDrops(11160).length, 0);
  assert.equal(effects.dropClocks.size, 0);
  assert.equal(effects.dropSpawn(spawn(drop), 11180), false);
});

test("pickup continues from the corrected launch position and keeps the original fade", () => {
  const effects = stalledEffects(), drop = launch();
  effects.syncSnapshot(state(drop.born, [drop]), 11000);
  const source = pose(effects, effects.getDrops(11080)[0], 11080);
  assert.equal(effects.pickupDrop({ dropId: drop.id, x: drop.x, y: drop.y,
    petal: drop.type, rarity: drop.rarity }, {}, 11080), true);
  assert.equal(effects.getDrops(11080).length, 0);
  assert.equal(effects.dropClocks.size, 0);
  const target = { x: 70, y: 80 };
  const first = effects.getPickupFlights(target, 11080)[0];
  near(first.x, source.x); near(first.y, source.y);
  const middle = effects.getPickupFlights(target, 11080 + DROP_DURATION * 500)[0];
  near(middle.alpha, 0.5);
  assert.equal(effects.getPickupFlights(target, 11080 + DROP_DURATION * 1000).length, 0);
  assert.equal(effects.dropSpawn(spawn(drop), 11600), false);
});

function fakeSocket() {
  return { readyState: 1, bufferedAmount: 0, sent: [], callbacks: [],
    send(text, callback) { this.sent.push(JSON.parse(text)); this.callbacks.push(callback); },
    close() { this.readyState = 3; }, terminate() { this.readyState = 3; },
    complete() { this.callbacks.shift()?.(); } };
}

test("real beetle spawn events survive profile backpressure and the visual flood limit", async t => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const dataDir = fs.mkdtempSync(path.join(root, ".drop-animation-"));
  const app = createGameServer({ dataDir, port: 0, autoTick: false, random: () => 0.5 });
  t.after(async () => {
    try { await app.close(); }
    finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
  });
  await app.listen();
  app.world.mobs.clear();
  app.world.encounters = [];
  app.world.spawnTimer = -Infinity;
  const player = app.world.addPlayer("drop-owner", { name: "drop tester", level: 50,
    xp: 0, kills: 0, inventory: {}, loadout: [], reserve: [], talents: [] });
  player.x = player.y = 1000;
  const ws = fakeSocket(), delivery = new ReliableDelivery(ws);
  app.sessions.set(player.id, { id: player.id, ws, delivery, player, profileDirty: true });
  ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
  assert.equal(delivery.send({ type: "profile", profile: player.profile }), true);
  const mob = app.world.spawnMob("beetle", 0, { x: player.x, y: player.y });
  app.world.killMob(mob, player);
  const drop = [...app.world.drops.values()][0];
  assert.ok(drop);
  for (let index = 0; index < 250; index++)
    app.world.emit({ type: "hit", kind: "mob", id: `visual-${index}`, damage: 1 });
  app.step(); app.step(); app.step();
  const queued = delivery.queue.map(entry => JSON.parse(entry.text));
  assert.ok(queued.some(message => message.events?.some(event => event.type === "dropSpawn" && event.id === drop.id)),
    "dropSpawn must enter the reliable queue rather than the expendable/last-200 visual batch");
  assert.equal(ws.sent.length, 0);
  ws.bufferedAmount = 0;
  delivery.drain();
  while (ws.callbacks.length) ws.complete();
  const event = ws.sent.flatMap(message => message.events ?? []).find(event => event.type === "dropSpawn");
  assert.equal(event.id, drop.id);
  assert.equal(event.petal, drop.type);
  assert.equal(event.fromX, mob.x);
  assert.equal(event.fromY, mob.y);
  const effects = new GameEffects();
  assert.equal(effects.dropSpawn(event, 1000), true);
  assert.equal(pose(effects, effects.getDrops(1000)[0], 1000).active, true);
});
