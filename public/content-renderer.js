import { PETAL_TYPES, MOB_TYPES, PETALS, MOBS } from "/shared/catalog.js";

export function drawPetalModel(ctx, type, rarity, time, definition, entity = null) {
  const module = PETAL_TYPES[type] || PETAL_TYPES.basic;
  module.draw(ctx, entity || { type: module.id, rarity }, time, definition || PETALS[module.id]);
}
export function drawMobModel(ctx, entity, time, definition) {
  const module = MOB_TYPES[entity.type] || MOB_TYPES.ladybug;
  module.draw(ctx, entity, time, definition || MOBS[module.id]);
}
export function showMobLabel(entity) {
  return MOB_TYPES[entity.type]?.showLabel?.(entity) !== false;
}
