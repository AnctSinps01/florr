import assert from "node:assert/strict";
import path from "node:path";
import { artifacts, startSession, join, click, region, drag, nextFrame, touchSession, tap } from "./canvas-test-utils.js";
import { PANEL_LAYOUT, SLOT_LAYOUT } from "../public/ui-config.js";
import { checkCanvasEffects } from "./canvas-effects-check.js";

const session = await startSession("canvas-v3");
const { app, pass, errors } = session;
let page;
const screenshots = [], wire = [];
const snapshotProfile = p => structuredClone({ inventory: p.profile.inventory, loadout: p.profile.loadout, reserve: p.profile.reserve });
const waitIdle = async page => {
  await page.waitForFunction(() => {
    const debug = window.__florrDebug;
    return !debug.ui.pendingMove && !debug.ui.drag &&
      !debug.pendingCommands.some(entry => ["movePetal", "equip", "swap"].includes(entry.command));
  });
  await nextFrame(page);
};
const moveResults = () => wire.filter(message => message.type === "commandResult" && message.command === "movePetal");
const settlePanels = async page => {
  await page.waitForFunction(() => Object.values(window.__florrDebug.ui.panelMotion).every(value => value === 0 || value === 1));
  await nextFrame(page);
};
try {
  ({ page } = await session.context());
  page.on("websocket", socket => socket.on("framereceived", ({ payload }) => {
    try { wire.push(JSON.parse(String(payload))); } catch {}
  }));
  await join(page, "新界面审查");
  assert.deepEqual(await page.evaluate(() => window.__florrDebug.uiState.panels),
    { inventory: false, craft: false, talents: false, settings: false });
  const p = app.world.players.get(await page.evaluate(() => window.__florrDebug.state.id));
  app.world.mobs.clear();
  p.profile.inventory = { "basic:0": 13, "basic:1": 1, "rose:0": 1, "rock:0": 1, "rock:1": 1 };
  p.profile.loadout = [{ type: "rock", rarity: 0 }, { type: "basic", rarity: 0 }, null, null, null];
  p.profile.reserve = [{ type: "rock", rarity: 1 }, null, null, null, null];
  app.world.rebuildPetals(p, true);
  app.world.profile(p);
  await page.waitForFunction(() => window.__florrDebug.state.profile.inventory["rose:0"] === 1);
  await page.keyboard.press("z");
  await region(page, "inventoryLayout");
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().inventoryExpanded), false);
  await region(page, "empty-petal-rock");
  const beforeClick = snapshotProfile(p);
  await click(page, "petal-basic-1");
  await waitIdle(page);
  await page.waitForFunction(() => window.__florrDebug.state.profile.loadout[2]?.rarity === 1);
  assert.deepEqual(p.profile.inventory, beforeClick.inventory);
  await region(page, "petal-basic-0");
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.hitRegions.some(r => r.id === "petal-basic-1")), false);
  pass("堆叠背包点卡自动装备到首个空主槽，库存守恒，最后一张高等级卡移走后露出低等级卡");

  const beforeMove = snapshotProfile(p), moveStart = wire.length;
  let softDrag = null;
  await drag(page, "petal-basic-0", "slot-3", { beforeRelease: async () => {
    softDrag = await page.evaluate(() => {
      const d = window.__florrDebug.ui.drag;
      return { lag: Math.hypot(d.x - d.pointerX, d.y - d.pointerY), active: d.active };
    });
  }});
  await waitIdle(page);
  await page.waitForFunction(() => window.__florrDebug.state.profile.loadout[3]?.type === "basic");
  assert.equal(p.profile.loadout[3]?.type, "basic");
  assert.deepEqual(p.profile.inventory, beforeMove.inventory);
  assert.ok(softDrag.active && softDrag.lag > 0.01 && softDrag.lag < 120, JSON.stringify(softDrag));
  const ack = wire.slice(moveStart).find(message => message.type === "commandResult" && message.command === "movePetal" && message.ok);
  assert.ok(ack?.requestId && ack.profile?.loadout[3]?.type === "basic", "modern commandResult carries request id and authoritative profile");
  pass("真实指针软拖拽装备成功，库存守恒，commandResult带requestId与权威profile，待处理命令清空");

  await page.waitForFunction(() => window.__florrDebug.ring.some(unit => unit.owner === window.__florrDebug.state.id && unit.slot === 3));
  const rendered = await page.evaluate(() => {
    const debug = window.__florrDebug;
    return {
      sameScene: debug.ui.getState().renderedScene === debug.renderedScene,
      ring: debug.ring.filter(unit => unit.owner === debug.state.id),
      keys: debug.renderedScene.players.find(player => player.id === debug.state.id).ring.map(unit => unit.key),
    };
  });
  assert.ok(rendered.sameScene, "Canvas map consumes the rendered scene");
  assert.deepEqual(rendered.ring.map(unit => unit.key), rendered.keys);
  assert.equal(new Set(rendered.ring.map(unit => `${unit.owner}:${unit.key}`)).size, rendered.ring.length);
  assert.ok(rendered.ring.every(unit => unit.key !== undefined && unit.unitKey !== undefined &&
    typeof unit.type === "string" && Number.isInteger(unit.slot) && Number.isInteger(unit.rarity) &&
    [unit.x, unit.y, unit.hp, unit.maxHp, unit.flashStrength].every(Number.isFinite) && typeof unit.flashIdentity === "string"));
  pass("地图共用renderedScene，实际环上实体以owner/key读取位置、生命与白闪身份，槽卡不充当实体位置来源");

  await click(page, "inventoryLayout");
  await page.waitForFunction(() => window.__florrDebug.ui.getState().inventoryExpanded);
  const allEquippedAbsent = await page.evaluate(() => !window.__florrDebug.ui.hitRegions.some(r => r.id === "empty-petal-rock" || r.id.startsWith("petal-rock-")));
  assert.ok(allEquippedAbsent);
  const card = await region(page, "petal-basic-0"), main = await region(page, "slot-0"), reserve = await region(page, "reserve-slot-0");
  assert.ok(card.w > 0 && card.w <= PANEL_LAYOUT.cardSize);
  assert.ok(Math.abs(reserve.w / main.w - SLOT_LAYOUT.reserveScale) < 0.001);
  await drag(page, "petal-rose-0", "reserve-slot-1", { beforeRelease: async () => {
    assert.equal(await page.evaluate(() => window.__florrDebug.ui.hitRegions.some(r => r.id === "petal-rose-0")), false, "last free copy disappears during lift");
  }});
  await waitIdle(page);
  await page.waitForFunction(() => window.__florrDebug.state.profile.reserve[1]?.type === "rose");
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.hitRegions.some(r => r.id === "petal-rose-0")), false);
  pass("展开模式过滤零空闲库存，抬起最后卡片立即补位，网格与主副槽尺寸遵循当前配置");

  const beforeReject = snapshotProfile(p), originalMove = app.world.movePetal;
  const rejectedBefore = moveResults().filter(message => !message.ok).length;
  try {
    await drag(page, "petal-basic-0", "slot-4", { beforeRelease: async () => {
      app.world.movePetal = function () { this.movePetal = originalMove; return "隔离测试：服务器拒绝移动"; };
    }});
    await waitIdle(page);
    assert.deepEqual(snapshotProfile(p), beforeReject);
    assert.ok(moveResults().filter(message => !message.ok).length > rejectedBefore);
    assert.equal(await page.evaluate(() => window.__florrDebug.state.profile.loadout[4]), null);
    assert.ok(await page.evaluate(() => window.__florrDebug.ui.returnAnimations.length > 0));
  } finally { app.world.movePetal = originalMove; }
  pass("服务器拒绝commandResult后界面回退，双bank与库存保持权威状态，待处理命令清空");

  await page.keyboard.press("1");
  await page.waitForFunction(() => window.__florrDebug.state.profile.loadout[0]?.rarity === 1);
  await waitIdle(page);
  await page.waitForFunction(() => window.__florrDebug.ui.swapAnimations.length === 0);
  assert.equal(p.profile.reserve[0].rarity, 0);
  pass("数字快捷键交换主副槽，权威结果一致且交换动画结束");

  for (const [key, panel] of [["c", "craft"], ["x", "talents"], ["Escape", "settings"], ["z", "inventory"]]) {
    await page.keyboard.press(key);
    await settlePanels(page);
    const state = await page.evaluate(() => {
      const debug = window.__florrDebug;
      return { visible: Object.entries(debug.uiState.panels).filter(([, open]) => open).map(([name]) => name),
        craft: debug.ui.getState().craftMode };
    });
    assert.deepEqual(state.visible, [panel]);
    assert.equal(state.craft, panel === "craft");
  }
  pass("Z/C/X/Esc打开独立且互斥的背包、工坊、天赋与设置面板");

  p.profile.inventory["basic:0"] = 28;
  app.world.profile(p);
  await page.waitForFunction(() => window.__florrDebug.state.profile.inventory["basic:0"] === 28);
  await page.keyboard.press("c");
  await settlePanels(page);
  assert.equal((await region(page, "craftBtn")).disabled, true, "unstaged craft is disabled");
  const freeBefore = app.world.available(p, "basic", 0), craftStart = wire.length;
  const equipmentBeforeCraft = structuredClone({ loadout: p.profile.loadout, reserve: p.profile.reserve });
  await click(page, "craft-cell-basic-0");
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().craftMaterial?.count), 5);
  assert.equal((await region(page, "craft-cell-basic-0")).freeCount, freeBefore - 5);
  await page.keyboard.down("Shift");
  try { await click(page, "craft-cell-basic-0"); } finally { await page.keyboard.up("Shift"); }
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().craftMaterial?.count), freeBefore);
  assert.equal((await region(page, "craftBtn")).disabled, false);
  await click(page, "craftBtn");
  await page.waitForFunction(() => {
    const debug = window.__florrDebug;
    return !debug.ui.getState().craftPending && !debug.ui.getState().craftMaterial &&
      !debug.pendingCommands.some(entry => entry.command === "craft");
  });
  const craftAck = wire.slice(craftStart).find(message => message.type === "commandResult" && message.command === "craft" && message.ok);
  assert.ok(craftAck?.requestId && craftAck.profile && craftAck.result, "modern craft receipt is correlated and authoritative");
  const craftEvent = craftAck.result;
  assert.equal(craftEvent.all, true);
  assert.equal(craftEvent.attempts, craftEvent.successes + craftEvent.failures);
  assert.ok(Number.isInteger(craftEvent.consumed));
  assert.ok(craftEvent.consumed >= craftEvent.successes * 5 + craftEvent.failures);
  assert.ok(craftEvent.consumed <= craftEvent.successes * 5 + craftEvent.failures * 4);
  assert.ok(craftEvent.attempts > 0);
  assert.equal(app.world.available(p, "basic", 0), freeBefore - craftEvent.consumed);
  assert.ok(app.world.available(p, "basic", 0) < 5);
  assert.deepEqual({ loadout: p.profile.loadout, reserve: p.profile.reserve }, equipmentBeforeCraft);
  assert.equal((await region(page, "craftBtn")).disabled, true);
  pass("craft-cell普通暂存5张、Shift暂存全部，再点击craftBtn批量合成；按实际成功/失败核算消耗并保护装备，结果后清暂存与请求");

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
  await settlePanels(mobile);
  const mobilePanel = await region(mobile, "closeInventory");
  assert.ok(mobilePanel.x >= 0 && mobilePanel.x + mobilePanel.w <= 390);
  await tap(mobile, cdp, "inventoryLayout");
  const mobileCardId = await mobile.evaluate(() => window.__florrDebug.ui.hitRegions.find(r => r.kind === "petal" && !r.disabled)?.id);
  assert.ok(mobileCardId);
  await settlePanels(mobile);
  const mobileEquipmentLayout = await mobile.evaluate(() => ({
    inventory: window.__florrDebug.ui.panels.inventory,
    equipment: window.__florrDebug.ui.panels.equipment,
  }));
  assert.ok(mobileEquipmentLayout.inventory.y + mobileEquipmentLayout.inventory.h <=
    mobileEquipmentLayout.equipment.y, "open inventory leaves both equipment banks visible for drops");
  await drag(mobile, mobileCardId, "reserve-slot-0", { cdp, hold: 200 });
  await waitIdle(mobile);
  await mobile.waitForFunction(() => !!window.__florrDebug.state.profile.reserve[0]);
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  await mobile.screenshot({ path: path.join(artifacts, "canvas-v3-mobile.png") }); screenshots.push("canvas-v3-mobile.png");
  pass("390px真实触摸打开、展开、拖装备副槽且无横向溢出");

  await mobile.setViewportSize({ width: 390, height: 520 });
  const mobilePlayer = app.world.players.get(await mobile.evaluate(() => window.__florrDebug.state.id));
  app.world.emit({ type: "chat", name: "几何检查", text: "短屏合成" });
  await mobile.waitForFunction(() => window.__florrDebug.uiState.chatRows.length > 0);
  await mobile.keyboard.press("c");
  await settlePanels(mobile);
  const geometries = [];
  for (const [level, slotCount] of [[1, 5], [31, 10]]) {
    mobilePlayer.profile.level = level;
    mobilePlayer.profile.loadout = Array.from({ length: slotCount }, (_, i) => mobilePlayer.profile.loadout[i] || null);
    mobilePlayer.profile.reserve = Array.from({ length: slotCount }, (_, i) => mobilePlayer.profile.reserve[i] || null);
    app.world.rebuildPetals(mobilePlayer);
    app.world.profile(mobilePlayer);
    await mobile.waitForFunction(level => window.__florrDebug.state.profile.level === level, level);
    for (const chatOpen of [false, true]) {
      if (chatOpen) await mobile.keyboard.press("Enter");
      await nextFrame(mobile);
      const geometry = await mobile.evaluate(() => {
        const ui = window.__florrDebug.ui;
        return { panel: ui.panels.craft, button: ui.hitRegions.find(r => r.id === "craftBtn"), slots: ui.panels.equipment,
          card: ui.hitRegions.find(r => r.kind === "craftCell"), main: ui.hitRegions.find(r => r.id === "slot-0"),
          reserve: ui.hitRegions.find(r => r.id === "reserve-slot-0"), chatOpen: window.__florrDebug.uiState.visibility.chatForm };
      });
      geometries.push({ slotCount, ...geometry });
      assert.equal(geometry.chatOpen, chatOpen);
      assert.ok(geometry.card.w > 0 && geometry.card.w <= PANEL_LAYOUT.cardSize);
      assert.ok(Math.abs(geometry.reserve.w / geometry.main.w - SLOT_LAYOUT.reserveScale) < 0.001);
      assert.ok(geometry.button.x >= geometry.panel.x && geometry.button.x + geometry.button.w <= geometry.panel.x + geometry.panel.w);
      assert.ok(geometry.button.y >= geometry.panel.y && geometry.button.y + geometry.button.h <= geometry.panel.y + geometry.panel.h + 0.01);
      assert.ok(geometry.panel.y >= 0 && geometry.panel.y + geometry.panel.h <= 520 + 0.01);
      assert.ok(geometry.button.y + geometry.button.h <= geometry.slots.y, "craft action remains above equipment");
      if (chatOpen) await mobile.keyboard.press("Escape");
    }
  }
  await mobile.screenshot({ path: path.join(artifacts, "canvas-v3-short-craft.png") }); screenshots.push("canvas-v3-short-craft.png");
  await click(mobile, "closeCraft");
  await cdp.detach();
  pass("390×520五槽与十槽工坊：聊天开关四态，独立工坊与按钮在视口内，按钮避开主槽，网格尺寸引用当前配置");

  const effects = process.argv.includes("--effects") ? await checkCanvasEffects({ page, app, pass, screenshots }) : undefined;
  assert.deepEqual(errors, []);
  pass("全轮浏览器无未捕获JavaScript或控制台错误");
  session.report({ status: "passed", screenshots, geometries, effects, softDrag, wireMoves: moveResults().length });
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: path.join(artifacts, "canvas-v3-failure.png") }).catch(() => {});
  session.report({ status: "failed", failure: error.stack, screenshots });
  throw error;
} finally { await session.close(); }
