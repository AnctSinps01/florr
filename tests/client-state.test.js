import test from "node:test";
import assert from "node:assert/strict";
import { createUIState, projectDisplayProfile } from "../public/ui-state.js";
import { PendingCommands, CraftReceipts, requestProfileSync, requestSlotSwap } from "../public/commands.js";
import { freePetalCount, projectEquipmentMove } from "../shared/equipment.js";
import { GameEffects, effectIdentity } from "../public/game-effects.js";

function registry(send = () => true) {
  const timers = new Map(), timedOut = [];
  let next = 0;
  const commands = new PendingCommands({ send, timeoutMs: 25,
    setTimer(fn) { timers.set(++next, fn); return next; },
    clearTimer(id) { timers.delete(id); }, onTimeout: entry => timedOut.push(entry.command),
  });
  return { commands, timers, timedOut };
}

test("number-key swaps all send before any receipt, including repeated presses of the same column", async () => {
  const sent = [], slots = [0, 1, 2, 0], { commands, timers } = registry(message => { sent.push(message); return true; });
  let cancellations = 0;
  const tickets = slots.map(slot => requestSlotSwap(commands, slot,
    { keyboard: true, beforeSend: () => cancellations++ }));
  assert.ok(tickets.every(ticket => ticket?.sent));
  assert.deepEqual(sent.map(message => message.slot), slots);
  assert.equal(new Set(sent.map(message => message.requestId)).size, slots.length);
  assert.equal(cancellations, slots.length);
  assert.equal(commands.pending.size, slots.length);
  for (const [index, ticket] of tickets.entries()) {
    commands.receive({ requestId: ticket.requestId, command: "swap", ok: true });
    assert.equal(commands.pending.size, slots.length - index - 1);
  }
  assert.ok((await Promise.all(tickets.map(ticket => ticket.promise))).every(result => result.ok));
  assert.equal(timers.size, 0);
});

test("keyboard swaps preserve move/equip exclusion and pointer swaps keep their pending guard", () => {
  for (const command of ["movePetal", "equip"]) {
    const sent = [], { commands } = registry(message => { sent.push(message); return true; });
    const move = commands.request(command);
    let cancellations = 0;
    assert.equal(requestSlotSwap(commands, 0,
      { keyboard: true, beforeSend: () => cancellations++ }), null);
    assert.equal(cancellations, 0);
    assert.equal(sent.length, 1);
    commands.receive({ requestId: move.requestId, command, ok: true });
    const first = requestSlotSwap(commands, 0, { keyboard: true });
    assert.equal(first.sent, true);
    assert.equal(requestSlotSwap(commands, 1), null);
    assert.equal(requestSlotSwap(commands, 1, { keyboard: true }).sent, true);
    assert.equal(sent.length, 3);
    commands.cancel();
  }
});

test("disconnect settles every outstanding keyboard swap and leaves no request or timer behind", async () => {
  const { commands, timers } = registry();
  const tickets = [0, 1, 0].map(slot => requestSlotSwap(commands, slot, { keyboard: true }));
  commands.cancel();
  assert.ok((await Promise.all(tickets.map(ticket => ticket.promise))).every(result => result.disconnected));
  assert.equal(commands.pending.size, 0);
  assert.equal(timers.size, 0);
  const next = requestSlotSwap(commands, 2, { keyboard: true });
  assert.equal(next.sent, true);
  commands.receive({ requestId: next.requestId, command: "swap", ok: true });
  assert.equal((await next.promise).ok, true);
});

test("UI actions own panels, craft feedback, connection, death, settings and chat", () => {
  const store = createUIState();
  store.dispatch({ type: "panel", name: "craft", open: true });
  store.dispatch({ type: "craftResult", text: "完成" });
  store.dispatch({ type: "craft", value: { disabled: false, label: "合成" } });
  store.dispatch({ type: "connection", text: "重连中" });
  store.dispatch({ type: "visibility", id: "deathScreen", show: true });
  store.dispatch({ type: "settingsPage", page: "sound" });
  for (let i = 0; i < 4; i++) store.dispatch({ type: "chat", name: "花", text: String(i), color: "pink", limit: 2 });
  store.dispatch({ type: "toast", text: "消息", expires: 20 });
  store.dispatch({ type: "expireToasts", now: 20 });
  assert.equal(store.state.panels.craft, true);
  assert.equal(store.state.panels.inventory, false);
  assert.equal(store.state.craftResult, "完成");
  assert.equal(store.state.craft.disabled, false);
  assert.equal(store.state.connectionText, "重连中");
  assert.equal(store.state.visibility.deathScreen, true);
  assert.equal(store.state.settingsPage, "sound");
  assert.deepEqual(store.state.chatRows.map(row => row.text), ["2", "3"]);
  assert.equal(store.state.chatRows[0].color, "pink");
  assert.deepEqual(store.state.toasts, []);
});

