// Compatibility facade: directory lookups stay above the pure configuration layer.
import { MOBS } from "./catalog.js";
import { resolveMobStats, resolveAllyRadius, resolveMobXp } from "./config/balance.js";
export * from "./config/balance.js";

export const mobStats = (type, rarity = 0) =>
  resolveMobStats(MOBS[type] || MOBS.ladybug, rarity);

export const allyRadius = (type, rarity = 0) =>
  resolveAllyRadius(MOBS[type] || MOBS.ladybug, rarity);

export const mobXp = (type, rarity = 0) =>
  resolveMobXp(MOBS[type] || MOBS.ladybug, rarity);
