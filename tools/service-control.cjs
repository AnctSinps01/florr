// Preload before the application: keep shutdown inside Node, including on Windows.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { randomBytes, timingSafeEqual } = require("node:crypto");
const { syncBuiltinESMExports } = require("node:module");
const root = path.resolve(__dirname, "..");
const runtime = path.join(root, ".runtime");
const entry = path.resolve(process.argv[1] || "").replaceAll("\\", "/");
const name =
  process.env.SERVICE_CONTROL_NAME ||
  (entry.includes("/flowrix/") ? "flowrix" : "garden");
if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) {
  throw new Error("Invalid SERVICE_CONTROL_NAME");
}
const manifestPath = path.join(runtime, `${name}.json`);
const token = randomBytes(32).toString("hex");
const endpoint = "/__local/control/stop";
let stopping = false;
let published = false;

function isLoopback(address) {
  return (
    address === "::1" ||
    (net.isIP(address) === 4 && address.startsWith("127.")) ||
    (address?.startsWith("::ffff:") && isLoopback(address.slice(7)))
  );
}

function cleanup() {
  // Only remove this exact absolute path, and only while it still belongs to us.
  if (
    !published ||
    !path.isAbsolute(manifestPath) ||
    path.resolve(manifestPath) !== path.resolve(runtime, `${name}.json`)
  )
    return;
  try {
    const current = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (current.token === token) fs.unlinkSync(manifestPath);
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error(
        `[service-control] ${name}: cannot clean runtime manifest.`,
      );
    }
  }
}
process.once("exit", cleanup);

function authorized(req) {
  if (!isLoopback(req.socket.remoteAddress)) return false;
  const supplied = req.headers.authorization;
  if (typeof supplied !== "string") return false;
  const expected = Buffer.from(`Bearer ${token}`);
  const actual = Buffer.from(supplied);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function control(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Connection", "close");
  if (!authorized(req)) {
    res.writeHead(403).end("Forbidden\n");
    return;
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.writeHead(405).end("Method not allowed\n");
    return;
  }
  if (process.listenerCount("SIGTERM") === 0) {
    res.writeHead(503).end("Graceful shutdown is not ready\n");
    return;
  }
  if (!stopping) {
    stopping = true;
    // Flush 202 before the application's existing save-and-exit listener runs.
    res.once("finish", () => setImmediate(() => process.emit("SIGTERM")));
  }
  req.resume();
  res.writeHead(202).end("Saving and stopping\n");
}

const originalCreateServer = http.createServer;
http.createServer = function (...args) {
  // Support both createServer(listener) and createServer(options, listener).
  // Wrap the callback itself: another request listener would also run the app.
  const listenerIndex = typeof args[0] === "function" ? 0 : 1;
  const listener = args[listenerIndex];
  if (typeof listener !== "function") {
    return Reflect.apply(originalCreateServer, this, args);
  }
  args[listenerIndex] = function (req, res) {
    if (req.url === endpoint) return control(req, res);
    return Reflect.apply(listener, this, [req, res]);
  };
  const server = Reflect.apply(originalCreateServer, this, args);
  server.on("listening", () => {
    const address = server.address();
    if (!address || typeof address === "string") return;
    // A wildcard bind also accepts loopback. Never connect to a nonlocal host.
    const host =
      address.address === "::" || address.family === "IPv6"
        ? "[::1]"
        : "127.0.0.1";
    const manifest = {
      name,
      url: `http://${host}:${address.port}`,
      token,
      pid: process.pid,
    };
    const temporary = `${manifestPath}.${process.pid}.${token}.tmp`;
    try {
      fs.mkdirSync(runtime, { recursive: true, mode: 0o700 });
      fs.writeFileSync(temporary, `${JSON.stringify(manifest, null, 2)}\n`, {
        mode: 0o600,
      });
      fs.renameSync(temporary, manifestPath);
      published = true;
    } catch {
      console.error(
        `[service-control] ${name}: cannot publish runtime manifest; stop command unavailable.`,
      );
      if (
        path.isAbsolute(temporary) &&
        path.dirname(temporary) === runtime &&
        path.basename(temporary) === `${name}.json.${process.pid}.${token}.tmp`
      ) {
        try {
          fs.unlinkSync(temporary);
        } catch {}
      }
    }
  });
  return server;
};
// The shared builtin object is patched once by require's cache; update named ESM
// imports as well. Other requests keep their original callback and `this`.
syncBuiltinESMExports();
