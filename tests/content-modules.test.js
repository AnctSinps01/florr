import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import {
  browserManifestSource,
  createRegistry,
  discoverContent,
  loadContent,
  validateContent,
} from "../shared/content/registry.js";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const loaded = await loadContent();
const petalDefinition = {
  name: "Fixture petal", zh: "测试花瓣", color: "#abcdef",
  hp: 10, damage: 2, reload: 1, radius: 6,
};
const mobDefinition = {
  name: "Fixture mob", zh: "测试怪物", color: "#abcdef",
  hp: 10, damage: 2, radius: 12, speed: 5, xp: 1,
  drops: ["sample"],
};
const moduleFor = (group, extra = {}) => ({
  definition: { ...(group === "petals" ? petalDefinition : mobDefinition) },
  draw() {}, ...extra,
});

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(testsDir, ".content-modules-"));
  for (const group of ["petals", "mobs"]) await fs.mkdir(path.join(directory, group));
  t.after(async () => {
    const absolute = path.resolve(directory);
    assert.equal(path.dirname(absolute), testsDir);
    assert.match(path.basename(absolute), /^\.content-modules-/);
    await fs.rm(absolute, { recursive: true, force: true });
  });
  const write = async (group, id, definition, extra = "") => {
    await fs.writeFile(path.join(directory, group, `${id}.js`),
      `export const definition = ${JSON.stringify(definition)};\nexport function draw() {}\n${extra}\n`);
  };
  await write("petals", "sample", petalDefinition);
  await write("mobs", "sampleMob", mobDefinition, 'export const spawns = {garden: 2};');
  return { directory, url: pathToFileURL(directory + path.sep), write };
}

function recordingCanvas() {
  const calls = [], stack = [];
  const target = { globalAlpha: 1, lineWidth: 1, fillStyle: "#000000", strokeStyle: "#000000" };
  const methods = new Map();
  const ctx = new Proxy(target, {
    get(object, key) {
      if (key === "save") return () => { stack.push({ ...object }); calls.push(["save"]); };
      if (key === "restore") return () => {
        assert.ok(stack.length > 0, "restore must have a matching save");
        const previous = stack.pop();
        for (const property of Object.keys(object)) delete object[property];
        Object.assign(object, previous);
        calls.push(["restore"]);
      };
      if (key === "measureText") return text => ({ width: String(text).length * 7 });
      if (key === "getTransform") return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      if (key === "createLinearGradient" || key === "createRadialGradient") return () => ({ addColorStop() {} });
      if (Reflect.has(object, key)) return Reflect.get(object, key);
      if (!methods.has(key)) methods.set(key, (...args) => {
        for (const value of args) if (typeof value === "number")
          assert.ok(Number.isFinite(value), `${String(key)} received a nonfinite coordinate`);
        calls.push([key, ...args]);
      });
      return methods.get(key);
    },
    set(object, key, value) { object[key] = value; return true; },
  });
  return { ctx, calls, depth: () => stack.length, target };
}

test("content registry preserves all existing independent types and original order", () => {
  assert.ok(Object.keys(loaded.petals).length >= 21);
  assert.ok(Object.keys(loaded.mobs).length >= 19);
  assert.deepEqual(Object.keys(loaded.petals).slice(0, 9),
    ["basic", "light", "rock", "rose", "stinger", "leaf", "cactus", "antEgg", "iris"]);
  assert.deepEqual(Object.keys(loaded.mobs).slice(0, 9),
    ["dummy", "ladybug", "bee", "ant", "beetle", "spider", "cactus", "scorpion", "queen"]);
});

test("new type files are discovered and loaded without changing a shared registration list", async t => {
  const { url, write } = await fixture(t);
  assert.deepEqual((await discoverContent(url)).petals, ["sample"]);
  await write("petals", "newPetal", { ...petalDefinition, zh: "新增花瓣" });
  const content = await loadContent(url);
  assert.deepEqual(Object.keys(content.petals), ["newPetal", "sample"]);
  assert.equal(content.petals.newPetal.definition.zh, "新增花瓣");
  assert.equal(content.mobs.sampleMob.spawns.garden, 2);
  assert.match(browserManifestSource(content.manifest), /\.\/petals\/newPetal\.js/);
});

