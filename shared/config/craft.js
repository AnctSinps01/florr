import { SUPER_RARITY, UNIQUE_RARITY, ETERNAL_RARITY } from "./rarities.js";

// Indexed by material rarity; Super → Eternal keeps Ultra → Super's odds.
const LEGACY_CRAFT_CHANCE = [1, 0.8, 0.6, 0.4, 0.25, 0.15, 0.1];
export const CRAFT_CHANCE = Object.freeze([...LEGACY_CRAFT_CHANCE, LEGACY_CRAFT_CHANCE[6]]);
export const UNIQUE_PROTECTION_MS = 24 * 60 * 60 * 1000;
// 每次失败独立等概率抽取一项；成功仍消耗5张。
export const CRAFT_FAILURE_COSTS = Object.freeze([1, 2, 3, 4]);

export function getCraftRecipe(rarity, targetRarity) {
  if (!Number.isInteger(rarity) || rarity < 0 || rarity > SUPER_RARITY) return null;
  const target = targetRarity === undefined ? rarity + 1 : targetRarity;
  if (rarity === SUPER_RARITY) {
    if (target === UNIQUE_RARITY)
      return { sourceRarity: rarity, targetRarity: target, chance: 1, unique: true };
    if (target === ETERNAL_RARITY)
      return { sourceRarity: rarity, targetRarity: target, chance: CRAFT_CHANCE[rarity], unique: false };
    return null;
  }
  if (target !== rarity + 1) return null;
  return { sourceRarity: rarity, targetRarity: target, chance: CRAFT_CHANCE[rarity], unique: false };
}

export function craftTargets(rarity) {
  if (rarity === SUPER_RARITY)
    return [getCraftRecipe(rarity, UNIQUE_RARITY), getCraftRecipe(rarity, ETERNAL_RARITY)];
  const recipe = getCraftRecipe(rarity);
  return recipe ? [recipe] : [];
}

export const SLOT_START = 5;
export const SLOT_MAX = 10;
export const SLOT_LEVEL_STEP = 5;

export const slotsForLevel = (level) =>
  Math.min(SLOT_MAX, SLOT_START + Math.floor((level - 1) / SLOT_LEVEL_STEP));
