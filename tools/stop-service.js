import fs from "node:fs/promises";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const root = path.resolve(import.meta.dirname, "..");
const endpoint = "/__local/control/stop";
const labels = { garden: "花间", flowrix: "Flowrix" };

export async function stopService(name, { timeout = 15000, expectedPid } = {}) {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(name || "")) {
    throw new Error("服务名称无效；请使用 garden 或 flowrix。");
  }
  const label = labels[name] || name;
  const manifestPath = path.join(root, ".runtime", `${name}.json`);
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(
        `${label} 未运行，或当前实例尚未使用新版启动脚本；没有可用的停服记录。`,
      );
    }
    throw new Error(`${label} 的停服记录无法读取；没有发送请求。`);
  }
  if (expectedPid !== undefined && manifest.pid !== expectedPid) {
    throw new Error(`${label} 的停服记录属于另一实例；没有发送请求。`);
  }
  let url;
  try {
    url = new URL(manifest.url);
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    const loopback =
      hostname === "::1" ||
      (net.isIP(hostname) === 4 && hostname.startsWith("127."));
    if (
      manifest.name !== name ||
      !/^[a-f0-9]{64}$/.test(manifest.token) ||
      url.protocol !== "http:" ||
      !loopback ||
      !url.port ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error("invalid manifest");
    }
  } catch {
    throw new Error(`${label} 的停服记录无效；没有发送请求。`);
  }
  await new Promise((resolve, reject) => {
    const request = http.request(
      new URL(endpoint, url),
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${manifest.token}`,
          Connection: "close",
          "Content-Length": "0",
        },
        agent: false,
      },
      (response) => {
        response.resume();
        if (response.statusCode === 202) resolve();
        else
          reject(
            new Error(
              `${label} 拒绝停服请求（HTTP ${response.statusCode}）；未确认保存或退出。`,
            ),
          );
      },
    );
    request.setTimeout(5000, () => request.destroy(new Error("timeout")));
    request.on("error", () =>
      reject(
        new Error(
          `${label} 未运行或本机控制入口无法连接；停服记录可能已过期。没有强制结束任何进程。`,
        ),
      ),
    );
    request.end();
  });
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const current = JSON.parse(await fs.readFile(manifestPath, "utf8"));
      // An immediate restart may already have published a different instance.
      if (current.token !== manifest.token) return;
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw new Error(`${label} 已收到保存退出请求，但无法确认退出。`);
    }
    await delay(100);
  }
  throw new Error(
    `${label} 已收到保存退出请求，等待 ${timeout / 1000} 秒仍未确认退出；请检查服务日志。没有强制结束任何进程。`,
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const name = process.argv[2];
  if (!Object.hasOwn(labels, name) || process.argv.length !== 3) {
    console.error("用法：node tools/stop-service.js garden|flowrix");
    process.exitCode = 1;
  } else {
    try {
      await stopService(name);
      console.log(
        `${labels[name]} 已完成优雅退出；服务的退出处理会先保存存档。`,
      );
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
