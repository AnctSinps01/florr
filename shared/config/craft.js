// Crafting odds and slot progression. CRAFT_CHANCE is indexed by material rarity.
export const CRAFT_CHANCE = Object.freeze([1, 0.8, 0.6, 0.4, 0.25, 0.15]);

export const SLOT_START = 5;
export const SLOT_MAX = 10;
export const SLOT_LEVEL_STEP = 5;

export const slotsForLevel = (level) =>
  Math.min(SLOT_MAX, SLOT_START + Math.floor((level - 1) / SLOT_LEVEL_STEP));
