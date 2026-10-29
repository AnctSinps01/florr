import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { freshProfile } from "../server/store.js";
import { MOB_AGGRO_RADIUS, MOB_TARGET_LOCK_SECONDS, ALLY_RECALL_RADIUS } from "../shared/config/balance.js";

// Regression source only: this task does not authorize executing these tests.
const origin = { x: 3000, y: 3000 };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9,
  `${actual} should equal ${expected}`);

function fixture() {
  const world = new GameWorld({ random: () => 0.5 });
  world.mobs.clear();
  world.encounters = [];
  world.spawnTimer = -Infinity;
  world.time = 10;
  return world;
}
function playerAt(world, id, x, y) {
  const player = world.addPlayer(id, freshProfile(id));
  player.x = x; player.y = y;
  player.petals = [];
  player.input = { x: 0, y: 0 };
  player.inputAt = world.time;
  return player;
}
function mobAt(world, type, x, y, owner) {
  const mob = world.spawnMob(type, 0, { x, y }, owner ? { eggOwner: owner.id } : {});
  mob.walkUntil = Infinity;
  return mob;
}
function updateAt(world, time = world.time) {
  world.time = time;
  for (const player of world.players.values()) player.inputAt = time;
  world.update(0);
}
function facing(mob, target) {
  near(Math.atan2(Math.sin(mob.angle - Math.atan2(target.y - mob.y, target.x - mob.x)),
    Math.cos(mob.angle - Math.atan2(target.y - mob.y, target.x - mob.x))), 0);
}

function hostilePair() {
  const world = fixture(), mob = mobAt(world, "ant", origin.x, origin.y);
  const a = playerAt(world, "left", origin.x - MOB_AGGRO_RADIUS * 0.3, origin.y);
  const b = playerAt(world, "right", origin.x + MOB_AGGRO_RADIUS * 0.65, origin.y);
  world.random = () => 0.9;
  return { world, mob, a, b };
}
function alliedPair() {
  const world = fixture();
  const owner = playerAt(world, "owner", origin.x, origin.y + 100);
  const ally = mobAt(world, "ant", origin.x, origin.y, owner);
  const a = mobAt(world, "ant", origin.x - MOB_AGGRO_RADIUS * 0.3, origin.y);
  const b = mobAt(world, "ant", origin.x + MOB_AGGRO_RADIUS * 0.65, origin.y);
  world.random = () => 0.9;
  return { world, owner, ally, a, b };
}

test("target locks keep one deadline, do not consume random, and switch at the exact deadline", () => {
  const world = fixture(), mob = {}, a = {}, b = {}, c = {};
  const candidates = new Set([a, b, c, a, b, a]);
  let calls = 0;
  world.random = () => { calls++; return 0.8; };
  assert.equal(world.selectAggroTarget(mob, candidates), c);
  const deadline = world.time + MOB_TARGET_LOCK_SECONDS;
  assert.equal(mob.aggroTarget, c);
  assert.equal(mob.aggroTargetUntil, deadline);
  assert.equal(calls, 1);
  for (const elapsed of [0, MOB_TARGET_LOCK_SECONDS / 2, MOB_TARGET_LOCK_SECONDS - 0.001]) {
    world.time = 10 + elapsed;
    assert.equal(world.selectAggroTarget(mob, candidates), c);
    assert.equal(mob.aggroTargetUntil, deadline, "observing a lock must not extend it");
    assert.equal(calls, 1);
  }
  world.time = deadline;
  assert.equal(world.selectAggroTarget(mob, candidates), b,
    "expiry selects among the other unique entities, excluding the current target");
  assert.equal(calls, 2);
  assert.equal(mob.aggroTargetUntil, deadline + MOB_TARGET_LOCK_SECONDS);
});

test("random selection reaches every unique candidate instead of favoring the nearest", () => {
  const world = fixture(), nearTarget = { x: 1, y: 0 }, middle = { x: 20, y: 0 }, far = { x: 100, y: 0 };
  const candidates = new Set([nearTarget, nearTarget, middle, far, nearTarget]);
  for (const [roll, expected] of [[0, nearTarget], [0.4, middle], [0.99, far]]) {
    world.random = () => roll;
    assert.equal(world.selectAggroTarget({ x: 0, y: 0 }, candidates), expected);
  }
});

test("single candidates need no RNG, invalid locks reselect immediately, and empty sets clear locks", () => {
  const world = fixture(), mob = {}, a = {}, b = {};
  world.random = () => { throw new Error("single or empty selection must not request randomness"); };
  assert.equal(world.selectAggroTarget(mob, new Set([a])), a);
  const deadline = mob.aggroTargetUntil;
  world.time = deadline;
  assert.equal(world.selectAggroTarget(mob, new Set([a])), a);
  assert.equal(mob.aggroTargetUntil, deadline + MOB_TARGET_LOCK_SECONDS);
  world.time += 0.01;
  assert.equal(world.selectAggroTarget(mob, new Set([b])), b, "invalidity overrides the unexpired lock");
  assert.equal(mob.aggroTargetUntil, world.time + MOB_TARGET_LOCK_SECONDS);
  assert.equal(world.selectAggroTarget(mob, new Set()), null);
  assert.equal(mob.aggroTarget, null);
  assert.equal(mob.aggroTargetUntil, 0);
});

