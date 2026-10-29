import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createGameServer } from "../server/index.js";
import { ReliableDelivery, DELIVERY_LIMITS } from "../server/delivery.js";
import { MOBS } from "../shared/catalog.js";
import { MOB_BASE_RADIUS } from "../shared/balance.js";
import { MOB_ART, MOB_DEATH } from "../public/ui-config.js";
import { effectIdentity } from "../public/game-effects.js";

// Regression source only. No execution or service operation is authorized here.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8,
  `${actual} should equal ${expected}`);
function fakeSocket() {
  return { readyState: 1, bufferedAmount: 0, sent: [], callbacks: [],
    send(text, callback) { this.sent.push(JSON.parse(text)); this.callbacks.push(callback); },
    close() { this.readyState = 3; }, terminate() { this.readyState = 3; },
    complete() { this.callbacks.shift()?.(); } };
}
async function fixture(t) {
  const dataDir = fs.mkdtempSync(path.join(root, ".mob-death-animation-"));
  const app = createGameServer({ dataDir, port: 0, autoTick: false, random: () => 0.5 });
  t.after(async () => {
    try { await app.close(); }
    finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
  });
  await app.listen();
  app.world.mobs.clear();
  app.world.encounters = [];
  app.world.spawnTimer = -Infinity;
  const add = (id, x, y) => {
    const player = app.world.addPlayer(id, { name: id, level: 50, xp: 0, kills: 0,
      inventory: {}, loadout: [], reserve: [], talents: [] });
    player.x = x; player.y = y;
    const ws = fakeSocket(), delivery = new ReliableDelivery(ws);
    const session = { id, player, ws, delivery, profileDirty: false };
    app.sessions.set(id, session);
    return session;
  };
  return { app, owner: add("killer", 1000, 1000),
    watcher: add("watcher", 1080, 1000), distant: add("distant", 6000, 6000) };
}
const broadcast = app => { app.step(); app.step(); app.step(); };
const queuedEvents = session => session.delivery.queue.flatMap(entry => JSON.parse(entry.text).events ?? []);
const sentEvents = session => session.ws.sent.flatMap(message => message.events ?? []);
function drain(session) {
  session.ws.bufferedAmount = 0;
  session.delivery.drain();
  while (session.ws.callbacks.length) session.ws.complete();
}

// Execute the unchanged browser death entry points in a small DOM-free scope.
// This exercises the real model reconstruction/draw/lifetime code without
// extracting a replacement animation or starting the application in the tests.
function clientDeaths() {
  const source = fs.readFileSync(path.join(root, "public/client.js"), "utf8");
  const between = (start, end) => {
    const from = source.indexOf(start), to = source.indexOf(end, from);
    assert.ok(from >= 0 && to > from, `missing browser death entry: ${start}`);
    return source.slice(from, to);
  };
  let local = 1000;
  const painted = [], scope = vm.createContext({
    performance: { now: () => local }, prefs: { motion: false }, sceneTime: 1.25,
    snapshot: { mobs: [] }, visibleMobs: new Map(), deadMobIds: new Map(), mobDeaths: new Map(),
    MOBS, MOB_BASE_RADIUS, MOB_ART, MOB_DEATH, effectIdentity,
    effects: { flashStrength: () => 0.4, drawFlashed: (ctx, key, draw) => draw(ctx) },
    drawMobModel: (ctx, model, time) => painted.push({ id: model.id, type: model.type,
      partIndex: model.partIndex, partCount: model.partCount, alpha: ctx.globalAlpha, time }),
    clamp: (value, low, high) => Math.max(low, Math.min(high, value)),
  });
  vm.runInContext(between("function queueMobDeath(e)", "function updatePetalDeaths") + "\n" +
    between("function mob(c, m, t, death = null)", "const rand ="), scope);
  const lifetime = between("for (const [id, death] of mobDeaths)", "mobs = scene.mobs.filter");
  return { scope, painted,
    receive(event) { scope.queueMobDeath(event); },
    advance(now) { local = now; scope.now = now; vm.runInContext(lifetime, scope); },
    draw(death) {
      const stack = [], scales = [], ctx = { globalAlpha: 1,
        save() { stack.push(this.globalAlpha); }, restore() { this.globalAlpha = stack.pop(); },
        translate() {}, rotate() {}, scale(x, y) { scales.push([x, y]); } };
      scope.mob(ctx, death.model, death.poseTime, death);
      assert.equal(ctx.globalAlpha, 1, "death drawing restores caller alpha");
      assert.equal(stack.length, 0, "death drawing balances canvas state");
      return scales;
    },
  };
}

