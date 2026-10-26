import assert from "node:assert/strict";
import path from "node:path";
import { artifacts, startSession, join, click, region, drag, findCard, nextFrame, touchSession, tap } from "./canvas-test-utils.js";
import { checkCanvasEffects } from "./canvas-effects-check.js";

const session = await startSession("canvas-v3");
const { app, pass, errors } = session;
let page;
const screenshots = [], wire = [];
const snapshotProfile = p => structuredClone({ inventory: p.profile.inventory, loadout: p.profile.loadout, reserve: p.profile.reserve });
const waitIdle = async page => {
  await page.waitForFunction(() => !window.__florrDebug.ui.pendingMove && !window.__florrDebug.ui.drag);
  await nextFrame(page);
};
try {
  ({ page } = await session.context());
  page.on("websocket", socket => socket.on("framereceived", ({ payload }) => {
    try { wire.push(JSON.parse(String(payload))); } catch {}
  }));
  await join(page, "新界面审查");
  assert.equal(await page.evaluate(() => document.getElementById("helpPanel").classList.contains("hidden")), true);
  const p = app.world.players.get(await page.evaluate(() => window.__florrDebug.state.id));
  app.world.mobs.clear();
  p.profile.inventory = { "basic:0": 13, "basic:1": 2, "rose:0": 1, "rock:0": 1, "rock:1": 1 };
  p.profile.loadout = [{ type: "rock", rarity: 0 }, { type: "basic", rarity: 0 }, null, null, null];
  p.profile.reserve = [{ type: "rock", rarity: 1 }, null, null, null, null];
  app.world.rebuildPetals(p, true);
  app.world.profile(p);
  await page.waitForFunction(() => window.__florrDebug.state.profile.inventory["rose:0"] === 1);
  await page.keyboard.press("b");
  await region(page, "inventoryLayout");
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().inventoryExpanded), false);
  await region(page, "empty-petal-rock");
  await click(page, "petal-basic-1");
  await region(page, "rarity-choice-basic-0");
  await click(page, "rarity-choice-basic-0");
  await region(page, "petal-basic-0");
  pass("默认堆叠背包：同类一格、已装备完灰占位、稀有度浮层选择后顶卡切换");

  const beforeMove = snapshotProfile(p);
  let softDrag = null;
  await drag(page, "petal-basic-0", "slot-2", { beforeRelease: async () => {
    softDrag = await page.evaluate(() => {
      const d = window.__florrDebug.ui.drag;
      return { lag: Math.hypot(d.x - d.pointerX, d.y - d.pointerY), active: d.active };
    });
  }});
  await waitIdle(page);
  await page.waitForFunction(() => window.__florrDebug.state.profile.loadout[2]?.type === "basic");
  assert.equal(p.profile.loadout[2]?.type, "basic");
  assert.deepEqual(p.profile.inventory, beforeMove.inventory);
  assert.ok(softDrag.active && softDrag.lag > 0.01 && softDrag.lag < 120, JSON.stringify(softDrag));
  const ack = wire.find(message => message.type === "moveResult" && message.ok);
  assert.ok(ack?.requestId && ack.profile?.loadout[2]?.type === "basic", "wire acknowledgment carries request id and authoritative profile");
  pass("真实指针软拖拽装备成功，库存守恒，moveResult带requestId与权威profile");

  await click(page, "inventoryLayout");
  await page.waitForFunction(() => window.__florrDebug.ui.getState().inventoryExpanded);
  const allEquippedAbsent = await page.evaluate(() => !window.__florrDebug.ui.hitRegions.some(r => r.id === "empty-petal-rock" || r.id.startsWith("petal-rock-")));
  assert.ok(allEquippedAbsent);
  const card = await region(page, "petal-basic-1"), main = await region(page, "slot-0"), reserve = await region(page, "reserve-slot-0");
  assert.equal(card.w, main.w);
  assert.ok(Math.abs(reserve.w / main.w - 0.76) < 0.001);
  const beforeRose = (await region(page, "petal-rose-0")).visible;
  await drag(page, "petal-rose-0", "reserve-slot-1", { beforeRelease: async () => {
    assert.equal(await page.evaluate(() => window.__florrDebug.ui.hitRegions.some(r => r.id === "petal-rose-0")), false, "last free copy disappears during lift");
  }});
  await waitIdle(page);
  await page.waitForFunction(() => window.__florrDebug.state.profile.reserve[1]?.type === "rose");
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.hitRegions.some(r => r.id === "petal-rose-0")), false);
  pass("展开模式过滤零空闲库存、抬起最后卡片立即补位、卡片等主槽尺寸且副槽为0.76");

  const beforeReject = snapshotProfile(p), originalMove = app.world.movePetal;
  const rejectedBefore = wire.filter(message => message.type === "moveResult" && !message.ok).length;
  await drag(page, "petal-basic-1", "slot-3", { beforeRelease: async () => {
    app.world.movePetal = function () { this.movePetal = originalMove; return "隔离测试：服务器拒绝移动"; };
  }});
  await waitIdle(page);
  assert.deepEqual(snapshotProfile(p), beforeReject);
  assert.ok(wire.filter(message => message.type === "moveResult" && !message.ok).length > rejectedBefore);
  assert.equal(await page.evaluate(() => window.__florrDebug.state.profile.loadout[3]), null);
  assert.ok(await page.evaluate(() => window.__florrDebug.ui.returnAnimations.length > 0));
  pass("真实服务器拒绝move后界面回退且双bank/库存保持权威状态");

  await page.keyboard.press("1");
  await page.waitForFunction(() => window.__florrDebug.state.profile.loadout[0]?.rarity === 1);
  await page.waitForTimeout(350);
  assert.equal(p.profile.reserve[0].rarity, 0);
  assert.ok(await page.evaluate(() => window.__florrDebug.ui.swapAnimations.length === 0));
  pass("数字快捷键交换主副槽，权威结果一致且交换动画按时结束");

  for (const [key, panel, craft] of [["c", "inventoryPanel", true], ["h", "helpPanel"], ["o", "settingsModal"], ["b", "inventoryPanel", false]]) {
    await page.keyboard.press(key);
    await nextFrame(page);
    const state = await page.evaluate(() => ({ visible: ["inventoryPanel", "helpPanel", "settingsModal"].filter(id => !document.getElementById(id).classList.contains("hidden")), craft: window.__florrDebug.ui.getState().craftMode }));
    assert.deepEqual(state.visible, [panel]);
    if (craft !== undefined) assert.equal(state.craft, craft);
  }
  pass("B/C/H/O打开对应且互斥的Canvas面板");

  // Actual Shift-click sends all:true; materials include copies reserved in both banks.
  p.profile.inventory["basic:0"] = 28;
  app.world.profile(p);
  await page.waitForFunction(() => window.__florrDebug.state.profile.inventory["basic:0"] === 28);
  await page.keyboard.press("c");
  await page.waitForTimeout(250);
  await click(page, "petal-basic-0");
  await page.keyboard.down("Shift");
  await click(page, "craftBtn");
  await page.keyboard.up("Shift");
  await page.waitForFunction(() => !window.__florrDebug.ui.getState().craftPending && window.__florrDebug.state.profile.inventory["basic:0"] < 7);
  const craftEvent = wire.flatMap(message => message.type === "events" ? message.events : []).find(event => event.type === "craft" && event.all);
  assert.equal(craftEvent?.attempts, 5);
  assert.equal(app.world.available(p, "basic", 0), 1);
  pass("真实Shift点击合成全部，批量次数正确且装备材料受到保护");

  const saved = snapshotProfile(p), token = await page.evaluate(() => localStorage.getItem("florr-token"));
  await page.screenshot({ path: path.join(artifacts, "canvas-v3-desktop.png") }); screenshots.push("canvas-v3-desktop.png");
  await page.reload();
  await join(page);
  assert.equal(await page.evaluate(() => localStorage.getItem("florr-token")), token);
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().inventoryExpanded), true);
  assert.deepEqual(snapshotProfile(app.world.players.get(await page.evaluate(() => window.__florrDebug.state.id))), saved);
  pass("刷新恢复身份、双bank库存及背包展开偏好");

  const mobile = (await session.context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).page;
  await join(mobile, "触屏审查");
  const cdp = await touchSession(mobile);
  await tap(mobile, cdp, "inventoryBtn");
  await mobile.waitForTimeout(250);
  const mobilePanel = await region(mobile, "closeInventory");
  assert.ok(mobilePanel.x >= 0 && mobilePanel.x + mobilePanel.w <= 390);
  await tap(mobile, cdp, "inventoryLayout");
  const mobileCardId = await mobile.evaluate(() => window.__florrDebug.ui.hitRegions.find(r => r.kind === "petal")?.id);
  assert.ok(mobileCardId);
  await drag(mobile, mobileCardId, "reserve-slot-0", { cdp, hold: 200 });
  await waitIdle(mobile);
  await mobile.waitForFunction(() => !!window.__florrDebug.state.profile.reserve[0]);
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await mobile.screenshot({ path: path.join(artifacts, "canvas-v3-mobile.png") }); screenshots.push("canvas-v3-mobile.png");
  pass("390px真实触摸打开/展开/拖装备副槽且无横向溢出");

  await mobile.setViewportSize({ width: 390, height: 520 });
  const mobilePlayer = app.world.players.get(await mobile.evaluate(() => window.__florrDebug.state.id));
  app.world.emit({ type: "chat", name: "几何检查", text: "短屏合成" });
  await mobile.waitForFunction(() => document.getElementById("chatLog").children.length > 0);
  await mobile.keyboard.press("c");
  await mobile.waitForTimeout(250);
  const geometries = [];
  for (const [level, slotCount] of [[1, 5], [31, 10]]) {
    mobilePlayer.profile.level = level;
    mobilePlayer.profile.loadout = Array.from({ length: slotCount }, (_, i) => mobilePlayer.profile.loadout[i] || null);
    mobilePlayer.profile.reserve = Array.from({ length: slotCount }, (_, i) => mobilePlayer.profile.reserve[i] || null);
    app.world.rebuildPetals(mobilePlayer);
    app.world.profile(mobilePlayer);
    await mobile.waitForFunction(level => window.__florrDebug.state.profile.level === level, level);
    for (const chatOpen of [false, true]) {
      if (chatOpen) await tap(mobile, cdp, "chatBtn");
      await nextFrame(mobile);
      const geometry = await mobile.evaluate(() => {
        const ui = window.__florrDebug.ui;
        const button = ui.hitRegions.find(r => r.id === "craftBtn");
        return { panel: ui.panels.inventory, button, slots: ui.panels.equipment, card: ui.hitRegions.find(r => r.kind === "petal"), main: ui.hitRegions.find(r => r.id === "slot-0"), reserve: ui.hitRegions.find(r => r.id === "reserve-slot-0") };
      });
      geometries.push({ slotCount, chatOpen, ...geometry });
      assert.equal(geometry.card.w, geometry.main.w);
      assert.ok(Math.abs(geometry.reserve.w / geometry.main.w - 0.76) < 0.001);
      assert.ok(geometry.button.y + geometry.button.h <= geometry.panel.y + geometry.panel.h + 0.01, "craft button must stay inside short-screen panel");
      assert.ok(geometry.panel.y + geometry.panel.h <= geometry.slots.y - 1, "craft panel must not overlap equipment");
      assert.ok(geometry.panel.y >= 0);
    }
    await mobile.keyboard.press("Escape");
  }
  await cdp.detach();
  await mobile.screenshot({ path: path.join(artifacts, "canvas-v3-short-craft.png") }); screenshots.push("canvas-v3-short-craft.png");
  pass("390×520五槽与十槽有聊天记录的工坊：聊天开关四态按钮均在面板内，面板不盖主槽，卡片尺寸一致");

  const effects = process.argv.includes("--effects") ? await checkCanvasEffects({ page, app, pass, screenshots }) : undefined;
  assert.deepEqual(errors, []);
  pass("全轮浏览器无未捕获JavaScript或控制台错误");
  session.report({ status: "passed", screenshots, geometries, effects, softDrag, wireMoves: wire.filter(message => message.type === "moveResult").length });
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(artifacts, "canvas-v3-failure.png") }).catch(() => {});
  session.report({ status: "failed", failure: error.stack, screenshots });
  throw error;
} finally { await session.close(); }