test("hostile update keeps its target when distances cross, then changes to the other player", () => {
  const { world, mob, a, b } = hostilePair();
  updateAt(world);
  const chosen = mob.aggroTarget, other = chosen === a ? b : a;
  assert.ok(chosen === a || chosen === b);
  const deadline = mob.aggroTargetUntil;
  chosen.x = origin.x + MOB_AGGRO_RADIUS * 0.8;
  other.x = origin.x - MOB_AGGRO_RADIUS * 0.25;
  updateAt(world, world.time + MOB_TARGET_LOCK_SECONDS / 2);
  assert.equal(mob.aggroTarget, chosen, "a nearer alternative cannot steal the current lock");
  assert.equal(mob.aggroTargetUntil, deadline);
  assert.equal(mob.aggro, true);
  facing(mob, chosen);
  updateAt(world, deadline);
  assert.equal(mob.aggroTarget, other, "with an alternative, expiry must actually switch");
  facing(mob, other);
});

test("hostile update drops a player lock immediately on range exit, death or disconnect", () => {
  for (const invalidation of ["range", "death", "disconnect"]) {
    const { world, mob, a, b } = hostilePair();
    updateAt(world);
    const chosen = mob.aggroTarget, other = chosen === a ? b : a;
    const deadline = mob.aggroTargetUntil;
    if (invalidation === "range") chosen.x = origin.x + MOB_AGGRO_RADIUS * 1.2;
    if (invalidation === "death") { chosen.alive = false; chosen.hp = 0; }
    if (invalidation === "disconnect") world.removePlayer(chosen.id);
    updateAt(world, world.time + 0.01);
    assert.ok(world.time < deadline);
    assert.equal(mob.aggroTarget, other, invalidation);
    assert.equal(mob.aggroTargetUntil, world.time + MOB_TARGET_LOCK_SECONDS);
    facing(mob, other);
  }
});

test("hostiles include allies as targets and immediately forget a removed or changed-faction ally", () => {
  for (const invalidation of ["removed", "death", "faction"]) {
    const world = fixture();
    const owner = playerAt(world, "distant-owner", origin.x + MOB_AGGRO_RADIUS * 3, origin.y);
    const mob = mobAt(world, "ant", origin.x, origin.y);
    const ally = mobAt(world, "ant", origin.x + MOB_AGGRO_RADIUS * 0.4, origin.y, owner);
    updateAt(world);
    assert.equal(mob.aggroTarget, ally, "living allied mobs are hostile candidates");
    const fallback = playerAt(world, "fallback", origin.x - MOB_AGGRO_RADIUS * 0.4, origin.y);
    const deadline = mob.aggroTargetUntil;
    if (invalidation === "removed") world.mobs.delete(ally.id);
    if (invalidation === "death") world.killMob(ally, null);
    if (invalidation === "faction") ally.ally = false;
    updateAt(world, world.time + 0.01);
    assert.ok(world.time < deadline);
    assert.equal(mob.aggroTarget, fallback, invalidation);
  }
});

test("allies keep their target through distance changes, rotate at expiry and invalidate immediately", () => {
  for (const invalidation of ["range", "removed", "faction"]) {
    const { world, ally, a, b } = alliedPair();
    updateAt(world);
    const chosen = ally.aggroTarget, other = chosen === a ? b : a;
    assert.ok(chosen === a || chosen === b);
    let deadline = ally.aggroTargetUntil;
    chosen.x = origin.x + MOB_AGGRO_RADIUS * 0.8;
    other.x = origin.x - MOB_AGGRO_RADIUS * 0.25;
    updateAt(world, world.time + MOB_TARGET_LOCK_SECONDS / 2);
    assert.equal(ally.aggroTarget, chosen);
    assert.equal(ally.aggroTargetUntil, deadline);
    facing(ally, chosen);
    updateAt(world, deadline);
    assert.equal(ally.aggroTarget, other);
    facing(ally, other);
    deadline = ally.aggroTargetUntil;
    if (invalidation === "range") other.x = origin.x + MOB_AGGRO_RADIUS * 1.2;
    if (invalidation === "removed") world.mobs.delete(other.id);
    if (invalidation === "faction") { other.ally = true; other.eggOwner = "owner"; }
    updateAt(world, world.time + 0.01);
    assert.ok(world.time < deadline);
    assert.equal(ally.aggroTarget, chosen, invalidation);
  }
});

