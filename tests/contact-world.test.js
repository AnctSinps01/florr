import test from "node:test";
import assert from "node:assert/strict";
import { GameWorld } from "../server/world.js";
import { MOBS, WORLD, petalStats } from "../shared/catalog.js";
import { FLOWER_RADIUS, MOB_BASE_SPEED, PLAYER_HIT_KNOCKBACK_DISTANCE } from "../shared/balance.js";
import { CONTACT_MOTION } from "../shared/config/contact.js";
import { integrateContactMotion } from "../shared/contact-forces.js";
import { PETAL_ORBIT } from "../shared/config/petals.js";
import { TICK_SECONDS } from "../shared/simulation.js";

// Regression source only: execution and service operations are not authorized.
const origin = { x: 3000, y: 3000 };
const near = (actual, expected, epsilon = 1e-7) => assert.ok(
  Math.abs(actual - expected) <= epsilon, `${actual} should be near ${expected}`);
const roundedVelocity = value => Math.round(value * 100) / 100;

function fixture(loadout = []) {
  const events = [], world = new GameWorld({ random: () => 0.5,
    onEvent: event => events.push(event) });
  world.mobs.clear(); world.drops.clear(); world.encounters = [];
  world.spawnTimer = -Infinity; world.time = 10;
  const inventory = {};
  for (const item of loadout) {
    const key = `${item.type}:${item.rarity}`;
    inventory[key] = (inventory[key] || 0) + 1;
  }
  const player = world.addPlayer("contact-player", { name: "contact", level: 60,
    xp: 0, kills: 0, inventory, talents: [], loadout, reserve: [] });
  player.x = origin.x; player.y = origin.y; player.angle = 0;
  player.lastBodyHit = -Infinity;
  events.length = 0;
  return { world, player, events };
}
function step(world, dt = TICK_SECONDS) {
  for (const player of world.players.values()) player.inputAt = world.time;
  world.update(dt);
}
function placeObstacle(world, player, type = "dummy", fraction = 0.65) {
  const mob = world.spawnMob(type, 0, origin);
  player.x = mob.x + (FLOWER_RADIUS + mob.radius) * fraction;
  player.y = mob.y;
  return mob;
}
function activeBodies(player) {
  return player.petals.filter(Boolean).flatMap(item => item.egg
    ? item.charges.filter(charge => charge.state === "pop" && charge.hp > 0)
    : item.ready && item.hp > 0 ? [item] : []);
}

// The flower is only placed once. Repeated separation comes from real updates,
// not from a test resetting positions or re-injecting contact velocity each tick.
test("a fixed dummy pushes a stationary flower apart over time without a one-step tangent snap", () => {
  const { world, player } = fixture(), dummy = placeObstacle(world, player);
  player.invulnerableUntil = Infinity;
  const startX = player.x, reach = FLOWER_RADIUS + dummy.radius;
  const initialOverlap = reach - (player.x - dummy.x);
  step(world);
  const firstTravel = player.x - startX;
  assert.ok(firstTravel > 0 && firstTravel < initialOverlap,
    "the first finite force step should still leave some compression");
  assert.ok(player.x - dummy.x < reach);
  assert.ok(player.pushVx > 0);
  const firstX = player.x;
  let previousX = firstX;
  for (let i = 0; i < 30; i++) {
    step(world);
    assert.ok(player.x >= previousX - 1e-9, "outward contact drift must not reverse into the obstacle");
    near(player.y, origin.y);
    near(dummy.x, origin.x); near(dummy.y, origin.y);
    previousX = player.x;
  }
  assert.ok(player.x > firstX);
  assert.ok(player.x - dummy.x >= reach - initialOverlap * 0.02,
    "continued updates should strongly remove the initial overlap");
  assert.equal(dummy.pushVx || 0, 0);
  assert.equal(dummy.pushVy || 0, 0);
});

