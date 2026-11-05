import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PETALS, petalStats } from "../shared/catalog.js";
import { compactStat } from "../shared/format.js";
import { resolvePetalBodyCount } from "../shared/presentation/multi-body.js";

// Browser source uses root imports. Resolve those to the same source modules for
// this isolated presentation test; no DOM, application or service is started.
async function browserModule(name) {
  const url = new URL(`../public/${name}`, import.meta.url);
  const source = (await readFile(url, "utf8")).replace(/from "([^"]+)"/g, (match, specifier) => {
    const target = specifier.startsWith("/shared/")
      ? new URL(`..${specifier}`, import.meta.url)
      : new URL(specifier, url);
    return `from ${JSON.stringify(target.href)}`;
  });
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}
const renderer = await browserModule("content-renderer.js");
const { drawPetalTooltip } = await browserModule("petal-tooltip.js");

function recordingContext() {
  const calls = [], ctx = new Proxy({}, {
    get(target, key) {
      if (key === "measureText") return text => ({ width: String(text).length * 5 });
      return target[key] ??= (...args) => calls.push([key, ...args]);
    },
  });
  return { ctx, calls };
}

test("ordinary multi-body icons draw actual count once, while each ring unit remains one body", () => {
  assert.equal(PETALS.light.bodyCount, 5);
  for (const duplicateBonus of [0, 1, 2]) {
    const bodyCount = resolvePetalBodyCount(PETALS.light, { count: 500 }, { duplicateBonus });
    assert.equal(bodyCount, 5 + duplicateBonus);
    const card = recordingContext();
    renderer.drawPetalModel(card.ctx, "light", 0, 0, null, { bodyCount, count: 500 });
    const unit = recordingContext();
    renderer.drawPetalModel(unit.ctx, "light", 0, 0, null, { bodyCount: 1, ring: true });
    const unitEllipses = unit.calls.filter(call => call[0] === "ellipse").length;
    assert.ok(unitEllipses > 0);
    assert.equal(card.calls.filter(call => call[0] === "ellipse").length, unitEllipses * bodyCount);
    assert.equal(card.calls.some(call => call[0] === "scale"), false, "body count cannot shrink artwork");
    const positions = card.calls.filter(call => call[0] === "translate");
    assert.equal(positions.length, bodyCount);
    const firstBody = positions.at(-1);
    assert.ok(Math.abs(firstBody[1]) < 1e-9);
    assert.equal(firstBody[2], -PETALS.light.bodyOrbitRadius, "twelve-o'clock body is painted last");
  }
});

test("egg modules retain their own radial layout without a second renderer expansion", () => {
  for (const type of ["antEgg", "beetleEgg"]) {
    for (const duplicateBonus of [0, 1, 2]) {
      const bodyCount = resolvePetalBodyCount(PETALS[type], {}, { duplicateBonus });
      const unit = recordingContext(), card = recordingContext();
      renderer.drawPetalModel(unit.ctx, type, 0, 0, null, { bodyCount: 1 });
      renderer.drawPetalModel(card.ctx, type, 0, 0, null, { bodyCount, count: 100 });
      assert.equal(card.calls.filter(call => call[0] === "ellipse").length,
        unit.calls.filter(call => call[0] === "ellipse").length * bodyCount);
      const ring = recordingContext();
      renderer.drawPetalModel(ring.ctx, type, 0, 0, null, { bodyCount: 1, ring: true });
      assert.equal(ring.calls.filter(call => call[0] === "ellipse").length,
        unit.calls.filter(call => call[0] === "ellipse").length);
    }
  }
});

test("multi-body tooltip uses authoritative count and per-body health without multiplying passives", () => {
  const { ctx, calls } = recordingContext();
  drawPetalTooltip(ctx, { petal: { type: "light", rarity: 0, bodyCount: 7, count: 999 },
    mouse: { x: 20, y: 20 }, width: 1200, height: 900, profile: { level: 1, talents: [] } });
  const text = calls.filter(call => call[0] === "fillText").map(call => String(call[1]));
  assert.ok(text.includes("每主体伤害"));
  assert.ok(text.includes("每主体耐久"));
  assert.ok(text.includes("7 枚 · 每枚独立耐久"));
  assert.ok(text.includes(compactStat(petalStats("light", 0).damage * 7)));
  assert.ok(text.includes(`+${compactStat(petalStats("light", 0).spin)} 弧度 / 秒`));
  assert.equal(text.some(value => value.includes("999 枚")), false);
});
