import { isValidRequestId, isProfileCommand, COMMAND_REPLAY_LIMIT } from "../shared/protocol.js";

// One registry owns completion for every profile command. No mutation is retried.
export class PendingCommands {
  constructor({ send, timeoutMs, onTimeout = () => {},
    setTimer = (callback, delay) => globalThis.setTimeout(callback, delay),
    clearTimer = timer => globalThis.clearTimeout(timer) }) {
    Object.assign(this, { send, timeoutMs, onTimeout });
    // Host timers require a Window/Worker receiver. Call the supplied functions
    // as functions, rather than making PendingCommands their receiver.
    this.setTimer = (callback, delay) => setTimer(callback, delay);
    this.clearTimer = timer => clearTimer(timer);
    this.pending = new Map();
    this.sequence = 0;
    this.session = Math.random().toString(36).slice(2, 10);
  }
  has(command) { return [...this.pending.values()].some(entry => entry.command === command); }
  request(command, payload = {}) {
    if (!isProfileCommand(command)) throw new Error("Unknown profile command: " + command);
    const requestId = `${this.session}-${Date.now().toString(36)}-${++this.sequence}`;
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const entry = { requestId, command, resolve, timer: null };
    this.pending.set(requestId, entry);
    let sent = false;
    try {
      entry.timer = this.setTimer(() => {
        if (!this.pending.has(requestId)) return;
        this.finish(entry, { ok: false, timeout: true });
        this.onTimeout(entry);
      }, this.timeoutMs);
      if (this.pending.has(requestId))
        sent = this.send({ ...payload, type: command, requestId });
    } catch {}
    if (!sent) this.finish(entry, { ok: false, disconnected: true });
    return { requestId, promise, sent };
  }
  finish(entry, result) {
    if (this.pending.get(entry.requestId) !== entry) return;
    this.pending.delete(entry.requestId);
    if (entry.timer !== null) {
      try { this.clearTimer(entry.timer); } catch {}
    }
    entry.resolve(result);
  }
  receive(message) {
    if (!isValidRequestId(message.requestId)) return null;
    const entry = this.pending.get(message.requestId);
    if (!entry || entry.command !== message.command) return null;
    this.finish(entry, message);
    return entry;
  }
  fail(requestId, error) {
    const entry = this.pending.get(requestId);
    if (!entry) return null;
    this.finish(entry, { ok: false, error });
    return entry;
  }
  cancel() {
    for (const entry of [...this.pending.values()]) this.finish(entry, { ok: false, disconnected: true });
  }
}

// Keyboard swaps are ordered by the socket, so each keypress can own a receipt
// without waiting for previous swaps. Equipment moves still need exclusive state.
export function requestSlotSwap(commands, slot, { keyboard = false, beforeSend = () => {} } = {}) {
  if (commands.has("movePetal") || commands.has("equip") ||
      (!keyboard && commands.has("swap"))) return null;
  beforeSend();
  return commands.request("swap", { slot });
}

// Deduplicate explicit ownership only. Equal outcomes can be separate crafts.
export class CraftReceipts {
  constructor(limit = COMMAND_REPLAY_LIMIT) { this.limit = limit; this.ids = new Set(); }
  accept(event, requestId = event.requestId) {
    if (!isValidRequestId(requestId)) return true;
    if (this.ids.has(requestId)) return false;
    this.ids.add(requestId);
    while (this.ids.size > this.limit) this.ids.delete(this.ids.values().next().value);
    return true;
  }
}

// A failed synchronization must leave the connection, not strand locked UI.
export function requestProfileSync(commands, { onSuccess, onFailure }) {
  if (commands.has("syncProfile")) return null;
  const ticket = commands.request("syncProfile");
  ticket.promise.then(result => {
    if (result.ok) onSuccess(result);
    else onFailure(result);
  });
  return ticket;
}