test("discovery ignores private helpers and rejects invalid module filenames", async t => {
  const { directory, url } = await fixture(t);
  await fs.writeFile(path.join(directory, "petals", "_helper.js"), "throw new Error('not content');");
  await fs.mkdir(path.join(directory, "petals", "folder.js"));
  assert.deepEqual((await discoverContent(url)).petals, ["sample"]);
  await fs.writeFile(path.join(directory, "petals", "bad.name.js"), "");
  await assert.rejects(discoverContent(url), /Invalid petals module filename/);
});

test("registry sorts explicit order before defaults and breaks ties by stable ID", () => {
  const registry = createRegistry("petals", [
    ["zDefault", moduleFor("petals")], ["bFirst", moduleFor("petals", { order: 0 })],
    ["aDefault", moduleFor("petals")], ["aFirst", moduleFor("petals", { order: 0 })],
  ]);
  assert.deepEqual(Object.keys(registry), ["aFirst", "bFirst", "aDefault", "zDefault"]);
  assert.ok(Object.isFrozen(registry));
  assert.throws(() => createRegistry("petals", [["same", moduleFor("petals")], ["same", moduleFor("petals")]]), /Duplicate/);
});

test("invalid definitions, drawing exports, orders and spawn weights fail with module context", () => {
  for (const [patch, expression] of [
    [{ definition: null }, /definition/],
    [{ definition: { ...petalDefinition, hp: 0 } }, /hp.*positive/],
    [{ definition: { ...petalDefinition, damage: -1 } }, /damage.*nonnegative/],
    [{ definition: { ...petalDefinition, zh: " " } }, /zh/],
    [{ draw: null }, /draw/], [{ order: Infinity }, /order/],
    [{ spawns: { garden: -1 } }, /spawns/], [{ spawns: { garden: 1.5 } }, /spawns/],
    [{ spawns: { "bad.biome": 1 } }, /spawns/],
  ]) assert.throws(() => validateContent("petals", "sample", moduleFor("petals", patch)), expression);
  assert.throws(() => validateContent("mobs", "sampleMob", moduleFor("mobs", {
    definition: { ...mobDefinition, drops: [123] },
  })), /drops/);
  assert.throws(() => browserManifestSource({ petals: ["../private"], mobs: [] }), /Invalid manifest ID/);
});

test("unknown drop references fail when the discovered registry is loaded", async t => {
  const { url, write } = await fixture(t);
  await write("mobs", "missingDrop", { ...mobDefinition, drops: ["doesNotExist"] });
  await assert.rejects(loadContent(url), /missingDrop.*unknown drop petal doesNotExist/);
});

test("egg definitions validate count and mob ID without requiring legacy popDelay", () => {
  const eggModule = egg => moduleFor("petals", {
    definition: { ...petalDefinition, egg },
  });
  assert.doesNotThrow(() => validateContent("petals", "egg", eggModule({ count: 2, mob: "ant" })));
  assert.doesNotThrow(() => validateContent("petals", "egg", eggModule({
    count: 2, mob: "ant", popDelay: "legacy metadata",
  })));
  for (const egg of [
    { count: 0, mob: "ant" },
    { count: 1.5, mob: "ant" },
    { count: 1, mob: "bad.mob" },
    { count: 1, mob: "" },
  ]) assert.throws(() => validateContent("petals", "egg", eggModule(egg)),
    /definition\.egg requires integer count>0 and mob ID/);
});

test("unknown egg mob references fail when the discovered registry is loaded", async t => {
  const { url, write } = await fixture(t);
  await write("petals", "egg", { ...petalDefinition, egg: { count: 1, mob: "doesNotExist" } });
  await assert.rejects(loadContent(url), /petals\/egg\.js: egg references unknown mob doesNotExist/);
});


  const module = moduleFor("petals", { id: "pretendOtherType" });
  assert.equal(validateContent("petals", "filenameType", module).id, "filenameType");
  const registry = createRegistry("petals", [["filenameType", module]]);
  assert.deepEqual(Object.keys(registry), ["filenameType"]);
  assert.equal(registry.filenameType.id, "filenameType");
});

test("damage is required and finite for both petals and mobs", () => {
  for (const group of ["petals", "mobs"]) {
    const valid = moduleFor(group);
    const { damage, ...withoutDamage } = valid.definition;
    for (const definition of [withoutDamage, { ...valid.definition, damage: undefined },
      { ...valid.definition, damage: NaN }, { ...valid.definition, damage: Infinity }])
      assert.throws(() => validateContent(group, "missingDamage", { ...valid, definition }), /definition\.damage/);
    assert.doesNotThrow(() => validateContent(group, "zeroDamage", {
      ...valid, definition: { ...valid.definition, damage: 0 },
    }));
  }
});