test("projected equipment uses shared ownership counts without mutating authoritative profile", () => {
  const profile = { inventory: { "basic:0": 3 }, loadout: [{ type: "basic", rarity: 0 }, null], reserve: [null, null] };
  const moves = [{ from: { bank: "main", slot: 0 }, to: { bank: "reserve", slot: 0 } },
    { from: { bank: "inventory", petal: "basic", rarity: 0 }, to: { bank: "main", slot: 1 } }];
  const display = projectDisplayProfile(profile, moves, projectEquipmentMove);
  assert.equal(freePetalCount(display, "basic", 0), 1);
  assert.equal(freePetalCount(profile, "basic", 0), 2);
  assert.equal(display.inventory, profile.inventory);
  assert.equal(profile.reserve[0], null);
  assert.equal(display.loadout[0], null);
});

test("command results require both request ownership and command identity", async () => {
  const { commands } = registry();
  const craft = commands.request("craft", { petal: "basic", rarity: 0 });
  const move = commands.request("movePetal", { from: {}, to: {} });
  assert.equal(commands.receive({ requestId: craft.requestId, command: "swap", ok: true }), null);
  assert.equal(commands.fail(undefined, { message: "unrelated" }), null);
  assert.equal(commands.has("craft"), true);
  commands.receive({ requestId: move.requestId, command: "movePetal", ok: false });
  assert.equal((await move.promise).ok, false);
  assert.equal(commands.has("craft"), true);
  const result = { requestId: craft.requestId, command: "craft", ok: true, result: { type: "craft" } };
  assert.ok(commands.receive(result));
  assert.equal(commands.receive(result), null);
  assert.equal((await craft.promise).result.type, "craft");
});

test("equipment and talent commands call strict timers without an object receiver", async () => {
  const sent = [], timers = new Map(), timedOut = [], cleared = [];
  let next = 0;
  const commands = new PendingCommands({
    send(message) { sent.push(message); return true; },
    timeoutMs: 25,
    // Native browser timers reject a PendingCommands receiver. Strict functions
    // expose that same mistaken method call without requiring a browser fixture.
    setTimer: function(callback, delay) {
      assert.equal(this, undefined, "timer creation must be a plain function call");
      assert.equal(delay, 25);
      timers.set(++next, callback);
      return next;
    },
    clearTimer: function(id) {
      assert.equal(this, undefined, "timer cleanup must be a plain function call");
      cleared.push(id);
      timers.delete(id);
    },
    onTimeout(entry) { timedOut.push(entry.command); },
  });
  const requests = [
    ["movePetal", { from: { bank: "main", slot: 0 }, to: { bank: "reserve", slot: 0 } }],
    ["swap", { slot: 9 }],
    ["unlockTalent", { node: "root" }],
    ["refundTalent", { node: "root" }],
  ];
  const tickets = requests.map(([command, payload]) => commands.request(command, payload));
  assert.ok(tickets.every(ticket => ticket.sent));
  assert.equal(commands.pending.size, requests.length);
  assert.equal(timers.size, requests.length);
  assert.deepEqual(sent, requests.map(([command, payload], index) => ({
    ...payload, type: command, requestId: tickets[index].requestId,
  })));
  // Correlate out-of-order receipts; completing one action cannot release another.
  for (let index = tickets.length - 1; index >= 0; index--) {
    const ticket = tickets[index], [command] = requests[index];
    const response = { type: "commandResult", requestId: ticket.requestId, command, ok: true, profile: {} };
    assert.ok(commands.receive(response));
    assert.equal(await ticket.promise, response);
    assert.equal(commands.has(command), false);
    assert.equal(commands.pending.size, index);
  }
  assert.equal(timers.size, 0, "every matching receipt clears its timeout");
  assert.equal(cleared.length, requests.length);
  assert.deepEqual(timedOut, []);
});

test("timer creation failure settles without sending or leaving an action pending", async () => {
  const sent = [], timedOut = [];
  let clearCalls = 0;
  const commands = new PendingCommands({
    send(message) { sent.push(message); return true; }, timeoutMs: 25,
    setTimer: function() {
      assert.equal(this, undefined);
      throw new Error("timer unavailable");
    },
    clearTimer() { clearCalls++; },
    onTimeout(entry) { timedOut.push(entry.command); },
  });
  for (const command of ["movePetal", "swap", "unlockTalent", "refundTalent"]) {
    const ticket = commands.request(command);
    assert.equal(ticket.sent, false);
    assert.deepEqual(await ticket.promise, { ok: false, disconnected: true });
    assert.equal(commands.pending.size, 0);
    assert.equal(commands.has(command), false);
  }
  assert.deepEqual(sent, [], "never mutate state without an owned timeout");
  assert.deepEqual(timedOut, [], "a pre-send failure has no unknown outcome to recover");
  assert.equal(clearCalls, 0);
});

