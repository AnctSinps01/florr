import { COMMAND_REPLAY_LIMIT, COMMAND_REPLAY_BYTES, RESYNC_CLOSE_CODE } from "../shared/protocol.js";

export const DELIVERY_LIMITS = Object.freeze({
  bufferedBytes: 1024 * 1024,
  queuedBytes: 2 * 1024 * 1024,
  queuedMessages: 128,
  stalledMs: 10000,
});

// Reliable frames stay owned by this queue until the WebSocket callback succeeds.
// Snapshots/visual events are expendable and never delay a business receipt.
export class ReliableDelivery {
  constructor(ws, { limits = DELIVERY_LIMITS, now = Date.now } = {}) {
    this.ws = ws;
    this.limits = limits;
    this.now = now;
    this.queue = [];
    this.bytes = 0;
    this.sending = false;
    this.failed = false;
  }
  fail(reason = "发送失败，请重新连接并同步资料") {
    if (this.failed) return false;
    this.failed = true;
    this.queue.length = 0;
    this.bytes = 0;
    try { this.ws.close(RESYNC_CLOSE_CODE, reason); }
    catch { try { this.ws.terminate(); } catch {} }
    return false;
  }
  send(message, reliable = true) {
    if (this.failed || this.ws.readyState !== 1) return false;
    let text;
    try { text = JSON.stringify(message); }
    catch { return this.fail("响应序列化失败，请重连同步资料"); }
    if (typeof text !== "string") return this.fail();
    if (!reliable) {
      // An in-flight head is already ordered on the socket. Only unsent reliable
      // frames are backlog; waiting for its callback alone must not hide visuals.
      if (this.queue.length > (this.sending ? 1 : 0) ||
          this.ws.bufferedAmount >= this.limits.bufferedBytes)
        return false;
      try {
        this.ws.send(text, error => { if (error) this.fail(); });
        return true;
      } catch { return this.fail(); }
    }
    const bytes = Buffer.byteLength(text);
    if (this.queue.length >= this.limits.queuedMessages ||
        this.bytes + bytes > this.limits.queuedBytes)
      return this.fail("业务响应拥堵，请重连同步资料");
    this.queue.push({ text, bytes, queuedAt: this.now() });
    this.bytes += bytes;
    this.drain();
    return !this.failed;
  }
  drain() {
    if (this.failed || !this.queue.length) return;
    if (this.ws.readyState !== 1) return;
    if (this.now() - this.queue[0].queuedAt >= this.limits.stalledMs) {
      this.fail("业务响应超时，请重连同步资料");
      return;
    }
    if (this.sending || this.ws.bufferedAmount >= this.limits.bufferedBytes) return;
    const entry = this.queue[0];
    this.sending = true;
    try {
      this.ws.send(entry.text, error => {
        this.sending = false;
        if (this.failed) return;
        if (error) { this.fail(); return; }
        this.queue.shift();
        this.bytes -= entry.bytes;
        this.drain();
      });
    } catch {
      this.sending = false;
      this.fail();
    }
  }
  dispose() {
    this.failed = true;
    this.queue.length = 0;
    this.bytes = 0;
  }
}

// Object key order must not turn an identical JSON command into a conflict.
export function commandFingerprint(value) {
  if (Array.isArray(value)) return `[${value.map(commandFingerprint).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value).sort().map(key =>
      `${JSON.stringify(key)}:${commandFingerprint(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
}

// Receipt window is deliberately bounded. Unknown outcomes must be resolved by
// syncProfile, never automatic mutation retries after reconnect or eviction.
export class CommandReceipts {
  constructor({ limit = COMMAND_REPLAY_LIMIT, maxBytes = COMMAND_REPLAY_BYTES } = {}) {
    this.limit = limit;
    this.maxBytes = maxBytes;
    this.entries = new Map();
    this.bytes = 0;
  }
  lookup(requestId, fingerprint) {
    const entry = this.entries.get(requestId);
    if (!entry) return null;
    this.entries.delete(requestId);
    this.entries.set(requestId, entry);
    return entry.fingerprint === fingerprint
      ? { response: JSON.parse(entry.text) }
      : { conflict: true };
  }
  remember(requestId, fingerprint, response) {
    const text = JSON.stringify(response);
    const bytes = Buffer.byteLength(text) + Buffer.byteLength(fingerprint);
    const prior = this.entries.get(requestId);
    if (prior) { this.bytes -= prior.bytes; this.entries.delete(requestId); }
    // A too-large receipt must not permit the associated mutation to be retried.
    // Retain the fingerprint plus a resync error when the profile exceeds budget.
    const entry = bytes <= this.maxBytes ? { text, fingerprint, bytes } : {
      text: JSON.stringify({ type: "commandResult", requestId,
        command: response.command, ok: false,
        error: { code: "RESULT_EXPIRED", message: "结果过大，请同步资料，勿重试操作" } }),
      fingerprint,
    };
    entry.bytes ??= Buffer.byteLength(entry.text) + Buffer.byteLength(fingerprint);
    this.entries.set(requestId, entry);
    this.bytes += entry.bytes;
    while (this.entries.size > this.limit || this.bytes > this.maxBytes) {
      const oldest = this.entries.keys().next().value;
      this.bytes -= this.entries.get(oldest).bytes;
      this.entries.delete(oldest);
    }
  }
}