test("behavior, presentation, effects and encounters accept their documented contracts", () => {
  const behavior = Object.fromEntries([
    "initialize", "update", "steer", "beforeDeath", "snapshot", "constraints", "countsForPopulation",
  ].map(hook => [hook, () => {}]));
  for (const encounters of [[], [{ id: "fixture", rarity: 0, position: { x: 50, y: 50 }, respawn: true }], () => []])
    assert.doesNotThrow(() => validateContent("mobs", "hookMob", moduleFor("mobs", {
      behavior, presentation: { afterSample() {} }, encounters,
    })));
  assert.doesNotThrow(() => validateContent("petals", "effectPetal", moduleFor("petals", {
    effects: { bonuses() {}, onHit() {} },
  })));
  for (const hook of Object.keys(behavior))
    assert.throws(() => validateContent("mobs", "invalidHook", moduleFor("mobs", {
      behavior: { [hook]: false },
    })), new RegExp(`behavior\\.${hook}`));
  for (const extra of [
    { behavior: { afterMove() {} } }, { behavior: null },
    { presentation: { beforePaint() {} } }, { presentation: { afterSample: true } },
    { presentation: null }, { encounters: "not-an-array-or-function" },
    { effects: { onDeath() {} } }, { effects: { bonuses: false } },
  ]) assert.throws(() => validateContent("mobs", "invalidExtension", moduleFor("mobs", extra)),
    /behavior|presentation|encounters|effect/);
});

test("browser manifest imports exactly the same modules as Node discovery", async () => {
  const base = new URL("../shared/content/", import.meta.url);
  const source = browserManifestSource(loaded.manifest).replace(/from ("[^"\n]+")/g,
    (_, specifier) => `from ${JSON.stringify(new URL(JSON.parse(specifier), base).href)}`);
  const browser = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  for (const group of ["petals", "mobs"]) {
    const registry = createRegistry(group, browser.default[group]);
    assert.deepEqual(Object.keys(registry), Object.keys(loaded[group]));
    for (const [id, module] of Object.entries(registry)) {
      assert.strictEqual(module.definition, loaded[group][id].definition);
      assert.strictEqual(module.draw, loaded[group][id].draw);
      assert.deepEqual(module.spawns, loaded[group][id].spawns);
      assert.deepEqual(Object.keys(module.behavior || {}), Object.keys(loaded[group][id].behavior || {}));
    }
  }
});

for (const [group, modules] of [["petals", loaded.petals], ["mobs", loaded.mobs]])
  for (const [id, module] of Object.entries(modules))
    test(`${group}/${id} draws with finite coordinates and balanced Canvas state`, () => {
      for (const time of [0, 1.234]) {
        const { ctx, calls, depth, target } = recordingCanvas();
        module.draw(ctx, { id: "render-fixture", type: id, x: 50, y: 20, vx: 35, vy: 10,
          radius: module.definition.radius, chainIndex: 0, chainLength: 7, partIndex: 0, partCount: 7 }, time, module.definition);
        assert.equal(depth(), 0, `${id} leaked Canvas saves`);
        assert.equal(target.globalAlpha, 1);
        assert.equal(target.fillStyle, "#000000");
        assert.ok(calls.length > 2, `${id} must paint more than save/restore`);
      }
    });

test("centipede head, body and tail retain distinct original-part artwork after a chain split", () => {
  const module = loaded.mobs.centipede;
  const render = partIndex => {
    const canvas = recordingCanvas();
    module.draw(canvas.ctx, { type: "centipede", x: 0, y: 0, partIndex, partCount: 7,
      chainIndex: 0, chainLength: 1 }, 0.5, module.definition);
    assert.equal(canvas.depth(), 0);
    return canvas.calls;
  };
  const head = render(0), body = render(3), tail = render(6);
  assert.ok(head.filter(call => call[0] === "ellipse").length > body.filter(call => call[0] === "ellipse").length,
    "only the original head has eyes");
  assert.ok(tail.filter(call => call[0] === "lineTo").length > body.filter(call => call[0] === "lineTo").length,
    "only the original tail has rear whiskers");
  assert.equal(module.showLabel({ chainIndex: 0 }), true);
  assert.equal(module.showLabel({ chainIndex: 2 }), false);
});
