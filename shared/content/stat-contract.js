// Shared numeric contract for definitions and resolved petal effect output.
export const PETAL_STAT_FIELDS = Object.freeze([
  "damage", "hp", "reload", "radius", "heal", "bonusHp", "poison", "speed", "spin", "pickupRadius",
]);
const positiveFields = { petals: ["hp", "reload", "radius"], mobs: ["hp"] };
const nonnegativeFields = {
  petals: ["damage", "heal", "bonusHp", "poison", "speed", "spin", "pickupRadius", "pickupRadiusPerRarity", "contactWeight"],
  mobs: ["damage", "speed", "xp"],
};

export function validateNumericStats(group, stats, where) {
  for (const field of positiveFields[group])
    if (!Number.isFinite(stats[field]) || stats[field] <= 0)
      throw new Error(`${where}.${field} must be positive`);
  for (const field of nonnegativeFields[group])
    if ((field === "damage" || Object.hasOwn(stats, field)) &&
        (!Number.isFinite(stats[field]) || stats[field] < 0))
      throw new Error(`${where}.${field} must be nonnegative`);
}
