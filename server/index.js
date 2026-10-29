import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { WebSocketServer } from "ws";
import { ProfileStore, cleanName } from "./store.js";
import { GameWorld } from "./world.js";
import { ReliableDelivery, CommandReceipts, commandFingerprint } from "./delivery.js";
import { commandResult, isProfileCommand, isValidRequestId, COMMAND_REPLAY_TOKEN_LIMIT } from "../shared/protocol.js";
import { WORLD, PETALS, CONTENT_MANIFEST } from "../shared/catalog.js";
import { browserManifestSource } from "../shared/content/registry.js";
// Spawn, pickup and death events own visible entity lifecycles. Keep them in
// reliable batches so profile backpressure cannot erase a flight or a corpse.
const visualTypes = new Set(["hit", "level"]);
const contentManifestSource = browserManifestSource(CONTENT_MANIFEST);
import {
  TICK_RATE,
  TICK_SECONDS,
  SNAPSHOT_RATE,
} from "../shared/simulation.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};
export function createGameServer({
  dataDir = path.join(ROOT, "data"),
  host = "127.0.0.1",
  port = Number(process.env.PORT) || 3000,
  random = Math.random,
  autoTick = true,
  uniqueNow = Date.now,
} = {}) {
  const resolvedData = path.resolve(dataDir);
  if (resolvedData !== ROOT && !resolvedData.startsWith(ROOT + path.sep))
    throw new Error("存档路径必须在项目目录内");
  const store = new ProfileStore(resolvedData),
    sessions = new Map(),
    activeTokens = new Map(),
    receiptsByToken = new Map(),
    events = [];
  let closing = false,
    closePromise,
    craftCapture = null,
    snapshotAccumulator = 0;
  const send = (ws, obj, reliable = true) => {
    const session = [...sessions.values()].find(s => s.ws === ws);
    return session ? session.delivery.send(obj, reliable) : false;
  };
  const uniqueStateFor = session => {
    const serverTime = uniqueNow();
    return { serverTime, claims: store.uniqueState(session?.token, serverTime) };
  };
  const broadcastUniqueStates = () => {
    for (const session of sessions.values()) if (session.player)
      send(session.ws, { type: "uniqueState", ...uniqueStateFor(session) });
  };
  const reportSaveFailure = error => {
    console.error("保存失败，脏资料保留等待重试:", error.message);
  };
  const flushStore = () => {
    try { store.flush(); return true; }
    catch (error) { reportSaveFailure(error); return false; }
  };
  const world = new GameWorld({
    random,
    claimUnique: (player, type) => {
      const session = sessions.get(player.id);
      if (!session?.token || session.player !== player)
        return { ok: false, error: "请重新连接后合成唯一" };
      const outcome = store.claimUnique(session.token, type, uniqueNow());
      if (!outcome.ok) return outcome;
      const previous = outcome.previousOwnerToken && activeTokens.get(outcome.previousOwnerToken);
      if (previous?.player) {
        world.rebuildPetals(previous.player, false, new Set(outcome.removedMainSlots));
        world.profile(previous.player);
        if (send(previous.ws, { type: "profile", profile: previous.player.profile }))
          previous.profileDirty = false;
        world.emit({ type: "notice", text: `${PETALS[type].zh}的唯一归属已转移，已返还4张超级卡。` }, previous.id);
      }
      broadcastUniqueStates();
      return outcome;
    },
    onProfile: (p) => {
      store.mark();
      const s = sessions.get(p.id);
      if (s) s.profileDirty = true;
    },
    onEvent: (event, target) => {
      if (event.type === "craft" && craftCapture?.id === target) {
        craftCapture.result = event;
        return;
      }
      // Legacy craft receipts are business messages, not a visual event batch.
      if (event.type === "craft" && target) {
        const recipient = sessions.get(target);
        if (recipient) send(recipient.ws, { type: "events", events: [event] });
        return;
      }
      events.push({ event, target });
    },
  });
  const server = http.createServer((req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; font-src 'self'; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'",
    );
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end("Method not allowed");
      return;
    }
    let pathname;
    try {
      pathname = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname,
      );
    } catch {
      res.writeHead(400);
      res.end("Bad request");
      return;
    }
    if (pathname === "/health") {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          ok: true,
          version: "1.1.0",
          tickRate: TICK_RATE,
          snapshotRate: SNAPSHOT_RATE,
          players: world.players.size,
          mobs: world.mobs.size,
          tick: world.tick,
          uptime: Math.round(world.time),
        }),
      );
      return;
    }
    if (pathname === "/shared/content/manifest.js") {
      res.setHeader("Content-Type", "text/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Content-Length", Buffer.byteLength(contentManifestSource));
      res.end(req.method === "HEAD" ? undefined : contentManifestSource);
      return;
    }
    if (pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    // Explicit public roots keep saves, upstream clones and source code private.
    const base = pathname.startsWith("/shared/")
      ? path.join(ROOT, "shared")
      : path.join(ROOT, "public");
    const relative = pathname.startsWith("/shared/")
      ? pathname.slice(8)
      : pathname === "/"
        ? "index.html"
        : pathname.slice(1);
    const filename = path.resolve(base, relative);
    if (
      !filename.startsWith(base + path.sep) ||
      relative.split(/[\\/]/).some((p) => p.startsWith("."))
    ) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    fs.stat(filename, (error, stat) => {
      if (error || !stat.isFile()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      res.setHeader(
        "Content-Type",
        MIME[path.extname(filename)] || "application/octet-stream",
      );
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Content-Length", stat.size);
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filename);
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    });
  });
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
    perMessageDeflate: false,
  });
  server.on("upgrade", (req, socket, head) => {
    if (closing || req.url !== "/ws" || wss.clients.size >= 64) {
      socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
      return;
    }
    if (req.headers.origin) {
      try {
        if (new URL(req.headers.origin).host !== req.headers.host) {
          socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
          return;
        }
      } catch {
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) =>
      wss.emit("connection", ws, req),
    );
  });
  wss.on("connection", (ws) => {
    const id = randomUUID();
    const session = {
      id,
      ws,
      player: null,
      token: null,
      profileDirty: false,
      connectedAt: Date.now(),
      alive: true,
      budget: 140,
      actions: 10,
      chatAt: 0,
      delivery: new ReliableDelivery(ws),
      receipts: new CommandReceipts(),
    };
    sessions.set(id, session);
    ws.on("error", () => session.delivery.fail());
    ws.on("pong", () => {
      session.alive = true;
    });
    const handleMessage = (raw, binary) => {
      if (closing || session.delivery.failed || ws.readyState !== 1) return;
      if (binary) {
        ws.close(1003, "JSON text only");
        return;
      }
      if (--session.budget < 0) {
        ws.close(1008, "Rate limit");
        return;
      }
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        send(ws, { type: "error", message: "无效 JSON 消息" });
        return;
      }
      if (!msg || typeof msg !== "object" || Array.isArray(msg)) return;
      if (msg.type === "ping") {
        send(ws, { type: "pong", at: msg.at });
        return;
      }
      if (msg.type === "join") {
        if (session.player) return;
        let acquired;
        try {
          acquired = store.acquire(
            typeof msg.token === "string" ? msg.token : "",
            typeof msg.name === "string" ? cleanName(msg.name) : undefined,
          );
        } catch (error) {
          reportSaveFailure(error);
          send(ws, { type: "error", command: "join", commandId: "join",
            code: "JOIN_FAILED", message: "无法载入角色，请稍后重新加入" });
          return;
        }
        const { token, profile } = acquired;
        const prior = activeTokens.get(token);
        if (prior) {
          world.removePlayer(prior.id);
          prior.player = null;
          prior.ws.close(4001, "此存档已在另一窗口登录");
        }
        const player = world.addPlayer(id, profile);
        session.player = player;
        session.token = token;
        activeTokens.set(token, session);
        session.receipts = receiptsByToken.get(token) || new CommandReceipts();
        receiptsByToken.delete(token);
        receiptsByToken.set(token, session.receipts);
        if (receiptsByToken.size > COMMAND_REPLAY_TOKEN_LIMIT) {
          const inactive = [...receiptsByToken.keys()].find(key => !activeTokens.has(key));
          if (inactive) receiptsByToken.delete(inactive);
        }
        session.profileDirty = true;
        const saved = flushStore();
        const welcomed = send(ws, {
          type: "welcome",
          id,
          token,
          world: WORLD,
          catalogVersion: 1,
          tickRate: TICK_RATE,
          snapshotRate: SNAPSHOT_RATE,
          profile,
          uniqueState: uniqueStateFor(session),
          ...(!saved ? { savePending: true } : {}),
        });
        if (welcomed) session.profileDirty = false;
        send(ws, world.snapshot(player), false);
        if (!saved) send(ws, { type: "error", command: "join", commandId: "join",
          code: "SAVE_FAILED", message: "角色已加入，但存档尚未保存；服务器将重试" });
        events.push({
          event: { type: "notice", text: `${profile.name} 来到了花园` },
        });
        return;
      }
      const p = session.player;
      const modern = isProfileCommand(msg.type) && isValidRequestId(msg.requestId);
      const fingerprint = modern ? commandFingerprint(msg) : null;
      const reply = (error, code = "COMMAND_REJECTED", result) => {
        if (modern) {
          const response = commandResult({ requestId: msg.requestId,
            command: msg.type, ok: !error,
            ...(p ? { profile: p.profile } : {}),
            ...(p && ["craft", "syncProfile"].includes(msg.type)
              ? { uniqueState: uniqueStateFor(session) } : {}),
            ...(result !== undefined ? { result } : {}),
            ...(error ? { error: { code, message: error } } : {}),
          });
          // Cache before attempting transport: a send failure cannot execute craft twice.
          try {
            session.receipts.remember(msg.requestId, fingerprint, response);
          } catch (cause) {
            store.mark();
            session.profileDirty = true;
            console.error("命令回执无法保存:", cause.message);
            const fallback = commandResult({ requestId: msg.requestId,
              command: msg.type, ok: false,
              error: { code: "RESULT_UNAVAILABLE", message: "操作结果无法确认，请同步资料，勿重试操作" } });
            session.receipts.remember(msg.requestId, fingerprint, fallback);
            return send(ws, fallback);
          }
          const accepted = send(ws, response);
          if (accepted && p) session.profileDirty = false;
          return accepted;
        }
        if (error) return send(ws, { type: "error", command: msg.type,
          ...(isValidRequestId(msg.requestId)
            ? { requestId: msg.requestId, commandId: msg.requestId } : {}),
          code, message: error });
      };
      if (!p) {
        reply("请先加入游戏", "NOT_JOINED");
        return;
      }
      if (msg.type === "input") {
        world.input(p, msg);
        return;
      }
      if (modern) {
        const prior = session.receipts.lookup(msg.requestId, fingerprint);
        if (prior?.conflict) {
          send(ws, commandResult({ requestId: msg.requestId, command: msg.type,
            ok: false, profile: p.profile,
            error: { code: "REQUEST_ID_CONFLICT", message: "请求编号已用于其他命令，请同步资料" } }));
          return;
        }
        if (prior?.response) {
          // Replay the original outcome with the current authoritative profile.
          const accepted = send(ws, { ...prior.response, profile: p.profile,
            ...(["craft", "syncProfile"].includes(msg.type)
              ? { uniqueState: uniqueStateFor(session) } : {}) });
          if (accepted) session.profileDirty = false;
          return;
        }
      }
      // Swaps can arrive as a burst of number keys. The connection-wide message
      // budget still applies; keep the smaller mutation budget for other actions.
      if (msg.type !== "swap" && --session.actions < 0) {
        reply("操作太快了，请稍候", "RATE_LIMITED");
        return;
      }
      if (isProfileCommand(msg.type)) {
        let error, result;
        const capture = modern && msg.type === "craft" ? { id: p.id } : null;
        try {
          craftCapture = capture;
          if (msg.type !== "syncProfile") error = world[msg.type](p, msg);
          result = capture?.result;
          if (!error && capture && !result)
            error = "合成结果无法确认，请同步资料，勿重试操作";
        } catch (cause) {
          // A hook may have changed state before throwing. Preserve it for saving
          // and return a correlated unknown outcome instead of rerunning it.
          store.mark();
          session.profileDirty = true;
          console.error(`命令 ${msg.type} 执行失败:`, cause.message);
          reply("操作结果无法确认，请同步资料，勿重试操作", "EXECUTION_FAILED");
          return;
        } finally {
          craftCapture = null;
        }
        if (modern) reply(error, "COMMAND_REJECTED", result);
        else if (error) reply(error);
        else if (msg.type === "syncProfile") {
          if (send(ws, { type: "profile", profile: p.profile }))
            session.profileDirty = false;
          send(ws, { type: "uniqueState", ...uniqueStateFor(session) });
        }
        return;
      }
      if (msg.type === "chat") {
        if (Date.now() - session.chatAt < 1000) return;
        session.chatAt = Date.now();
        const text =
          typeof msg.text === "string"
            ? msg.text
                .replace(/[\p{Cc}\p{Cf}<>]/gu, "")
                .trim()
                .slice(0, 120)
            : "";
        if (text) events.push({ event: { type: "chat", name: p.name, text } });
      }
    };
    ws.on("message", (raw, binary) => {
      try { handleMessage(raw, binary); }
      catch (error) {
        store.mark();
        session.profileDirty = true;
        console.error("消息处理失败:", error.message);
        session.delivery.fail("命令处理异常，请重连同步资料");
      }
    });
    ws.on("close", () => {
      session.delivery.dispose();
      sessions.delete(id);
      try { world.removePlayer(id); }
      catch (error) { console.error("清理玩家失败:", error.message); }
      if (session.token && activeTokens.get(session.token) === session)
        activeTokens.delete(session.token);
      if (!closing) store.mark();
    });
  });
  function step(dt = TICK_SECONDS) {
    world.update(dt);
    snapshotAccumulator += dt;
    if (snapshotAccumulator + 1e-9 < 1 / SNAPSHOT_RATE) return;
    snapshotAccumulator = Math.max(
      0,
      snapshotAccumulator -
        Math.floor((snapshotAccumulator + 1e-9) * SNAPSHOT_RATE) /
          SNAPSHOT_RATE,
    );
    const pending = events.splice(0);
    for (const s of sessions.values()) {
      if (!s.player) continue;
      send(s.ws, world.snapshot(s.player), false);
      if (s.profileDirty &&
          send(s.ws, { type: "profile", profile: s.player.profile }))
        s.profileDirty = false;
      const relevant = pending
        .filter(
          ({ event, target }) =>
            (!target || target === s.id) &&
            (!Number.isFinite(event.x) ||
              Math.hypot(event.x - s.player.x, event.y - s.player.y) < 1700 ||
              event.segments?.some(circle => Math.hypot(circle.x - s.player.x, circle.y - s.player.y) < 1700)),
        )
        .map(({ event }) => event);
      const business = relevant.filter(event => !visualTypes.has(event.type));
      const visual = relevant.filter(event => visualTypes.has(event.type));
      if (business.length) send(s.ws, { type: "events", events: business });
      if (visual.length) send(s.ws, { type: "events", events: visual.slice(-200) }, false);
    }
  }
  let previous = performance.now(),
    accumulator = 0;
  const simulation = autoTick
    ? setInterval(() => {
        const now = performance.now();
        accumulator += Math.min((now - previous) / 1000, 0.15);
        previous = now;
        while (accumulator + 1e-9 >= TICK_SECONDS) {
          step(TICK_SECONDS);
          accumulator -= TICK_SECONDS;
        }
      }, 1000 / TICK_RATE)
    : null;
  const deliveryPump = setInterval(() => {
    for (const s of sessions.values()) s.delivery.drain();
  }, 50);
  const housekeeping = setInterval(() => {
    for (const s of sessions.values()) {
      s.budget = 140;
      s.actions = 10;
      if (!s.player && Date.now() - s.connectedAt > 30000)
        s.ws.close(1008, "Join timeout");
    }
    flushStore();
  }, 2000);
  const heartbeat = setInterval(() => {
    for (const s of sessions.values()) {
      if (!s.alive) {
        s.ws.terminate();
        continue;
      }
      s.alive = false;
      try { s.ws.ping(); }
      catch { s.delivery.fail("心跳发送失败，请重连同步资料"); }
    }
  }, 15000);
  return {
    server,
    world,
    store,
    sessions,
    step,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, resolve);
      });
      return server.address();
    },
    async close() {
      if (closePromise) return closePromise;
      closing = true;
      closePromise = (async () => {
        const errors = [];
        if (simulation) clearInterval(simulation);
        clearInterval(deliveryPump);
        clearInterval(housekeeping);
        clearInterval(heartbeat);
        try { store.flush(); }
        catch (error) { reportSaveFailure(error); errors.push(error); }
        for (const s of sessions.values()) {
          s.delivery.dispose();
          try { s.ws.terminate(); }
          catch (error) { errors.push(error); }
        }
        try {
          await new Promise(resolve => wss.close(error => {
            if (error) errors.push(error);
            resolve();
          }));
        } catch (error) { errors.push(error); }
        if (server.listening) {
          try {
            await new Promise(resolve => server.close(error => {
              if (error) errors.push(error);
              resolve();
            }));
          } catch (error) { errors.push(error); }
        }
        if (errors.length)
          throw new AggregateError(errors, "关闭已清理连接，但部分步骤失败，未保存的资料仍为dirty");
      })();
      return closePromise;
    },
  };
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const app = createGameServer({
    host: process.env.HOST || "127.0.0.1",
    port: Number(process.env.PORT) || 3000,
  });
  app
    .listen()
    .then((address) =>
      console.log(
        `\n  FLORR · 花间\n  http://${address.address === "0.0.0.0" ? "127.0.0.1" : address.address}:${address.port}\n  存档：项目 data/players.json · Ctrl+C 安全退出\n`,
      ),
    )
    .catch(async (error) => {
      console.error("启动失败:", error.message);
      try { await app.close(); }
      catch (closeError) { console.error("关闭失败:", closeError.message); }
      process.exitCode = 1;
    });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, async () => {
      try {
        await app.close();
        process.exit(0);
      } catch (error) {
        console.error("关闭失败:", error.message);
        process.exit(1);
      }
    });
}
