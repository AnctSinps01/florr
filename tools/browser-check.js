import assert from "node:assert/strict";
import path from "node:path";
import { artifacts, startSession, join, click, region, touchSession, touch, nextFrame } from "./canvas-test-utils.js";
const session = await startSession("browser");
const { app, checks, errors, pass: check } = session;
// This temporary fixture tests controls and persistence without ambient combat.
app.world.mobs.clear();
app.world.encounters = [];
app.world.spawnTimer = Infinity;
let current;
try {
  const { page: a } = await session.context();
  current = a;
  const wire = [];
  a.on("websocket", socket => socket.on("framereceived", ({ payload }) => {
    try { wire.push(JSON.parse(String(payload))); } catch {}
  }));
  await a.evaluate(() => {
    window.__browserCheckKeys = [];
    for (const name of ["keydown", "keyup", "blur", "focus"])
      window.addEventListener(name, event => {
        window.__browserCheckKeys.push({ type: event.type, code: event.code,
          repeat: event.repeat, at: performance.now(),
          target: event.target?.id || event.target?.tagName,
          active: document.activeElement?.id || document.activeElement?.tagName });
        window.__browserCheckKeys.splice(0, Math.max(0, window.__browserCheckKeys.length - 30));
      }, true);
  });
  await a.waitForFunction(() => window.__florrDebug?.metrics.frames > 12);
  await a.screenshot({ path: path.join(artifacts, "garden-title.png") });
  check("首屏Canvas持续绘制");
  await join(a, "验证小花");
  const start = await a.evaluate(() => ({ x: window.__florrDebug.player.x, id: window.__florrDebug.state.id }));
  await a.keyboard.down("d");
  await a.waitForTimeout(1100);
  await a.keyboard.up("d");
  await a.waitForFunction((x) => window.__florrDebug.player.x > x + 110, start.x);
  check("WASD输入驱动服务器移动");
  for (const [key, stance, label] of [["Space", "attack", "空格展开进攻轨道"], ["Shift", "defend", "Shift收拢防御轨道"]]) {
    await a.keyboard.down(key);
    await a.waitForFunction((stance) => window.__florrDebug.state.snapshot.players.find((p) => p.id === window.__florrDebug.state.id)?.stance === stance, stance);
    await a.keyboard.up(key);
    check(label);
  }
  await click(a, "inventoryBtn");
  await a.keyboard.press("c");
  await a.waitForFunction(() => !window.__florrDebug.uiState.panels.inventory && window.__florrDebug.uiState.panels.craft);
  await click(a, "craft-cell-basic-0");
  assert.equal(await a.evaluate(() => window.__florrDebug.ui.getState().craftMaterial?.count), 5);
  const beforeCraft = structuredClone(app.world.players.get(start.id).profile.inventory);
  const craftStart = wire.length, oldRandom = app.world.random;
  // Exercise a real successful craft deterministically; do not alter the chance table.
  app.world.random = () => 0;
  try {
    await click(a, "craftBtn");
    await a.waitForFunction(({ basic, upgraded }) => !window.__florrDebug.pendingCommands.some(entry => entry.command === "craft") &&
      !window.__florrDebug.ui.getState().craftPending &&
      window.__florrDebug.state.profile.inventory["basic:0"] === basic - 5 &&
      window.__florrDebug.state.profile.inventory["basic:1"] === upgraded + 1,
    { basic: beforeCraft["basic:0"], upgraded: beforeCraft["basic:1"] || 0 });
    await nextFrame(a);
    const receipt = wire.slice(craftStart).find(message => message.type === "commandResult" && message.command === "craft");
    assert.ok(receipt?.ok && receipt.requestId && receipt.profile && receipt.result);
    assert.equal(receipt.result.successes, 1);
    assert.equal(receipt.result.consumed, 5);
    assert.equal(app.world.players.get(start.id).profile.inventory["basic:1"], (beforeCraft["basic:1"] || 0) + 1);
  } finally { app.world.random = oldRandom; }
  check("独立工坊暂存、真实合成回执与服务器库存同步");
  await a.keyboard.press("z");
  await a.waitForFunction(() => window.__florrDebug.uiState.panels.inventory && !window.__florrDebug.uiState.panels.craft);
  await click(a, "petal-basic-1");
  await a.waitForFunction(() => window.__florrDebug.state.profile.reserve[0]?.rarity === 1 && !window.__florrDebug.pendingCommands.length);
  await click(a, "slot-0");
  await a.waitForFunction(() => window.__florrDebug.state.profile.loadout[0]?.rarity === 1);
  assert.equal(app.world.players.get(start.id).profile.loadout[0].rarity, 1);
  check("背包点卡自动装备首空副槽后，槽位点击交换到主槽");
  await click(a, "closeInventory");
  const { page: b } = await session.context();
  await join(b, "另一朵小花");
  await a.waitForFunction(() => window.__florrDebug.state.snapshot.online === 2);
  await b.waitForFunction(() => window.__florrDebug.state.snapshot.players.length === 2);
  check("两个独立浏览器玩家同场可见");
  await click(a, "chatBtn");
  await a.locator("#chatInput").fill("花园联机测试");
  await click(a, "sendChat");
  await b.waitForFunction(() => window.__florrDebug.uiState.chatRows.some(row => row.text.includes("花园联机测试")));
  await region(b, "chatLog");
  check("Canvas聊天跨客户端送达");
  const token = await a.evaluate(() => localStorage.getItem("florr-token"));
  await a.evaluate(() => window.__florrDebug.disconnect());
  await a.waitForFunction((old) => window.__florrDebug.state.connected && window.__florrDebug.state.id !== old, start.id);
  await a.waitForFunction(() => window.__florrDebug.state.profile.loadout[0]?.rarity === 1);
  check("断线自动重连并恢复装备");
  await a.reload();
  await join(a);
  assert.equal(await a.evaluate(() => localStorage.getItem("florr-token")), token);
  assert.equal(await a.evaluate(() => window.__florrDebug.state.profile.loadout[0].rarity), 1);
  assert.equal(app.world.players.get(await a.evaluate(() => window.__florrDebug.state.id)).profile.loadout[0].rarity, 1);
  check("刷新后存档身份与背包保留");
  await a.waitForTimeout(600);
  await a.screenshot({ path: path.join(artifacts, "garden-game.png") });
  const colors = await a.evaluate(() => {
    const c = document.getElementById("gameCanvas"), g = c.getContext("2d"), set = new Set();
    for (let x = 9; x < c.width; x += 17) for (let y = 9; y < c.height; y += 17) {
      const p = g.getImageData(x, y, 1, 1).data; set.add(`${p[0]},${p[1]},${p[2]}`);
    }
    return set.size;
  });
  assert.ok(colors > 20, `Canvas色彩数量 ${colors}`);
  check("游戏Canvas有实际场景内容");
  const player = app.world.players.get(await a.evaluate(() => window.__florrDebug.state.id));
  player.alive = false;
  player.hp = 0;
  await region(a, "respawnBtn");
  await a.waitForFunction(() => performance.now() - window.__florrDebug.ui.deathStartedAt >= 360);
  await click(a, "respawnBtn");
  await a.waitForFunction(() => window.__florrDebug.player.alive && window.__florrDebug.player.hp > 0);
  check("Canvas死亡面板与复活流程");
  const { page: m } = await session.context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  current = m;
  await join(m, "触屏小花");
  await region(m, "touchAttack");
  await m.screenshot({ path: path.join(artifacts, "garden-mobile.png") });
  assert.equal(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  check("390px触屏视口可进入且无水平溢出");
  const cdp = await touchSession(m);
  for (const [id, stance] of [["touchAttack", "attack"], ["touchDefend", "defend"]]) {
    await touch(cdp, "touchStart", (await region(m, id)).point);
    await m.waitForFunction((stance) => window.__florrDebug.state.snapshot.players.find((p) => p.id === window.__florrDebug.state.id)?.stance === stance, stance);
    await touch(cdp, "touchEnd");
    await nextFrame(m);
  }
  check("真实CDP触摸按住Canvas进攻与防御驱动服务器姿态");
  const joystick = await region(m, "joystick"), mx = await m.evaluate(() => window.__florrDebug.player.x);
  await touch(cdp, "touchStart", { x: joystick.point.x + 30, y: joystick.point.y });
  await m.waitForFunction((x) => window.__florrDebug.player.x > x + 35, mx);
  await touch(cdp, "touchEnd");
  await cdp.detach();
  check("Canvas触屏摇杆可移动角色");
  current = a;
  const takeover = await a.context().newPage();
  current = takeover;
  takeover.on("pageerror", (error) => errors.push(error.message));
  let releaseManifest, observeManifest;
  const manifestGate = new Promise(resolve => { releaseManifest = resolve; });
  const manifestRequested = new Promise(resolve => { observeManifest = resolve; });
  await takeover.route("**/shared/content/manifest.js", async route => {
    observeManifest();
    await manifestGate;
    await route.continue();
  });
  await takeover.goto(session.url, { waitUntil: "commit" });
  try {
    await Promise.race([manifestRequested, takeover.waitForTimeout(10000).then(() => {
      throw new Error("Takeover page never requested its content manifest");
    })]);
    assert.equal(await takeover.locator("#startBtn").isDisabled(), true,
      "start button must remain disabled while content modules are loading");
  } finally { releaseManifest(); }
  await join(takeover);
  await takeover.unroute("**/shared/content/manifest.js");
  await a.waitForFunction(() => !window.__florrDebug.state.connected);
  await takeover.waitForTimeout(1800);
  assert.equal(await takeover.evaluate(() => window.__florrDebug.state.connected), true);
  assert.match(await a.evaluate(() => window.__florrDebug.uiState.connectionText), /另一窗口/);
  await click(a, "reconnectBtn");
  await a.waitForFunction(() => window.__florrDebug.state.connected);
  await takeover.waitForFunction(() => !window.__florrDebug.state.connected);
  check("同存档接管停止旧窗口自动重试，Canvas支持手动接管");
  assert.deepEqual(errors, []);
  check("所有页面无未捕获JavaScript或控制台错误");
  assert.equal(checks.length, 17, "retain original 17 checks");
  session.report({ status: "passed", metrics: await a.evaluate(() => window.__florrDebug.metrics) });
} catch (error) {
  let diagnostic;
  if (current && !current.isClosed()) {
    diagnostic = await current.evaluate(() => {
      const debug = window.__florrDebug, state = debug?.state;
      return { input: state?.input, joined: state?.joined, connected: state?.connected,
        id: state?.id, player: debug?.player,
        snapshotPlayer: state?.snapshot?.players.find(player => player.id === state.id),
        activeElement: { tag: document.activeElement?.tagName, id: document.activeElement?.id },
        ui: debug?.uiState, panelMotion: debug?.ui?.panelMotion,
        lastKeys: window.__browserCheckKeys, metrics: debug?.metrics };
    }).catch(failure => ({ diagnosticError: failure.message }));
    const serverPlayer = app.world.players.get(diagnostic?.id);
    diagnostic.server = serverPlayer && { alive: serverPlayer.alive, hp: serverPlayer.hp,
      x: serverPlayer.x, y: serverPlayer.y, stance: serverPlayer.stance,
      input: serverPlayer.input, inputAt: serverPlayer.inputAt, time: app.world.time,
      nearbyMobs: [...app.world.mobs.values()].filter(mob => Math.hypot(mob.x - serverPlayer.x, mob.y - serverPlayer.y) < 300)
        .map(mob => ({ id: mob.id, type: mob.type, x: mob.x, y: mob.y, radius: mob.radius })) };
    console.error("BROWSER_FAILURE_STATE", JSON.stringify(diagnostic, null, 2));
    await current.screenshot({ path: path.join(artifacts, "browser-failure.png") }).catch(() => {});
  }
  session.report({ status: "failed", failure: error.stack, diagnostic });
  throw error;
} finally { await session.close(); }
