import test from "node:test";
import assert from "node:assert/strict";
import { GameEffects } from "../public/game-effects.js";

function context() {
  const noop = () => {};
  return new Proxy({}, { get: (target, name) => target[name] ?? noop,
    set: (target, name, value) => { target[name] = value; return true; } });
}

test("drop and pickup reuse a single cached card surface across repeated draws", () => {
  let surfaces = 0, paintedIcons = 0, blits = 0;
  const effects = new GameEffects({ canvasFactory: () => {
    surfaces++;
    return { getContext: () => context() };
  } });
  const screen = { drawImage: () => blits++ };
  for (let index = 0; index < 20; index++)
    effects.drawCard(screen, "basic:0", "#83bd66", () => paintedIcons++);
  assert.equal(surfaces, 1);
  assert.equal(paintedIcons, 1);
  assert.equal(blits, 20);
  effects.drawCard(screen, "basic:1", "#ffe66d", () => paintedIcons++);
  assert.equal(paintedIcons, 2, "another rarity must retain its own card color");
});

test("pickup event after state omission still flies once and fades out", () => {
  const effects = new GameEffects({ now: () => 0 });
  effects.syncSnapshot({ time: 1, mobs: [], players: [], drops: [] }, 0);
  const event = { dropId: "drop", petal: "basic", rarity: 0, x: 30, y: 40 };
  assert.equal(effects.pickupDrop(event, {}, 0), true);
  assert.equal(effects.pickupDrop(event, {}, 0), false, "duplicate pickup cannot replay the flight");
  assert.equal(effects.getDrops(0).length, 0);
  const target = { x: 0, y: 0 };
  const start = effects.getPickupFlights(target, 0)[0];
  const middle = effects.getPickupFlights(target, 250)[0];
  assert.equal(start.x, 30);
  assert.equal(start.y, 40);
  assert.equal(start.alpha, 1);
  assert.equal(middle.alpha, 0.5);
  assert.ok(Math.hypot(middle.x, middle.y) < Math.hypot(start.x, start.y));
  assert.equal(effects.getPickupFlights(target, 500).length, 0);
});

test("pickup removal prevents an older drop snapshot from resurrecting the card", () => {
  const effects = new GameEffects({ now: () => 0 });
  const drop = { id: "drop", type: "basic", rarity: 0, x: 30, y: 40, born: 0, availableAt: 0.5 };
  effects.syncSnapshot({ time: 1, drops: [drop] }, 0);
  effects.pickupDrop({ dropId: drop.id, petal: drop.type, rarity: drop.rarity, x: drop.x, y: drop.y }, {}, 0);
  effects.syncSnapshot({ time: 1.1, drops: [drop] }, 100);
  assert.equal(effects.getDrops(100).length, 0);
  assert.equal(effects.getPickupFlights({ x: 0, y: 0 }, 100).length, 1);
  effects.reset();
  assert.equal(effects.getPickupFlights({ x: 0, y: 0 }, 100).length, 0);
});
