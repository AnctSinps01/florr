// One module per content type; the server and browser use the same discovered set.
import { validateNumericStats } from "./stat-contract.js";
import { UNIQUE_RARITY } from "../config/rarities.js";
const GROUPS = ["petals", "mobs"];
const ID = /^[a-z][A-Za-z0-9_-]*$/;

export async function discoverContent(directory = new URL("./", import.meta.url)) {
  const { readdir } = await import("node:fs/promises");
  const result = {};
  for (const group of GROUPS) {
    const files = await readdir(new URL(`${group}/`, directory), { withFileTypes: true });
    result[group] = files.filter(file => file.isFile() && file.name.endsWith(".js") &&
      !file.name.startsWith("_")).map(file => file.name.slice(0, -3)).sort();
    for (const id of result[group]) if (!ID.test(id))
      throw new Error(`Invalid ${group} module filename: ${id}.js`);
  }
  return result;
}

export function validateContent(group, id, module) {
  const where = `${group}/${id}.js`;
  if (!ID.test(id) || !GROUPS.includes(group)) throw new Error(`Invalid content type: ${where}`);
  const def = module.definition;
  if (!def || typeof def !== "object") throw new Error(`${where}: export definition is required`);
  for (const field of ["name", "zh", "color"])
    if (typeof def[field] !== "string" || !def[field].trim()) throw new Error(`${where}: definition.${field} must be a nonempty string`);
  validateNumericStats(group, def, `${where}: definition`);
  const unsupported = group === "petals"
    ? ["spawns", "showLabel", "behavior", "presentation", "encounters"] : ["effects"];
  for (const field of unsupported)
    if (module[field] !== undefined) throw new Error(`${where}: ${field} is not supported for ${group}`);
  if (typeof module.draw !== "function") throw new Error(`${where}: export draw(ctx, entity, time, definition) is required`);
  if (module.order !== undefined && !Number.isFinite(module.order)) throw new Error(`${where}: order must be finite`);
  if (module.showLabel !== undefined && typeof module.showLabel !== "function") throw new Error(`${where}: showLabel must be a function`);
  for (const [biome, weight] of Object.entries(module.spawns || {}))
    if (!ID.test(biome) || !Number.isSafeInteger(weight) || weight < 0 || weight > 1000)
      throw new Error(`${where}: spawns.${biome} must be an integer from 0 to 1000`);
  if (group === "mobs" && (!Array.isArray(def.drops) || def.drops.some(drop => typeof drop !== "string")))
    throw new Error(`${where}: definition.drops must be an array of petal IDs`);
  if (group === "mobs" && def.armor !== undefined) {
    if (!Array.isArray(def.armor) || !def.armor.length ||
        def.armor.some(value => !Number.isFinite(value) || value < 0))
      throw new Error(`${where}: definition.armor must be a nonempty array of nonnegative flat values`);
  }
  if (group === "mobs" && def.baseSize !== undefined &&
      (!Number.isFinite(def.baseSize) || def.baseSize <= 0))
    throw new Error(`${where}: definition.baseSize must be positive`);
  if (group === "mobs" && def.xpTable !== undefined) {
    if (!Array.isArray(def.xpTable) || !def.xpTable.length ||
        def.xpTable.some(value => !Number.isFinite(value) || value < 0))
      throw new Error(`${where}: definition.xpTable must be a nonempty array of nonnegative multipliers`);
  }
  if (group === "petals" && def.extend !== undefined && typeof def.extend !== "boolean")
    throw new Error(`${where}: definition.extend must be boolean`);
  if (group === "petals" && def.bodyCount !== undefined &&
      (!Number.isSafeInteger(def.bodyCount) || def.bodyCount <= 0))
    throw new Error(`${where}: definition.bodyCount must be a positive safe integer`);
  if (group === "petals" && def.bodyOrbitRadius !== undefined &&
      (!Number.isFinite(def.bodyOrbitRadius) || def.bodyOrbitRadius < 0))
    throw new Error(`${where}: definition.bodyOrbitRadius must be nonnegative and finite`);
  if (group === "petals" && def.egg !== undefined) {
    if (!def.egg || typeof def.egg !== "object" || Array.isArray(def.egg) ||
        !Number.isSafeInteger(def.egg.count) || def.egg.count <= 0 ||
        typeof def.egg.mob !== "string" || !ID.test(def.egg.mob))
      throw new Error(`${where}: definition.egg requires integer count>0 and mob ID`);
  }
  if (group === "petals") for (const field of ["speedTable", "spinTable"])
    if (def[field] !== undefined &&
        (!Array.isArray(def[field]) || def[field].length !== UNIQUE_RARITY + 1 ||
         Array.from(def[field]).some(value => !Number.isFinite(value) || value < 0)))
      throw new Error(`${where}: definition.${field} must contain nine nonnegative finite multipliers (attribute ranks 0..8)`);
  if (module.behavior !== undefined) {
    if (!module.behavior || typeof module.behavior !== "object") throw new Error(`${where}: behavior must be an object`);
    for (const [hook, fn] of Object.entries(module.behavior)) {
      if (!["initialize", "update", "steer", "beforeDeath", "snapshot", "constraints", "countsForPopulation"].includes(hook))
        throw new Error(`${where}: unsupported behavior hook ${hook}`);
      if (typeof fn !== "function") throw new Error(`${where}: behavior.${hook} must be a function`);
    }
  }
  if (module.effects !== undefined) {
    if (!module.effects || typeof module.effects !== "object") throw new Error(`${where}: effects must be an object`);
    for (const [hook, fn] of Object.entries(module.effects)) {
      if (!["bonuses", "onHit"].includes(hook) || typeof fn !== "function")
        throw new Error(`${where}: unsupported or non-function petal effect ${hook}`);
    }
  }
  if (module.presentation !== undefined) {
    if (!module.presentation || typeof module.presentation !== "object") throw new Error(`${where}: presentation must be an object`);
    for (const [hook, fn] of Object.entries(module.presentation))
      if (hook !== "afterSample" || typeof fn !== "function") throw new Error(`${where}: unsupported presentation hook ${hook}`);
  }
  if (module.encounters !== undefined && !Array.isArray(module.encounters) && typeof module.encounters !== "function")
    throw new Error(`${where}: encounters must be an array or function`);
  return Object.freeze({ ...module, id });
}

