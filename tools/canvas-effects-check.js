import assert from "node:assert/strict";
import path from "node:path";
import { RARITIES } from "../shared/catalog.js";
import { mobStats } from "../shared/balance.js";
import { FLASH_OPACITY } from "../public/game-effects.js";
import { DROP_FLIGHT_SECONDS } from "../shared/simulation.js";
import {
  artifacts,
  nextFrame,
  click,
  maybeClose,
} from "./canvas-test-utils.js";

function mixMatches(before, flashed, opacity = FLASH_OPACITY, tolerance = 8) {
  if (!Array.isArray(before) || !Array.isArray(flashed))
    return { matches: 0, changed: 0 };
  const count = Math.min(before.length, flashed.length);
  let matches = 0,
    changed = 0;
  for (let i = 0; i < count; i += 3) {
    const base = [before[i], before[i + 1], before[i + 2]],
      now = [flashed[i], flashed[i + 1], flashed[i + 2]];
    if (
      Math.max(
        ...base.map((value, channel) => Math.abs(value - now[channel])),
      ) < 4
    )
      continue;
    changed++;
    const expected = base.map((value) =>
      Math.round(value * (1 - opacity) + 255 * opacity),
    );
    if (
      Math.max(
        ...expected.map((value, channel) => Math.abs(value - now[channel])),
      ) <= tolerance
    )
      matches++;
  }
  return { matches, changed };
}

function restoredPixels(before, after, tolerance = 12) {
  if (!Array.isArray(before) || !Array.isArray(after)) return 0;
  const count = Math.min(before.length, after.length);
  let same = 0;
  for (let i = 0; i < count; i += 3) {
    if (
      Math.max(
        Math.abs(before[i] - after[i]),
        Math.abs(before[i + 1] - after[i + 1]),
        Math.abs(before[i + 2] - after[i + 2]),
      ) <= tolerance
    )
      same++;
  }
  return same / Math.max(1, count / 3);
}

function bestSameFrameMix(draws, identity) {
  let best = { matches: 0, changed: 0 };
  const expected = JSON.stringify(identity);
  for (const draw of draws) {
    if (!Array.isArray(draw.identity) || JSON.stringify(draw.identity) !== expected ||
        draw.opacity < FLASH_OPACITY * 0.8) continue;
    const score = mixMatches(draw.before, draw.after, draw.opacity);
    if (score.matches > best.matches) best = score;
  }
  return best;
}

function restoredAfterFlash(frames, identity, pixels) {
  const clear = frames.filter(
    (frame) =>
      !frame.effects.flashes.includes(JSON.stringify(identity)) &&
      pixels(frame),
  );
  if (clear.length < 2) return 0;
  return restoredPixels(pixels(clear.at(-2)), pixels(clear.at(-1)));
}

