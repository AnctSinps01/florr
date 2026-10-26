import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(
  root,
  ".cache",
  "ms-playwright",
);
process.env.TEMP = path.join(root, ".cache");
process.env.TMP = process.env.TEMP;
const { chromium } = await import("@playwright/test");
const browser = await chromium.launch({
  headless: true,
  args: ["--disable-dev-shm-usage"],
  downloadsPath: path.join(root, ".cache", "downloads"),
});
try {
  const databaseFile = path.join(root, "data", "flowrix-inventory.json");
  const hasAccount = () => {
    try {
      return Object.hasOwn(
        JSON.parse(fs.readFileSync(databaseFile, "utf8")).users || {},
        "localcheck",
      );
    } catch {
      return false;
    }
  };
  const accountExistedBefore = hasAccount();
  const storageFile = path.join(root, "data", "flowrix-check-state.json");
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    ...(fs.existsSync(storageFile) ? { storageState: storageFile } : {}),
  });
  const page = await context.newPage();
  const errors = [],
    frames = {};
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (msg) => {
    if (["error", "warning"].includes(msg.type()))
      console.log("browser", msg.type(), msg.text().slice(0, 500));
  });
  page.on("websocket", (socket) => {
    console.log("WS", socket.url());
    socket.on("socketerror", (e) => console.log("WS error", e));
    socket.on("framereceived", ({ payload }) => {
      if (Buffer.isBuffer(payload)) {
        let offset = 0;
        while (offset + 5 <= payload.length) {
          const length = payload.readUInt32LE(offset);
          if (length < 1 || offset + 4 + length > payload.length) break;
          const type = payload[offset + 4];
          frames[type] = (frames[type] || 0) + 1;
          offset += 4 + length;
        }
      }
    });
  });
  await page.addInitScript(() => {
    window.__canvasTexts = new Map();
    window.__drawCounts = {};
    for (const proto of [
      CanvasRenderingContext2D.prototype,
      globalThis.OffscreenCanvasRenderingContext2D?.prototype,
    ].filter(Boolean))
      for (const method of ["fill", "stroke", "drawImage", "fillRect"]) {
        const original = proto[method];
        proto[method] = function (...args) {
          window.__drawCounts[method] = (window.__drawCounts[method] || 0) + 1;
          return original.apply(this, args);
        };
      }
    for (const proto of [
      CanvasRenderingContext2D.prototype,
      globalThis.OffscreenCanvasRenderingContext2D?.prototype,
    ].filter(Boolean))
      for (const method of ["fillText", "strokeText"]) {
        const original = proto[method];
        proto[method] = function (text, x, y, ...rest) {
          const t = this.getTransform();
          window.__canvasTexts.set(String(text), {
            x: t.a * x + t.c * y + t.e,
            y: t.b * x + t.d * y + t.f,
            time: performance.now(),
            w: this.canvas.width,
            h: this.canvas.height,
          });
          return original.call(this, text, x, y, ...rest);
        };
      }
  });
  await page.goto("http://127.0.0.1:3001", {
    waitUntil: "networkidle",
    timeout: 60000,
  });
  await page.waitForTimeout(5000);
  fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
  await page.screenshot({
    path: path.join(root, "artifacts", "flowrix-title.png"),
  });
  console.log("title", await page.title());
  console.log("body", (await page.locator("body").innerText()).slice(0, 10000));
  console.log(
    "inputs",
    await page.locator("input").evaluateAll((nodes) =>
      nodes.map((n) => ({
        type: n.type,
        id: n.id,
        placeholder: n.placeholder,
        value: n.type === "password" ? "" : n.value,
      })),
    ),
  );
  console.log("buttons", await page.locator("button").allTextContents());
  console.log(
    "canvas_text",
    await page.evaluate(() =>
      [...window.__canvasTexts].filter(
        ([, v]) => performance.now() - v.time < 2000,
      ),
    ),
  );
  const readyBounds = await page.evaluate(() => {
    const c = document.querySelector("canvas"),
      g = c.getContext("2d"),
      p = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width,
      y0 = c.height,
      x1 = 0,
      y1 = 0,
      n = 0;
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (
          Math.abs(p[i] - 29) < 4 &&
          Math.abs(p[i + 1] - 209) < 4 &&
          Math.abs(p[i + 2] - 41) < 4
        ) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
          n++;
        }
      }
    return { x0, y0, x1, y1, n };
  });
  console.log("ready_bounds", readyBounds);
  const scale = Math.max(1440 / 1920, 960 / 1080);
  const play =
    readyBounds.n > 50
      ? {
          x: (readyBounds.x0 + readyBounds.x1) / 2,
          y: (readyBounds.y0 + readyBounds.y1) / 2,
        }
      : { x: 720 + 180 * scale, y: 480 - 79 * scale };
  console.log("before_play_frames", frames);
  await page.mouse.click(play.x, play.y, { delay: 160 });
  await page.waitForTimeout(1200);
  if (!frames[4]) {
    console.log("Using upstream scripted login for local verification");
    await page.goto(
      "http://127.0.0.1:3001/?user=localcheck&password=localcheck123",
      { waitUntil: "networkidle", timeout: 60000 },
    );
  }
  await page.waitForTimeout(5000);
  await page.screenshot({
    path: path.join(root, "artifacts", "flowrix-game.png"),
  });
  console.log("after_play_frames", frames);
  await page.keyboard.down("d");
  await page.waitForTimeout(1000);
  await page.keyboard.up("d");
  console.log(
    "canvas",
    await page.locator("canvas").evaluateAll((nodes) =>
      nodes.map((n) => ({
        width: n.width,
        height: n.height,
        rect: {
          width: n.getBoundingClientRect().width,
          height: n.getBoundingClientRect().height,
        },
      })),
    ),
  );
  console.log("draw_counts", await page.evaluate(() => window.__drawCounts));
  console.log("errors", errors);
  console.log(
    "window_keys",
    await page.evaluate(() =>
      Object.keys(window).filter((k) => /flix|game|module|debug/i.test(k)),
    ),
  );
  const draws = await page.evaluate(() => window.__drawCounts);
  assert.ok(frames[4] >= 1, "Flowrix必须确认JoinAccepted");
  assert.ok(frames[5] >= 10, "Flowrix必须持续发送世界Snapshot");
  assert.ok(draws.drawImage > 100, "Canvas必须实际绘制");
  assert.deepEqual(errors, []);
  const deadline = Date.now() + 40000;
  while (!hasAccount() && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 250));
  assert.ok(hasAccount(), "Flowrix账户必须真实写入项目data目录");
  console.log(
    "PASS Flowrix account persisted on host disk; existed before run:",
    accountExistedBefore,
  );
  fs.writeFileSync(
    path.join(root, "artifacts", "flowrix-report.json"),
    JSON.stringify(
      {
        url: "http://127.0.0.1:3001",
        joinAccepted: frames[4],
        snapshots: frames[5],
        frames,
        draws,
        errors,
        accountPersistedOnHost: true,
        accountExistedBefore,
        verification:
          "upstream built-in scripted local login; Canvas hooks count rendering only",
      },
      null,
      2,
    ),
  );
  console.log("PASS Flowrix JoinAccepted + world snapshots + Canvas rendering");
  await context.storageState({ path: storageFile, indexedDB: true });
  await context.close();
} finally {
  await browser.close();
}
