import path from "node:path";
import assert from "node:assert/strict";
import { freshProfile } from "../server/store.js";
import { PETALS, RARITIES, petalStats } from "../shared/catalog.js";
import { FLOWER_RADIUS, mobStats } from "../shared/balance.js";
import { checkCanvasEffects } from "./canvas-effects-check.js";
import { artifacts, startSession, join, click, region, touchSession, touch, tap, drag, scroll, findCard, nextFrame } from "./canvas-test-utils.js";

const session = await startSession("ux");
const { app, errors, pass } = session;
const screenshots = [], pixels = [], physics = {};
let current, desktop;
const item = (type, rarity = 0) => ({ type, rarity });
function serverPlayer(id) { const p = app.world.players.get(id); assert.ok(p, `server player ${id}`); return p; }
async function expectSlot(page, bank, slot, expected) {
  await page.waitForFunction(({ bank, slot, expected }) => JSON.stringify(window.__florrDebug.state.profile[bank === "main" ? "loadout" : "reserve"][slot] ?? null) === JSON.stringify(expected), { bank, slot, expected });
  const p = serverPlayer(await page.evaluate(() => window.__florrDebug.state.id));
  assert.deepEqual(p.profile[bank === "main" ? "loadout" : "reserve"][slot] ?? null, expected);
  return p;
}
async function screenshot(page, name) {
  const filename = `canvas-${name}.png`;
  await page.screenshot({ path: path.join(artifacts, filename) });
  screenshots.push(filename);
}
async function observeReturn(page) {
  await page.evaluate(() => {
    window.__canvasTestReturnDraws = [];
    if (window.__canvasTestRoundRect) return;
    const original = CanvasRenderingContext2D.prototype.roundRect;
    CanvasRenderingContext2D.prototype.roundRect = function(x, y, w, h, radii) {
      if (window.__florrDebug?.ui.returnAnimations.length && x < 0 && y < 0 && w === h && w > 5 && w < 50) {
        const t = this.getTransform();
        window.__canvasTestReturnDraws.push({ w, angle: Math.atan2(t.b, t.a), x: t.e, y: t.f });
      }
      return original.call(this, x, y, w, h, radii);
    };
    window.__canvasTestRoundRect = true;
  });
}
async function verifyReturn(page, name) {
  await page.waitForFunction(() => window.__florrDebug.ui.returnAnimations.length > 0);
  await screenshot(page, `${name}-return`);
  await page.waitForFunction(() => window.__florrDebug.ui.returnAnimations.length === 0);
  const draws = await page.evaluate(() => window.__canvasTestReturnDraws);
  assert.ok(draws.length > 2, "actual return animation drawn over multiple frames");
  assert.ok(Math.max(...draws.map((x) => x.w)) - Math.min(...draws.map((x) => x.w)) > 8, "actual Canvas card shrinks");
  assert.ok(draws.some((x) => Math.abs(x.angle) > 0.1), "actual Canvas card rotates");
}
async function scanCards(page, name, cdp) {
  const seen = new Map();
  await scroll(page, -100000, { cdp });
  for (let turn = 0; turn < 220; turn++) {
    const sample = await page.evaluate(() => {
      const ui = window.__florrDebug.ui, canvas = document.getElementById("gameCanvas"), ctx = canvas.getContext("2d"), scale = canvas.width / innerWidth;
      return { scroll: ui.scroll.inventory, max: ui.scrollAreas.inventory.max, height: ui.scrollAreas.inventory.h, rows: ui.hitRegions.filter((r) => r.kind === "petal").flatMap((r) => {
        const top = Math.max(r.y + 12, r.clip.y + 2), bottom = Math.min(r.y + r.h - 8, r.clip.y + r.clip.h - 2);
        if (bottom <= top) return [];
        const x = r.x + r.w - 5, y = (top + bottom) / 2;
        const color = [...ctx.getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1).data];
        return [{ id: r.id, rarity: r.petal.rarity, color, x, y }];
      }) };
    });
    for (const row of sample.rows) {
      const hex = RARITIES[row.rarity].color;
      const expected = [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16));
      assert.deepEqual(row.color.slice(0, 3), expected, `${name}/${row.id}: actual Canvas background at ${row.x},${row.y}`);
      seen.set(row.id, row);
    }
    if (sample.scroll >= sample.max - 0.5) break;
    await scroll(page, Math.max(12, sample.height * 0.65), { cdp });
  }
  assert.equal(seen.size, Object.keys(PETALS).length * RARITIES.length, `${name}: all current card backgrounds sampled`);
  pixels.push({ viewport: name, cards: [...seen.values()] });
}
async function slotsSquare(page, name) {
  const slots = await page.evaluate(() => window.__florrDebug.ui.hitRegions.filter((r) => r.kind === "slot"));
  assert.equal(slots.filter((r) => r.bank === "main").length, 10);
  assert.equal(slots.filter((r) => r.bank === "reserve").length, 10);
  for (const r of slots) {
    assert.ok(Math.abs(r.w - r.h) < 0.01, `${r.id} square`);
    assert.ok(r.x >= 0 && r.x + r.w <= (await page.viewportSize()).width);
  }
  const rounded = await page.evaluate(() => {
    const canvas = document.getElementById("gameCanvas"), ctx = canvas.getContext("2d"), scale = canvas.width / innerWidth;
    return ["slot-0", "reserve-slot-0"].map((id) => {
      const r = window.__florrDebug.ui.hitRegions.find((r) => r.id === id), hex = window.__florrDebug.catalog.RARITIES[r.petal.rarity].color;
      const sample = (x, y) => [...ctx.getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1).data].slice(0, 3);
      return { id, corner: sample(r.x + r.w - 1, r.y + 1), interior: sample(r.x + r.w - 5, r.y + r.h / 2), rgb: [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16)) };
    });
  });
  for (const r of rounded) {
    assert.deepEqual(r.interior, r.rgb, `${r.id} actual rarity fill`);
    assert.notDeepEqual(r.corner, r.rgb, `${r.id} actual rounded corner`);
  }
  pass(`${name}: 等级31主副各10槽，Canvas像素验证圆角正方形`);
}
async function dragSuite(page, name, cdp) {
  const p = serverPlayer(await page.evaluate(() => window.__florrDebug.state.id));
  const total = structuredClone(p.profile.inventory);
  const stateBeforeCancel = structuredClone({ main: p.profile.loadout, reserve: p.profile.reserve });
  const inventoryId = "petal-basic-6";
  await findCard(page, inventoryId, { cdp });
  const far = { x: page.viewportSize().width * 0.78, y: page.viewportSize().height * 0.44 };
  await observeReturn(page);
  await drag(page, inventoryId, far, { cdp, hold: cdp ? 220 : 0 });
  await verifyReturn(page, name);
  assert.deepEqual(p.profile.inventory, total);
  assert.deepEqual({ main: p.profile.loadout, reserve: p.profile.reserve }, stateBeforeCancel);
  pass(`${name}: 背包源远放取消，不改变两bank或库存；实际旋转缩小动画清理`);
  await drag(page, inventoryId, "slot-0", { cdp, hold: cdp ? 220 : 0 });
  await expectSlot(page, "main", 0, item("basic", 6));
  await drag(page, "slot-0", "reserve-slot-0", { cdp });
  await expectSlot(page, "reserve", 0, item("basic", 6));
  await expectSlot(page, "main", 0, item("rock"));
  await drag(page, "reserve-slot-0", "slot-1", { cdp });
  await expectSlot(page, "main", 1, item("basic", 6));
  await expectSlot(page, "reserve", 0, item("rose"));
  await drag(page, "slot-1", "slot-2", { cdp });
  await expectSlot(page, "main", 2, item("basic", 6));
  await expectSlot(page, "main", 1, null);
  assert.deepEqual(p.profile.inventory, total);
  pass(`${name}: inventory→main、main→reserve、reserve→main、slot→slot均真实拖动原子交换且不丢卡`);
  await observeReturn(page);
  await drag(page, "slot-2", far, { cdp });
  await verifyReturn(page, `${name}-unequip`);
  await expectSlot(page, "main", 2, null);
  assert.deepEqual(p.profile.inventory, total);
  pass(`${name}: 装备槽远放卸回背包，旋转缩小结束并清掉returnAnimations`);
  const target = await region(page, "slot-9");
  await drag(page, inventoryId, { x: target.x + target.w + 8, y: target.point.y }, { cdp, hold: cdp ? 220 : 0 });
  await expectSlot(page, "main", 9, item("basic", 6));
  assert.deepEqual(p.profile.inventory, total);
  pass(`${name}: 槽外8px松开吸附附近第10槽，服务器原子提交`);
  await drag(page, inventoryId, "reserve-slot-4", { cdp, hold: cdp ? 220 : 0 });
  await expectSlot(page, "reserve", 4, item("basic", 6));
  const occupied = await region(page, inventoryId);
  assert.equal(occupied.total, 10);
  assert.equal(occupied.freeCount, 8, "both main and reserve deduct free inventory");
  assert.equal(await page.evaluate(() => window.__florrDebug.freeCount("basic", 6)), 8);
  assert.equal(app.world.available(p, "basic", 6), 8);
  pass(`${name}: 同类花瓣同时占用主副bank时，Canvas与服务器freeCount均扣除两份`);
}

