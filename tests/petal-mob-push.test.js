import assert from "node:assert/strict";
import test from "node:test";
import { GameWorld } from "../server/world.js";
import { MOBS, PETALS, WORLD, petalStats } from "../shared/catalog.js";
import { MOB_BASE_SPEED } from "../shared/balance.js";
import { CONTACT_MOTION, integrateContactMotion } from "../shared/contact-forces.js";
import { advancePetal, resolvePetalContact } from "../shared/petal-physics.js";

// Regression source only; no tests or application checks were run this round.
const dt = Math.min(CONTACT_MOTION.maxStep, 1 / 10000);
const near = (actual, expected, epsilon = 1e-7) => assert.ok(
  Math.abs(actual - expected) <= epsilon, `${actual} should be near ${expected}`);
const position = body => ({ x: body.x, y: body.y });
const pushSpeed = body => Math.hypot(body.pushVx || 0, body.pushVy || 0);

function fixture(type = "basic") {
  const events = [], world = new GameWorld({ random: () => 0.5,
    onEvent: event => events.push(event) });
  world.mobs.clear(); world.drops.clear(); world.encounters = [];
  world.spawnTimer = -Infinity; world.time = 10;
  const player = world.addPlayer("petal-push-owner", {
    name: "push fixture", level: 60, xp: 0, kills: 0, talents: [],
    inventory: { [`${type}:0`]: 1 }, loadout: [{ type, rarity: 0 }], reserve: [],
  });
  player.x = 3000; player.y = 3000;
  const petal = player.petals[0], stats = petalStats(type, 0);
  events.length = 0;
  return { world, player, petal, stats, events };
}
function activate(body, x = 3500, y = 3000) {
  Object.assign(body, { x, y, targetX: x, targetY: y, vx: 0, vy: 0,
    hp: 1e12, maxHp: 1e12, ready: true });
  if (body.index !== undefined) Object.assign(body,
    { state: "pop", cooldown: 0, mobId: null });
  return body;
}
function overlapMob(state, body, type = "ant", extra = {}) {
  const mob = state.world.spawnMob(type, 0, { x: body.x, y: body.y }, extra);
  mob.x = mob.homeX = body.x + mob.radius + state.stats.radius * 0.75;
  mob.y = mob.homeY = body.y;
  mob.hp = mob.maxHp = 1e12;
  mob.vx = mob.vy = mob.pushVx = mob.pushVy = 0;
  return mob;
}
function assertStill(body, before) {
  assert.deepEqual(position(body), before);
  assert.equal(body.vx || 0, 0);
  assert.equal(body.vy || 0, 0);
}

test("ordinary petal recoil persists on the real mob without moving it until the next world integration", () => {
  const state = fixture(), body = activate(state.petal), mob = overlapMob(state, body);
  const before = position(mob);
  state.world.simulatePetals([state.player], dt);
  assertStill(mob, before);
  assert.ok(mob.pushVx > 0, "the actual mob, rather than a query wrapper, must retain recoil");
  near(mob.pushVy, 0);
  assert.equal(state.world.mobs.get(mob.id), mob);
  assert.ok(state.events.some(event => event.type === "hit" && event.kind === "petal"));

  // Remove all petals and targets, leaving only normal wandering plus the pending
  // impulse. The public integrator gives the reference for exactly one next step.
  state.world.players.clear();
  mob.walkAngle = Math.PI / 2; mob.walkUntil = Infinity;
  const drive = (MOBS[mob.type].speed ?? MOB_BASE_SPEED) * 0.3;
  const expected = { ...mob,
    x: mob.x + Math.cos(mob.walkAngle) * drive * dt,
    y: mob.y + Math.sin(mob.walkAngle) * drive * dt };
  integrateContactMotion(expected, dt, WORLD, mob.radius);
  state.world.update(dt);
  assert.ok(mob.x > before.x);
  near(mob.x, expected.x); near(mob.y, expected.y);
  near(mob.pushVx, expected.pushVx); near(mob.pushVy, expected.pushVy);
  near(mob.vx, (mob.x - before.x) / dt);
  near(mob.vy, (mob.y - before.y) / dt);
});

test("fixed training and static mobs receive no petal recoil or extra position integration", () => {
  for (const type of ["dummy", "cactus"]) {
    const state = fixture(), body = activate(state.petal), mob = overlapMob(state, body, type);
    const before = position(mob);
    state.world.simulatePetals([state.player], dt);
    assertStill(mob, before);
    assert.equal(pushSpeed(mob), 0);
    assert.ok(state.events.some(event => event.type === "hit" && event.kind === "petal"),
      "a fixed obstacle must still participate in petal contact combat");
    state.world.players.clear();
    state.world.update(dt);
    assert.deepEqual(position(mob), before);
    assert.equal(pushSpeed(mob), 0);
  }
});

test("friendly mobs remain outside both petal recoil and petal contact damage", () => {
  const state = fixture(), body = activate(state.petal);
  const mob = overlapMob(state, body, "ant", { eggOwner: state.player.id });
  const before = position(mob), petalBefore = position(body), hp = mob.hp, petalHp = body.hp;
  assert.equal(mob.ally, true);
  state.world.simulatePetals([state.player], dt);
  assertStill(mob, before);
  assert.deepEqual(position(body), petalBefore);
  assert.equal(pushSpeed(mob), 0);
  assert.equal(mob.hp, hp); assert.equal(body.hp, petalHp);
  assert.equal(state.events.some(event => event.type === "hit"), false);
});

