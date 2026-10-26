import { MOBS } from "./catalog.js";

export const FLOWER_RADIUS = 24;
export const MOB_GROWTH = Object.freeze({
  damage: 2.0,
  size: 1.2,
  hp: 2.0,
});

export const mobStats = (type, rarity = 0) => {
  const base = MOBS[type] || MOBS.ladybug;
  const level = Math.max(0, Number.isFinite(rarity) ? Math.floor(rarity) : 0);
  return {
    hp: base.hp * MOB_GROWTH.hp ** level,
    damage: base.damage * MOB_GROWTH.damage ** level,
    radius: base.radius * MOB_GROWTH.size ** level,
  };
};
