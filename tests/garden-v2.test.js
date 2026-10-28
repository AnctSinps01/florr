import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { WebSocket } from "ws";
import { createGameServer } from "../server/index.js";
import { DROP_FLIGHT_SECONDS } from "../shared/simulation.js";
import { GameWorld } from "../server/world.js";
import {
  freshProfile,
  ProfileStore,
  validateProfile,
} from "../server/store.js";
import { MOBS, keyOf, petalStats, slotsForLevel } from "../shared/catalog.js";
import {
  PETAL_ATTRACTION,
  PETAL_MOTION,
  advancePetal,
  petalAttraction,
} from "../shared/petal-physics.js";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const near = (actual, expected, message, epsilon = 1e-8) =>
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    message ?? `${actual} != ${expected}`,
  );
const item = (type, rarity = 0) => ({ type, rarity });
const clone = (value) => structuredClone(value);

function fixture(t) {
  const directory = path.resolve(testsDir, `.v2-${randomUUID()}`);
  const apps = new Set();
  assert.equal(path.dirname(directory), testsDir);
  fs.mkdirSync(directory);
  t.after(async () => {
    try {
      for (const app of apps) await app.close();
    } finally {
      const absolute = path.resolve(directory);
      assert.equal(
        path.dirname(absolute),
        testsDir,
        `Refuse cleanup outside tests: ${absolute}`,
      );
      assert.match(path.basename(absolute), /^\.v2-[0-9a-f-]{36}$/);
      fs.rmSync(absolute, { recursive: true, force: true });
    }
  });
  return {
    directory,
    async start() {
      const app = createGameServer({
        dataDir: directory,
        port: 0,
        autoTick: false,
        random: () => 0.5,
      });
      apps.add(app);
      app.world.mobs.clear();
      const address = await app.listen();
      return { app, url: `ws://127.0.0.1:${address.port}/ws` };
    },
  };
}

