import test from "node:test";
import assert from "node:assert/strict";
import { moveCirclePair, resolveMobCrowds } from "../shared/mob-bodies.js";
import { reconcileCircleChains } from "../shared/presentation/linked-circles.js";

const bounds = { width: 1000, height: 1000 };
const circle = (id, x, y, radius, extra = {}) => ({ id, x, y, radius, angle: 0, ...extra });
const near = (actual, expected, epsilon = 1e-8) => assert.ok(
  Math.abs(actual - expected) <= epsilon, `${actual} should be within ${epsilon} of ${expected}`);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const within = (body, box) => {
  assert.ok(Number.isFinite(body.x) && Number.isFinite(body.y));
  assert.ok(body.x >= body.radius - 1e-8 && body.x <= box.width - body.radius + 1e-8);
  assert.ok(body.y >= body.radius - 1e-8 && body.y <= box.height - body.radius + 1e-8);
};

test("unconstrained circles split overlap inversely to their squared radii", () => {
  for (const radii of [[10, 10], [20, 10], [10, 20]]) {
    const [rA, rB] = radii, overlap = 10;
    const a = circle("a", 200, 200, rA), b = circle("b", 200 + rA + rB - overlap, 200, rB);
    const oldA = a.x, oldB = b.x;
    resolveMobCrowds([a, b], bounds, () => false);
    near(oldA - a.x, overlap * rB ** 2 / (rA ** 2 + rB ** 2));
    near(b.x - oldB, overlap * rA ** 2 / (rA ** 2 + rB ** 2));
    near(distance(a, b), rA + rB);
  }
});

test("fixed bodies never move and movable bodies take the complete correction", () => {
  for (const fixedA of [false, true]) for (const fixedB of [false, true]) {
    const a = circle("a", 200, 200, 20), b = circle("b", 220, 200, 10);
    resolveMobCrowds([a, b], bounds, body => body === a ? fixedA : fixedB);
    if (fixedA) near(a.x, 200);
    if (fixedB) near(b.x, 220);
    if (fixedA && fixedB) near(distance(a, b), 20);
    else near(distance(a, b), 30);
    if (fixedA && !fixedB) near(b.x, 230);
    if (!fixedA && fixedB) near(a.x, 190);
  }
});

test("wall-clipped shares transfer to the other body in every cardinal direction", () => {
  const box = { width: 200, height: 200 };
  const transforms = [
    (x, y) => [x, y], (x, y) => [200 - x, y],
    (x, y) => [y, x], (x, y) => [y, 200 - x],
  ];
  for (const transform of transforms) for (const spare of [0, 1]) for (const reverse of [false, true]) {
    const [ax, ay] = transform(20 + spare, 100), [bx, by] = transform(40 + spare, 100);
    const a = circle("a", ax, ay, 20), b = circle("b", bx, by, 10);
    resolveMobCrowds(reverse ? [b, a] : [a, b], box, () => false);
    near(distance(a, b), 30);
    near(Math.hypot(a.x - ax, a.y - ay), spare);
    near(Math.hypot(b.x - bx, b.y - by), 10 - spare);
    within(a, box); within(b, box);
  }
});

test("diagonal wall and corner clipping preserves the normal and transfers the missing share", () => {
  const box = { width: 200, height: 200 }, n = Math.SQRT1_2;
  for (const start of [[20, 20], [20, 100], [100, 20]]) {
    const a = circle("a", start[0], start[1], 20);
    const b = circle("b", a.x + 20 * n, a.y + 20 * n, 10);
    const before = { ...b };
    resolveMobCrowds([a, b], box, () => false);
    near(a.x, start[0]); near(a.y, start[1]);
    near(b.x - before.x, 10 * n); near(b.y - before.y, 10 * n);
    near(distance(a, b), 30);
    within(a, box); within(b, box);
  }
});

test("insufficient room stops at bounded positions without moving fixed bodies", () => {
  const box = { width: 50, height: 100 };
  const a = circle("a", 20, 50, 20), b = circle("b", 40, 50, 10);
  const before = structuredClone([a, b]);
  for (let iteration = 0; iteration < 5; iteration++) resolveMobCrowds([a, b], box, () => false);
  assert.deepEqual([a, b], before, "no tangential escape is invented when the normal has no room");
  within(a, box); within(b, box);
  const c = circle("c", 22, 50, 20), d = circle("d", 38, 50, 10);
  near(moveCirclePair(c, d, -1, 0, 14, box), 4);
  near(c.x, 20); near(d.x, 40);
  within(c, box); within(d, box);
  const fixed = circle("fixed", 30, 50, 10), mobile = circle("mobile", 20, 50, 20);
  resolveMobCrowds([fixed, mobile], box, body => body === fixed);
  near(fixed.x, 30); near(mobile.x, 20);
});

test("allied affiliation has no effect on crowd displacement or contact reporting", () => {
  for (const allyA of [false, true]) for (const allyB of [false, true]) {
    const a = circle("a", 200, 200, 20, { ally: allyA });
    const b = circle("b", 220, 200, 10, { ally: allyB });
    const contacts = [];
    resolveMobCrowds([a, b], bounds, () => false, (left, right) => contacts.push([left.id, right.id]));
    near(a.x, 198); near(b.x, 228);
    assert.ok(contacts.some(pair => pair.includes("a") && pair.includes("b")));
  }
});

test("signed link correction uses the same area shares for stretch and compression", () => {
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
  const radii = [20, 10, 15];
  const positions = [[200, 200], [230, 200], [216, 210]];
  return radii.map((radius, index) => circle(`part-${index}`, ...positions[index], radius, {
    chainId: "part-0", chainIndex: index, chainLength: 3,
    chainPrev: index ? `part-${index - 1}` : null,
    chainNext: index < 2 ? `part-${index + 1}` : null,
    partIndex: index, partCount: 3, angle: 1.234, aggro: index === 0,
  }));
}
const assertChain = (entities, epsilon) => {
  for (let i = 0; i < entities.length; i++) {
    within(entities[i], bounds);
    if (i) near(distance(entities[i - 1], entities[i]), entities[i - 1].radius + entities[i].radius, epsilon);
    for (let j = i + 1; j < entities.length; j++)
      assert.ok(distance(entities[i], entities[j]) >= entities[i].radius + entities[j].radius - epsilon,
        `parts ${i}/${j} overlap`);
  }
  near(entities[0].x, 200); near(entities[0].y, 200);
  near(entities[0].angle, 1.234);
  assert.equal(entities[0].aggro, true);
  assert.deepEqual(entities.map(body => body.partIndex), [0, 1, 2]);
};

test("unequal chain circles keep head drive, adjacent spacing and nonadjacent separation", () => {
  const entities = chain();
  resolveMobCrowds(entities, bounds, () => false);
  assertChain(entities, 0.02);
});

test("render-chain reconciliation uses the shared rule only inside existing chains", () => {
  const entities = chain(), outsider = circle("unrelated", 200, 200, 40);
  const before = { ...outsider };
  reconcileCircleChains({ entities: [...entities, outsider], previous: new Map(), next: new Map(), t: 0.5, bounds });
  assertChain(entities, 0.01);
  assert.deepEqual(outsider, before, "render reconciliation does not become global crowd physics");
});
