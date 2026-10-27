import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { ProfileStore, cleanName } from "./store.js";
import { GameWorld } from "./world.js";
import { WORLD, CONTENT_MANIFEST } from "../shared/catalog.js";
import { browserManifestSource } from "../shared/content/registry.js";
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
} = {}) {
  const resolvedData = path.resolve(dataDir);
  if (resolvedData !== ROOT && !resolvedData.startsWith(ROOT + path.sep))
    throw new Error("存档路径必须在项目目录内");
  const store = new ProfileStore(resolvedData),
    sessions = new Map(),
    activeTokens = new Map(),
    events = [];
  let closing = false,
    snapshotAccumulator = 0;
  const send = (ws, obj) => {
    if (ws.readyState === WebSocket.OPEN && ws.bufferedAmount < 1024 * 1024)
      ws.send(JSON.stringify(obj));
  };
  const world = new GameWorld({
    random,
    onProfile: (p) => {
      store.mark();
      const s = sessions.get(p.id);
      if (s) s.profileDirty = true;
    },
    onEvent: (event, target) => events.push({ event, target }),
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
    };
    sessions.set(id, session);
    ws.on("error", () => {});
    ws.on("pong", () => {
      session.alive = true;
    });
    ws.on("message", (raw, binary) => {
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
        const { token, profile } = store.acquire(
          typeof msg.token === "string" ? msg.token : "",
          typeof msg.name === "string" ? cleanName(msg.name) : undefined,
        );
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
        session.profileDirty = false;
        send(ws, {
          type: "welcome",
          id,
          token,
          world: WORLD,
          catalogVersion: 1,
          tickRate: TICK_RATE,
          snapshotRate: SNAPSHOT_RATE,
          profile,
        });
        send(ws, world.snapshot(player));
        events.push({
          event: { type: "notice", text: `${profile.name} 来到了花园` },
        });
        store.flush();
        return;
      }
      const p = session.player;
      if (!p) {
        send(ws, { type: "error", message: "请先加入游戏" });
        return;
      }
      if (msg.type === "input") {
        world.input(p, msg);
        return;
      }
      if (--session.actions < 0) {
        send(ws, { type: "error", message: "操作太快了，请稍候",
          requestId: typeof msg.requestId === "string" ? msg.requestId.slice(0, 64) : undefined });
        return;
      }
      let error;
      if (msg.type === "equip") error = world.equip(p, msg);
      else if (msg.type === "movePetal") {
        error = world.movePetal(p, msg);
        if (typeof msg.requestId === "string" && msg.requestId.length <= 64)
          send(ws, { type: "moveResult", requestId: msg.requestId, ok: !error,
            ...(!error ? { profile: p.profile } : {}) });
      }
      else if (msg.type === "swap") error = world.swap(p, msg);
      else if (msg.type === "craft") error = world.craft(p, msg);
      else if (msg.type === "unlockTalent") error = world.unlockTalent(p, msg);
      else if (msg.type === "refundTalent") error = world.refundTalent(p, msg);
      else if (msg.type === "respawn") world.respawn(p);
      else if (msg.type === "chat") {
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
      if (error) send(ws, { type: "error", message: error });
    });
    ws.on("close", () => {
      sessions.delete(id);
      world.removePlayer(id);
      if (session.token && activeTokens.get(session.token) === session)
        activeTokens.delete(session.token);
      store.mark();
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
      send(s.ws, world.snapshot(s.player));
      if (s.profileDirty) {
        send(s.ws, { type: "profile", profile: s.player.profile });
        s.profileDirty = false;
      }
      const relevant = pending
        .filter(
          ({ event, target }) =>
            (!target || target === s.id) &&
            (!Number.isFinite(event.x) ||
              Math.hypot(event.x - s.player.x, event.y - s.player.y) < 1700 ||
              event.segments?.some(circle => Math.hypot(circle.x - s.player.x, circle.y - s.player.y) < 1700)),
        )
        .map(({ event }) => event);
      if (relevant.length)
        send(s.ws, { type: "events", events: relevant.slice(-200) });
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
  const housekeeping = setInterval(() => {
    for (const s of sessions.values()) {
      s.budget = 140;
      s.actions = 10;
      if (!s.player && Date.now() - s.connectedAt > 30000)
        s.ws.close(1008, "Join timeout");
    }
    try {
      store.flush();
    } catch (error) {
      console.error("保存失败:", error.message);
    }
  }, 2000);
  const heartbeat = setInterval(() => {
    for (const s of sessions.values()) {
      if (!s.alive) {
        s.ws.terminate();
        continue;
      }
      s.alive = false;
      s.ws.ping();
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
      if (closing) return;
      closing = true;
      if (simulation) clearInterval(simulation);
      clearInterval(housekeeping);
      clearInterval(heartbeat);
      store.flush();
      for (const s of sessions.values()) s.ws.terminate();
      await new Promise((resolve) => wss.close(resolve));
      if (server.listening)
        await new Promise((resolve) => server.close(resolve));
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
      await app.close();
      process.exitCode = 1;
    });
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, async () => {
      await app.close();
      process.exit(0);
    });
}
