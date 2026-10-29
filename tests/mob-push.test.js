import test from "node:test";
import assert from "node:assert/strict";
import { moveCirclePair, resolveMobCrowds, solveMobLinks } from "../shared/mob-bodies.js";
import { reconcileCircleChains } from "../shared/presentation/linked-circles.js";
import { CONTACT_MOTION } from "../shared/config/contact.js";
import { TICK_SECONDS } from "../shared/config/simulation.js";

const bounds = { width: 1000, height: 1000 }, dt = TICK_SECONDS;
const circle = (id, x, y, radius, extra = {}) => ({ id, x, y, radius, angle: 0, ...extra });
const near = (actual, expected, epsilon = 1e-8) => assert.ok(
  Math.abs(actual - expected) <= epsilon, `${actual} should be within ${epsilon} of ${expected}`);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const step = (mobs, box = bounds, fixed = () => false, onContact = null) =>
  resolveMobCrowds(mobs, box, fixed, onContact, { dt });
const within = (body, box) => {
  assert.ok(Number.isFinite(body.x) && Number.isFinite(body.y));
  assert.ok(body.x >= body.radius - 1e-8 && body.x <= box.width - body.radius + 1e-8);
  assert.ok(body.y >= body.radius - 1e-8 && body.y <= box.height - body.radius + 1e-8);
};

test("zero-time crowd sampling reports overlap without position correction or impulse", () => {
  const a = circle("a", 200, 200, 20), b = circle("b", 220, 200, 10), contacts = [];
  const before = structuredClone([a, b]);
  resolveMobCrowds([a, b], bounds, () => false, (left, right) => contacts.push([left.id, right.id]));
  assert.deepEqual([a, b], before);
  assert.equal(contacts.length, 1);
});

test("crowd response is smooth and shares movement inversely to squared radii", () => {
  for (const [rA, rB] of [[10, 10], [20, 10], [10, 20]]) {
    const a = circle("a", 200, 200, rA), b = circle("b", 200 + rA + rB - 10, 200, rB);
    const oldA = a.x, oldB = b.x, before = distance(a, b);
    step([a, b]);
    const movedA = oldA - a.x, movedB = b.x - oldB;
    assert.ok(movedA > 0 && movedB > 0);
    near(movedA / movedB, rB ** 2 / rA ** 2);
    assert.ok(distance(a, b) > before && distance(a, b) < rA + rB,
      "one tick leaves a finite overlap instead of snapping to tangent");
    for (let i = 0; i < 100; i++) step([a, b]);
    assert.ok(distance(a, b) >= rA + rB - 0.1);
    assert.ok(distance(a, b) < rA + rB + 10, "normal drag limits separation overshoot");
  }
});

test("fixed circles never move while mobile circles respond over time", () => {
  for (const fixedA of [false, true]) for (const fixedB of [false, true]) {
    const a = circle("a", 200, 200, 20), b = circle("b", 220, 200, 10);
    const fixed = body => body === a ? fixedA : fixedB;
    step([a, b], bounds, fixed);
    if (fixedA) { near(a.x, 200); near(a.pushVx, 0); }
    if (fixedB) { near(b.x, 220); near(b.pushVx, 0); }
    if (fixedA && fixedB) near(distance(a, b), 20);
    else assert.ok(distance(a, b) > 20 && distance(a, b) < 30);
    for (let i = 0; i < 100; i++) step([a, b], bounds, fixed);
    if (fixedA) near(a.x, 200);
    if (fixedB) near(b.x, 220);
    if (!(fixedA && fixedB)) assert.ok(distance(a, b) >= 29.9);
  }
});

test("wall-clipped impulse shares transfer only their finite step budget", () => {
  const box = { width: 200, height: 200 };
  const freeA = circle("a", 80, 100, 20), freeB = circle("b", 100, 100, 10);
  step([freeA, freeB], box);
  const budget = distance(freeA, freeB) - 20;
  const transforms = [(x, y) => [x, y], (x, y) => [200 - x, y],
    (x, y) => [y, x], (x, y) => [y, 200 - x]];
  for (const transform of transforms) for (const spare of [0, 0.1]) for (const reverse of [false, true]) {
    const [ax, ay] = transform(20 + spare, 100), [bx, by] = transform(40 + spare, 100);
    const a = circle("a", ax, ay, 20), b = circle("b", bx, by, 10);
    step(reverse ? [b, a] : [a, b], box);
    near(distance(a, b) - 20, budget);
    near(Math.hypot(a.x - ax, a.y - ay), spare);
    near(Math.hypot(b.x - bx, b.y - by), budget - spare);
    assert.ok(distance(a, b) < 30, "wall compensation must not transfer the entire overlap");
    within(a, box); within(b, box);
  }
});