test("a definition weight of zero preserves petal contact while giving the mob no recoil", () => {
  const original = Object.getOwnPropertyDescriptor(PETALS.basic, "contactWeight");
  try {
    PETALS.basic.contactWeight = 0;
    const state = fixture(), body = activate(state.petal), mob = overlapMob(state, body);
    const before = position(mob), hp = body.hp;
    assert.equal(state.stats.contactWeight, 0);
    state.world.simulatePetals([state.player], dt);
    assertStill(mob, before);
    assert.equal(pushSpeed(mob), 0);
    assert.ok(body.hp < hp, "zero weight must retain ordinary contact and wear");
  } finally {
    if (original) Object.defineProperty(PETALS.basic, "contactWeight", original);
    else delete PETALS.basic.contactWeight;
  }
});

test("each pop charge of a multi-charge egg uses the ordinary mob recoil path", () => {
  const state = fixture("antEgg"), charges = state.petal.charges.slice(0, 2);
  assert.equal(charges.length, 2);
  const mobs = charges.map((charge, index) => overlapMob(state, activate(charge, 3500 + index * 500)));
  const before = mobs.map(position);
  state.world.simulatePetals([state.player], dt);
  for (const [index, mob] of mobs.entries()) {
    assertStill(mob, before[index]);
    assert.ok(mob.pushVx > 0, `charge ${charges[index].index} must push its own contacted mob`);
    near(mob.pushVy, 0);
    assert.equal(charges[index].state, "ant");
    assert.equal(state.world.mobs.get(charges[index].mobId)?.eggCharge, charges[index].index);
    assert.ok(state.events.some(event => event.type === "hit" && event.kind === "petal" &&
      event.destroyed && event.unitKey === `0:${charges[index].index}`));
  }
});

test("legacy multi-circle queries write recoil to the real contacted circle rather than its owning mob", () => {
  const state = fixture(), body = activate(state.petal);
  const mob = state.world.spawnMob("ant", 0, { x: 5000, y: 5000 });
  mob.hp = mob.maxHp = 1e12;
  mob.pushVx = mob.pushVy = 0;
  const circle = { id: "legacy-contact-circle", x: body.x + mob.radius + state.stats.radius * 0.75,
    y: body.y, radius: mob.radius, vx: 0, vy: 0, pushVx: 0, pushVy: 0 };
  const sibling = { ...circle, id: "legacy-other-circle", x: 5500, y: 5500 };
  mob.segments = [circle, sibling];
  const ownerBefore = position(mob), circleBefore = position(circle), siblingBefore = position(sibling);
  state.world.simulatePetals([state.player], dt);
  assert.deepEqual(position(mob), ownerBefore);
  assertStill(circle, circleBefore); assertStill(sibling, siblingBefore);
  assert.ok(circle.pushVx > 0);
  near(circle.pushVy, 0);
  assert.equal(pushSpeed(mob), 0);
  assert.equal(pushSpeed(sibling), 0);
});

test("direct petal contact sends the opposite reaction with area and definition weight shares", () => {
  for (const weight of [0, 0.5, 2]) {
    const body = { id: "petal", x: 1000, y: 1000, vx: 0, vy: 0 };
    const obstacle = { id: "mob", x: 1014, y: 1000, radius: 10, vx: 0, vy: 0 };
    const before = { ...obstacle }, contacts = new Set(), reactions = [];
    const hit = resolvePetalContact(body, obstacle, 6, contacts, dt, {
      weight, bounds: WORLD, onObstacleImpulse: (other, dx, dy) => reactions.push({ other, dx, dy }),
    });
    assert.equal(hit, true);
    assert.equal(contacts.has(obstacle.id), true);
    assert.equal(body.x, 1000); assert.equal(body.y, 1000);
    assert.ok(body.vx < 0); near(body.vy, 0);
    assert.deepEqual(obstacle, before, "the callback owns storage; the solver must not move or mutate the query record");
    if (weight === 0) assert.equal(reactions.length, 0);
    else {
      assert.equal(reactions.length, 1);
      assert.equal(reactions[0].other, obstacle);
      assert.ok(reactions[0].dx > 0); near(reactions[0].dy, 0);
      near(reactions[0].dx / -body.vx, weight * 6 ** 2 / obstacle.radius ** 2);
    }
  }
});

test("advancePetal forwards the mob response while retaining compatibility with static obstacle callers", () => {
  const options = { stiffness: 0, damping: 0, maxSpeed: 1000, attraction: { range: 0, weight: 0 } };
  for (const dynamic of [false, true]) {
    const body = { id: "petal", x: 1000, y: 1000, vx: 0, vy: 0 };
    const obstacle = { id: "mob", x: 1014, y: 1000, radius: 10, vx: 0, vy: 0 };
    const before = { ...obstacle }, reactions = [];
    const contactOptions = dynamic ? { weight: 2, bounds: WORLD,
      onObstacleImpulse: (other, dx, dy) => reactions.push({ other, dx, dy }) } : {};
    const contacts = advancePetal(body, { x: body.x, y: body.y }, [obstacle], 6, dt, options, contactOptions);
    assert.equal(contacts.has(obstacle.id), true);
    assert.ok(body.x < 1000); assert.ok(body.vx < 0);
    assert.deepEqual(obstacle, before);
    assert.equal(reactions.length, dynamic ? 1 : 0);
    if (dynamic) {
      assert.equal(reactions[0].other, obstacle);
      assert.ok(reactions[0].dx > 0); near(reactions[0].dy, 0);
    }
  }
});
