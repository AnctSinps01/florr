// Keep the upstream prebuilt server local without changing its generated files.
// Emscripten's FS recognizes POSIX separators; Windows NODEFS also accepts them.
// Upstream resolves --db through Node path.resolve before mounting that directory.
// Backslashes would create unrelated MEMFS names, silently discarding saves.
if (process.platform === "win32") {
  const path = require("node:path");
  const resolve = path.resolve;
  const dbFlag = process.argv.indexOf("--db");
  const database = resolve(
    dbFlag >= 0 ? process.argv[dbFlag + 1] : "inventory.json",
  );
  path.resolve = function (...parts) {
    const result = resolve.apply(this, parts);
    return result === database
      ? result.split(String.fromCharCode(92)).join("/")
      : result;
  };
}
const net = require("node:net");
const original = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args) {
  if (typeof args[0] === "number") {
    if (typeof args[1] === "string") args[1] = "127.0.0.1";
    else args.splice(1, 0, "127.0.0.1");
  } else if (args[0] && typeof args[0] === "object" && "port" in args[0]) {
    args[0] = { ...args[0], host: "127.0.0.1" };
  }
  return original.apply(this, args);
};
require("./service-control.cjs");
