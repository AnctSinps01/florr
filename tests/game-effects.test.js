import test from "node:test";
import assert from "node:assert/strict";
import {
  DROP_DURATION,
  FLASH_DURATION,
  FLASH_OPACITY,
  GameEffects,
  dropPose,
  effectIdentity,
  flashEnvelope,
} from "../public/game-effects.js";

const drop = Object.freeze({
  id: "drop-1",
  type: "rose",
  rarity: 3,
  x: 128,
  y: 218,
  fromX: 100,
  fromY: 200,
  born: 10,
  availableAt: 10 + DROP_DURATION,
});
const snapshot = (time, drops = [], fields = {}) => ({
  time,
  drops,
  players: [],
  mobs: [],
  ...fields,
});
const near = (actual, expected, epsilon = 1e-9) =>
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${actual} should equal ${expected}`,
  );

test("launch starts visibly at the death center and ends upright at the exact target", () => {
  const start = dropPose(drop, drop.born);
  assert.equal(start.x, drop.fromX);
  assert.equal(start.y, drop.fromY);
  near(start.angle, 0);
  assert.equal(start.alpha, 1);
  assert.ok(start.scale >= 0.8);
  assert.equal(start.active, true);
  const end = dropPose(drop, drop.born + DROP_DURATION);
  assert.equal(end.x, drop.x);
  assert.equal(end.y, drop.y);
  assert.equal(end.angle, 0);
  assert.equal(end.scale, 1);
  assert.equal(end.active, false);
  assert.equal(end.progress, 1);
});

test("short launch remains visibly moving at 30 and 60 fps, and spin brakes quickly", () => {
  for (const fps of [30, 60]) {
    const frames = Array.from(
      { length: Math.floor(DROP_DURATION * fps) },
      (_, i) => dropPose(drop, drop.born + i / fps),
    );
    assert.ok(frames.length >= 7);
    assert.ok(frames.every((pose) => pose.alpha === 1 && pose.scale >= 0.8));
    assert.ok(new Set(frames.map((pose) => pose.x.toFixed(3))).size >= 7);
    // Reduce angle modulo π/2 to account for a square card's visual symmetry.
    const orientations = new Set(
      frames.map((pose) =>
        (((pose.angle % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)).toFixed(
          2,
        ),
      ),
    );
    assert.ok(
      orientations.size >= 5,
      `rotation must not alias away at ${fps} fps`,
    );
  }
  const a = (p) =>
    Math.abs(dropPose(drop, drop.born + DROP_DURATION * p).angle);
  assert.ok(a(0.2) - a(0.1) > 12 * (a(0.9) - a(0.8)));
  const lateAngle = a(0.8);
  assert.ok(
    Math.abs(lateAngle - Math.PI * 4) < 0.11,
    "upright by the readable final portion",
  );
});

test("reduced motion retains position feedback, suppresses rotation and scale/arc movement", () => {
  for (const progress of [0, 0.1, 0.4, 0.75, 1]) {
    const now = drop.born + DROP_DURATION * progress;
    const normal = dropPose(drop, now);
    const reduced = dropPose(drop, now, { motion: true });
    assert.equal(reduced.x, normal.x);
    assert.equal(reduced.angle, 0);
    assert.equal(reduced.scale, 1);
    assert.equal(reduced.alpha, 1);
    assert.ok(reduced.y >= drop.fromY && reduced.y <= drop.y);
  }
  assert.ok(dropPose(drop, drop.born + 0.1, { motion: true }).x > drop.fromX);
  assert.equal(
    dropPose(drop, drop.born + 0.1, { reducedMotion: true }).angle,
    0,
  );
});

test("old and legacy drops never restart; duration follows availableAt and stays within requested bounds", () => {
  const old = dropPose(drop, 99);
  assert.deepEqual(
    [old.x, old.y, old.angle, old.scale, old.active],
    [128, 218, 0, 1, false],
  );
  const legacy = dropPose({ id: "legacy", x: 4, y: 8 }, 99);
  assert.deepEqual(
    [legacy.x, legacy.y, legacy.angle, legacy.active],
    [4, 8, 0, false],
  );
  near(dropPose(drop, 10).duration, DROP_DURATION);
  assert.equal(dropPose({ ...drop, duration: 0.24 }, 10).duration, 0.24);
  assert.equal(dropPose({ ...drop, duration: 4 }, 10).duration, 1);
  assert.equal(dropPose({ ...drop, duration: 0.1 }, 10).duration, 0.2);
  assert.equal(dropPose({ ...drop, duration: -1 }, 10).duration, DROP_DURATION);
});

test("clock maps performance milliseconds to world seconds and cannot rewind on jitter", () => {
  const effects = new GameEffects();
  effects.syncSnapshot(snapshot(10), 1000);
  near(effects.worldNow(1080), 10.08);
  effects.syncSnapshot(snapshot(10.04), 1100);
  near(effects.worldNow(1100), 10.1);
  near(effects.worldNow(1120), 10.12);
  assert.equal(effects.syncSnapshot(snapshot(9.99, [drop]), 1130), false);
  assert.equal(effects.getDrops(1130).length, 0);
});

test("dropSpawn before first state immediately renders, survives an older state and joins without restart", () => {
  const effects = new GameEffects();
  assert.equal(effects.dropSpawn(drop, 1000), true);
  assert.equal(effects.getDrops(1000)[0].type, "rose");
  const before = effects.dropPose(
    effects.getDrops(1080)[0],
    effects.worldNow(1080),
  );
  near(before.progress, 0.08 / DROP_DURATION);
  effects.syncSnapshot(snapshot(9.96), 1080);
  assert.equal(effects.getDrops(1080).length, 1);
  effects.syncSnapshot(snapshot(10.08, [drop]), 1100);
  assert.equal(effects.getDrops(1100).length, 1);
  const after = effects.dropPose(
    effects.getDrops(1100)[0],
    effects.worldNow(1100),
  );
  assert.ok(after.progress >= before.progress);
  assert.ok(after.x >= before.x);
});

test("event after an established clock starts at authoritative birth and advances with state", () => {
  const effects = new GameEffects();
  effects.syncSnapshot(snapshot(9.96), 1000);
  effects.dropSpawn({ ...drop, type: "dropSpawn", petal: "rose" }, 1130);
  const payload = effects.getDrops(1130)[0];
  assert.equal(payload.type, "rose");
  near(effects.dropPose(payload, effects.worldNow(1130)).age, 0);
  effects.syncSnapshot(snapshot(10.2, [drop]), 1240);
  near(
    effects.dropPose(effects.getDrops(1240)[0], effects.worldNow(1240)).age,
    0.2,
  );
});

test("late-join snapshot shows existing drops at rest and cannot replay duplicate spawn", () => {
  const effects = new GameEffects();
  effects.syncSnapshot(snapshot(15, [drop]), 1000);
  const pose = effects.dropPose(
    effects.getDrops(1000)[0],
    effects.worldNow(1000),
  );
  assert.equal(pose.active, false);
  assert.equal(pose.x, drop.x);
  assert.equal(effects.dropSpawn(drop, 1010), false);
  assert.equal(effects.getDrops(1010).length, 1);
});

test("authoritative omission and pickup remove previews without ghost resurrection", () => {
  const effects = new GameEffects();
  effects.dropSpawn(drop, 1000);
  effects.syncSnapshot(snapshot(10.04), 1040);
  assert.equal(effects.getDrops(1040).length, 0);
  assert.equal(effects.dropSpawn(drop, 1050), false);
  effects.reset();
  effects.dropSpawn(drop, 2000);
  effects.removeDrop(drop.id, 2020);
  effects.syncSnapshot(snapshot(10.04, [drop]), 2040);
  assert.equal(effects.getDrops(2040).length, 0);
  assert.equal(effects.dropSpawn(drop, 2050), false);
  effects.reset();
  effects.syncSnapshot(snapshot(10.04, [drop]), 3000);
  effects.syncSnapshot(snapshot(10.16), 3100);
  assert.equal(effects.getDrops(3100).length, 0);
});

test("unconfirmed event previews have a bounded lifetime when state delivery stops", () => {
  const effects = new GameEffects();
  effects.dropSpawn(drop, 1000);
  assert.equal(effects.getDrops(1400).length, 1);
  assert.equal(effects.getDrops(2300).length, 0);
});

test("petal flashes isolate owner and ring key even with identical type and coordinates", () => {
  const effects = new GameEffects();
  effects.hit({ kind: "petal", owner: "alice", slot: 0, x: 2, y: 3 }, 1000);
  assert.equal(effects.flashStrength("petal", "alice", 0, 1020), 1);
  assert.equal(effects.flashStrength("petal", "alice", 1, 1020), 0);
  assert.equal(effects.flashStrength("petal", "bob", 0, 1020), 0);
  assert.equal(effects.flashStrength("mob", "alice", undefined, 1020), 0);
  assert.equal(effects.flashStrength("player", "alice", undefined, 1020), 0);
  assert.equal(
    effects.hit({ kind: "petal", id: "alice", x: 2, y: 3 }, 1020),
    false,
  );
  assert.notEqual(
    effectIdentity("petal", "a:1", 2),
    effectIdentity("petal", "a", 1),
  );
  assert.equal(effectIdentity("petal", "alice", -1), null);
});

test("snapshot hurtAt uses owner/ring-key fallback and does not replay an old hit", () => {
  const effects = new GameEffects();
  const fields = {
    mobs: [{ id: "mob-1", hurtAt: 9.95 }],
    players: [
      {
        id: "alice",
        ring: [
          { key: "1", unitKey: "1", type: "rose", slot: 1, hurtAt: 9.98 },
          { key: "5", unitKey: "5", slot: 5, hurtAt: 9.98 },
        ],
      },
    ],
  };
  effects.syncSnapshot(snapshot(10, [], fields), 1000);
  assert.ok(effects.flashStrength("mob", "mob-1", undefined, 1000) > 0.9);
  assert.equal(effects.flashStrength("petal", "alice", 1, 1000), 1);
  assert.equal(effects.flashStrength("petal", "alice", 5, 1000), 1);
  assert.equal(effects.flashStrength("petal", "alice", 2, 1000), 0);
  effects.syncSnapshot(snapshot(10.2, [], fields), 1200);
  assert.equal(effects.flashStrength("mob", "mob-1", undefined, 1200), 0);
  assert.equal(effects.flashStrength("petal", "alice", 1, 1200), 0);
});

test("event flash is immediate, smoothly fades, and a fresh hit renews feedback", () => {
  const effects = new GameEffects();
  effects.hit({ kind: "mob", id: "mob-1" }, 1000);
  assert.equal(effects.flashStrength("mob", "mob-1", undefined, 1000), 1);
  const fading = effects.flashStrength("mob", "mob-1", undefined, 1100);
  assert.ok(fading > 0 && fading < 1);
  effects.hit({ kind: "mob", id: "mob-1" }, 1110);
  assert.equal(effects.flashStrength("mob", "mob-1", undefined, 1110), 1);
  assert.equal(effects.flashStrength("mob", "mob-1", undefined, 1270), 0);
  assert.equal(flashEnvelope(FLASH_DURATION), 0);
  assert.equal(flashEnvelope(Infinity), 0);
  assert.equal(flashEnvelope(-1), 0);
});

test("flash strength remains normalized while visual white mix is forty percent", () => {
  assert.equal(FLASH_OPACITY, 0.4);
  assert.equal(flashEnvelope(0), 1);
  assert.equal(flashEnvelope(FLASH_DURATION), 0);
  const original = [60, 120, 200];
  const mixed = original.map((channel) =>
    Math.round(channel * (1 - FLASH_OPACITY) + 255 * FLASH_OPACITY),
  );
  assert.deepEqual(mixed, [138, 174, 222]);
});

test("welcome reset clears previous world time, effects and pending drops", () => {
  const effects = new GameEffects();
  effects.syncSnapshot(snapshot(300), 1000);
  effects.hit({ kind: "mob", id: "mob-1" }, 1000);
  effects.reset();
  effects.syncSnapshot(snapshot(1), 1010);
  near(effects.worldNow(1010), 1);
  assert.equal(effects.flashStrength("mob", "mob-1", undefined, 1010), 0);
  assert.equal(effects.getDrops(1010).length, 0);
});