test("cached body contacts survive separation, defer hit knockback, and discard mobs killed first by a petal", () => {
  const setup = invulnerable => {
    const state = fixture();
    state.mob = placeObstacle(state.world, state.player, "dummy", 0.99);
    state.player.pushVx = CONTACT_MOTION.maxSpeed;
    if (invulnerable) state.player.invulnerableUntil = Infinity;
    return state;
  };
  const live = setup(false), protectedState = setup(true);
  const hp = live.player.hp;
  step(live.world); step(protectedState.world);
  assert.ok(live.player.x - live.mob.x > FLOWER_RADIUS + live.mob.radius,
    "the stored outward drift should finish separating the pair before combat");
  assert.ok(live.events.some(event => event.type === "hit" && event.kind === "player" && event.id === live.player.id),
    "pre-motion contact must still damage after the geometry has separated");
  assert.ok(live.player.hp < hp);
  near(live.player.x, protectedState.player.x,
    1e-7); // Damage changes velocity for the next tick, never this tick's position.
  near(live.player.pushVx - protectedState.player.pushVx,
    PLAYER_HIT_KNOCKBACK_DISTANCE * CONTACT_MOTION.drag);
  live.events.length = 0;
  step(live.world); step(protectedState.world);
  const delayedTravel = live.player.x - protectedState.player.x;
  assert.ok(delayedTravel > 0 && delayedTravel < PLAYER_HIT_KNOCKBACK_DISTANCE,
    "the existing knockback distance must begin as gradual drift on the following update");
  assert.equal(live.events.some(event => event.type === "hit" && event.kind === "player"), false,
    "a separated pair must not reuse last tick's contact cache");

  const killed = fixture([{ type: "basic", rarity: 0 }]);
  const cactus = placeObstacle(killed.world, killed.player, "cactus", 0.8);
  cactus.hp = 1;
  const petal = killed.player.petals[0], radius = petalStats(petal.type, petal.rarity).radius;
  petal.x = cactus.x + cactus.radius + radius * 0.8;
  petal.y = cactus.y; petal.vx = petal.vy = 0;
  const beforeHp = killed.player.hp;
  step(killed.world);
  assert.equal(killed.world.mobs.has(cactus.id), false);
  assert.ok(killed.events.some(event => event.type === "hit" && event.id === cactus.id && event.kind === "mob"),
    "the ordinary petal must really deal the lethal hit");
  assert.equal(killed.events.some(event => event.type === "hit" && event.id === cactus.id && event.cause === "body"), false);
  assert.equal(killed.events.some(event => event.type === "hit" && event.kind === "player"), false,
    "a mob removed by petal combat must not retaliate from a stale body contact");
  near(killed.player.hp, beforeHp);
});

test("equal moving mobs retain normal control drive while each contact drift is integrated only once", () => {
  const { world } = fixture();
  world.players.clear();
  const a = world.spawnMob("ant", 0, origin);
  const b = world.spawnMob("ant", 0, { x: origin.x, y: origin.y + a.radius * 1.3 });
  for (const mob of [a, b]) { mob.walkAngle = 0; mob.walkUntil = Infinity; }
  const drive = (MOBS.ant.speed ?? MOB_BASE_SPEED) * 0.3;
  const initialMiddleY = (a.y + b.y) / 2;
  let previousA = { x: a.x, y: a.y }, previousB = { x: b.x, y: b.y };
  for (let frame = 1; frame <= 5; frame++) {
    step(world);
    near(a.x, origin.x + drive * TICK_SECONDS * frame);
    near(b.x, a.x);
    near((a.y + b.y) / 2, initialMiddleY);
    near(a.vx, drive); near(b.vx, drive);
    near(a.vy, (a.y - previousA.y) / TICK_SECONDS);
    near(b.vy, (b.y - previousB.y) / TICK_SECONDS);
    if (frame === 1) {
      assert.ok(a.y < previousA.y && b.y > previousB.y);
      assert.ok(b.y - a.y < a.radius + b.radius,
        "mob contacts should also keep a finite first step instead of projecting apart");
    }
    previousA = { x: a.x, y: a.y }; previousB = { x: b.x, y: b.y };
  }
  assert.ok(b.y - a.y > b.radius * 1.3);
  assert.ok(a.pushVy < 0 && b.pushVy > 0);
  const snapshot = world.snapshot();
  for (const mob of [a, b]) {
    const row = snapshot.mobs.find(entry => entry.id === mob.id);
    near(row.vx, roundedVelocity(mob.vx)); near(row.vy, roundedVelocity(mob.vy));
  }
  world.mobs.delete(b.id);
  const reference = { ...a, x: a.x + drive * TICK_SECONDS };
  // The helper owns its integration formula. The world must invoke that public
  // contract exactly once after control movement, including when contact ends.
  integrateContactMotion(reference, TICK_SECONDS, WORLD, a.radius);
  const beforeFree = { x: a.x, y: a.y };
  step(world);
  near(a.x, reference.x); near(a.y, reference.y);
  near(a.pushVx, reference.pushVx); near(a.pushVy, reference.pushVy);
  near(a.vx, (a.x - beforeFree.x) / TICK_SECONDS);
  near(a.vy, (a.y - beforeFree.y) / TICK_SECONDS);
});

