import assert from "node:assert/strict";
import path from "node:path";
import { freshProfile } from "../server/store.js";
import { PETALS, RARITIES } from "../shared/catalog.js";
import {
  startSession,
  join,
  click,
  nextFrame,
  region,
  artifacts,
} from "./canvas-test-utils.js";
import { PANEL_ART } from "../public/ui-config.js";
const session = await startSession("chat-layout");
const { app, pass } = session,
  layouts = [];
const overlap = (a, b) =>
  Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) + 0.01 &&
  Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y) + 0.01;
async function check(page, n, state) {
  await page.waitForFunction(() => Object.values(window.__florrDebug.ui.panelMotion)
    .every(value => value === 0 || value === 1));
  await nextFrame(page);
  const data = await page.evaluate(() => {
    const ui = window.__florrDebug.ui,
      regions = ui.hitRegions;
    const input = document.getElementById("chatInput"),
      bounds = input.getBoundingClientRect();
    return {
      w: innerWidth,
      h: innerHeight,
      regions,
      bounds: { x: bounds.x, y: bounds.y, w: bounds.width, h: bounds.height },
      bottom: ui.bottom,
      craft: regions.find((r) => r.id === "craftBtn"),
      craftPanel: window.__florrDebug.uiState.panels.craft ? ui.panels.craft : null,
      chatOpen: window.__florrDebug.uiState.visibility.chatForm,
    };
  });
  const chat = data.regions.filter((r) =>
    ["chatBtn", "chatInput", "sendChat", "chatLog", "chat-scrollbar"].includes(
      r.id,
    ),
  );
  const slots = data.regions.filter((r) => r.kind === "slot");
  assert.equal(slots.length, 2 * n);
  const controls = chat.filter(
    (r) => r.id !== "chatLog" && r.id !== "chat-scrollbar",
  );
  for (const r of [...slots, ...chat]) {
    assert.ok(
      r.x >= 0 &&
        r.y >= 0 &&
        r.x + r.w <= data.w + 0.01 &&
        r.y + r.h <= data.h + 0.01,
      `${state}/${r.id} fits`,
    );
  }
  const anchor = controls.find(
    (r) => r.id === "chatInput" || r.id === "chatBtn",
  );
  assert.ok(anchor, `${state} has a chat anchor`);
  assert.equal(anchor.id, data.chatOpen ? "chatInput" : "chatBtn");
  assert.equal(anchor.x, PANEL_ART.chat.x);
  assert.equal(
    Math.round(data.h - anchor.y - anchor.h),
    PANEL_ART.chat.bottom,
    `${state} chat bottom follows configuration`,
  );
  for (const a of slots)
    for (const b of chat)
      assert.ok(!overlap(a, b), `${state} ${a.id} overlaps ${b.id}`);
  for (const a of [...controls, ...slots]) {
    const x = a.x + a.w / 2,
      y = a.y + a.h / 2;
    const top = await page.evaluate(
      ({ x, y }) =>
        [...window.__florrDebug.ui.hitRegions]
          .reverse()
          .find(
            (r) =>
              x >= r.x &&
              x <= r.x + r.w &&
              y >= r.y &&
              y <= r.y + r.h &&
              (!r.clip ||
                (x >= r.clip.x &&
                  x <= r.clip.x + r.clip.w &&
                  y >= r.clip.y &&
                  y <= r.clip.y + r.clip.h)),
          )?.id,
      { x, y },
    );
    const panel = data.craftPanel;
    if (panel && x >= panel.x && x <= panel.x + panel.w && y >= panel.y && y <= panel.y + panel.h) {
      assert.ok(["craft-panel", "craftBtn", "craftPreview", "closeCraft", "craft-scrollbar"].includes(top) || top?.startsWith("craft-cell-"),
        `${state} craft panel owns covered ${a.id}: ${top}`);
    } else assert.equal(top, a.id, `${state} control ${a.id} top hit`);
  }
  if (anchor.id === "chatInput")
    for (const k of ["x", "y", "w", "h"])
      assert.ok(
        Math.abs(anchor[k] - data.bounds[k]) < 0.1,
        `${state} native input ${k}`,
      );
  if (data.craft) {
    for (const a of slots)
      assert.ok(
        !overlap(a, data.craft),
        `${state} craft does not cover equipment`,
      );
    for (const a of controls)
      assert.ok(!overlap(a, data.craft), `${state} craft does not cover input`);
    const c = data.craft, panel = data.craftPanel;
    assert.ok(panel, `${state} craft button belongs to the craft panel`);
    assert.ok(c.x >= panel.x && c.y >= panel.y && c.x + c.w <= panel.x + panel.w && c.y + c.h <= panel.y + panel.h,
      `${state} craft action stays inside its panel`);
    assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.w <= data.w + 0.01 && panel.y + panel.h <= data.h + 0.01,
      `${state} craft panel fits`);
  }
  layouts.push({
    viewport: `${data.w}x${data.h}`,
    n,
    state,
    chat: anchor,
    log: chat.find((r) => r.id === "chatLog"),
    equipment: data.bottom.equipment,
    stacked: data.bottom.stacked,
  });
}
try {
  for (const [width, height] of [
    [1440, 960],
    [390, 844],
    [390, 520],
    [760, 480],
  ])
    for (const n of [5, 10]) {
      const profile = freshProfile("聊天布局");
      profile.level = n === 10 ? 31 : 1;
      profile.inventory = Object.fromEntries(
        Object.keys(PETALS).flatMap((type) =>
          RARITIES.map((_, rarity) => [`${type}:${rarity}`, 20]),
        ),
      );
      profile.loadout = Array.from({ length: n }, () => ({
        type: "basic",
        rarity: 0,
      }));
      profile.reserve = Array.from({ length: n }, () => ({
        type: "rose",
        rarity: 0,
      }));
      const token = app.store.acquire("", profile.name).token;
      app.store.records.set(token, profile);
      const { page, c } = await session.context(
        {
          viewport: { width, height },
          hasTouch: width < 700,
          isMobile: width < 700,
        },
        token,
      );
      await join(page);
      assert.equal(await page.evaluate(() => window.__florrDebug.uiState.visibility.chatForm), false);
      await check(page, n, "closed-empty");
      await click(page, "chatBtn");
      await check(page, n, "open-empty");
      const equipmentBeforeTyping = await page.evaluate(() => {
        const { loadout, reserve } = window.__florrDebug.state.profile;
        return { loadout, reserve };
      });
      await page.locator("#chatInput").fill("0123456789");
      await page.keyboard.press("Digit0");
      assert.deepEqual(await page.evaluate(() => {
        const { loadout, reserve } = window.__florrDebug.state.profile;
        return { loadout, reserve };
      }), equipmentBeforeTyping, "typing digits leaves both equipment banks unchanged");
      assert.equal(await page.evaluate(() => window.__florrDebug.pendingCommands.some(entry => entry.command === "swap")), false);
      await page.keyboard.press("Escape");
      await check(page, n, "escape-closed");
      for (let i = 0; i < 12; i++)
        app.world.emit({
          type: "chat",
          name: "消息" + i,
          text: "左下角聊天验收：消息向上延伸，滚动与输入均可用。",
        });
      await page.waitForFunction(
        () => document.getElementById("chatLog").children.length >= 12,
      );
      await check(page, n, "closed-log");
      await click(page, "chatBtn");
      await check(page, n, "open-log");
      const log = await region(page, "chatLog");
      await page.mouse.move(log.point.x, log.point.y);
      await page.mouse.wheel(0, -1000);
      await nextFrame(page);
      assert.ok(
        await page.evaluate(
          () =>
            window.__florrDebug.ui.scroll.chat <
            window.__florrDebug.ui.scrollAreas.chat.max,
        ),
        "chat log real wheel scroll",
      );
      const cdp = await c.newCDPSession(page);
      const rowsBeforeComposition = await page.evaluate(() => window.__florrDebug.uiState.chatRows.length);
      await cdp.send("Input.imeSetComposition", {
        text: "输入法0",
        selectionStart: 4,
        selectionEnd: 4,
      });
      assert.ok(
        await page.evaluate(() =>
          document.getElementById("chatInput").value.includes("输入法0"),
        ),
      );
      await page.keyboard.press("Enter");
      await nextFrame(page);
      assert.equal(await page.evaluate(() => window.__florrDebug.uiState.chatRows.length), rowsBeforeComposition,
        "Enter during IME composition does not submit a message");
      assert.equal(await page.evaluate(() => window.__florrDebug.uiState.visibility.chatForm), true);
      await cdp.send("Input.insertText", { text: "输入法0" });
      await cdp.detach();
      await page.locator("#chatInput").fill(`左下消息-${width}-${n}`);
      await click(page, "sendChat");
      await page.waitForFunction(
        (text) => document.getElementById("chatLog").textContent.includes(text),
        `左下消息-${width}-${n}`,
      );
      assert.equal(await page.evaluate(() => window.__florrDebug.uiState.visibility.chatForm), false);
      await page.keyboard.press("c");
      await page.waitForFunction(() => window.__florrDebug.uiState.panels.craft);
      assert.equal((await region(page, "craftBtn")).disabled, true);
      const inventoryBeforeStage = await page.evaluate(() => window.__florrDebug.state.profile.inventory);
      await click(page, "craft-cell-basic-0");
      assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().craftMaterial?.count), 5);
      assert.deepEqual(await page.evaluate(() => window.__florrDebug.state.profile.inventory), inventoryBeforeStage,
        "staging does not consume inventory");
      await page.keyboard.press("Enter");
      await check(page, n, "craft-open-chat");
      await page.screenshot({
        path: path.join(artifacts, `chat-bottom-${width}x${height}-${n}.png`),
      });
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => window.__florrDebug.uiState.panels.craft), true,
        "Escape in the chat input closes chat while preserving the craft panel");
      await click(page, "closeCraft");
      assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().craftMaterial), null);
      await check(page, n, "closed-after-craft");
      pass(
        `${width}x${height}/${n}槽：聊天锚点遵循配置、输入同步、数字键隔离、滚动/IME与工坊暂存及覆盖命中均通过`,
      );
      await c.close();
    }
  assert.deepEqual(session.errors, []);
  session.report({ status: "passed", layouts });
} finally {
  await session.close();
}