test("timer cleanup failure cannot strand receipts or revive completed actions", async () => {
  const callbacks = [], timedOut = [];
  let clearCalls = 0;
  const commands = new PendingCommands({
    send: () => true, timeoutMs: 25,
    setTimer: function(callback) {
      assert.equal(this, undefined);
      callbacks.push(callback);
      return callbacks.length;
    },
    clearTimer: function() {
      assert.equal(this, undefined);
      clearCalls++;
      throw new Error("timer cleanup unavailable");
    },
    onTimeout(entry) { timedOut.push(entry.command); },
  });
  const move = commands.request("movePetal"), talent = commands.request("unlockTalent");
  const response = { requestId: move.requestId, command: "movePetal", ok: true };
  assert.ok(commands.receive(response));
  assert.equal(await move.promise, response);
  commands.cancel();
  assert.deepEqual(await talent.promise, { ok: false, disconnected: true });
  assert.equal(commands.pending.size, 0);
  assert.equal(clearCalls, 2);
  for (const callback of callbacks) callback();
  assert.deepEqual(timedOut, [], "late timers cannot trigger recovery after receipt or cancellation");
  assert.equal(commands.receive(response), null);
  const swap = commands.request("swap");
  const expire = callbacks.at(-1);
  expire();
  assert.deepEqual(await swap.promise, { ok: false, timeout: true });
  expire();
  assert.deepEqual(timedOut, ["swap"], "a genuine timeout requests recovery only once");
  assert.equal(commands.pending.size, 0);
});

test("timeout settles only its command and never resends a mutation", async () => {
  const sent = [], { commands, timers, timedOut } = registry(message => { sent.push(message); return true; });
  const craft = commands.request("craft", { petal: "basic", rarity: 0 });
  const expire = [...timers.values()][0];
  expire();
  assert.equal((await craft.promise).timeout, true);
  assert.deepEqual(timedOut, ["craft"]);
  assert.equal(sent.length, 1);
  assert.equal(commands.pending.size, 0);
  assert.equal(commands.receive({ requestId: craft.requestId, command: "craft", ok: true }), null);
});

test("failed send and disconnect settle every owned request", async () => {
  const { commands, timers } = registry(() => false);
  const rejected = commands.request("respawn");
  assert.equal(rejected.sent, false);
  assert.equal((await rejected.promise).disconnected, true);
  assert.equal(timers.size, 0);
  commands.send = () => true;
  const talent = commands.request("unlockTalent", { node: "root" });
  const swap = commands.request("swap", { slot: 0 });
  commands.cancel();
  assert.equal((await talent.promise).disconnected, true);
  assert.equal((await swap.promise).disconnected, true);
});

test("craft deduplication uses request IDs, allowing equal later outcomes", () => {
  const e = { type: "craft", petal: "basic", rarity: 1, success: true, consumed: 5 };
  const receipts = new CraftReceipts();
  assert.equal(receipts.accept(e, "a"), true);
  assert.equal(receipts.accept(e, "a"), false);
  assert.equal(receipts.accept(e, "b"), true);
  // Unowned legacy events have no reliable exact deduplication identity.
  assert.equal(receipts.accept(e), true);
  assert.equal(receipts.accept(e), true);
});

test("synchronization rejection and timeout request reconnect instead of leaving UI locked", async () => {
  for (const failure of ["reject", "timeout", "disconnected"]) {
    const { commands, timers } = registry(() => failure !== "disconnected");
    let synchronized = false, reconnect = 0;
    const ticket = requestProfileSync(commands, {
      onSuccess() { synchronized = true; }, onFailure() { reconnect++; },
    });
    if (failure === "reject") commands.receive({ requestId: ticket.requestId, command: "syncProfile", ok: false });
    if (failure === "timeout") [...timers.values()][0]();
    await ticket.promise;
    assert.equal(synchronized, false);
    assert.equal(reconnect, 1);
    assert.equal(commands.has("syncProfile"), false);
  }
});

test("successful synchronization clears recovery once without sending duplicate syncs", async () => {
  const { commands } = registry();
  let synchronized = 0;
  const hooks = { onSuccess() { synchronized++; }, onFailure() { assert.fail("unexpected reconnect"); } };
  const ticket = requestProfileSync(commands, hooks);
  assert.equal(requestProfileSync(commands, hooks), null);
  commands.receive({ requestId: ticket.requestId, command: "syncProfile", ok: true, profile: {} });
  await ticket.promise;
  assert.equal(synchronized, 1);
});

test("ring keys isolate flashes for ordinary petals and multiple charges", () => {
  const effects = new GameEffects({ now: () => 1000 });
  effects.syncSnapshot({ time: 1, players: [{ id: "p", petals: [{ hurtAt: 1 }], ring: [
    { key: "0", slot: 0, hurtAt: 0 },
    { key: "1:0", slot: 1, hurtAt: 1 },
    { key: "1:1", slot: 1, hurtAt: 0 },
  ] }], mobs: [], drops: [] }, 1000);
  assert.equal(effects.flashStrength("petal", "p", "0", 1000), 0);
  assert.equal(effects.flashStrength("petal", "p", "1:0", 1000), 1);
  assert.equal(effects.flashStrength("petal", "p", "1:1", 1000), 0);
  effects.hit({ kind: "petal", owner: "p", slot: 1, unitKey: "1:1" }, 1000);
  assert.equal(effects.flashStrength("petal", "p", "1:1", 1000), 1);
  assert.equal(effectIdentity("petal", "p", 0), effectIdentity("petal", "p", "0"));
});
