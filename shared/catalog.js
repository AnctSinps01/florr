import { RARITIES } from "./config/rarities.js";
export {
  RARITIES, RARITY_COLORS, rarityColor, ULTRA_RARITY, SUPER_RARITY,
  UNIQUE_RARITY, ETERNAL_RARITY, rarityStatIndex,
} from "./config/rarities.js";
export {
  CRAFT_CHANCE, UNIQUE_PROTECTION_MS, getCraftRecipe, craftTargets,
} from "./config/craft.js";
// Compatibility facade: every content type owns its definition, drawing and hooks.
import { loadContent } from "./content/registry.js";
import { resolvePetalStats } from "./content/petal-stats.js";
const content = await loadContent();
export const PETAL_TYPES = content.petals;
export const MOB_TYPES = content.mobs;
export const CONTENT_MANIFEST = content.manifest;
export const PETALS = Object.fromEntries(Object.entries(PETAL_TYPES).map(([id, type]) => [id, type.definition]));
export const MOBS = Object.fromEntries(Object.entries(MOB_TYPES).map(([id, type]) => [id, type.definition]));
export const WORLD = {
  "width": 9600,
  "height": 12600,
  "spawn": {
    "x": 620,
    "y": 2100
  },
  "safeRadius": 0,
  "biomes": [
    {
      "id": "garden",
      "name": "花园",
      "subtitle": "GARDEN",
      "x": 0,
      "y": 0,
      "w": 3300,
      "h": 6300,
      "color": "#a9c984",
      "dark": "#789e59",
      "rarityBase": 0,
      "population": 66
    },
    {
      "id": "desert",
      "name": "沙漠",
      "subtitle": "DESERT",
      "x": 3300,
      "y": 0,
      "w": 3300,
      "h": 6300,
      "color": "#dfc48c",
      "dark": "#c1a66f",
      "rarityBase": 1,
      "population": 60
    },
    {
      "id": "forest",
      "name": "暮色森林",
      "subtitle": "TWILIGHT",
      "x": 6600,
      "y": 0,
      "w": 3000,
      "h": 6300,
      "color": "#789b83",
      "dark": "#547461",
      "rarityBase": 2,
      "population": 60
    },
    {
      "id": "ocean",
      "name": "海洋",
      "subtitle": "OCEAN",
      "x": 0,
      "y": 6300,
      "w": 3300,
      "h": 6300,
      "color": "#89cbd9",
      "dark": "#4b9ead",
      "rarityBase": 1,
      "population": 60
    },
    {
      "id": "jungle",
      "name": "丛林",
      "subtitle": "JUNGLE",
      "x": 3300,
      "y": 6300,
      "w": 3300,
      "h": 6300,
      "color": "#658c61",
      "dark": "#3f6746",
      "rarityBase": 2,
      "population": 66
    },
    {
      "id": "antHell",
      "name": "蚁穴地狱",
      "subtitle": "ANT HELL",
      "x": 6600,
      "y": 6300,
      "w": 3000,
      "h": 6300,
      "color": "#b77b59",
      "dark": "#80513d",
      "rarityBase": 3,
      "population": 56
    }
  ]
};
const biomeIds = new Set(WORLD.biomes.map(biome => biome.id));
for (const [id, type] of Object.entries(MOB_TYPES)) for (const biome of Object.keys(type.spawns || {}))
  if (!biomeIds.has(biome)) throw new Error(`mobs/${id}.js: unknown spawn biome ${biome}`);
for (const biome of WORLD.biomes) {
  biome.mobs = Object.entries(MOB_TYPES).flatMap(([id, type]) => Array(type.spawns?.[biome.id] || 0).fill(id));
  if (biome.population > 0 && !biome.mobs.length) throw new Error(`Biome ${biome.id} has no registered natural mobs`);
}

export const keyOf = (type, rarity) => `${type}:${rarity}`;
export { xpForLevel } from "./config/progression.js";
export { slotsForLevel } from "./config/craft.js";
export const petalStats = (type, rarity = 0) => resolvePetalStats(
  PETAL_TYPES[type] || PETAL_TYPES.basic, rarity, RARITIES[rarity]?.scale || 1,
);