export function createRegistry(group, entries) {
  const seen = new Set();
  const modules = entries.map(([id, module]) => {
    if (seen.has(id)) throw new Error(`Duplicate ${group} type: ${id}`);
    seen.add(id);
    return validateContent(group, id, module);
  });
  modules.sort((a, b) => (a.order ?? 10000) - (b.order ?? 10000) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return Object.freeze(Object.assign(Object.create(null), Object.fromEntries(modules.map(module => [module.id, module]))));
}

export async function loadContent(directory = new URL("./", import.meta.url)) {
  let entries, manifest;
  if (typeof process !== "undefined" && process.versions?.node) {
    manifest = await discoverContent(directory);
    entries = Object.fromEntries(await Promise.all(GROUPS.map(async group => [group,
      await Promise.all(manifest[group].map(async id => [id, await import(new URL(`${group}/${id}.js`, directory).href)])),
    ])));
  } else {
    const browser = await import(new URL("manifest.js", directory).href);
    entries = browser.default;
    manifest = Object.fromEntries(GROUPS.map(group => [group, entries[group].map(([id]) => id)]));
  }
  const petals = createRegistry("petals", entries.petals), mobs = createRegistry("mobs", entries.mobs);
  for (const [id, mob] of Object.entries(mobs)) for (const drop of mob.definition.drops)
    if (!petals[drop]) throw new Error(`mobs/${id}.js: unknown drop petal ${drop}`);
  for (const [id, petal] of Object.entries(petals)) if (petal.definition.egg && !mobs[petal.definition.egg.mob])
    throw new Error(`petals/${id}.js: egg references unknown mob ${petal.definition.egg.mob}`);
  return { petals, mobs, manifest };
}

export function browserManifestSource(manifest) {
  const imports = [], groups = [];
  let index = 0;
  for (const group of GROUPS) {
    const entries = [];
    for (const id of manifest[group] || []) {
      if (!ID.test(id)) throw new Error(`Invalid manifest ID: ${id}`);
      const variable = `content${index++}`;
      imports.push(`import * as ${variable} from ${JSON.stringify(`./${group}/${id}.js`)};`);
      entries.push(`[${JSON.stringify(id)}, ${variable}]`);
    }
    groups.push(`${JSON.stringify(group)}: [${entries.join(",")} ]`);
  }
  return `${imports.join("\n")}\nexport default {${groups.join(",")}};\n`;
}
