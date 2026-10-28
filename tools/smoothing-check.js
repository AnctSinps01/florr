import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { petalStats } from "../shared/catalog.js";
import { PLAYER_BASE_SPEED } from "../shared/balance.js";
import { PETAL_ORBIT } from "../shared/config/petals.js";
import { startSession, join, root, artifacts } from "./canvas-test-utils.js";

const label = process.argv[2] || "before";
assert.ok(
  ["before", "after"].includes(label),
  "Usage: node tools/smoothing-check.js before|after",
);
const clientSource = fs.readFileSync(
  path.join(root, "public/client.js"),
  "utf8",
);
const session = await startSession(`smoothing-${label}`);
const TAU = Math.PI * 2;
function wrap(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
const quantile = (a, p) => {
  const s = [...a].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) * p)] ?? 0;
};
function stats(values, expected) {
  const mean = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length),
    sd = Math.sqrt(
      values.reduce((a, b) => a + (b - mean) ** 2, 0) /
        Math.max(1, values.length),
    );
  return {
    samples: values.length,
    mean,
    sd,
    coefficientOfVariation: sd / Math.max(1e-8, Math.abs(mean)),
    p05: quantile(values, 0.05),
    p50: quantile(values, 0.5),
    p95: quantile(values, 0.95),
    max: Math.max(0, ...values),
    nearZeroFrames: values.filter((v) => Math.abs(v) < expected * 0.1).length,
    largeJumpFrames: values.filter((v) => Math.abs(v) > expected * 1.8).length,
  };
}
try {
  session.app.world.mobs.clear();
  const target = session.app.world.spawnMob("cactus", 0, { x: 1100, y: 2350 });
  target.x = 1100;
  target.y = 2350;
  const update = session.app.world.update.bind(session.app.world);
  session.app.world.update = (dt) => {
    update(dt);
    for (const id of session.app.world.mobs.keys())
      if (id !== target.id) session.app.world.mobs.delete(id);
    target.x = 1100;
    target.y = 2350;
    target.angle = wrap(session.app.world.time * 1.3);
    target.hp = target.maxHp;
  };
  const { page } = await session.context();
  // Freeze the exact version loaded for this run while the main agent works.
  await page.route("**/client.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript; charset=utf-8",
      body: clientSource,
    }),
  );
  await page.addInitScript(() => {
    const measurements = (window.__smoothingInstrumentation = {
      frameCosts: [],
      mobAngles: [],
      lastAngle: null,
    });
    const originalRAF = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = function (callback) {
      return originalRAF(function (now) {
        const begin = performance.now();
        callback(now);
        if (callback.name === "frame")
          measurements.frameCosts.push({
            now,
            cost: performance.now() - begin,
          });
      });
    };
    const rotate = CanvasRenderingContext2D.prototype.rotate;
    CanvasRenderingContext2D.prototype.rotate = function (angle) {
      if (this.canvas.id === "gameCanvas") {
        const debug = window.__florrDebug,
          raw = debug?.state.snapshot?.mobs.find((m) => m.type === "cactus");
        if (raw) {
          const camera = debug.camera,
            t = this.getTransform();
          if (
            Math.abs(t.e - (raw.x - camera.x + innerWidth / 2)) < 0.2 &&
            Math.abs(t.f - (raw.y - camera.y + innerHeight / 2)) < 0.2 &&
            Math.abs(t.a - 1) < 0.001 &&
            Math.abs(t.b) < 0.001
          ) {
            measurements.lastAngle = angle - Math.PI;
          }
        }
      }
      return rotate.call(this, angle);
    };
  });
  await page.reload();
  await join(page, "平滑诊断");
  await page.mouse.move(720, 450);
  await page.keyboard.down("KeyD");
  await page.waitForTimeout(1200);
  const raw = await page.evaluate(async () => {
    const frames = [],
      states = [];
    let lastTick = -1;
    const start = performance.now();
    await new Promise((resolve) => {
      function sample(now) {
        const debug = window.__florrDebug,
          p = debug.player,
          s = debug.state.snapshot;
        const m = s?.mobs.find((m) => m.type === "cactus");
        if (s && s.tick !== lastTick) {
          lastTick = s.tick;
          states.push({
            received: now,
            time: s.time,
            tick: s.tick,
            player: s.players.find((p) => p.id === debug.state.id),
            mob: m,
          });
        }
        const ring = (debug.ring || []).filter((item) => item.owner === debug.state.id || item.owner === undefined),
           petal = ring.find((item) => item.ready);
        if (p && petal)
          frames.push({
            now,
            x: p.x,
            y: p.y,
            angle: p.angle,
            petalX: petal.x - p.x,
            petalY: petal.y - p.y,
            mobAngle: window.__smoothingInstrumentation.lastAngle,
            rawTick: s.tick,
            rawTime: s.time,
            input: debug.state.input,
            renderTimeline: debug.renderTimeline ?? null,
          });
        if (now - start >= 4200) resolve();
        else requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    return {
      frames,
      states,
      frameCosts: window.__smoothingInstrumentation.frameCosts.filter(
        (f) => f.now >= start,
      ),
      metrics: window.__florrDebug.metrics,
      buffer: window.__florrDebug.smoothing ?? null,
    };
  });
  await page.keyboard.up("KeyD");
  const frameDt = [],
    centerSpeed = [],
    petalSpeed = [],
    petalAngularSpeed = [],
    monsterAngularSpeed = [];
  for (let i = 1; i < raw.frames.length; i++) {
    const a = raw.frames[i - 1],
      b = raw.frames[i],
      dt = (b.now - a.now) / 1000;
    if (dt <= 0) continue;
    frameDt.push(dt * 1000);
    centerSpeed.push(Math.hypot(b.x - a.x, b.y - a.y) / dt);
    petalSpeed.push(Math.hypot(b.petalX - a.petalX, b.petalY - a.petalY) / dt);
    petalAngularSpeed.push(
      Math.abs(
        wrap(Math.atan2(b.petalY, b.petalX) - Math.atan2(a.petalY, a.petalX)),
      ) / dt,
    );
    if (a.mobAngle !== null && b.mobAngle !== null)
      monsterAngularSpeed.push(Math.abs(wrap(b.mobAngle - a.mobAngle)) / dt);
  }
  const intervals = raw.states
    .slice(1)
    .map((s, i) => Math.round((s.time - raw.states[i].time) * 1000));
  const cost = raw.frameCosts.map((f) => f.cost);
  const equippedStats = (raw.states[0].player.petals || []).filter(Boolean)
    .map(petal => petalStats(petal.type, petal.rarity));
  const expectedPlayerSpeed = PLAYER_BASE_SPEED +
    equippedStats.reduce((sum, stats) => sum + (stats.speed || 0), 0);
  const expectedOrbitRadiansPerSecond = 1.9 +
    equippedStats.reduce((sum, stats) => sum + (stats.spin || 0), 0);
  const report = {
    label,
    recordedAt: new Date().toISOString(),
    isolation: { randomPort: true, productionUntouched: true },
    fixture: {
      warmupMs: 1200,
      durationMs: 4200,
      movement: "real KeyD held throughout warmup and recording",
      expectedPlayerSpeed,
      expectedOrbitRadiansPerSecond,
      expectedMonsterRadiansPerSecond: 1.3,
      monster:
        "single non-contact cactus at fixed position; world angle advances 1.3rad/s with wrap",
    },
    instrumentation: {
      frame:
        "rAF samples after actual frame drawing; movement from __florrDebug.player, raw authoritative states captured by tick",
      mob: "Canvas.rotate interception when main-context translation matches the one stationary cactus, before rotation; angle minus original art offset PI",
      renderCost:
        "wall time around callback named frame, includes terrain/entities/CanvasUI, excludes recording callback",
      clientFingerprint: clientSource.includes("SnapshotBuffer")
        ? "snapshot-buffer"
        : clientSource.includes("snapshot-buffer")
          ? "snapshot-buffer"
          : "old alpha plus dt*24",
    },
    summary: {
      fps: 1000 / (frameDt.reduce((a, b) => a + b, 0) / frameDt.length),
      frames: raw.frames.length,
      rafDtMs: {
        p50: quantile(frameDt, 0.5),
        p95: quantile(frameDt, 0.95),
        max: Math.max(...frameDt),
        over25ms: frameDt.filter((v) => v > 25).length,
        over50ms: frameDt.filter((v) => v > 50).length,
      },
      renderCostMs: {
        p50: quantile(cost, 0.5),
        p95: quantile(cost, 0.95),
        max: Math.max(...cost),
        over16ms: cost.filter((v) => v > 16.67).length,
      },
      centerSpeed: stats(centerSpeed, expectedPlayerSpeed),
      petalRelativeSpeed: stats(petalSpeed, PETAL_ORBIT.normal * expectedOrbitRadiansPerSecond),
      petalRelativeAngularSpeed: stats(
        petalAngularSpeed,
        expectedOrbitRadiansPerSecond,
      ),
      monsterAngularSpeed: stats(monsterAngularSpeed, 1.3),
      snapshotIntervalsMs: [...new Set(intervals)].sort((a, b) => a - b),
      allInputsMoveRight: raw.frames.every(
        (f) =>
          f.input.x === 1 && f.input.y === 0 && f.input.stance === "neutral",
      ),
    },
    errors: session.errors,
    raw,
  };
  const baselinePath = path.join(artifacts, "smoothing-before.json");
  if (label === "after" && fs.existsSync(baselinePath)) {
    const before = JSON.parse(fs.readFileSync(baselinePath, "utf8")).summary;
    report.comparison = Object.fromEntries(
      [
        "centerSpeed",
        "petalRelativeSpeed",
        "petalRelativeAngularSpeed",
        "monsterAngularSpeed",
      ].map((key) => [
        key,
        {
          beforeCV: before[key].coefficientOfVariation,
          afterCV: report.summary[key].coefficientOfVariation,
          variationReduction:
            1 -
            report.summary[key].coefficientOfVariation /
              before[key].coefficientOfVariation,
          beforeLargeJumps: before[key].largeJumpFrames,
          afterLargeJumps: report.summary[key].largeJumpFrames,
          beforeNearZero: before[key].nearZeroFrames,
          afterNearZero: report.summary[key].nearZeroFrames,
        },
      ]),
    );
  }
  fs.writeFileSync(
    path.join(artifacts, `smoothing-${label}.json`),
    JSON.stringify(report, null, 2),
  );
  assert.equal(session.errors.length, 0, "browser errors");
  assert.ok(raw.frames.length > 100, "enough real rAF frames");
  assert.ok(
    report.summary.allInputsMoveRight,
    "uninterrupted real keyboard movement",
  );
  assert.ok(
    monsterAngularSpeed.length > 100,
    "observed actual monster drawing rotations",
  );
  assert.ok(
    report.summary.petalRelativeSpeed.largeJumpFrames <= Math.ceil(raw.frames.length * 0.05),
    `ring motion has too many large jumps: ${report.summary.petalRelativeSpeed.largeJumpFrames}/${raw.frames.length}`,
  );
  assert.ok(
    report.summary.petalRelativeAngularSpeed.largeJumpFrames <= Math.ceil(raw.frames.length * 0.05),
    `ring angular motion has too many large jumps: ${report.summary.petalRelativeAngularSpeed.largeJumpFrames}/${raw.frames.length}`,
  );
  console.log(
    JSON.stringify(
      { label, ...report.summary, errors: report.errors },
      null,
      2,
    ),
  );
} finally {
  await session.close();
}