async function connect(t, url) {
  const socket = new WebSocket(url),
    messages = [],
    waiters = new Set();
  const closed = new Promise((resolve) => socket.once("close", resolve));
  socket.on("message", (raw) => {
    messages.push(JSON.parse(raw.toString()));
    for (const waiter of waiters) waiter();
  });
  t.after(() => socket.terminate());
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  return {
    socket,
    messages,
    closed,
    send: (message) => socket.send(JSON.stringify(message)),
    next(predicate, from = 0) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters.delete(check);
          reject(
            new Error(
              `Timed out waiting for WebSocket message; types=${messages.map((m) => m.type)}`,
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
    },
  };
}
async function barrier(client) {
  const at = randomUUID();
  client.send({ type: "ping", at });
  await client.next((m) => m.type === "pong" && m.at === at);
}
async function join(client, token) {
  client.send({
    type: "join",
    name: "规则测试花",
    ...(token ? { token } : {}),
  });
  const welcome = await client.next((m) => m.type === "welcome");
  await client.next((m) => m.type === "state");
  return welcome;
}
function controlledWorld({
  inventory = { "basic:0": 10 },
  main = [item("basic")],
  reserve = [],
} = {}) {
  const events = [],
    changes = [];
  const world = new GameWorld({
    random: () => 0.5,
    onEvent: (event, target) => events.push({ event, target }),
    onProfile: (p) => changes.push(p.id),
  });
  world.mobs.clear();
  const profile = freshProfile("规则花");
  profile.inventory = clone(inventory);
  profile.loadout = Array.from({ length: 5 }, (_, i) => main[i] ?? null);
  profile.reserve = Array.from({ length: 5 }, (_, i) => reserve[i] ?? null);
  const p = world.addPlayer("owner-a", profile);
  p.x = 2000;
  p.y = 1000;
  return { world, p, events, changes };
}
function equipmentState(p) {
  return clone({
    inventory: p.profile.inventory,
    main: p.profile.loadout,
    reserve: p.profile.reserve,
    petals: p.petals.map(
      (petal) =>
        petal && {
          type: petal.type,
          rarity: petal.rarity,
          ready: petal.ready,
          hp: petal.hp,
          cooldown: petal.cooldown,
        },
    ),
  });
}
function assertConserved(world, p, inventory) {
  assert.deepEqual(
    p.profile.inventory,
    inventory,
    "equipment operations must not mint or consume inventory",
  );
  for (const [key, count] of Object.entries(inventory)) {
    const [type, rarity] = key.split(":");
    const equipped = [...p.profile.loadout, ...p.profile.reserve].filter(
      (card) => card?.type === type && card.rarity === Number(rarity),
    ).length;
    assert.ok(equipped <= count, `${key} equipped more than owned`);
    assert.equal(world.available(p, type, Number(rarity)), count - equipped);
  }
  assert.equal(p.petals.length, p.profile.loadout.length);
  p.profile.loadout.forEach((card, slot) => {
    if (card)
      assert.deepEqual(
        { type: p.petals[slot]?.type, rarity: p.petals[slot]?.rarity },
        card,
      );
    else assert.equal(p.petals[slot], null);
  });
}

test("default steps are 25 Hz and each 25-step second emits exactly ten WebSocket states", async (t) => {
  const { app, url } = await fixture(t).start();
  const client = await connect(t, url),
    welcome = await join(client);
  assert.equal(welcome.tickRate, 25);
  assert.equal(welcome.snapshotRate, 10);
  const from = client.messages.length;
  app.step();
  near(app.world.time, 0.04);
  assert.equal(app.world.tick, 1);
  for (let i = 1; i < 25; i++) app.step();
  await barrier(client);
  near(app.world.time, 1);
  const firstSecond = client.messages
    .slice(from)
    .filter((m) => m.type === "state");
  assert.equal(
    firstSecond.length,
    10,
    `unexpected snapshot ticks: ${firstSecond.map((m) => m.tick)}`,
  );
  assert.equal(firstSecond.at(-1).tick, 25);
  for (let i = 1; i < firstSecond.length; i++)
    assert.ok([2, 3].includes(firstSecond[i].tick - firstSecond[i - 1].tick));
  const next = client.messages.length;
  for (let i = 0; i < 25; i++) app.step();
  await barrier(client);
  near(app.world.time, 2);
  assert.equal(
    client.messages.slice(next).filter((m) => m.type === "state").length,
    10,
  );
});

test("petal contact deals one full hit per mob per tick, including repeated simulatePetals calls", () => {
  const { world, p, events } = controlledWorld();
  const mob = world.spawnMob("ladybug", 0, { x: 2100, y: 1000 });
  mob.hp = mob.maxHp = 1000;
  const petal = p.petals[0],
    stats = petalStats(petal.type, petal.rarity);
  Object.assign(petal, {
    x: 2070,
    y: 1000,
    targetX: mob.x,
    targetY: mob.y,
    hp: 1000,
    vx: 0,
    vy: 0,
  });
  world.tick = 1;
  world.time = 0.04;
  world.simulatePetals([p], 0.04);
  near(mob.hp, 1000 - stats.damage);
  const hpAfterFirst = petal.hp;
  world.simulatePetals([p], 0.04);
  near(mob.hp, 1000 - stats.damage);
  near(petal.hp, hpAfterFirst);
  assert.equal(
    events.filter(({ event: e }) => e.type === "hit" && e.kind === "mob")
      .length,
    1,
  );
  world.tick++;
  world.time += 0.04;
  world.simulatePetals([p], 0.04);
  near(mob.hp, 1000 - stats.damage * 2);
  near(petal.hp, 1000 - MOBS.ladybug.damage * 0.65 * 2);
  const hits = events
    .filter(({ event: e }) => e.type === "hit")
    .map(({ event }) => event);
  assert.equal(hits.length, 4);
  for (const event of hits.filter((e) => e.kind === "mob"))
    assert.equal(event.id, mob.id);
  for (const event of hits.filter((e) => e.kind === "petal")) {
    assert.equal(event.id, p.id);
    assert.equal(event.owner, p.id);
    assert.equal(event.slot, 0);
    assert.ok(
      Number.isFinite(event.x) && Number.isFinite(event.y) && event.damage > 0,
    );
  }
  near(mob.hurtAt, world.time);
  near(petal.hurtAt, world.time);
  const state = world.snapshot(p);
  near(state.mobs.find((m) => m.id === mob.id).hurtAt, world.time);
  near(state.players[0].ring.find((item) => item.key === "0").hurtAt, world.time);
  assert.equal(state.players[0].ring.find((item) => item.key === "0").slot, 0);
});

test("different owners and different slots each retain their own once-per-tick contact", () => {
  const { world, p, events } = controlledWorld({
    main: [item("basic"), item("basic")],
  });
  const otherProfile = freshProfile("另一朵花");
  otherProfile.loadout = [item("basic"), null, null, null, null];
  const other = world.addPlayer("owner-b", otherProfile);
  const mob = world.spawnMob("ladybug", 0, { x: 2100, y: 1000 });
  mob.hp = mob.maxHp = 1000;
  for (const owner of [p, other])
    for (const petal of owner.petals.filter(Boolean))
      Object.assign(petal, {
        x: 2070,
        y: 1000,
        targetX: mob.x,
        targetY: mob.y,
        hp: 1000,
        vx: 0,
        vy: 0,
      });
  world.tick = 9;
  world.time = 0.36;
  world.simulatePetals([p, other], 0.04);
  world.simulatePetals([p, other], 0.04);
  near(mob.hp, 1000 - petalStats("basic", 0).damage * 3);
  const identities = events
    .filter(({ event: e }) => e.kind === "petal")
    .map(({ event: e }) => `${e.owner}:${e.slot}`);
  assert.deepEqual(identities.sort(), ["owner-a:0", "owner-a:1", "owner-b:0"]);
});

test("body contact is once per mob/player/tick and resumes on the next tick", () => {
  const { world, p, events } = controlledWorld({ main: [] });
  const mob = world.spawnMob("ladybug", 0, { x: 2100, y: 1000 });
  p.invulnerableUntil = 0;
  p.hp = p.maxHp = 1000;
  world.tick = 4;
  world.time = 0.16;
  const overlap = () => {
    p.x = mob.x + 10;
    p.y = mob.y;
  };
  overlap();
  world.resolveBodyContacts([p]);
  near(p.hp, 1000 - MOBS.ladybug.damage);
  overlap();
  world.resolveBodyContacts([p]);
  near(p.hp, 1000 - MOBS.ladybug.damage);
  world.tick++;
  world.time += 0.04;
  p.stance = "defend";
  overlap();
  world.resolveBodyContacts([p]);
  near(p.hp, 1000 - MOBS.ladybug.damage * 1.6);
  const hits = events.filter(
    ({ event: e }) => e.type === "hit" && e.kind === "player",
  );
  assert.equal(hits.length, 2);
  assert.ok(hits.every(({ event: e }) => e.id === p.id));
  world.tick++;
  p.invulnerableUntil = world.time + 1;
  overlap();
  world.resolveBodyContacts([p]);
  assert.equal(events.filter(({ event: e }) => e.kind === "player").length, 2);
});

test("reserve cards occupy inventory and crafting cannot consume either equipment bank", () => {
  const { world, p, events } = controlledWorld({
    inventory: { "basic:0": 6 },
    main: [item("basic")],
    reserve: [item("basic")],
  });
  assert.equal(world.available(p, "basic", 0), 4);
  const before = equipmentState(p);
  assert.equal(typeof world.craft(p, { petal: "basic", rarity: 0 }), "string");
  assert.deepEqual(equipmentState(p), before);
  assert.equal(events.length, 0);
  p.profile.inventory["basic:0"] = 7;
  const main = clone(p.profile.loadout),
    reserve = clone(p.profile.reserve);
  assert.equal(world.craft(p, { petal: "basic", rarity: 0 }), undefined);
  assert.equal(p.profile.inventory["basic:0"], 2);
  assert.equal(p.profile.inventory["basic:1"], 1);
  assert.deepEqual(p.profile.loadout, main);
  assert.deepEqual(p.profile.reserve, reserve);
  assert.equal(world.available(p, "basic", 0), 0);
  assert.equal(events.at(-1).event.success, true);
});

test("slot swaps remain reversible after moving a main card into an empty reserve", () => {
  const { world, p } = controlledWorld({
    inventory: { "basic:0": 1, "rock:0": 1 },
    main: [item("basic")], reserve: [],
  });
  const owned = clone(p.profile.inventory);
  for (let cycle = 0; cycle < 3; cycle++) {
    assert.equal(world.swap(p, { slot: 0 }), undefined);
    assert.equal(p.profile.loadout[0], null);
    assert.deepEqual(p.profile.reserve[0], item("basic"));
    assert.equal(world.swap(p, { slot: 0 }), undefined);
    assert.deepEqual(p.profile.loadout[0], item("basic"));
    assert.equal(p.profile.reserve[0], null);
    assertConserved(world, p, owned);
  }
  assert.equal(world.movePetal(p, {
    from: { bank: "inventory", petal: "rock", rarity: 0 },
    to: { bank: "reserve", slot: 1 },
  }), undefined);
  assert.equal(world.swap(p, { slot: 1 }), undefined);
  assert.deepEqual(p.profile.loadout[1], item("rock"));
  assert.equal(p.profile.reserve[1], null);
  assertConserved(world, p, owned);
});

test("swap, slot drags and inventory/slot drags are atomic and conserve owned counts", () => {
  const { world, p } = controlledWorld({
    inventory: { "basic:0": 3, "rose:0": 2, "rock:0": 1 },
    main: [item("basic"), item("rose")],
    reserve: [item("rock")],
  });
  const owned = clone(p.profile.inventory);
  world.swap(p, { slot: 0 });
  assert.deepEqual(p.profile.loadout[0], item("rock"));
  assert.deepEqual(p.profile.reserve[0], item("basic"));
  assertConserved(world, p, owned);
  world.movePetal(p, {
    from: { bank: "main", slot: 1 },
    to: { bank: "reserve", slot: 0 },
  });
  assert.deepEqual(p.profile.loadout[1], item("basic"));
  assert.deepEqual(p.profile.reserve[0], item("rose"));
  assertConserved(world, p, owned);
  world.movePetal(p, {
    from: { bank: "reserve", slot: 0 },
    to: { bank: "reserve", slot: 3 },
  });
  assert.equal(p.profile.reserve[0], null);
  assert.deepEqual(p.profile.reserve[3], item("rose"));
  assertConserved(world, p, owned);
  world.movePetal(p, {
    from: { bank: "inventory", petal: "rose", rarity: 0 },
    to: { bank: "main", slot: 0 },
  });
  assert.deepEqual(p.profile.loadout[0], item("rose"));
  assert.equal(
    world.available(p, "rock", 0),
    1,
    "replaced card returns to free inventory",
  );
  assertConserved(world, p, owned);
  world.movePetal(p, {
    from: { bank: "reserve", slot: 3 },
    to: { bank: "inventory" },
  });
  assert.equal(p.profile.reserve[3], null);
  assertConserved(world, p, owned);
  world.movePetal(p, {
    from: { bank: "inventory", petal: "rock", rarity: 0 },
    to: { bank: "reserve", slot: 4 },
  });
  assert.deepEqual(p.profile.reserve[4], item("rock"));
  assertConserved(world, p, owned);
});

test("invalid banks, slots, types, unavailable counts and empty sources leave state untouched", async (t) => {
  const cases = [
    [
      "unknown equip bank",
      "equip",
      { bank: "extra", slot: 0, petal: "basic", rarity: 0 },
    ],
    [
      "negative slot",
      "equip",
      { bank: "main", slot: -1, petal: "basic", rarity: 0 },
    ],
    [
      "locked slot",
      "equip",
      { bank: "reserve", slot: 5, petal: "basic", rarity: 0 },
    ],
    [
      "string slot",
      "equip",
      { bank: "main", slot: "0", petal: "basic", rarity: 0 },
    ],
    ["fractional slot", "swap", { slot: 0.5 }],
    ["invalid swap slot", "swap", { slot: Infinity }],
    [
      "prototype type",
      "equip",
      { bank: "main", slot: 0, petal: "__proto__", rarity: 0 },
    ],
    [
      "unknown type",
      "equip",
      { bank: "reserve", slot: 0, petal: "missing", rarity: 0 },
    ],
    [
      "invalid rarity",
      "equip",
      { bank: "main", slot: 0, petal: "basic", rarity: -1 },
    ],
    [
      "exhausted inventory",
      "equip",
      { bank: "reserve", slot: 0, petal: "rock", rarity: 0 },
    ],
    [
      "invalid drag origin",
      "movePetal",
      { from: { bank: "extra", slot: 0 }, to: { bank: "main", slot: 0 } },
    ],
    [
      "invalid drag target",
      "movePetal",
      { from: { bank: "main", slot: 0 }, to: { bank: "extra", slot: 0 } },
    ],
    [
      "locked drag target",
      "movePetal",
      { from: { bank: "main", slot: 0 }, to: { bank: "reserve", slot: 5 } },
    ],
    [
      "empty reserve source",
      "movePetal",
      { from: { bank: "reserve", slot: 4 }, to: { bank: "main", slot: 0 } },
    ],
    [
      "null inventory source",
      "movePetal",
      {
        from: { bank: "inventory", petal: null },
        to: { bank: "main", slot: 0 },
      },
    ],
    [
      "missing inventory type",
      "movePetal",
      { from: { bank: "inventory", rarity: 0 }, to: { bank: "main", slot: 0 } },
    ],
    [
      "unowned inventory source",
      "movePetal",
      {
        from: { bank: "inventory", petal: "rock", rarity: 0 },
        to: { bank: "main", slot: 0 },
      },
    ],
  ];
  for (const [label, method, message] of cases)
    await t.test(label, () => {
      const { world, p, events, changes } = controlledWorld();
      const before = equipmentState(p);
      assert.equal(typeof world[method](p, message), "string");
      assert.deepEqual(equipmentState(p), before);
      assert.equal(events.length, 0);
      assert.equal(changes.length, 0);
    });
});

test("dead players cannot equip, move or swap either bank", () => {
  const { world, p, changes } = controlledWorld({ reserve: [item("basic")] });
  p.alive = false;
  const before = equipmentState(p);
  for (const [method, message] of [
    ["equip", { bank: "main", slot: 0, petal: null }],
    ["equip", { bank: "reserve", slot: 0, petal: null }],
    [
      "movePetal",
      { from: { bank: "main", slot: 0 }, to: { bank: "inventory" } },
    ],
    [
      "movePetal",
      {
        from: { bank: "inventory", petal: "basic", rarity: 0 },
        to: { bank: "reserve", slot: 1 },
      },
    ],
    ["swap", { slot: 0 }],
  ]) {
    assert.equal(typeof world[method](p, message), "string");
    assert.deepEqual(equipmentState(p), before);
  }
  assert.equal(changes.length, 0);
});

test("old saves migrate an empty reserve and validation never allocates a card twice across banks", (t) => {
  const { directory } = fixture(t),
    token = "a".repeat(48);
  const legacy = freshProfile("旧存档");
  delete legacy.reserve;
  fs.writeFileSync(
    path.join(directory, "players.json"),
    JSON.stringify({ [token]: legacy }),
  );
  const loaded = new ProfileStore(directory).acquire(token).profile;
  assert.deepEqual(loaded.loadout, legacy.loadout);
  assert.deepEqual(loaded.inventory, legacy.inventory);
  assert.deepEqual(
    loaded.reserve,
    Array(slotsForLevel(loaded.level)).fill(null),
  );
  const limited = validateProfile({
    level: 1,
    inventory: { "rock:0": 1 },
    loadout: [item("rock")],
    reserve: [item("rock")],
  });
  assert.deepEqual(limited.loadout[0], item("rock"));
  assert.ok(limited.reserve.every((card) => card === null));
  assert.deepEqual(limited.inventory, { "rock:0": 1 });
});

test("WebSocket commands persist both banks through restart and an intentionally empty main grants no cards", async (t) => {
  const setup = fixture(t);
  const first = await setup.start(),
    a = await connect(t, first.url),
    welcome = await join(a);
  a.send({ type: "equip", bank: "reserve", slot: 0, petal: "leaf", rarity: 0 });
  a.send({
    type: "movePetal",
    from: { bank: "main", slot: 1 },
    to: { bank: "reserve", slot: 1 },
  });
  a.send({ type: "swap", slot: 0 });
  await barrier(a);
  assert.equal(a.messages.filter((m) => m.type === "error").length, 0);
  const expected = clone(first.app.world.players.get(welcome.id).profile);
  assert.deepEqual(expected.reserve[0], item("basic"));
  assert.deepEqual(expected.reserve[1], item("basic"));
  assert.deepEqual(expected.loadout[0], item("leaf"));
  a.socket.close();
  await a.closed;
  await first.app.close();
  const second = await setup.start(),
    b = await connect(t, second.url),
    resumed = await join(b, welcome.token);
  assert.equal(resumed.token, welcome.token);
  assert.deepEqual(resumed.profile.loadout, expected.loadout);
  assert.deepEqual(resumed.profile.reserve, expected.reserve);
  assert.deepEqual(resumed.profile.inventory, expected.inventory);
  for (let slot = 0; slot < resumed.profile.loadout.length; slot++)
    b.send({ type: "equip", bank: "main", slot, petal: null });
  await barrier(b);
  assert.ok(
    second.app.world.players
      .get(resumed.id)
      .profile.loadout.every((card) => card === null),
  );
  b.socket.close();
  await b.closed;
  await second.app.close();
  const third = await setup.start(),
    c = await connect(t, third.url),
    empty = await join(c, welcome.token);
  assert.ok(empty.profile.loadout.every((card) => card === null));
  assert.deepEqual(empty.profile.reserve, expected.reserve);
  assert.deepEqual(empty.profile.inventory, expected.inventory);
  assert.ok(
    third.app.world.players
      .get(empty.id)
      .petals.every((petal) => petal === null),
  );
});

test("attraction uses configured sensing range and one-sided adjustable pull", () => {
  assert.ok(PETAL_ATTRACTION.radiusMultiplier > 1);
  assert.ok(PETAL_ATTRACTION.weight > 0);
  const body = { x: 0, y: 0, vx: 0, vy: 0 },
    radius = 4;
  const defaultMob = { id: "default-near", x: 16, y: 0, radius: 12 };
  const mob = { id: "near", x: 26, y: 0, radius: 12 };
  const pull = petalAttraction(body, [defaultMob], radius);
  assert.equal(pull.id, defaultMob.id);
  assert.ok(pull.x > 0, "pull points from the petal toward the monster");
  near(pull.y, 0);
  near(
    pull.x / PETAL_MOTION.stiffness,
    radius * (PETAL_ATTRACTION.radiusMultiplier - 1) * PETAL_ATTRACTION.weight,
    "max target shift",
  );
  const outside = { ...defaultMob, x: 12 + radius * PETAL_ATTRACTION.radiusMultiplier };
  assert.deepEqual(petalAttraction(body, [outside], radius), {
    x: 0,
    y: 0,
    id: null,
  });
  const mobBefore = structuredClone(defaultMob);
  petalAttraction(body, [defaultMob], radius);
  assert.deepEqual(
    defaultMob,
    mobBefore,
    "attraction does not mutate monster state",
  );
  for (const r of [2, 4, 8, 13]) {
    const threshold = 12 + r * PETAL_ATTRACTION.radiusMultiplier;
    assert.equal(
      petalAttraction(
        body,
        [{ id: `inside-${r}`, x: threshold - 1e-4, y: 0, radius: 12 }],
        r,
      ).id,
      `inside-${r}`,
    );
    assert.equal(
      petalAttraction(
        body,
        [{ id: `outside-${r}`, x: threshold, y: 0, radius: 12 }],
        r,
      ).id,
      null,
      "sensor edge is outside",
    );
  }
  const weak = petalAttraction(body, [mob], radius, { range: 16, weight: 0.1 });
  const strong = petalAttraction(body, [mob], radius, {
    range: 16,
    weight: 0.3,
  });
  assert.equal(weak.id, mob.id);
  near(weak.y, 0);
  near(strong.x, weak.x * 3);
  assert.equal(
    petalAttraction(body, [mob], radius, { range: 8, weight: 0.3 }).id,
    null,
  );
  assert.ok(
    petalAttraction(body, [mob], radius, { range: 24, weight: 0.1 }).x > weak.x,
  );
  for (const settings of [
    { range: 0, weight: 0.3 },
    { range: 16, weight: 0 },
    { range: 0, weight: 0 },
  ])
    assert.deepEqual(petalAttraction(body, [mob], radius, settings), {
      x: 0,
      y: 0,
      id: null,
    });
  assert.equal(
    petalAttraction(body, [{ ...mob, x: mob.radius + radius + 16 }], radius, {
      range: 16,
      weight: 0.3,
    }).id,
    null,
  );
  const advance = (attraction) => {
    const next = { ...body };
    advancePetal(next, { x: 0, y: 0 }, [mob], radius, 0.04, {
      ...PETAL_MOTION,
      attraction,
    });
    return next;
  };
  const off = advance({ range: 16, weight: 0 });
  near(off.x, 0);
  near(off.y, 0);
  assert.ok(
    advance({ range: 16, weight: 0.3 }).x >
      advance({ range: 16, weight: 0.1 }).x,
  );
});

test("attraction chooses one nearest surface and crowd size cannot accumulate unbounded force", () => {
  const body = { x: 0, y: 0 },
    radius = 4;
  const close = { id: "closest", x: 20, y: 0, radius: 12 };
  const far = { id: "farther", x: 0, y: -28, radius: 12 };
  const settings = { range: 16, weight: 0.12 };
  const one = petalAttraction(body, [close], radius, settings);
  const crowd = Array.from({ length: 1000 }, (_, i) => ({
    ...far,
    id: `crowd-${i}`,
  }));
  assert.deepEqual(
    petalAttraction(body, [...crowd, close], radius, settings),
    one,
  );
  assert.deepEqual(
    petalAttraction(body, [close, ...crowd], radius, settings),
    one,
  );
  const big = { id: "larger-nearest-surface", x: 30, y: 0, radius: 24 };
  assert.equal(
    petalAttraction(body, [close, big], radius, settings).id,
    big.id,
    "nearest means surface gap, not center distance",
  );
  assert.ok(
    Math.hypot(one.x, one.y) <=
      PETAL_MOTION.stiffness * settings.range * settings.weight,
  );
});

test("attracted petals remain outside solids through sustained pull and high-speed crossings", () => {
  const radius = 4,
    obstacle = { id: "solid", x: 0, y: 0, radius: 20 };
  const options = { ...PETAL_MOTION, attraction: { range: 24, weight: 0.6 } };
  const body = { x: -30, y: 0, vx: 0, vy: 0 };
  let contacts = 0;
  for (let tick = 0; tick < 100; tick++) {
    const hit = advancePetal(
      body,
      { x: 20, y: 0 },
      [obstacle],
      radius,
      0.04,
      options,
    );
    contacts += hit.has(obstacle.id) ? 1 : 0;
    assert.ok(Math.hypot(body.x, body.y) >= obstacle.radius + radius - 1e-7);
    assert.ok(
      body.x <= -(obstacle.radius + radius) + 1e-7,
      "must not tunnel through the centerline",
    );
    assert.ok([body.x, body.y, body.vx, body.vy].every(Number.isFinite));
  }
  assert.ok(contacts > 0);
  const fast = { x: -60, y: 0, vx: 10000, vy: 0 };
  const hit = advancePetal(
    fast,
    { x: 100, y: 0 },
    [obstacle],
    radius,
    0.1,
    options,
  );
  assert.ok(hit.has(obstacle.id));
  assert.ok(fast.x <= -(obstacle.radius + radius) + 1e-7);
});

test("death drops retain origin, born and availability, stay protected and cannot be picked up during configured flight", () => {
  const { world, p, events } = controlledWorld({ main: [] });
  world.time = 5;
  world.tick = 125;
  const mob = world.spawnMob("ladybug", 0, { x: 2100, y: 1000 });
  p.x = mob.x;
  p.y = mob.y;
  const inventory = clone(p.profile.inventory);
  world.killMob(mob, p);
  assert.equal(world.drops.size, 1);
  const drop = [...world.drops.values()][0];
  near(drop.born, 5);
  near(drop.availableAt - drop.born, DROP_FLIGHT_SECONDS);
  assert.equal(drop.fromX, mob.x);
  assert.equal(drop.fromY, mob.y);
  const distance = Math.hypot(drop.x - mob.x, drop.y - mob.y);
  assert.ok(distance >= 18 && distance <= 44);
  const spawn = events.find(({ event: e }) => e.type === "dropSpawn");
  assert.equal(spawn.target, p.id);
  assert.equal(spawn.event.id, drop.id);
  assert.equal(spawn.event.petal, drop.type);
  near(spawn.event.duration, DROP_FLIGHT_SECONDS);
  near(spawn.event.born, drop.born);
  assert.deepEqual([spawn.event.fromX, spawn.event.fromY], [mob.x, mob.y]);
  const visible = world.snapshot(p).drops[0];
  assert.equal(visible.id, drop.id);
  near(visible.born, drop.born);
  near(visible.availableAt, drop.availableAt);
  assert.deepEqual([visible.fromX, visible.fromY], [mob.x, mob.y]);
  const other = world.addPlayer("other-viewer", freshProfile("旁观者"));
  other.x = p.x;
  other.y = p.y;
  assert.equal(world.snapshot(other).drops.length, 0);
  world.removePlayer(other.id);
  world.update(DROP_FLIGHT_SECONDS - 0.001);
  near(world.time, drop.availableAt - 0.001);
  assert.equal(world.drops.has(drop.id), true);
  assert.deepEqual(p.profile.inventory, inventory);
  assert.equal(
    events.some(({ event: e }) => e.type === "pickup"),
    false,
  );
  assert.equal(
    world.drops.has(drop.id),
    true,
    "cannot collect one millisecond before flight ends",
  );
  assert.deepEqual(p.profile.inventory, inventory);
  world.update(0.002);
  near(world.time, drop.availableAt + 0.001);
  assert.equal(world.drops.has(drop.id), false);
  assert.equal(
    p.profile.inventory[keyOf(drop.type, drop.rarity)],
    (inventory[keyOf(drop.type, drop.rarity)] || 0) + 1,
  );
  const pickup = events.find(({ event: e }) => e.type === "pickup");
  assert.equal(pickup.event.dropId, drop.id);
  assert.equal(pickup.target, p.id);
  assert.equal(world.snapshot(p).drops.length, 0);
});
