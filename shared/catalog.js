export const RARITIES = [
  { name: "Common", zh: "普通", color: "#83bd66", scale: 1 },
  { name: "Unusual", zh: "罕见", color: "#ffe66d", scale: 1.65 },
  { name: "Rare", zh: "稀有", color: "#659cf0", scale: 2.7 },
  { name: "Epic", zh: "史诗", color: "#b978e8", scale: 4.4 },
  { name: "Legendary", zh: "传说", color: "#ed6262", scale: 7.1 },
  { name: "Mythic", zh: "神话", color: "#64ddd2", scale: 11.5 },
  { name: "Ultra", zh: "究极", color: "#ff78b3", scale: 18.5 },
];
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
  "width": 6400,
  "height": 8400,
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
      "w": 2200,
      "h": 4200,
      "color": "#a9c984",
      "dark": "#789e59",
      "rarityBase": 0,
      "population": 44
    },
    {
      "id": "desert",
      "name": "沙漠",
      "subtitle": "DESERT",
      "x": 2200,
      "y": 0,
      "w": 2200,
      "h": 4200,
      "color": "#dfc48c",
      "dark": "#c1a66f",
      "rarityBase": 1,
      "population": 40
    },
    {
      "id": "forest",
      "name": "暮色森林",
      "subtitle": "TWILIGHT",
      "x": 4400,
      "y": 0,
      "w": 2000,
      "h": 4200,
      "color": "#789b83",
      "dark": "#547461",
      "rarityBase": 2,
      "population": 40
    },
    {
      "id": "ocean",
      "name": "海洋",
      "subtitle": "OCEAN",
      "x": 0,
      "y": 4200,
      "w": 2200,
      "h": 4200,
      "color": "#89cbd9",
      "dark": "#4b9ead",
      "rarityBase": 1,
      "population": 40
    },
    {
      "id": "jungle",
      "name": "丛林",
      "subtitle": "JUNGLE",
      "x": 2200,
      "y": 4200,
      "w": 2200,
      "h": 4200,
      "color": "#658c61",
      "dark": "#3f6746",
      "rarityBase": 2,
      "population": 44
    },
    {
      "id": "antHell",
      "name": "蚁穴地狱",
      "subtitle": "ANT HELL",
      "x": 4400,
      "y": 4200,
      "w": 2000,
      "h": 4200,
      "color": "#b77b59",
      "dark": "#80513d",
      "rarityBase": 3,
      "population": 36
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

export const CRAFT_CHANCE = [1, 0.8, 0.6, 0.4, 0.25, 0.15];
export const keyOf = (type, rarity) => `${type}:${rarity}`;
export const xpForLevel = (level) => Math.round(60 * level ** 1.45);
export const slotsForLevel = (level) =>
  Math.min(10, 5 + Math.floor((level - 1) / 5));
export const petalStats = (type, rarity = 0) => resolvePetalStats(
  PETAL_TYPES[type] || PETAL_TYPES.basic, rarity, RARITIES[rarity]?.scale || 1,
);
