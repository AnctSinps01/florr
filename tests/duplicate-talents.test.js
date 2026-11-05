import test from "node:test";
import assert from "node:assert/strict";
import { TALENT_NODES, talentState, talentUnlockError, normalizeTalents } from "../shared/talents.js";
import { resolvePetalBodyCount, radialBodyLayout } from "../shared/presentation/multi-body.js";
import { validateContent } from "../shared/content/registry.js";
import * as light from "../shared/content/petals/light.js";
import * as antEgg from "../shared/content/petals/antEgg.js";
import * as beetleEgg from "../shared/content/petals/beetleEgg.js";

const profile = talents => ({ level: 20, talents });

test("duplicate has exactly two sequential tiers and replaces the previous bonus", () => {
  const nodes = TALENT_NODES.filter(node => node.id.startsWith("duplicate"));
  assert.deepEqual(nodes.map(({ id, parent, duplicateBonus }) => ({ id, parent, duplicateBonus })), [
    { id: "duplicate1", parent: "root", duplicateBonus: 1 },
    { id: "duplicate2", parent: "duplicate1", duplicateBonus: 2 },
  ]);
  assert.equal(talentState(profile([])).duplicateBonus, 0);
  assert.equal(talentState(profile(["root", "duplicate1"])).duplicateBonus, 1);
  assert.equal(talentState(profile(["root", "duplicate1", "duplicate2"])).duplicateBonus, 2);
  assert.equal(talentState(profile(["root", "duplicate2"])).duplicateBonus, 0);
  assert.ok(talentUnlockError(profile([]), "duplicate1"));
  assert.ok(talentUnlockError(profile(["root"]), "duplicate2"));
  assert.equal(talentUnlockError(profile(["root", "duplicate1"]), "duplicate2"), undefined);
  assert.ok(talentUnlockError({ level: 2, talents: ["root", "duplicate1"] }, "duplicate2"));
  assert.deepEqual(normalizeTalents(["root", "duplicate1", "duplicate2"], 2), ["root", "duplicate1"]);
});

test("one resolver adds duplicate to every base multi-body card, including ordinary and egg cards", () => {
  assert.equal(light.definition.bodyCount, 5);
  for (const definition of [light.definition, antEgg.definition, { bodyCount: 2 }]) {
    const base = resolvePetalBodyCount(definition);
    assert.ok(base >= 2);
    for (const duplicateBonus of [0, 1, 2]) {
      const count = resolvePetalBodyCount(definition, { count: 999 }, { duplicateBonus });
      assert.equal(count, base + duplicateBonus);
      const poses = radialBodyLayout(count, { orbitRadius: 6 });
      assert.equal(poses.length, count);
      for (let index = 0; index < count; index++)
        assert.equal(poses[index].angle, -Math.PI / 2 + Math.PI * 2 * index / count);
    }
  }
  for (const definition of [{}, { bodyCount: 1 }, { egg: { count: 1 } }, beetleEgg.definition])
    assert.equal(resolvePetalBodyCount(definition, { count: 999 }, { duplicateBonus: 2 }), 1);
});

test("authoritative counts and single ring bodies are never duplicated a second time", () => {
  for (const entity of [{ bodyCount: 7 }, { eggCount: 7 }])
    assert.equal(resolvePetalBodyCount(light.definition, entity, { duplicateBonus: 2 }), 7);
  assert.equal(resolvePetalBodyCount(light.definition, { bodyCount: 1 }, { duplicateBonus: 2 }), 1);
  assert.equal(resolvePetalBodyCount(antEgg.definition, { bodyCount: 1, eggCount: 6 }, { duplicateBonus: 2 }), 1);
  for (const duplicateBonus of [-1, 0.5, Infinity, NaN, "2"])
    assert.equal(resolvePetalBodyCount(light.definition, {}, { duplicateBonus }), 5);
});

test("ordinary multi-body content validates its physical count and card orbit independently", () => {
  assert.doesNotThrow(() => validateContent("petals", "light", light));
  for (const bodyCount of [0, -1, 1.2, Infinity, NaN, "5", null])
    assert.throws(() => validateContent("petals", "fixture", {
      ...light, definition: { ...light.definition, bodyCount },
    }), /bodyCount/);
  for (const bodyOrbitRadius of [-1, Infinity, NaN, "6", null])
    assert.throws(() => validateContent("petals", "fixture", {
      ...light, definition: { ...light.definition, bodyOrbitRadius },
    }), /bodyOrbitRadius/);
  assert.doesNotThrow(() => validateContent("petals", "fixture", {
    ...light, definition: { ...light.definition, bodyOrbitRadius: 0 },
  }));
});
