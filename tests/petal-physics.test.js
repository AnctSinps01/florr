import test from "node:test";
import assert from "node:assert/strict";
import {
  advancePetal,
  resolvePetalContact,
  PETAL_ATTRACTION,
  petalAttraction,
  PETAL_MOTION,
} from "../shared/petal-physics.js";
import { GameWorld } from "../server/world.js";
import { freshProfile } from "../server/store.js";
import { petalStats } from "../shared/catalog.js";
import { PETAL_ORBIT } from "../shared/config/petals.js";
import { CONTACT_MOTION } from "../shared/contact-forces.js";

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test("spring pulls without snapping, overshoots softly and damping settles it", () => {
  const body = { x: 0, y: 0, vx: 0, vy: 0 },
    target = { x: 100, y: 0 };
  const options = { ...PETAL_MOTION, stiffness: 300, damping: 17 };
  advancePetal(body, target, [], 8, 1 / 30, options);
  assert.ok(body.x > 0 && body.x < 20);
  assert.ok(body.vx > 0);
  let peak = body.x;
  for (let i = 0; i < 360; i++) {
    advancePetal(body, target, [], 8, 1 / 120, options);
    peak = Math.max(peak, body.x);
  }
  assert.ok(peak > 110 && peak < 122, `lightly damped overshoot ${peak}`);
  assert.ok(Math.abs(body.x - 100) < 0.001);
  assert.ok(Math.abs(body.vx) < 0.01);
});

test("configured attraction range scales with petal radius without moving the monster", () => {
  assert.ok(PETAL_ATTRACTION.radiusMultiplier > 1);
  assert.ok(PETAL_ATTRACTION.weight > 0);
  for (const radius of [3, 8, 14]) {
    const body = { x: 0, y: 0, vx: 0, vy: 0 };
    const monster = {
      id: `m-${radius}`,
      x: 20 + radius * PETAL_ATTRACTION.radiusMultiplier - 1e-5,
      y: 0,
      radius: 20,
      vx: 17,
      vy: -4,
    };
    const before = structuredClone(monster);
    const pull = petalAttraction(body, [monster], radius);
    assert.equal(pull.id, monster.id);
    assert.ok(pull.x > 0);
    assert.equal(
      petalAttraction(body, [{ ...monster, x: 20 + radius * PETAL_ATTRACTION.radiusMultiplier }], radius).id,
      null,
    );
    assert.deepEqual(monster, before);
  }
  const radius = 8;
  const monster = { id: "boundary", x: 28, y: 0, radius: 20 };
  const pull = petalAttraction({ x: 0, y: 0 }, [monster], radius);
  assert.equal(
    pull.x,
    PETAL_MOTION.stiffness * radius * (PETAL_ATTRACTION.radiusMultiplier - 1) * PETAL_ATTRACTION.weight,
  );
  assert.equal(pull.y, 0);
});

test("contact adds a finite normal impulse without changing position or tangential velocity", () => {
  const mob = { id: "m", x: 0, y: 0, radius: 30 };
  const body = { x: 37, y: 0, vx: -80, vy: 57 }, contacts = new Set();
  resolvePetalContact(body, mob, 8, contacts, CONTACT_MOTION.maxStep);
  assert.equal(body.x, 37); assert.equal(body.y, 0);
  assert.ok(body.vx > -80);
  assert.equal(body.vy, 57);
  assert.ok(contacts.has("m"));
  const untouched = { x: 37, y: 0, vx: -80, vy: 57 };
  resolvePetalContact(untouched, mob, 8, new Set(), 0);
  assert.deepEqual(untouched, { x: 37, y: 0, vx: -80, vy: 57 });
});

test("strong attraction compresses contact without reaching the monster center", () => {
  const mob = { id: "m", x: 0, y: 0, radius: 30 },
    body = { x: -50, y: -35, vx: 0, vy: 0 };
  const target = { x: 12, y: 0 };
  let contacts = 0,
    firstAngle = null,
    lastAngle = null;
  for (let i = 0; i < 360; i++) {
    const hit = advancePetal(body, target, [mob], 8, 1 / 120);
    assert.ok(distance(body, mob) > mob.radius / 2, `excessive compression at ${i}`);
    assert.ok([body.x, body.y, body.vx, body.vy].every(Number.isFinite));
    if (hit.size) {
      contacts++;
      const angle = Math.atan2(body.y, body.x);
      firstAngle ??= angle;
      lastAngle = angle;
    }
  }
  assert.ok(contacts > 80);
  assert.ok(
    Math.abs(lastAngle - firstAngle) > 0.4,
    "petal should slide along the boundary",
  );
  assert.ok(
    distance(body, target) > 20,
    "solid body prevents reaching a target inside it",
  );
});

