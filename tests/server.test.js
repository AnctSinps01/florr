import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { WebSocket } from "ws";
import { ProfileStore, validateProfile } from "../server/store.js";
import { createGameServer } from "../server/index.js";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const running = new Map();
function temporary(t) {
  const directory = fs.mkdtempSync(path.join(testsDir, ".tmp-test-"));
  t.after(async () => {
    for (const app of running.get(directory) || []) await app.close();
    running.delete(directory);
    const absolute = path.resolve(directory);
    assert.equal(
      path.dirname(absolute),
      testsDir,
      `Refusing cleanup outside tests: ${absolute}`,
    );
    assert.ok(path.basename(absolute).startsWith(".tmp-test-"));
    fs.rmSync(absolute, { recursive: true, force: true });
  });
  return directory;
}
async function start(t, directory = temporary(t)) {
  const app = createGameServer({
    dataDir: directory,
    port: 0,
    autoTick: false,
    random: () => 0.5,
  });
  if (!running.has(directory)) running.set(directory, new Set());
  running.get(directory).add(app);
  t.after(() => app.close());
  const address = await app.listen();
  return {
    app,
    base: `http://127.0.0.1:${address.port}`,
    socketUrl: `ws://127.0.0.1:${address.port}/ws`,
  };
}
async function connect(t, url) {
  const socket = new WebSocket(url),
    messages = [],
    waiters = new Set();
  socket.on("message", (raw) => {
    const message = JSON.parse(raw.toString());
    messages.push(message);
    for (const waiter of waiters) waiter();
  });
  // Attach immediately so the takeover close event cannot race the test.
  const closed = new Promise((resolve) =>
    socket.once("close", (code, reason) =>
      resolve({ code, reason: reason.toString() }),
    ),
  );
  t.after(() => socket.terminate());
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  function next(predicate, from = 0) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(check);
        reject(
          new Error(
            `Timed out waiting for message; received ${JSON.stringify(messages)}`,
          ),
        );
      }, 2500);
      function check() {
        const found = messages.slice(from).find(predicate);
        if (found) {
          clearTimeout(timer);
          waiters.delete(check);
          resolve(found);
        }
      }
      waiters.add(check);
      check();
    });
  }
  return {
    socket,
    messages,
    next,
    closed,
    send: (message) => socket.send(JSON.stringify(message)),
  };
}
async function join(client, name, token) {
  client.send({ type: "join", name, token });
  return client.next((m) => m.type === "welcome");
}
async function barrier(client, at) {
  client.send({ type: "ping", at });
  await client.next((m) => m.type === "pong" && m.at === at);
}
function broadcast(app) {
  for (let i = 0; i < 3; i++) app.step();
}

test("profile survives flush and a new store; tokens recover the same progress", (t) => {
  const directory = temporary(t),
    store = new ProfileStore(directory);
  const { token, profile } = store.acquire("", "<花>\u0000");
  assert.match(token, /^[a-f0-9]{48}$/);
  assert.equal(profile.name, "花");
  profile.level = 6;
  profile.xp = 17;
  profile.kills = 42;
  profile.inventory["iris:2"] = 3;
  profile.loadout.push(null);
  profile.reserve.push(null);
  profile.quest = { kills: 7, target: 8, reward: 4, completed: 1 };
  store.mark();
  store.flush();
  assert.equal(fs.existsSync(path.join(directory, "players.json.tmp")), false);
  const loaded = new ProfileStore(directory).acquire(token);
  assert.equal(loaded.token, token);
  assert.deepEqual(loaded.profile, profile);
});

test("profile validation limits equipment to owned amounts and strips invalid numeric inventory", () => {
  const profile = validateProfile({
    level: 1,
    xp: -20,
    kills: -1,
    inventory: { "rock:0": 1, "rose:0": -1, "basic:0": "9", "missing:0": 50 },
    loadout: Array(8).fill({ type: "rock", rarity: 0 }),
  });
  assert.equal(profile.loadout.length, 5);
  assert.equal(profile.loadout.filter(Boolean).length, 1);
  assert.deepEqual(profile.inventory, { "rock:0": 1 });
  assert.equal(profile.xp, 0);
  assert.equal(profile.kills, 0);
});

test("corrupt saved JSON is preserved and startup reports failure", (t) => {
  const directory = temporary(t),
    filename = path.join(directory, "players.json");
  fs.writeFileSync(filename, "{broken");
  assert.throws(() => new ProfileStore(directory), /存档文件无法读取/);
  assert.equal(fs.readFileSync(filename, "utf8"), "{broken");
});