test("diagonal and corner limits transfer the same normal impulse without sideways escape", () => {
  const box = { width: 200, height: 200 }, n = Math.SQRT1_2;
  const aFree = circle("a", 80, 80, 20), bFree = circle("b", 80 + 20 * n, 80 + 20 * n, 10);
  step([aFree, bFree], box);
  const budget = distance(aFree, bFree) - 20;
  for (const start of [[20, 20], [20, 100], [100, 20]]) {
    const a = circle("a", start[0], start[1], 20), b = circle("b", a.x + 20 * n, a.y + 20 * n, 10);
    const before = { ...b };
    step([a, b], box);
    near(a.x, start[0]); near(a.y, start[1]);
    near(b.x - before.x, budget * n); near(b.y - before.y, budget * n);
    assert.ok(distance(a, b) < 30);
    within(a, box); within(b, box);
  }
});

test("crowd allocation transfers diagonal wall capacity already consumed by tangent push", () => {
  const seconds = -Math.expm1(-CONTACT_MOTION.drag * dt) / CONTACT_MOTION.drag;
  const n = Math.SQRT1_2, tangentSpeed = 1 / seconds;
  const a = circle("a", 21, 100, 20, { pushVx: -tangentSpeed, pushVy: tangentSpeed });
  const b = circle("b", a.x + 20 * n, a.y + 20 * n, 10);
  const freeA = { ...a, x: 300, y: 300 }, freeB = { ...b, x: 300 + 20 * n, y: 300 + 20 * n };
  const startA = { x: freeA.x, y: freeA.y }, startB = { x: freeB.x, y: freeB.y };
  step([freeA, freeB]);
  const budget = ((freeB.x - startB.x) - (freeA.x - startA.x)) * n +
    ((freeB.y - startB.y) - (freeA.y - startA.y)) * n;
  const beforeB = { x: b.x, y: b.y };
  step([a, b]);
  near(a.x, 20); near(a.y, 101);
  near(a.pushVx, 0);
  near(b.x - beforeB.x, budget * n);
  near(b.y - beforeB.y, budget * n);
  within(a, bounds); within(b, bounds);
});

test("insufficient room stays bounded without building outward push energy", () => {
  const box = { width: 50, height: 100 };
  const a = circle("a", 20, 50, 20), b = circle("b", 40, 50, 10);
  for (let i = 0; i < 100; i++) step([a, b], box);
  near(a.x, 20); near(b.x, 40); near(a.y, 50); near(b.y, 50);
  near(a.pushVx || 0, 0); near(b.pushVx || 0, 0);
  within(a, box); within(b, box);
  const c = circle("c", 22, 50, 20), d = circle("d", 38, 50, 10);
  near(moveCirclePair(c, d, -1, 0, 14, box), 4, 1e-8);
  near(c.x, 20); near(d.x, 40);
});

test("allied affiliation does not affect response and each contact is reported once", () => {
  for (const allyA of [false, true]) for (const allyB of [false, true]) {
    const a = circle("a", 200, 200, 20, { ally: allyA });
    const b = circle("b", 220, 200, 10, { ally: allyB }), contacts = [];
    step([a, b], bounds, () => false, (left, right) => contacts.push([left.id, right.id]));
    near((b.x - 220) / (200 - a.x), 4);
    assert.equal(contacts.length, 1);
    assert.ok(contacts[0].includes("a") && contacts[0].includes("b"));
  }
});

test("contact sampling may defer integration and standalone drift integrates exactly once", () => {
  const a = circle("a", 200, 200, 20), b = circle("b", 220, 200, 10);
  resolveMobCrowds([a, b], bounds, () => false, null, { dt, integrate: false });
  near(a.x, 200); near(b.x, 220);
  assert.ok(a.pushVx < 0 && b.pushVx > 0);
  const drift = circle("drift", 500, 500, 10, { pushVx: 100 });
  step([drift]);
  assert.ok(drift.x > 500 && drift.x < 500 + 100 * dt);
  near(drift.pushVx, 100 * Math.exp(-CONTACT_MOTION.drag * dt));
});

test("signed joint correction keeps its hard area-weighted contract", () => {
  for (const error of [-10, 10]) {
    const a = circle("lead", 200, 200, 20), b = circle("body", 230 + error, 200, 10);
    moveCirclePair(a, b, 1, 0, error, bounds);
    near(a.x, 200 + error / 5);
    near(b.x, 230 + error / 5);
    near(distance(a, b), 30);
  }
  const lead = circle("lead", 20, 100, 20), body = circle("body", 40, 100, 10);
  moveCirclePair(lead, body, 1, 0, -10, bounds, true, false);
  near(lead.x, 20); near(body.x, 50);
});