test("ally recall takes priority over a valid lock and returning to owner permits reacquisition", () => {
  const { world, owner, ally, a, b } = alliedPair();
  updateAt(world);
  assert.ok(ally.aggroTarget === a || ally.aggroTarget === b);
  owner.x = origin.x; owner.y = origin.y + ALLY_RECALL_RADIUS + 100;
  updateAt(world, world.time + 0.01);
  assert.equal(ally.aggro, false);
  assert.equal(ally.aggroTarget, null);
  assert.equal(ally.aggroTargetUntil, 0);
  facing(ally, owner);
  owner.y = origin.y + 100;
  updateAt(world, world.time + 0.01);
  assert.equal(ally.aggro, true);
  assert.ok(ally.aggroTarget === a || ally.aggroTarget === b);
  assert.equal(ally.aggroTargetUntil, world.time + MOB_TARGET_LOCK_SECONDS);
});

test("training mobs remain eligible allied targets and duplicated spatial records count once", () => {
  const world = fixture(), owner = playerAt(world, "owner", origin.x, origin.y + 100);
  const ally = mobAt(world, "ant", origin.x, origin.y, owner);
  const dummy = mobAt(world, "dummy", origin.x - MOB_AGGRO_RADIUS * 0.4, origin.y);
  updateAt(world);
  assert.equal(ally.aggroTarget, dummy);
  assert.equal(ally.aggro, true);
  const other = mobAt(world, "dummy", origin.x + MOB_AGGRO_RADIUS * 0.4, origin.y);
  const spatial = world.rebuildMobIndex(), query = spatial.index.queryCircle.bind(spatial.index);
  spatial.index.queryCircle = (...args) => {
    const records = query(...args);
    return [...records, ...records.filter(record => record.mob === dummy),
      ...records.filter(record => record.mob === dummy)];
  };
  const select = world.selectAggroTarget.bind(world);
  let observations = 0;
  world.selectAggroTarget = (mob, candidates) => {
    if (mob === ally) {
      observations++;
      assert.ok(candidates instanceof Set);
      assert.equal(candidates.size, 2);
      assert.ok(candidates.has(dummy) && candidates.has(other));
    }
    return select(mob, candidates);
  };
  world.time = ally.aggroTargetUntil;
  world.simulateAlly(ally, 0, spatial);
  assert.equal(observations, 1);
  assert.equal(ally.aggroTarget, other);
});

test("only actual centipede heads acquire locks in hostile and allied update paths", () => {
  for (const allied of [false, true]) {
    const world = fixture();
    const owner = allied ? playerAt(world, "owner", origin.x, origin.y + 100) : null;
    const head = mobAt(world, "centipede", origin.x, origin.y, owner);
    const parts = [...world.mobs.values()].filter(mob => mob.chainId === head.id)
      .sort((a, b) => a.chainIndex - b.chainIndex);
    assert.ok(parts.length > 1);
    const target = allied
      ? mobAt(world, "dummy", origin.x, origin.y - MOB_AGGRO_RADIUS * 0.5)
      : playerAt(world, "target", origin.x, origin.y - MOB_AGGRO_RADIUS * 0.5);
    updateAt(world);
    assert.equal(head.aggroTarget, target);
    assert.equal(head.aggro, true);
    facing(head, target);
    for (const part of parts.slice(1)) {
      assert.equal(Boolean(part.aggro), false);
      assert.equal(part.aggroTarget ?? null, null);
      assert.equal(part.aggroTargetUntil ?? 0, 0);
    }
  }
});

test("a target near only a centipede tail cannot create head aggro", () => {
  const world = fixture(), head = mobAt(world, "centipede", origin.x, origin.y);
  const parts = [...world.mobs.values()].filter(mob => mob.chainId === head.id)
    .sort((a, b) => a.chainIndex - b.chainIndex);
  const tail = parts.at(-1), span = Math.hypot(tail.x - head.x, tail.y - head.y);
  const distance = MOB_AGGRO_RADIUS + span / 2;
  const target = playerAt(world, "tail-neighbor", head.x + (tail.x - head.x) / span * distance,
    head.y + (tail.y - head.y) / span * distance);
  assert.ok(Math.hypot(target.x - tail.x, target.y - tail.y) < MOB_AGGRO_RADIUS);
  assert.ok(Math.hypot(target.x - head.x, target.y - head.y) > MOB_AGGRO_RADIUS);
  updateAt(world);
  assert.equal(Boolean(head.aggro), false);
  assert.equal(head.aggroTarget ?? null, null);
});

test("stationary mobs keep their original fixed position and do not acquire movement locks", () => {
  const world = fixture(), mob = mobAt(world, "antHole", origin.x, origin.y);
  playerAt(world, "nearby", origin.x + MOB_AGGRO_RADIUS * 0.4, origin.y);
  updateAt(world);
  updateAt(world, world.time + MOB_TARGET_LOCK_SECONDS);
  assert.equal(mob.x, origin.x);
  assert.equal(mob.y, origin.y);
  assert.equal(mob.angle, 0);
  assert.equal(mob.aggroTarget ?? null, null);
});