test("kill shares the reliable profile/drop batch for the killer and nearby watcher", async t => {
  const { app, owner, watcher, distant } = await fixture(t);
  const mob = app.world.spawnMob("beetle", 0, { x: 1000, y: 1000 });
  watcher.profileDirty = true;
  app.world.killMob(mob, owner.player);
  for (let index = 0; index < 250; index++)
    app.world.emit({ type: "hit", kind: "mob", id: `visual-${index}`, damage: 1 });
  broadcast(app);
  assert.equal(owner.delivery.sending, true, "profile is in flight without its callback");
  assert.ok(owner.delivery.queue.length >= 2, "drop/kill batch follows that reliable profile");
  const ownerBatch = owner.delivery.queue.map(entry => JSON.parse(entry.text))
    .find(message => message.events?.some(event => event.type === "dropSpawn"));
  assert.ok(ownerBatch?.events.some(event => event.type === "kill" && event.id === mob.id),
    "the kill cannot fall into expendable visuals after an unsent business batch");
  assert.ok(queuedEvents(watcher).some(event => event.type === "kill" && event.id === mob.id));
  assert.equal(queuedEvents(watcher).some(event => event.type === "dropSpawn"), false,
    "private drops stay owned even though death is broadcast");
  assert.equal([...queuedEvents(distant), ...sentEvents(distant)].some(event => event.type === "kill"), false,
    "reliable classification does not bypass existing visibility filtering");
  assert.equal(sentEvents(owner).some(event => event.type === "hit"), false,
    "genuine reliable backlog still rejects expendable visuals");
  for (const session of [owner, watcher]) {
    drain(session);
    const deaths = sentEvents(session).filter(event => event.type === "kill");
    assert.equal(deaths.length, 1);
    assert.equal(deaths[0].id, mob.id);
    assert.equal(deaths[0].radius, mob.radius);
    assert.equal(deaths[0].mob, "beetle");
    const client = clientDeaths();
    client.receive(deaths[0]); // The post-kill snapshot may no longer contain this mob.
    assert.equal(client.scope.mobDeaths.get(mob.id)?.model.type, "beetle");
    assert.equal(client.scope.mobDeaths.get(mob.id)?.progress, 0);
  }
});

test("socket backpressure and visual trimming retain each independent centipede corpse", async t => {
  const { app, owner, watcher } = await fixture(t);
  const head = app.world.spawnMob("centipede", 0, { x: 1000, y: 1000 });
  const chain = [...app.world.mobs.values()].filter(mob => mob.chainId === head.chainId)
    .sort((a, b) => a.partIndex - b.partIndex);
  assert.ok(chain.length > 2);
  const killed = [chain[0], chain[2]], originalParts = killed.map(mob => mob.partIndex);
  owner.player.y = watcher.player.y = 1300;
  for (const session of [owner, watcher]) session.ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
  for (const mob of killed) app.world.killMob(mob, owner.player);
  for (let index = 0; index < 250; index++)
    app.world.emit({ type: "hit", kind: "mob", id: `after-chain-${index}`, damage: 1 });
  broadcast(app);
  for (const session of [owner, watcher]) {
    const queued = queuedEvents(session).filter(event => event.type === "kill");
    assert.deepEqual(queued.map(event => event.id), killed.map(mob => mob.id));
    assert.deepEqual(queued.map(event => event.partIndex), originalParts);
    assert.ok(queued.every(event => event.partCount === chain.length && event.radius > 0));
    drain(session);
    const deaths = sentEvents(session).filter(event => event.type === "kill");
    const client = clientDeaths();
    for (const event of deaths) { client.receive(event); client.receive(event); }
    assert.equal(client.scope.mobDeaths.size, killed.length, "duplicates never restart the same corpse");
    for (const event of deaths) {
      const death = client.scope.mobDeaths.get(event.id);
      assert.equal(death.model.partIndex, event.partIndex);
      assert.equal(death.model.partCount, event.partCount);
      assert.equal(death.model.radius, event.radius);
    }
  }
});

test("the existing corpse model keeps current duration, fade, expansion and reduced motion", () => {
  const client = clientDeaths();
  client.receive({ type: "kill", id: "plain", mob: "beetle", rarity: 2,
    x: 400, y: 500, radius: 30, angle: 0.7 });
  const corpse = client.scope.mobDeaths.get("plain");
  const initialScales = client.draw(corpse);
  near(initialScales[0][0], 1);
  near(client.painted.at(-1).alpha, 1);
  client.advance(1000 + MOB_DEATH.duration / 2);
  near(corpse.progress, 0.5);
  const middleScales = client.draw(corpse);
  assert.ok(middleScales[0][0] > 1 && middleScales[0][0] < MOB_DEATH.scale);
  near(client.painted.at(-1).alpha, 0.5);
  client.scope.prefs.motion = true;
  const reducedScales = client.draw(corpse);
  assert.equal(reducedScales.length, 1, "reduced motion suppresses expansion but keeps the model");
  near(reducedScales[0][0], corpse.model.radius / 24);
  near(client.painted.at(-1).alpha, 0.5);
  client.advance(1000 + MOB_DEATH.duration);
  assert.equal(client.scope.mobDeaths.has("plain"), false);
});

test("legacy multi-circle death payload and ally appearance survive reliable delivery intact", async t => {
  const { app, owner, watcher } = await fixture(t);
  const segments = [{ x: 1000, y: 1000, radius: 20, angle: 0.3 },
    { x: 1040, y: 1000, radius: 20, angle: 0.2 }];
  const event = { type: "kill", id: "legacy-chain", mob: "centipede", rarity: 1,
    x: 1000, y: 1000, radius: 20, angle: 0.3, segments, egg: true, ally: true };
  app.world.emit(event);
  owner.ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
  watcher.ws.bufferedAmount = DELIVERY_LIMITS.bufferedBytes;
  broadcast(app);
  for (const session of [owner, watcher]) {
    const deathEvent = queuedEvents(session).find(value => value.type === "kill");
    assert.deepEqual(deathEvent.segments, segments);
    assert.equal(deathEvent.ally, true);
    const client = clientDeaths();
    client.receive(deathEvent);
    client.draw(client.scope.mobDeaths.get(event.id));
    assert.deepEqual(client.painted.map(part => part.partIndex), [1, 0]);
    assert.ok(client.painted.every(part => part.partCount === segments.length));
    assert.equal(client.scope.mobDeaths.get(event.id).model.ally, true);
  }
});