test("swept contact prevents a fast petal crossing a whole monster in one tick", () => {
  const body = { x: -100, y: 0, vx: 1200, vy: 0 },
    mob = { id: "m", x: 0, y: 0, radius: 30 };
  const contacts = advancePetal(body, { x: 200, y: 0 }, [mob], 8, 0.2, {
    ...PETAL_MOTION,
    stiffness: 0,
    damping: 0,
  });
  assert.ok(contacts.has("m"));
  assert.ok(body.x < 0);
  assert.ok(body.vx < 1200);
  assert.ok([body.x, body.y, body.vx, body.vy].every(Number.isFinite));
});

test("pre-existing overlaps move outward gradually and zero time never projects", () => {
  const mob = { id: "a", x: 0, y: 0, radius: 30 };
  const body = { x: 20, y: 0, vx: 0, vy: 0 }, target = { x: 20, y: 0 };
  const options = { ...PETAL_MOTION, stiffness: 0, damping: 0,
    attraction: { range: 0, weight: 0 } };
  const before = { ...body };
  assert.ok(advancePetal(body, target, [mob], 8, 0, options).has(mob.id));
  assert.equal(body.x, before.x); assert.equal(body.vx, before.vx);
  advancePetal(body, target, [mob], 8, CONTACT_MOTION.maxStep / 4, options);
  assert.ok(body.x > 20 && body.x < 38);
  for (let i = 0; i < 100; i++) advancePetal(body, target, [mob], 8, CONTACT_MOTION.maxStep, options);
  assert.ok(body.x > 38);
});

test("analytic spring gives matching 25Hz and 100Hz free trajectories", () => {
  const a = { x: -30, y: 15, vx: 40, vy: -10 },
    b = { ...a },
    target = { x: 15, y: 25 };
  for (let i = 0; i < 50; i++) advancePetal(a, target, [], 8, 1 / 25);
  for (let i = 0; i < 200; i++) advancePetal(b, target, [], 8, 1 / 100);
  assert.ok(distance(a, b) < 1e-8);
  assert.ok(Math.abs(a.vx - b.vx) < 1e-8);
});

function fixture() {
  const world = new GameWorld({ random: () => 0 });
  world.mobs.clear();
  const profile = freshProfile("物理花");
  profile.inventory = { "rock:0": 1 };
  profile.loadout = [{ type: "rock", rarity: 0 }, null, null, null, null];
  const player = world.addPlayer("p", profile);
  player.x = 1800;
  player.y = 1500;
  player.angle = 0;
  const petal = player.petals[0];
  petal.x = player.x + PETAL_ORBIT.normal;
  petal.y = 1500;
  return { world, player, petal };
}

test("world combat deals damage during finite soft compression", () => {
  const { world, player, petal } = fixture(),
    mob = world.spawnMob("cactus", 0, { x: 1880, y: 1500 });
  for (let i = 0; i < 15; i++) {
    world.input(player, { x: 0, y: 0, stance: "neutral" });
    world.update(1 / 30);
    assert.ok([petal.x, petal.y, petal.vx, petal.vy].every(Number.isFinite));
  }
  assert.ok(mob.hp < mob.maxHp, "surface contact must still deal damage");
  assert.ok(petal.hp < petal.maxHp, "surface contact must consume durability");
});

test("stance changes pull petals out gradually instead of teleporting to the attack orbit", () => {
  const { world, player, petal } = fixture();
  world.input(player, { x: 0, y: 0, stance: "attack" });
  world.update(1 / 30);
  const first = distance(player, petal);
  assert.ok(first > PETAL_ORBIT.normal && first < PETAL_ORBIT.attack, `first radius ${first}`);
  for (let i = 0; i < 30; i++) {
    world.input(player, { x: 0, y: 0, stance: "attack" });
    world.update(1 / 30);
  }
  assert.ok(distance(player, petal) > 100);
});

test("respawn clears old petal momentum and initializes the new orbit", () => {
  const { world, player, petal } = fixture();
  petal.vx = 900;
  petal.vy = -300;
  player.alive = false;
  world.respawn(player);
  assert.equal(player.petals[0].vx, 0);
  assert.equal(player.petals[0].vy, 0);
  assert.ok(Math.abs(distance(player, player.petals[0]) - PETAL_ORBIT.normal) < 1e-7);
});
