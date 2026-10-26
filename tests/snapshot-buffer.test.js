import test from "node:test";
import assert from "node:assert/strict";
import { SnapshotBuffer } from "../public/snapshot-buffer.js";
import { GameWorld } from "../server/world.js";
import { freshProfile } from "../server/store.js";

test("wire snapshots supply actual velocity and poison hit-time for smooth presentation", () => {
  const world = new GameWorld({ random: () => 0.5 });
  world.mobs.clear();
  const player = world.addPlayer("p", freshProfile());
  player.x = 1800;
  player.y = 1500;
  world.rebuildPetals(player, true);
  player.input = { x: 1, y: 0 };
  player.inputAt = world.time;
  const mob = world.spawnMob("cactus", 0, { x: 2100, y: 1500 });
  mob.poison = 4;
  mob.poisonUntil = 2;
  const hp = mob.hp;
  world.update();
  const state = world.snapshot(player),
    p = state.players[0],
    m = state.mobs[0];
  assert.equal(p.vx, 165);
  assert.equal(p.vy, 0);
  assert.ok(
    p.petals.every(
      (item) => !item || (Number.isFinite(item.vx) && Number.isFinite(item.vy)),
    ),
  );
  assert.ok(Number.isFinite(m.vx) && Number.isFinite(m.vy));
  assert.ok(mob.hp < hp);
  assert.equal(m.hurtAt, world.time);
});
const snap = (time, x = time * 165, extra = {}) => ({
  time,
  players: [
    {
      id: "p",
      x,
      y: 10,
      vx: 165,
      vy: 0,
      angle: time,
      alive: true,
      petals: [
        {
          type: "basic",
          rarity: 0,
          x: x + 68,
          y: 10,
          vx: 165,
          vy: 0,
          ready: true,
          hp: 20,
        },
      ],
    },
  ],
  mobs: [],
  ...extra,
});

test("80/120ms arrivals use one continuous playhead, not a new animation per packet", () => {
  const buffer = new SnapshotBuffer();
  let times = [0];
  for (let i = 1; i <= 60; i++)
    times.push(times.at(-1) + (i % 2 ? 0.12 : 0.08));
  let index = 0,
    last = null;
  const speeds = [];
  for (let frame = 0; frame < 350; frame++) {
    const now = frame / 60;
    while (index < times.length && times[index] <= now + 1e-9) {
      buffer.push(snap(times[index]), times[index] * 1000);
      index++;
    }
    const scene = buffer.sample(now * 1000);
    if (!scene) continue;
    if (now > 0.4 && last) speeds.push((scene.players[0].x - last.x) * 60);
    last = { x: scene.players[0].x };
  }
  assert.ok(speeds.length > 250);
  assert.ok(
    speeds.every((v) => Math.abs(v - 165) < 1e-7),
    `speed range ${Math.min(...speeds)}..${Math.max(...speeds)}`,
  );
  assert.equal(buffer.stats.underrunFrames, 0);
});

test("buffer absorbs packet jitter without reverse motion or repeated raw-state jumps", () => {
  const buffer = new SnapshotBuffer();
  const packets = [];
  let t = 0;
  for (let i = 0; i < 60; i++) {
    packets.push({ time: t, arrival: t + 0.02 + 0.012 * Math.sin(i * 1.7) });
    t += i % 2 ? 0.08 : 0.12;
  }
  let index = 0,
    last = null;
  const speeds = [];
  for (let frame = 0; frame < 340; frame++) {
    const now = frame / 60;
    while (index < packets.length && packets[index].arrival <= now) {
      const p = packets[index++];
      buffer.push(snap(p.time), p.arrival * 1000);
    }
    const scene = buffer.sample(now * 1000);
    if (!scene) continue;
    if (now > 0.5 && last) speeds.push((scene.players[0].x - last) * 60);
    last = scene.players[0].x;
  }
  assert.ok(
    speeds.every((v) => v > 150 && v < 180),
    `${Math.min(...speeds)}..${Math.max(...speeds)}`,
  );
});

test("Hermite tangents smoothly reconstruct curved petal motion on the same player timeline", () => {
  const buffer = new SnapshotBuffer();
  const w = 1.9,
    r = 68;
  const state = (t) => {
    const s = snap(t);
    Object.assign(s.players[0].petals[0], {
      x: t * 165 + r * Math.cos(w * t),
      y: 10 + r * Math.sin(w * t),
      vx: 165 - r * w * Math.sin(w * t),
      vy: r * w * Math.cos(w * t),
    });
    return s;
  };
  for (const t of [0, 0.12, 0.2, 0.32, 0.4]) buffer.push(state(t), t * 1000);
  for (let now = 0.15; now < 0.54; now += 1 / 120) {
    const s = buffer.sample(now * 1000),
      p = s.players[0],
      a = s.time * w,
      petal = p.petals[0];
    assert.ok(
      Math.hypot(
        petal.x - p.x - r * Math.cos(a),
        petal.y - p.y - r * Math.sin(a),
      ) < 0.002,
    );
  }
});

test("monster angles interpolate through the short arc at the -pi/pi seam", () => {
  const b = new SnapshotBuffer({ delay: 0 });
  b.push(
    snap(0, 0, { mobs: [{ id: "m", x: 0, y: 0, angle: Math.PI - 0.1 }] }),
    0,
  );
  b.push(
    snap(0.12, 0, { mobs: [{ id: "m", x: 0, y: 0, angle: -Math.PI + 0.1 }] }),
    120,
  );
  assert.ok(Math.abs(b.sample(60).mobs[0].angle - Math.PI) < 1e-9);
});

test("render clones cannot mutate snapshots and latest damage/equipment/removal stays immediate", () => {
  const b = new SnapshotBuffer();
  const a = snap(0),
    c = snap(0.12);
  c.players[0].hp = 7;
  c.players[0].petals[0].ready = false;
  b.push(a, 0);
  b.push(c, 120);
  const s = b.sample(160);
  assert.equal(s.players[0].hp, 7);
  assert.equal(s.players[0].petals[0].ready, false);
  s.players[0].x = 999;
  s.players[0].petals[0].x = 999;
  assert.equal(a.players[0].x, 0);
  assert.notEqual(c.players[0].petals[0].x, 999);
  const d = snap(0.2);
  d.players[0].petals[0] = { type: "rock", rarity: 1, x: 100, y: 20 };
  b.push(d, 200);
  assert.equal(b.sample(220).players[0].petals[0].x, 100);
});

test("teleports snap, stale packets reject, stalls stay bounded, welcome resets the clock", () => {
  const b = new SnapshotBuffer({ capacity: 3 });
  b.push(snap(0, 0), 0);
  b.push(snap(0.12, 1000), 120);
  assert.equal(b.sample(160).players[0].x, 1000);
  assert.equal(b.push(snap(0.1), 200), false);
  assert.equal(b.sample(3000).time, 0.12);
  for (const t of [0.2, 0.32, 0.4]) b.push(snap(t), t * 1000);
  assert.equal(b.samples.length, 3);
  b.reset();
  assert.equal(b.sample(4000), null);
  b.push(snap(0, 0), 5000);
  assert.equal(b.sample(5000).time, 0);
});
