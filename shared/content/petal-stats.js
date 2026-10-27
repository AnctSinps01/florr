// Pure stat resolution, usable by a type's own tests without loading the catalog.
export function resolvePetalStats(module, rarity = 0, scale = 1) {
  const p = module.definition;
  const stats = {
    ...p,
    damage: p.damage * scale,
    hp: p.hp * scale,
    heal: (p.heal || 0) * Math.sqrt(scale),
    bonusHp: (p.bonusHp || 0) * Math.sqrt(scale),
    poison: (p.poison || 0) * scale,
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
