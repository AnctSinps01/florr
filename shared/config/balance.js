// Shared gameplay balance configuration. Server and client both read this file.
// Values are intentionally absolute; callers apply rarity growth themselves.
import { MOBS } from "../catalog.js";

export const FLOWER_RADIUS = 20;
export const PLAYER_HIT_KNOCKBACK_DISTANCE = 6;
export const MOB_AGGRO_MULTIPLIER = 1.5;
export const MOB_GROWTH = Object.freeze({
  damage: 1.5,
  size: 1.25,
  hp: 1.5,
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