function chain() {
  const radii = [20, 10, 15], positions = [[200, 200], [230, 200], [216, 210]];
  return radii.map((radius, index) => circle(`part-${index}`, ...positions[index], radius, {
    chainId: "part-0", chainIndex: index, chainLength: 3,
    chainPrev: index ? `part-${index - 1}` : null,
    chainNext: index < 2 ? `part-${index + 1}` : null,
    partIndex: index, partCount: 3, angle: 1.234, aggro: index === 0,
  }));
}
const assertLinks = entities => {
  for (let i = 0; i < entities.length; i++) {
    within(entities[i], bounds);
    if (i) near(distance(entities[i - 1], entities[i]), entities[i - 1].radius + entities[i].radius, 0.02);
  }
  near(entities[0].angle, 1.234);
  assert.equal(entities[0].aggro, true);
  assert.deepEqual(entities.map(body => body.partIndex), [0, 1, 2]);
};

test("chain joints retain hard spacing while nonadjacent contacts add finite push", () => {
  const entities = chain();
  solveMobLinks(entities, bounds);
  const head = { x: entities[0].x, y: entities[0].y };
  const contacts = [];
  step(entities, bounds, () => false, (a, b) => contacts.push([a.id, b.id]));
  assertLinks(entities);
  assert.ok(Math.hypot(entities[2].pushVx, entities[2].pushVy) > 0);
  near(entities[0].x, head.x); near(entities[0].y, head.y);
  assert.equal(contacts.filter(ids => ids.includes("part-0") && ids.includes("part-2")).length, 1);
  for (let i = 0; i < 30; i++) { step(entities); assertLinks(entities); }
});

test("a chain head remains movable in contacts with unrelated mobs", () => {
  const entities = chain();
  solveMobLinks(entities, bounds);
  const outsider = circle("outsider", 180, 200, 20);
  step([...entities, outsider]);
  assert.ok(entities[0].x > 200);
  assert.ok(entities[0].pushVx > 0);
  assertLinks(entities);
});

function straightPair(headPush = {}, tailPush = {}) {
  const head = circle("head", 400, 400, 20, { chainId: "head", chainIndex: 0,
    chainPrev: null, chainNext: "tail", pushVx: 0, pushVy: 0, ...headPush });
  const tail = circle("tail", 440, 400, 20, { chainId: "head", chainIndex: 1,
    chainPrev: "head", chainNext: null, pushVx: 0, pushVy: 0, ...tailPush });
  return [head, tail];
}

test("a joint cannot store radial push cancelled by its position constraint", () => {
  const [head, tail] = straightPair();
  for (let i = 0; i < 10; i++) {
    tail.pushVx += 200;
    step([head, tail]);
    near(head.x, 400); near(tail.x, 440);
    near(tail.pushVx, 0); near(tail.pushVy, 0);
  }
  tail.x = 400; tail.y = 440;
  step([head, tail]);
  near(tail.x, 400); near(tail.y, 440);
  near(tail.pushVx, 0); near(tail.pushVy, 0);
});

test("joint velocity projection preserves tangent response and externally driven head push", () => {
  const [head, tail] = straightPair({}, { pushVy: 100 });
  step([head, tail]);
  const nx = (tail.x - head.x) / 40, ny = (tail.y - head.y) / 40;
  near((tail.pushVx - head.pushVx) * nx + (tail.pushVy - head.pushVy) * ny, 0);
  assert.ok(Math.hypot(tail.pushVx, tail.pushVy) > 0);
  assert.ok(tail.y > 400);

  const [driven, follower] = straightPair({ pushVx: 120 });
  step([driven, follower]);
  near(driven.pushVx, 120 * Math.exp(-CONTACT_MOTION.drag * dt));
  near(follower.pushVx, driven.pushVx);
  near(follower.x - 440, driven.x - 400);
});

test("zero-time and deferred-integration joint solves do not consume private push", () => {
  for (const options of [{ dt: 0 }, { dt, integrate: false }]) {
    const entities = straightPair({}, { pushVx: 100, pushVy: 30 });
    resolveMobCrowds(entities, bounds, () => false, null, options);
    near(entities[1].pushVx, 100); near(entities[1].pushVy, 30);
  }
});

test("render-chain reconstruction does not simulate nonadjacent contact separation", () => {
  const entities = chain(), outsider = circle("unrelated", 200, 200, 40);
  const before = { ...outsider };
  reconcileCircleChains({ entities: [...entities, outsider], previous: new Map(), next: new Map(), t: 0.5, bounds });
  assertLinks(entities);
  assert.ok(distance(entities[0], entities[2]) < entities[0].radius + entities[2].radius,
    "rendering preserves soft contact overlap until the server moves it");
  assert.deepEqual(outsider, before);
});
