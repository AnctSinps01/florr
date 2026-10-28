import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createGameServer } from "../server/index.js";

export const root = path.resolve(import.meta.dirname, "..");
export const artifacts = path.join(root, "artifacts");
export async function nextFrame(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
export function intersection(r) {
  const x = Math.max(r.x, r.clip?.x ?? r.x), y = Math.max(r.y, r.clip?.y ?? r.y);
  const right = Math.min(r.x + r.w, r.clip ? r.clip.x + r.clip.w : Infinity);
  const bottom = Math.min(r.y + r.h, r.clip ? r.clip.y + r.clip.h : Infinity);
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}
export async function region(page, id) {
  await nextFrame(page);
  await page.waitForFunction((id) => window.__florrDebug?.ui.hitRegions.some((r) => r.id === id && (!r.clip || Math.min(r.y + r.h, r.clip.y + r.clip.h) > Math.max(r.y, r.clip.y))), id);
  const r = await page.evaluate((id) => window.__florrDebug.ui.hitRegions.find((r) => r.id === id), id);
  const visible = intersection(r);
  assert.ok(visible.w > 0 && visible.h > 0, `${id}: clipped out`);
  return { ...r, point: { x: visible.x + visible.w / 2, y: visible.y + visible.h / 2 }, visible };
}
export async function click(page, id, options = {}) {
  // Panels slide every frame. A region from their first visible frame is already
  // stale when the mouse event arrives; wait for the existing motion to settle.
  await nextFrame(page);
  await page.waitForFunction(() => Object.values(window.__florrDebug.ui.panelMotion)
    .every(value => value === 0 || value === 1));
  const r = await region(page, id);
  assert.ok(!r.disabled, `${id}: disabled`);
  await page.mouse.click(r.point.x, r.point.y, options);
  await nextFrame(page);
}
export async function maybeClose(page, id) {
  await nextFrame(page);
  if (await page.evaluate((id) => window.__florrDebug.ui.hitRegions.some((r) => r.id === id), id)) await click(page, id);
}
export async function touchSession(page) { return page.context().newCDPSession(page); }
export async function touch(cdp, type, point) {
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [{ id: 1, x: point.x, y: point.y, radiusX: 3, radiusY: 3, force: 1 }] : [] });
}
export async function tap(page, cdp, id) {
  const r = await region(page, id);
  assert.ok(!r.disabled, `${id}: disabled`);
  await touch(cdp, "touchStart", r.point);
  await touch(cdp, "touchEnd");
  await nextFrame(page);
}
export async function drag(page, source, destination, { cdp, offset = {}, hold = 0, beforeRelease } = {}) {
  const from = (await region(page, source)).point;
  const to = typeof destination === "string" ? (await region(page, destination)).point : destination;
  const end = { x: to.x + (offset.x || 0), y: to.y + (offset.y || 0) };
  if (cdp) await touch(cdp, "touchStart", from);
  else { await page.mouse.move(from.x, from.y); await page.mouse.down(); }
  if (hold) await page.waitForTimeout(hold);
  for (let i = 1; i <= 8; i++) {
    const p = { x: from.x + (end.x - from.x) * i / 8, y: from.y + (end.y - from.y) * i / 8 };
    if (cdp) await touch(cdp, "touchMove", p);
    else await page.mouse.move(p.x, p.y);
    await nextFrame(page);
  }
  assert.ok(await page.evaluate(() => !!window.__florrDebug.ui.drag?.active), `${source}: expected active real pointer drag`);
  if (beforeRelease) await beforeRelease();
  if (cdp) await touch(cdp, "touchEnd"); else await page.mouse.up();
  await nextFrame(page);
}
export async function scroll(page, delta, { cdp, area: areaName = "inventory" } = {}) {
  await nextFrame(page);
  const area = await page.evaluate((name) => ({ value: window.__florrDebug.ui.scroll[name], ...window.__florrDebug.ui.scrollAreas[name] }), areaName);
  assert.ok(area?.max > 0, `${areaName} should scroll`);
  if (!cdp) {
    await page.mouse.move(area.x + area.w / 2, area.y + area.h / 2);
    await page.mouse.wheel(0, delta);
  } else if (Math.abs(delta) >= 10000) {
    const thumb = await region(page, `${areaName}-scrollbar`);
    await touch(cdp, "touchStart", thumb.point);
    await touch(cdp, "touchMove", { x: thumb.point.x, y: thumb.point.y + Math.sign(delta) * area.h });
    await touch(cdp, "touchEnd");
  } else {
    const travel = Math.min(Math.max(12, area.h - 8), Math.abs(delta));
    const x = area.x + area.w / 2;
    const start = delta > 0 ? area.y + area.h - 3 : area.y + 3;
    await touch(cdp, "touchStart", { x, y: start });
    for (let i = 1; i <= 6; i++) await touch(cdp, "touchMove", { x, y: start - Math.sign(delta) * travel * i / 6 });
    await touch(cdp, "touchEnd");
  }
  await nextFrame(page);
}
export async function findCard(page, id, options = {}) {
  const areaName = options.area || "inventory";
  for (let i = 0; i < 120; i++) {
    const found = await page.evaluate((id) => window.__florrDebug.ui.hitRegions.some((r) => r.id === id && Math.min(r.y + r.h, r.clip.y + r.clip.h) - Math.max(r.y, r.clip.y) >= Math.min(16, r.clip.h * 0.6)), id);
    if (found) return region(page, id);
    const s = await page.evaluate((name) => ({ value: window.__florrDebug.ui.scroll[name], ...window.__florrDebug.ui.scrollAreas[name] }), areaName);
    if (i === 0 && s.value > 0) await scroll(page, -100000, { ...options, area: areaName });
    else await scroll(page, Math.max(12, s.h * 0.65), { ...options, area: areaName });
  }
  throw new Error(`Could not reveal ${id} with real scrolling in ${areaName}`);
}
export async function join(page, name) {
  if (name) await page.locator("#nameInput").fill(name);
  await page.locator("#startBtn").click();
  await page.waitForFunction(() => window.__florrDebug?.state.joined && window.__florrDebug?.player?.alive);
  await nextFrame(page);
}
export async function startSession(label) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(root, ".cache", "ms-playwright");
  process.env.TEMP = path.join(root, ".cache");
  process.env.TMP = process.env.TEMP;
  const { chromium } = await import("@playwright/test");
  fs.mkdirSync(artifacts, { recursive: true });
  const dataDir = path.join(root, "tests", `.canvas-check-${randomUUID()}`);
  const app = createGameServer({ dataDir, port: 0 });
  let browser;
  const contexts = [], errors = [], checks = [];
  try {
    const address = await app.listen();
    browser = await chromium.launch({ headless: true, downloadsPath: path.join(root, ".cache", "downloads") });
    const url = `http://127.0.0.1:${address.port}`;
    return { app, browser, url, errors, checks,
      pass(text) { checks.push(text); console.log("PASS", text); },
      async context(options = {}, token) {
        const c = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, ...options });
        contexts.push(c);
        if (token) await c.addInitScript((token) => localStorage.setItem("florr-token", token), token);
        const page = await c.newPage();
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
        await page.goto(url);
        return { c, page };
      },
      report(extra = {}) {
        const report = { passed: checks.length, checks, errors, ...extra };
        fs.writeFileSync(path.join(artifacts, `${label}-report.json`), JSON.stringify(report, null, 2));
        console.log(JSON.stringify({ ...report, pixels: report.pixels?.map((row) => ({ viewport: row.viewport, cards: row.cards.length })) }, null, 2));
      },
      async close() {
        for (const c of contexts) await c.close().catch(() => {});
        await browser.close();
        await app.close();
        const target = path.resolve(dataDir), parent = path.resolve(root, "tests");
        assert.equal(path.dirname(target), parent, "isolated fixture parent");
        assert.ok(path.basename(target).startsWith(".canvas-check-"), "isolated fixture prefix");
        fs.rmSync(target, { recursive: true, force: true });
      },
    };
  } catch (error) {
    if (browser) await browser.close();
    await app.close();
    const target = path.resolve(dataDir);
    if (path.dirname(target) === path.resolve(root, "tests") && path.basename(target).startsWith(".canvas-check-")) fs.rmSync(target, { recursive: true, force: true });
    throw error;
  }
}