test("flower contact translation reaches every orbit endpoint in the same tick and snapshots expose only total velocities", () => {
  const { world, player } = fixture([{ type: "basic", rarity: 0 }, { type: "antEgg", rarity: 0 }]);
  player.invulnerableUntil = Infinity;
  player.stance = "attack";
  for (const item of player.petals.filter(Boolean)) if (item.egg)
    for (const charge of item.charges) Object.assign(charge,
      { state: "pop", cooldown: 0, popTimer: 100, hp: charge.maxHp });
  step(world, 0);
  const bodies = activeBodies(player), spin = 1.9;
  for (const body of bodies) {
    body.x = body.targetX; body.y = body.targetY;
    body.vx = -spin * (body.y - player.y); body.vy = spin * (body.x - player.x);
  }
  // Place the obstacle to the left, leaving all extended physical units outside
  // contact. Its only role here is to create genuine flower contact translation.
  const dummy = world.spawnMob("dummy", 0, { x: player.x, y: player.y });
  // The actual spawned radius, rather than a historical mob-size table, sets
  // the fixture geometry once before simulation.
  dummy.x = dummy.homeX = player.x - (FLOWER_RADIUS + dummy.radius) * 0.65;
  const before = { x: player.x, y: player.y };
  const original = world.simulatePetals.bind(world);
  let observed = false;
  world.simulatePetals = (living, dt, spatial, frames) => {
    observed = true;
    assert.ok(player.x > before.x);
    const meanVx = (player.x - before.x) / dt, meanVy = (player.y - before.y) / dt;
    for (const body of bodies) {
      const offsetX = body.targetX - player.x, offsetY = body.targetY - player.y;
      near(Math.hypot(offsetX, offsetY), PETAL_ORBIT.attack);
      const frame = frames.get(body);
      assert.ok(frame);
      near(frame.endVx, meanVx - spin * offsetY);
      near(frame.endVy, meanVy + spin * offsetX);
    }
    return original(living, dt, spatial, frames);
  };
  step(world);
  assert.equal(observed, true);
  near(player.vx, (player.x - before.x) / TICK_SECONDS);
  near(player.vy, (player.y - before.y) / TICK_SECONDS);
  const snapshot = world.snapshot(player), row = snapshot.players.find(entry => entry.id === player.id);
  near(row.vx, roundedVelocity(player.vx)); near(row.vy, roundedVelocity(player.vy));
  assert.equal(row.ring.length, bodies.length);
  for (const body of bodies) {
    const key = body.index === undefined ? `${body.slot}` : `${body.slot}:${body.index}`;
    const entry = row.ring.find(ring => ring.unitKey === key);
    assert.ok(entry);
    near(entry.vx, roundedVelocity(body.vx)); near(entry.vy, roundedVelocity(body.vy));
  }
  const forbidden = new Set(["pushVx", "pushVy", "previousX", "previousY", "motion", "startX", "startY", "startVx", "startVy", "endVx", "endVy"]);
  const visit = value => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      assert.equal(forbidden.has(key), false, `private contact/frame field leaked: ${key}`);
      visit(child);
    }
  };
  visit(snapshot);
});

test("player death clears contact drift and respawn cannot reuse a pre-death impulse", () => {
  const { world, player, events } = fixture();
  placeObstacle(world, player);
  player.hp = 0.01;
  player.pushVx = CONTACT_MOTION.maxSpeed / 10;
  player.pushVy = CONTACT_MOTION.maxSpeed / 20;
  step(world);
  assert.equal(player.alive, false);
  assert.equal(player.hp, 0);
  assert.ok(events.some(event => event.type === "death" && event.id === player.id));
  for (const key of ["vx", "vy", "pushVx", "pushVy"]) assert.equal(player[key], 0);
  const dead = world.snapshot(player).players.find(entry => entry.id === player.id);
  assert.equal(dead.vx, 0); assert.equal(dead.vy, 0);
  world.mobs.clear();
  // Simulate an obsolete queued impulse as well: respawn must explicitly clear
  // it instead of relying solely on the death path having already done so.
  player.pushVx = CONTACT_MOTION.maxSpeed / 2;
  player.pushVy = -CONTACT_MOTION.maxSpeed / 2;
  world.respawn(player);
  assert.equal(player.alive, true);
  for (const key of ["vx", "vy", "pushVx", "pushVy"]) assert.equal(player[key], 0);
  near(player.x, WORLD.spawn.x); near(player.y, WORLD.spawn.y);
  const spawned = { x: player.x, y: player.y };
  step(world);
  near(player.x, spawned.x); near(player.y, spawned.y);
  assert.equal(player.vx, 0); assert.equal(player.vy, 0);
});
