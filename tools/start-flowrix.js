import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { stopService } from "./stop-service.js";
const root = path.resolve(import.meta.dirname, "..");
const upstream = path.join(root, "upstream", "flowrix");
const port = Number(process.env.FLOWRIX_PORT) || 3001;
if (!fs.existsSync(path.join(upstream, "dist", "server.wasm"))) {
  console.error("缺少 Flowrix 预编译产物，请按 README 下载 upstream/flowrix。");
  process.exit(1);
}
fs.mkdirSync(path.join(root, "data"), { recursive: true });
console.log(
  `Flowrix 本地版：http://127.0.0.1:${port}\n来源 https://github.com/flowrix-io/florr_clone · AGPL-3.0-or-later`,
);
const child = spawn(
  process.execPath,
  [
    "--require",
    path.join(root, "tools", "loopback.cjs"),
    "dist/server.js",
    "--port",
    String(port),
    "--db",
    path.join(root, "data", "flowrix-inventory.json"),
    "--web-root",
    "dist",
  ],
  {
    cwd: upstream,
    stdio: "inherit",
    env: {
      ...process.env,
      SERVICE_CONTROL_NAME: "flowrix",
      TEMP: path.join(root, ".cache"),
      TMP: path.join(root, ".cache"),
    },
  },
);
child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code ?? 0;
});
let stopPending = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    if (stopPending || child.exitCode !== null || child.signalCode !== null)
      return;
    stopPending = true;
    try {
      // Windows child.kill(SIGTERM) terminates Node before its save handler runs.
      await stopService("flowrix", { expectedPid: child.pid });
    } catch (error) {
      if (child.exitCode === null && child.signalCode === null) {
        console.error(error.message);
        console.error(
          "请等待启动完成后运行 npm run stop:flowrix；没有强制结束子进程。",
        );
      }
    } finally {
      stopPending = false;
    }
  });
}