try {
  // Isolate UI fixtures from unrelated ambient combat in this temporary server.
  app.world.mobs.clear();
  app.world.encounters = [];
  app.world.spawnTimer = Infinity;
  for (const [name, viewport, mobile] of [["desktop", { width: 1440, height: 960 }, false], ["mobile", { width: 390, height: 844 }, true], ["short", { width: 390, height: 520 }, true]]) {
    const profile = freshProfile("界面验收");
    profile.level = 31;
    profile.inventory = {};
    for (const type of Object.keys(PETALS)) for (let rarity = 0; rarity < RARITIES.length; rarity++) profile.inventory[`${type}:${rarity}`] = 10;
    profile.loadout = Array(10).fill(null);
    profile.reserve = Array(10).fill(null);
    profile.loadout[0] = item("basic"); profile.reserve[0] = item("rock");
    profile.loadout[1] = item("rose"); profile.reserve[1] = item("cactus");
    profile.loadout[9] = item("leaf"); profile.reserve[9] = item("iris");
    const token = app.store.acquire(undefined, "界面验收").token;
    app.store.records.set(token, profile);
    const { c, page } = await session.context({ viewport, isMobile: mobile, hasTouch: mobile }, token);
    current = page;
    const wire = [];
    page.on("websocket", socket => socket.on("framereceived", ({ payload }) => {
      try { wire.push(JSON.parse(String(payload))); } catch {}
    }));
    await join(page);
    await page.waitForFunction(() => window.__florrDebug.uiState.toasts.length === 0);
    const cdp = mobile ? await touchSession(page) : undefined;
    const activate = (id) => cdp ? tap(page, cdp, id) : click(page, id);
    await slotsSquare(page, name);
    await activate("inventoryBtn");
    if (!await page.evaluate(() => window.__florrDebug.ui.getState().inventoryExpanded)) await activate("inventoryLayout");
    await scanCards(page, name, cdp);
    pass(`${name}: 真实${mobile ? "CDP触摸" : "mouse.wheel"}滚动遍历当前全部种类与阶级，Canvas逐卡背景等于稀有度RGB`);
    await activate("craftPanelBtn");
    const before = await region(page, "craftBtn");
    assert.equal(before.disabled, true, "craft is disabled before staging");
    await findCard(page, "craft-cell-iris-0", { cdp, area: "craft" });
    const selectedScroll = await page.evaluate(() => window.__florrDebug.ui.scroll.craft);
    await activate("craft-cell-iris-0");
    assert.equal(await page.evaluate(() => window.__florrDebug.ui.scroll.craft), selectedScroll);
    assert.equal(await page.evaluate(() => window.__florrDebug.ui.getState().craftMaterial?.count), 5);
    const button = await region(page, "craftBtn");
    assert.deepEqual(button.point, before.point, "craft button stays fixed while the craft grid scrolls");
    assert.equal(button.disabled, false);
    const p = serverPlayer(await page.evaluate(() => window.__florrDebug.state.id));
    const beforeCraft = structuredClone({ loadout: p.profile.loadout, reserve: p.profile.reserve, inventory: p.profile.inventory });
    const craftStart = wire.length;
    await activate("craftBtn");
    await page.waitForFunction(() => !window.__florrDebug.pendingCommands.some(entry => entry.command === "craft") && !window.__florrDebug.ui.getState().craftMaterial);
    await nextFrame(page);
    const receipt = wire.slice(craftStart).find(message => message.type === "commandResult" && message.command === "craft");
    assert.ok(receipt?.ok && receipt.requestId && receipt.profile && receipt.result);
    const result = receipt.result;
    assert.equal(result.petal, "iris");
    assert.equal(result.rarity, 1);
    assert.equal(result.attempts, 1);
    assert.ok(Number.isInteger(result.consumed));
    assert.ok(result.consumed >= result.successes * 5 + result.failures);
    assert.ok(result.consumed <= result.successes * 5 + result.failures * 4);
    assert.equal(p.profile.inventory["iris:0"], beforeCraft.inventory["iris:0"] - result.consumed);
    assert.equal(p.profile.inventory["iris:1"], beforeCraft.inventory["iris:1"] + result.successes);
    assert.deepEqual(p.profile.loadout, beforeCraft.loadout);
    assert.deepEqual(p.profile.reserve, beforeCraft.reserve);
    pass(`${name}: 独立工坊先暂存再合成，按真实commandResult核对随机结果、消耗与双bank守恒`);
    const craftBefore = structuredClone({ main: p.profile.loadout, reserve: p.profile.reserve, inventory: p.profile.inventory });
    const source = (await region(page, "craft-cell-iris-0")).point, dest = (await region(page, "slot-0")).point;
    if (cdp) await touch(cdp, "touchStart", source); else { await page.mouse.move(source.x, source.y); await page.mouse.down(); }
    if (cdp) await touch(cdp, "touchMove", dest); else await page.mouse.move(dest.x, dest.y, { steps: 8 });
    await nextFrame(page);
    assert.equal(await page.evaluate(() => window.__florrDebug.ui.drag), null);
    if (cdp) await touch(cdp, "touchEnd"); else await page.mouse.up();
    await page.waitForTimeout(150);
    assert.deepEqual({ main: p.profile.loadout, reserve: p.profile.reserve, inventory: p.profile.inventory }, craftBefore);
    pass(`${name}: 工坊卡拖向槽位不创建装备drag，也不修改两bank或库存`);
    await screenshot(page, `craft-${name}`);
    await activate("inventoryBtn");
    await dragSuite(page, name, cdp);
    await screenshot(page, `equipment-${name}`);
    await activate("closeInventory");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    pass(`${name}: 面板与装备在${viewport.width}×${viewport.height}视口内无页面水平溢出`);
    if (name === "desktop") desktop = { c, page, p };
    else { await cdp.detach(); await c.close(); }
  }

  const { page, p } = desktop;
  current = page;
  const originalMain9 = structuredClone(p.profile.loadout[9]), originalReserve9 = structuredClone(p.profile.reserve[9]);
  await page.keyboard.down("0");
  await expectSlot(page, "main", 9, originalReserve9);
  await expectSlot(page, "reserve", 9, originalMain9);
  await page.keyboard.down("0");
  await page.keyboard.down("0");
  await page.waitForTimeout(220);
  assert.deepEqual(p.profile.loadout[9], originalReserve9);
  await page.keyboard.up("0");
  pass("键0交换第10槽，长按重复keydown不重复交换");
  await page.keyboard.press("Numpad0");
  await expectSlot(page, "main", 9, originalMain9);
  await expectSlot(page, "reserve", 9, originalReserve9);
  pass("数字小键盘0同样交换第10槽");
  await click(page, "chatBtn");
  const chatBefore = structuredClone({ main: p.profile.loadout, reserve: p.profile.reserve });
  await page.locator("#chatInput").fill("输入法0");
  await page.keyboard.press("0");
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", { text: "零", selectionStart: 1, selectionEnd: 1 });
  assert.equal(await page.evaluate(() => window.__florrDebug.ui.composing), true);
  const chatRowsBefore = await page.evaluate(() => window.__florrDebug.uiState.chatRows.length);
  await page.keyboard.press("0");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.__florrDebug.uiState.chatRows.length), chatRowsBefore);
  await ime.send("Input.insertText", { text: "零" });
  await ime.detach();
  await page.waitForTimeout(200);
  assert.deepEqual({ main: p.profile.loadout, reserve: p.profile.reserve }, chatBefore);
  await page.keyboard.press("Escape");
  pass("聊天focus与IME组合输入均不交换装备，组合期间Enter不误发聊天");

  await page.evaluate(() => {
    window.__canvasTestInputs = [];
    const original = WebSocket.prototype.send;
    WebSocket.prototype.send = function(data) {
      try { const message = JSON.parse(data); if (message.type === "input") window.__canvasTestInputs.push(message); } catch {}
      return original.call(this, data);
    };
  });
  await click(page, "inventoryBtn");
  const button = await region(page, "inventoryLayout");
  await page.mouse.move(button.point.x, button.point.y);
  await page.mouse.down();
  await page.waitForTimeout(180);
  assert.equal(p.stance, "neutral");
  await page.mouse.up();
  if (!await page.evaluate(() => window.__florrDebug.ui.getState().inventoryExpanded)) await click(page, "inventoryLayout");
  await findCard(page, "petal-rock-6");
  await drag(page, "petal-rock-6", "reserve-slot-3", { beforeRelease: async () => { await page.waitForTimeout(180); assert.equal(p.stance, "neutral"); } });
  await expectSlot(page, "reserve", 3, item("rock", 6));
  const inputs = await page.evaluate(() => window.__canvasTestInputs);
  assert.ok(inputs.length >= 2);
  assert.ok(inputs.every((m) => m.stance !== "attack" && m.stance !== "defend"));
  pass("UI按住点击与实际拖拽期间所有真实input命令均不触发世界进攻/防御");
  await click(page, "closeInventory");
  await page.setViewportSize({ width: 760, height: 480 });
  await nextFrame(page);
  await click(page, "inventoryBtn");
  const resized = await page.evaluate(() => window.__florrDebug.ui.panels.inventory);
  assert.ok(resized.x >= 0 && resized.y >= 0);
  assert.ok(resized.x + resized.w <= 760);
  for (const id of ["closeInventory", "inventoryLayout", "slot-9", "reserve-slot-9"]) {
    const r = await region(page, id);
    assert.ok(r.point.x < 760 && r.point.y < 480, `${id} reachable after resize`);
  }
  await screenshot(page, "resize-short-desktop");
  await click(page, "closeInventory");
  await page.setViewportSize({ width: 1440, height: 960 });
  await nextFrame(page);
  pass("运行中resize到760×480后命中区域更新，面板与主副第10槽真实可点");

  app.world.mobs.clear();
  p.x = 1700; p.y = 1600; p.angle = 0;
  p.profile.loadout = [item("rock", 4), ...Array(9).fill(null)];
  p.profile.reserve = Array(10).fill(null);
  app.world.rebuildPetals(p, true);
  p.petals[0].hp = p.petals[0].maxHp = 1e9;
  app.world.profile(p);
  const mob = app.world.spawnMob("cactus", 5, { x: p.x + FLOWER_RADIUS + mobStats("cactus", 5).radius + 20, y: p.y });
  mob.hp = mob.maxHp = 1e9;
  let minClearance = Infinity, contacts = 0, renderMinimum = Infinity;
  const originalOnEvent = app.world.onEvent;
  app.world.onEvent = (event, target) => {
    if (event.type === "hit" && event.kind === "petal" && event.owner === p.id && event.unitKey === "0") {
      contacts++;
      const petal = p.petals[0];
      minClearance = Math.min(minClearance, Math.hypot(petal.x - mob.x, petal.y - mob.y) - petalStats(petal.type, petal.rarity).radius - mob.radius);
    }
    originalOnEvent(event, target);
  };
  await page.keyboard.down("Space");
  await page.waitForFunction((id) => window.__florrDebug.renderedScene?.mobs.some((m) => m.id === id), mob.id);
  for (let frame = 0; frame < 24; frame++) {
    await page.waitForTimeout(60);
    const petal = p.petals[0], radius = petalStats(petal.type, petal.rarity).radius;
    if (petal.ready) minClearance = Math.min(minClearance, Math.hypot(petal.x - mob.x, petal.y - mob.y) - radius - mob.radius);
    const displayed = await page.evaluate(({ id, radius }) => {
      const debug = window.__florrDebug;
      const m = debug.renderedScene?.mobs.find((m) => m.id === id);
      const unit = debug.ring.find(unit => unit.owner === debug.state.id && unit.key === "0");
      return unit?.ready && m ? Math.hypot(unit.x - m.x, unit.y - m.y) - m.radius - radius : null;
    }, { id: mob.id, radius });
    if (displayed !== null) renderMinimum = Math.min(renderMinimum, displayed);
    if (frame === 8) await screenshot(page, "petal-contact");
  }
  await page.keyboard.up("Space");
  app.world.onEvent = originalOnEvent;
  // Soft contact may compress the surfaces. A full petal diameter of
  // penetration would put the entire unit inside the obstacle in this fixture.
  const maxCompression = 2 * petalStats(p.petals[0].type, p.petals[0].rarity).radius;
  Object.assign(physics, { minClearance, renderMinimum, maxCompression, contacts, mobHp: mob.hp, mobMaxHp: mob.maxHp });
  assert.ok(Number.isFinite(minClearance) && minClearance >= -maxCompression - 1e-6, `server soft compression ${minClearance}`);
  assert.ok(contacts > 0, "need actual contact samples");
  assert.ok(mob.hp < mob.maxHp);
  assert.ok(Number.isFinite(renderMinimum) && renderMinimum >= -maxCompression - 0.06, `sampled ring soft compression ${renderMinimum}`);
  pass("物理接触：服务器与采样ring允许软压缩但不吞入整枚花瓣，真实接触造成伤害");
  const effects = await checkCanvasEffects({ page, app, pass, screenshots });
  assert.deepEqual(errors, []);
  pass("全部桌面/手机/短屏无JavaScript或控制台错误");
  session.report({ status: "passed", screenshots, pixels, physics, effects, effectsIntegrated: true });
} catch (error) {
  if (current && !current.isClosed()) await screenshot(current, "ux-failure").catch(() => {});
  session.report({ status: "failed", failure: error.stack, screenshots, pixels, physics });
  throw error;
} finally { await session.close(); }
