import { PETAL_TYPES, MOB_TYPES, PETALS, MOBS } from "/shared/catalog.js";
import { resolveBodyCount, drawRadialBodies } from "/shared/presentation/multi-body.js";

export function drawPetalModel(ctx, type, rarity, time, definition, entity = null) {
  const module = PETAL_TYPES[type] || PETAL_TYPES.basic,
    def = definition || PETALS[module.id],
    model = entity || { type: module.id, rarity },
    count = resolveBodyCount(def, model);
  // Egg modules already own their card layout. Ordinary modules paint one body;
  // authoritative ring units use bodyCount:1 and never expand into another ring.
  if (!def.egg && count > 1)
    drawRadialBodies(ctx, count, { orbitRadius: def.bodyOrbitRadius ?? def.radius },
      body => module.draw(body, { ...model, bodyCount: 1 }, time, def));
  else module.draw(ctx, model, time, def);
}
export function drawMobModel(ctx, entity, time, definition) {
  const module = MOB_TYPES[entity.type] || MOB_TYPES.ladybug;
  module.draw(ctx, entity, time, definition || MOBS[module.id]);
}
export function showMobLabel(entity) {
  return MOB_TYPES[entity.type]?.showLabel?.(entity) !== false;
}