export async function checkCanvasEffects({ page, app, pass, screenshots }) {
  const p = app.world.players.get(
    await page.evaluate(() => window.__florrDebug.state.id),
  );
  assert.ok(
    await page.evaluate(() => !!window.__florrDebug.effects),
    "client effects must be integrated",
  );
  await maybeClose(page, "closeInventory");
  await page.keyboard.up("Space");
  app.world.mobs.clear();
  app.world.drops.clear();
  p.x = 1700;
  p.y = 1600;
  p.input = { x: 0, y: 0 };
  p.angle = 0;
  p.profile.loadout = [
    { type: "rock", rarity: 0 },
    { type: "rock", rarity: 0 },
    ...Array(8).fill(null),
  ];
  p.profile.reserve = Array(10).fill(null);
  app.world.rebuildPetals(p, true);
  for (const petal of p.petals.filter(Boolean)) petal.hp = petal.maxHp = 1e9;
  app.world.profile(p);
  const target = app.world.spawnMob("cactus", 4, {
    x: p.x + 240,
    y: p.y - 100,
  });
  const control = app.world.spawnMob("cactus", 4, {
    x: p.x + 240,
    y: p.y + 90,
  });
  await page.waitForFunction(
    (id) => window.__florrDebug.state.snapshot.mobs.some((m) => m.id === id),
    target.id,
  );
  await page.waitForTimeout(350);
  await page.evaluate((flashOpacity) => {
    window.__flashPixelProbe = { active: true, draws: [] };
    const constructors = [globalThis.CanvasRenderingContext2D, globalThis.OffscreenCanvasRenderingContext2D].filter(Boolean);
    for (const Constructor of constructors) {
      const proto = Constructor.prototype;
      if (proto.__florrFlashProbeInstalled) continue;
      const original = proto.fillRect;
      proto.fillRect = function (x, y, width, height) {
        const probe = window.__flashPixelProbe;
        const isWhiteMask = this.globalCompositeOperation === "source-atop" && String(this.fillStyle).toLowerCase() === "#ffffff" && this.globalAlpha > 0 && this.globalAlpha <= flashOpacity + 1e-6;
        if (!probe?.active || !isWhiteMask || width !== this.canvas.width || height !== this.canvas.height)
          return original.call(this, x, y, width, height);
        const before = this.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
        const result = original.call(this, x, y, width, height);
        const after = this.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
        const opaqueRgb = (data) => { const rgb = []; for (let i = 0; i < data.length; i += 4) if (before[i + 3] === 255 && after[i + 3] === 255) rgb.push(data[i], data[i + 1], data[i + 2]); return rgb; };
        probe.draws.push({ before: opaqueRgb(before), after: opaqueRgb(after), width: this.canvas.width, height: this.canvas.height, opacity: this.globalAlpha,
           identity: (() => { try { return JSON.parse(this.canvas.__florrFlashIdentity || "null"); } catch { return null; } })(),
           model: this.canvas.__florrFlashModel || null });
        return result;
      };
      proto.__florrFlashProbeInstalled = true;
    }
  }, FLASH_OPACITY);
  await page.evaluate(
    ({ targetId, controlId }) => {
      window.__canvasEffectsProbe = {
        active: true,
        frames: [],
        targetId,
        controlId,
      };
      const capture = () => {
        const probe = window.__canvasEffectsProbe;
        if (!probe.active) return;
        const debug = window.__florrDebug,
          canvas = document.getElementById("gameCanvas"),
          ctx = canvas.getContext("2d"),
          dpr = canvas.width / innerWidth,
          camera = debug.camera;
        const sample = (x, y, radius = 20) => {
          const sx = Math.round((x - camera.x + innerWidth / 2) * dpr),
            sy = Math.round((y - camera.y + innerHeight / 2) * dpr),
            size = Math.ceil(radius * dpr);
          const data = ctx.getImageData(
            sx - size,
            sy - size,
            size * 2,
            size * 2,
          ).data;
          let white = 0;
          const pixels = [];
          for (let i = 0; i < data.length; i += 4) {
            pixels.push(data[i], data[i + 1], data[i + 2]);
            if (data[i] >= 245 && data[i + 1] >= 245 && data[i + 2] >= 245)
              white++;
          }
          return { white, pixels };
        };
        const mobs = debug.renderedScene?.mobs || [],
          target = mobs.find((m) => m.id === targetId),
          control = mobs.find((m) => m.id === controlId);
        const targetSample = target ? sample(target.x, target.y) : null;
        const controlSample = control ? sample(control.x, control.y) : null;
        probe.frames.push({
          now: performance.now(),
          effects: debug.effects,
          targetWhite: targetSample?.white ?? null,
          targetPixels: targetSample?.pixels ?? null,
          controlWhite: controlSample?.white ?? null,
          controlPixels: controlSample?.pixels ?? null,
          ring: (debug.ring || []).map((item) => {
            if (item.owner !== undefined && item.owner !== debug.state.id) return null;
            const sampled = sample(item.x, item.y, 9);
            return {
              key: item.key,
              unitKey: item.unitKey,
               slot: item.slot,
               charge: item.charge,
              ready: item.ready,
               hp: item.hp,
              white: sampled.white,
              pixels: sampled.pixels,
            };
          }),
        });
        requestAnimationFrame(capture);
      };
      requestAnimationFrame(capture);
    },
    { targetId: target.id, controlId: control.id },
  );
  await nextFrame(page);
  const mobBaseline = await page.evaluate(
    () => window.__canvasEffectsProbe.frames.at(-1)?.targetPixels,
  );
  app.world.damageMob(target, mobStats(target.type, target.rarity).armor + 1, p);
  await page.waitForFunction(
    (id) =>
      window.__canvasEffectsProbe.frames.some((f) =>
        f.effects.flashes.includes(JSON.stringify(["mob", id])),
      ),
    target.id,
  );
  const flashShot = "canvas-mob-hit-flash.png";
  await page.screenshot({ path: path.join(artifacts, flashShot) });
  screenshots.push(flashShot);
  await page.waitForTimeout(300);
  const mobFrames = await page.evaluate(
    () => window.__canvasEffectsProbe.frames,
  );
  const mobMix = bestSameFrameMix(await page.evaluate(() => window.__flashPixelProbe.draws), ["mob", target.id]);
  assert.ok(
    mobMix.changed > 20 &&
      mobMix.matches >= Math.max(8, Math.floor(mobMix.changed * 0.05)),
    `injured mob pixels should match original + ${FLASH_OPACITY * 100}% white (${JSON.stringify(mobMix)})`,
  );
  assert.ok(
    mobFrames.every(
      (f) => !f.effects.flashes.includes(JSON.stringify(["mob", control.id])),
    ),
    "same-type unhurt mob identity isolated",
  );
  assert.ok(
    mobFrames.every((f) => f.controlWhite < 40),
    "same-type unhurt mob actual pixels unchanged",
  );
  assert.ok(
    restoredPixels(mobBaseline, mobFrames.at(-1)?.targetPixels) > 0.6,
    "mob pixels return to the original colors after flash",
  );
  assert.ok(
    mobFrames.some((f) => f.effects.cachedLayers > 0),
    "flash uses actual cached entity layer",
  );
  pass(
    "真实服务器伤害使指定怪物主体Canvas像素闪白后恢复，同类型未受伤怪物不串白",
  );

  // Put one of two identical petals into an actual stationary-cactus contact.
  const contactMob = app.world.spawnMob("cactus", 0, { x: p.x + 105, y: p.y });
  contactMob.hp = contactMob.maxHp = 1e9;
  p.angle = 0;
  await nextFrame(page);
  await page.evaluate(() => {
    window.__canvasEffectsProbe.frames = [];
  });
  await nextFrame(page);
  const petalBaseline = await page.evaluate(
    () => window.__canvasEffectsProbe.frames.at(-1)?.ring.find((item) => item?.slot === 0)?.pixels,
  );
  await page.keyboard.down("Space");
  await page.waitForFunction(
    (id) =>
      window.__canvasEffectsProbe.frames.some((f) =>
        f.effects.flashes.includes(JSON.stringify(["petal", id, "0"])),
      ),
    p.id,
  );
  const petalShot = "canvas-petal-hit-flash.png";
  await page.screenshot({ path: path.join(artifacts, petalShot) });
  screenshots.push(petalShot);
  await page.keyboard.up("Space");
  app.world.mobs.delete(contactMob.id);
  await page.waitForTimeout(300);
  const petalFrames = await page.evaluate(
    () => window.__canvasEffectsProbe.frames,
  );
  const petalMix = bestSameFrameMix(await page.evaluate(() => window.__flashPixelProbe.draws), ["petal", p.id, "0"]);
  assert.ok(
    petalMix.changed > 8 &&
      petalMix.matches >= Math.max(4, Math.floor(petalMix.changed * 0.05)),
    `injured petal pixels should match original + ${FLASH_OPACITY * 100}% white (${JSON.stringify(petalMix)})`,
  );
  assert.ok(
    petalFrames.some(
      (f) =>
        f.effects.flashes.includes(JSON.stringify(["petal", p.id, "0"])) &&
        !f.effects.flashes.includes(JSON.stringify(["petal", p.id, "1"])),
    ),
    "same-type petals keep owner+ring-key identity",
  );
  assert.ok(
    restoredAfterFlash(
      petalFrames,
      ["petal", p.id, "0"],
      (frame) => frame.ring.find((item) => item?.slot === 0)?.pixels,
    ) > 0.55,
    "petal flash clears back to original colors",
  );
  pass("真实花瓣碰撞伤害按owner+ring-key闪白，同类型另一单元不串白且闪白会清理");

  await page.evaluate(() => {
    window.__canvasEffectsProbe.frames = [];
  });
  const oldDrops = new Set(app.world.drops.keys());
  const oldRandom = app.world.random;
  // Deterministic scatter fixture: still runs the real damage/kill/drop paths.
  app.world.random = () => 0.7;
  try {
    app.world.damageMob(target, target.hp + mobStats(target.type, target.rarity).armor + 1, p);
  } finally {
    app.world.random = oldRandom;
  }
  const drops = [...app.world.drops.values()].filter(
    (d) => !oldDrops.has(d.id),
  );
  assert.equal(drops.length, 1);
  const drop = drops[0];
  assert.equal(Number((drop.availableAt - drop.born).toFixed(2)), DROP_FLIGHT_SECONDS);
  assert.ok(Math.hypot(drop.x - drop.fromX, drop.y - drop.fromY) >= 18);
  await page.waitForFunction(
    (id) =>
      window.__canvasEffectsProbe.frames.some((f) =>
        f.effects.drops.some(
          (d) => d.id === id && d.pose.active && Math.abs(d.pose.angle) > 0.1,
        ),
      ),
    drop.id,
  );
  const launchShot = "canvas-drop-scatter.png";
  await page.screenshot({ path: path.join(artifacts, launchShot) });
  screenshots.push(launchShot);
  await page.waitForFunction(
    (id) =>
      window.__florrDebug.effects.drops.some(
        (d) => d.id === id && !d.pose.active,
      ),
    drop.id,
  );
  const settled = await page.evaluate(
    (id) => window.__florrDebug.effects.drops.find((d) => d.id === id),
    drop.id,
  );
  assert.deepEqual(
    {
      x: settled.pose.x,
      y: settled.pose.y,
      angle: settled.pose.angle,
      scale: settled.pose.scale,
    },
    {
      x: Math.round(drop.x * 10) / 10,
      y: Math.round(drop.y * 10) / 10,
      angle: 0,
      scale: 1,
    },
  );
  await page.waitForTimeout(350);
  const after = await page.evaluate(
    (id) => window.__florrDebug.effects.drops.find((d) => d.id === id),
    drop.id,
  );
  assert.deepEqual(after.pose, { ...settled.pose, age: after.pose.age });
  const sampled = await page.evaluate((id) => {
    const d = window.__florrDebug.effects.drops.find((d) => d.id === id),
      camera = window.__florrDebug.camera,
      canvas = document.getElementById("gameCanvas"),
      g = canvas.getContext("2d"),
      dpr = canvas.width / innerWidth;
    const cx = d.pose.x - camera.x + innerWidth / 2,
      cy = d.pose.y - camera.y + innerHeight / 2;
    // Read a background patch inside the right edge, away from the icon.
    return [
      ...g.getImageData(Math.floor((cx + 12) * dpr), Math.floor(cy * dpr), 1, 1)
        .data,
    ].slice(0, 3);
  }, drop.id);
  const hex = RARITIES[drop.rarity].color;
  assert.deepEqual(
    sampled,
    [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16)),
    "actual settled drop square has full rarity RGB background",
  );
  const settledShot = "canvas-drop-settled.png";
  await page.screenshot({ path: path.join(artifacts, settledShot) });
  screenshots.push(settledShot);
  const frames = await page.evaluate(() => window.__canvasEffectsProbe.frames);
  const poses = frames.flatMap((f) =>
    f.effects.drops.filter((d) => d.id === drop.id).map((d) => d.pose),
  );
  assert.ok(poses.filter((pose) => pose.active).length >= 2);
  assert.ok(
    new Set(
      poses.filter((pose) => pose.active).map((pose) => pose.angle.toFixed(3)),
    ).size >= 2,
    "real animation rotates over multiple frames",
  );
  pass(
    "真实kill掉落按配置时长散落旋转；落地后位置/角度/缩放完全静止且Canvas方卡底色准确",
  );

  // A new kill within pickup radius may only credit inventory AFTER its flight.
  const closeMob = app.world.spawnMob("cactus", 0, { x: p.x + 40, y: p.y });
  const previous = structuredClone(p.profile.inventory),
    killTime = app.world.time;
  const prior = new Set(app.world.drops.keys());
  app.world.random = () => 0.7;
  try {
    app.world.damageMob(closeMob, closeMob.hp + mobStats(closeMob.type, closeMob.rarity).armor + 1, p);
  } finally {
    app.world.random = oldRandom;
  }
  const closeDrop = [...app.world.drops.values()].find((d) => !prior.has(d.id));
  assert.ok(closeDrop);
  await page.waitForTimeout(100);
  assert.ok(
    app.world.time - killTime < DROP_FLIGHT_SECONDS,
    "sample still inside real flight period",
  );
  assert.ok(
    app.world.drops.has(closeDrop.id),
    "real flight drop cannot be picked early",
  );
  assert.deepEqual(p.profile.inventory, previous);
  await page.waitForFunction(
    (id) => !window.__florrDebug.effects.drops.some((d) => d.id === id),
    closeDrop.id,
  );
  const key = `${closeDrop.type}:${closeDrop.rarity}`;
  await page.waitForFunction(
    ({ key, count }) =>
      window.__florrDebug.state.profile.inventory[key] === count,
    { key, count: (previous[key] || 0) + 1 },
  );
  assert.equal(p.profile.inventory[key], (previous[key] || 0) + 1);
  assert.ok(app.world.time >= closeDrop.availableAt);
  pass(
    "拾取半径内真实掉落在配置动画完成前不入库存，完成后自动拾取且effects清理",
  );
  await page.evaluate(() => {
    window.__canvasEffectsProbe.active = false;
  });
  await nextFrame(page);
  return {
    mobWhiteMax: Math.max(...mobFrames.map((f) => f.targetWhite || 0)),
    controlWhiteMax: Math.max(...mobFrames.map((f) => f.controlWhite || 0)),
    petalWhiteMax: Math.max(...petalFrames.map((f) => f.ring.find((item) => item?.slot === 0)?.white || 0)),
    scatterFrames: poses.filter((p) => p.active).length,
    dropRGB: sampled,
    dropDuration: DROP_FLIGHT_SECONDS,
  };
}
