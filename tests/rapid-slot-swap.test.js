import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { WebSocket } from "ws";
import { createGameServer } from "../server/index.js";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const card = { type: "basic", rarity: 0 };

function temporary(t) {
  const directory = path.join(testsDir, `.rapid-slot-swap-${randomUUID()}`);
  fs.mkdirSync(directory);
  const apps = new Set();
  t.after(async () => {
    for (const app of apps) await app.close();
    const absolute = path.resolve(directory);
    assert.equal(path.dirname(absolute), testsDir);
    assert.match(path.basename(absolute), /^\.rapid-slot-swap-[0-9a-f-]{36}$/);
    fs.rmSync(absolute, { recursive: true, force: true });
  });
  return {
    async start() {
      const app = createGameServer({
        dataDir: directory,
        port: 0,
        autoTick: false,
        random: () => 0.5,
      });
      apps.add(app);
      const address = await app.listen();
      return { app, url: `ws://127.0.0.1:${address.port}/ws` };
    },
  };
}

async function connect(t, url) {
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
  return {
    messages,
    send(message) {
      socket.send(JSON.stringify(message));
    },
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
  };
}

async function join(client) {
  client.send({ type: "join", name: "连续切卡测试" });
  return client.next(message => message.type === "welcome");
}

async function results(client, requests) {
  const replies = [];
  let from = 0;
  for (const request of requests) {
    const reply = await client.next(
      message =>
        message.type === "commandResult" && message.requestId === request.requestId,
      from,
    );
    replies.push(reply);
    from = client.messages.indexOf(reply) + 1;
  }
  return replies;
}

test("a swap burst over ten messages is applied in arrival order with one successful result per request", async t => {
  const setup = temporary(t);
  const { app, url } = await setup.start();
  const client = await connect(t, url);
  const welcome = await join(client);
  const requests = Array.from({ length: 11 }, (_, index) => ({
    type: "swap",
    slot: 0,
    requestId: `rapid-swap-${index}`,
  }));

  for (const request of requests) client.send(request);
  const replies = await results(client, requests);

  assert.equal(replies.length, requests.length);
  replies.forEach((reply, index) => {
    assert.equal(reply.command, "swap");
    assert.equal(reply.ok, true);
    assert.equal(reply.requestId, requests[index].requestId);
    const expectedMain = index % 2 === 0 ? null : card;
    const expectedReserve = index % 2 === 0 ? card : null;
    assert.deepEqual(reply.profile.loadout[0], expectedMain);
    assert.deepEqual(reply.profile.reserve[0], expectedReserve);
  });
  const profile = app.world.players.get(welcome.id).profile;
  assert.equal(profile.loadout[0], null);
  assert.deepEqual(profile.reserve[0], card);
});

test("two distinct swaps in one column return to the original state and a repeated requestId applies once", async t => {
  const setup = temporary(t);
  const { app, url } = await setup.start();
  const client = await connect(t, url);
  const welcome = await join(client);
  const pair = [
    { type: "swap", slot: 0, requestId: "pair-first" },
    { type: "swap", slot: 0, requestId: "pair-second" },
  ];
  for (const request of pair) client.send(request);
  const pairReplies = await results(client, pair);
  assert.ok(pairReplies.every(reply => reply.ok && reply.command === "swap"));
  assert.equal(pairReplies[1].profile.loadout[0].type, card.type);
  assert.equal(pairReplies[1].profile.reserve[0], null);

  const duplicate = { type: "swap", slot: 0, requestId: "swap-once" };
  client.send(duplicate);
  client.send(duplicate);
  const duplicateReplies = await results(client, [duplicate, duplicate]);
  assert.ok(duplicateReplies.every(reply => reply.ok && reply.command === "swap"));
  assert.deepEqual(duplicateReplies[0].profile.loadout[0], null);
  assert.deepEqual(duplicateReplies[0].profile.reserve[0], card);
  assert.deepEqual(duplicateReplies[1].profile.loadout[0], null);
  assert.deepEqual(duplicateReplies[1].profile.reserve[0], card);

  const profile = app.world.players.get(welcome.id).profile;
  assert.equal(profile.loadout[0], null);
  assert.deepEqual(profile.reserve[0], card);
});

test("swaps do not consume the ten-action mutation quota while equip and movePetal still do", async t => {
  const setup = temporary(t);
  const { url } = await setup.start();
  const client = await connect(t, url);
  await join(client);
  const swaps = Array.from({ length: 12 }, (_, index) => ({
    type: "swap",
    slot: 0,
    requestId: `quota-swap-${index}`,
  }));
  const mutations = [];
  for (let index = 0; index < 2; index++) {
    mutations.push(
      { type: "equip", bank: "main", slot: 1, petal: null, requestId: `quota-equip-remove-${index}` },
      { type: "equip", bank: "main", slot: 1, petal: "basic", rarity: 0, requestId: `quota-equip-add-${index}` },
    );
  }
  for (let index = 0; index < 6; index++) {
    mutations.push({
      type: "movePetal",
      from: { bank: "main", slot: 1 },
      to: { bank: "main", slot: 1 },
      requestId: `quota-move-${index}`,
    });
  }
  const extra = {
    type: "movePetal",
    from: { bank: "main", slot: 1 },
    to: { bank: "main", slot: 1 },
    requestId: "quota-eleventh",
  };

  const afterLimit = { type: "swap", slot: 0, requestId: "swap-after-quota" };
  for (const request of [...swaps, ...mutations, extra, afterLimit]) client.send(request);
  const swapReplies = await results(client, swaps);
  const mutationReplies = await results(client, mutations);
  const extraReply = await client.next(
    message => message.type === "commandResult" && message.requestId === extra.requestId,
  );

  assert.ok(swapReplies.every(reply => reply.ok && reply.command === "swap"));
  assert.ok(mutationReplies.every(reply => reply.ok));
  assert.equal(extraReply.ok, false);
  assert.equal(extraReply.command, "movePetal");
  assert.equal(extraReply.error.code, "RATE_LIMITED");
  const afterReply = await client.next(
    message => message.type === "commandResult" && message.requestId === afterLimit.requestId,
  );
  assert.equal(afterReply.command, "swap");
  assert.equal(afterReply.ok, true);
  assert.equal(afterReply.profile.loadout[0], null);
  assert.deepEqual(afterReply.profile.reserve[0], card);
});
