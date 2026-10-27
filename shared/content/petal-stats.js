// Pure stat resolution, usable by a type's own tests without loading the catalog.
import { PETAL_SPEED_TABLE, PETAL_SPIN_TABLE } from "../config/petals.js";

const tableAt = (table, fallback, rarity) => {
  const values = Array.isArray(table) && table.length ? table : fallback,
    index = Math.max(0, Math.floor(Number(rarity) || 0));
  return Math.max(0, Number(values[index] ?? values[values.length - 1]) || 0);
};

export function resolvePetalStats(module, rarity = 0, scale = 1) {
  const p = module.definition;
  const stats = {
    ...p,
    damage: p.damage * scale,
    hp: p.hp * scale,
    // Healing follows the full damage/durability rarity scale.
    heal: (p.heal || 0) * scale,
    bonusHp: (p.bonusHp || 0) * Math.sqrt(scale),
    poison: (p.poison || 0) * scale,
    speed: (p.speed || 0) * tableAt(p.speedTable, PETAL_SPEED_TABLE, rarity),
    spin: (p.spin || 0) * tableAt(p.spinTable, PETAL_SPIN_TABLE, rarity),
  };
  const extra = module.effects?.bonuses?.({ definition: p, stats, rarity });
  if (extra != null && (typeof extra !== "object" || Array.isArray(extra)))
    throw new Error(`petals/${module.id || "unknown"}.js: bonuses must return a partial stats object`);
  const result = extra ? { ...stats, ...extra } : stats;
  for (const field of ["damage", "hp", "reload", "radius", "heal", "bonusHp", "poison", "speed", "spin"])
    if (result[field] !== undefined && !Number.isFinite(result[field]))
      throw new Error(`petals/${module.id || "unknown"}.js: nonfinite bonus stat ${field}`);
  for (const field of ["hp", "reload", "radius"])
    if (!(result[field] > 0)) throw new Error(`petals/${module.id || "unknown"}.js: ${field} must stay positive`);
  return result;
}