test("two websocket clients see authoritative movement, private profile changes and same-token takeover", async (t) => {
  const { app, socketUrl } = await start(t);
  const a = await connect(t, socketUrl),
    b = await connect(t, socketUrl);
  const wa = await join(a, "一号"),
    wb = await join(b, "二号");
  assert.notEqual(wa.token, wb.token);
  let fromA = a.messages.length,
    fromB = b.messages.length;
  a.send({
    type: "input",
    x: 999,
    y: 999,
    position: { x: 0, y: 0 },
    speed: 1e9,
    stance: "attack",
  });
  await barrier(a, "move");
  broadcast(app);
  const sa = await a.next((m) => m.type === "state" && m.online === 2, fromA);
  const sb = await b.next((m) => m.type === "state" && m.online === 2, fromB);
  assert.equal(sa.players.length, 2);
  assert.deepEqual(sa.players, sb.players);
  const moved = sa.players.find((p) => p.id === wa.id);
  assert.ok(Math.abs(Math.hypot(moved.x - 620, moved.y - 2100) - 19.8) < 0.15);
  assert.equal(moved.stance, "attack");
  assert.ok(sa.players.every((p) => !("inventory" in p) && !("token" in p)));
  fromA = a.messages.length;
  fromB = b.messages.length;
  a.send({ type: "craft", petal: "basic", rarity: 0 });
  await barrier(a, "craft");
  broadcast(app);
  const changed = await a.next((m) => m.type === "profile", fromA);
  await b.next((m) => m.type === "state", fromB);
  assert.equal(changed.profile.inventory["basic:0"], 2);
  assert.equal(changed.profile.inventory["basic:1"], 1);
  assert.ok(!b.messages.slice(fromB).some((m) => m.type === "profile"));
  const c = await connect(t, socketUrl),
    wc = await join(c, "一号重连", wa.token);
  assert.equal((await a.closed).code, 4001);
  assert.equal(wc.token, wa.token);
  assert.notEqual(wc.id, wa.id);
  assert.equal(wc.profile.inventory["basic:1"], 1);
  fromB = b.messages.length;
  broadcast(app);
  const finalState = await b.next((m) => m.type === "state", fromB);
  assert.equal(finalState.online, 2);
  assert.ok(!finalState.players.some((p) => p.id === wa.id));
  assert.ok(finalState.players.some((p) => p.id === wc.id));
});

test("disconnect and server restart recover the same token and saved inventory", async (t) => {
  const directory = temporary(t);
  const first = await start(t, directory),
    a = await connect(t, first.socketUrl);
  const welcome = await join(a, "持久花");
  a.send({ type: "craft", petal: "basic", rarity: 0 });
  await barrier(a, "saved");
  a.socket.close();
  await a.closed;
  await first.app.close();
  const second = await start(t, directory),
    b = await connect(t, second.socketUrl);
  const resumed = await join(b, "持久花", welcome.token);
  assert.equal(resumed.token, welcome.token);
  assert.equal(resumed.profile.inventory["basic:0"], 2);
  assert.equal(resumed.profile.inventory["basic:1"], 1);
  assert.equal(second.app.world.players.size, 1);
});

test("token reconnect without a rename preserves the saved display name", async (t) => {
  const { socketUrl } = await start(t);
  const a = await connect(t, socketUrl),
    welcome = await join(a, "原来的名字");
  a.socket.close();
  await a.closed;
  const b = await connect(t, socketUrl);
  const resumed = await join(b, undefined, welcome.token);
  assert.equal(resumed.profile.name, "原来的名字");
});

test("malformed JSON and invalid message shapes leave service responsive to valid clients", async (t) => {
  const { app, socketUrl, base } = await start(t);
  const a = await connect(t, socketUrl);
  a.socket.send("{not-json");
  assert.match((await a.next((m) => m.type === "error")).message, /JSON/);
  for (const raw of ["null", "[]", "5", '"text"']) a.socket.send(raw);
  const welcome = await join(a, "仍然在线");
  for (const x of ["999", null, {}, []]) a.send({ type: "input", x, y: 0 });
  await barrier(a, "invalid");
  const from = a.messages.length;
  broadcast(app);
  const state = await a.next((m) => m.type === "state", from);
  const player = state.players.find((p) => p.id === welcome.id);
  assert.equal(player.x, 620);
  assert.equal(player.y, 2100);
  const b = await connect(t, socketUrl);
  await join(b, "第二位");
  assert.equal((await (await fetch(`${base}/health`)).json()).players, 2);
});

test("HTTP public allowlist does not disclose isolated saves, server sources or encoded traversal", async (t) => {
  const directory = temporary(t),
    { app, base } = await start(t, directory);
  const { token } = app.store.acquire("", "HTTP secret");
  app.store.flush();
  const relativeSave = path
    .relative(path.dirname(testsDir), directory)
    .split(path.sep)
    .join("/");
  const urls = [
    "/data/players.json",
    `/${relativeSave}/players.json`,
    "/server/store.js",
    "/package.json",
    "/shared/../data/players.json",
    "/shared/%2e%2e%5cdata%5cplayers.json",
    "/%2e%2e%5cdata%5cplayers.json",
    "/.git/config",
  ];
  for (const url of urls) {
    const response = await fetch(`${base}${url}`),
      body = await response.text();
    assert.ok(
      [403, 404].includes(response.status),
      `${url} returned ${response.status}`,
    );
    assert.ok(!body.includes(token));
    assert.ok(!body.includes("HTTP secret"));
    assert.ok(!body.includes("export class ProfileStore"));
  }
  const root = await fetch(base);
  assert.equal(root.status, 200);
  assert.match(root.headers.get("content-type"), /text\/html/);
  const catalog = await fetch(`${base}/shared/catalog.js`);
  assert.equal(catalog.status, 200);
  assert.match(await catalog.text(), /export const PETALS/);
  const head = await fetch(base, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await fetch(base, { method: "POST" })).status, 405);
  assert.equal((await fetch(`${base}/%ZZ`)).status, 400);
});
