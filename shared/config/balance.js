// Shared gameplay balance configuration. Server and client both read this file.
// Values are intentionally absolute; callers apply rarity growth themselves.
import { MOBS } from "../catalog.js";

export const FLOWER_RADIUS = 20;
export const PLAYER_HIT_KNOCKBACK_DISTANCE = 6;
export const MOB_AGGRO_MULTIPLIER = 1.5;

// 每阶稀有度的怪物倍率表。索引对应 RARITIES：0 普通 … 7 超级。
// 直接改某一行的 hp / damage / size 即可单独调该阶，不再由指数公式隐式生成。
export const BASE_MOB_SIZE = 1;
// 统一基础半径：同稀有度的所有 mob 都使用同一尺寸。
export const MOB_BASE_RADIUS = 24;
//  71   82  100  132  210 354 570 924
//   1 1.15 1.41 1.85    3   5   8  13  *0.72
export const MOB_RARITY_TABLE = Object.freeze([
  Object.freeze({ hp: 1, damage: 1, size: 0.72 }),
  Object.freeze({ hp: 1.5, damage: 3, size: 0.83 }),
  Object.freeze({ hp: 2.25, damage: 9, size: 1.02 }),
  Object.freeze({ hp: 3.375, damage: 27, size: 1.34 }),
  Object.freeze({ hp: 5.0625, damage: 81, size: 2.16 }),
  Object.freeze({ hp: 7.59375, damage: 243, size: 3.6 }),
  Object.freeze({ hp: 11.390625, damage: 729, size: 5.76 }),
  Object.freeze({ hp: 17.0859375, damage: 2187, size: 9.36 }),
]);
// 最低阶（普通）半径；mob 可用 definition.baseSize 单独覆盖这个值。
export const MOB_BASE_SIZE = MOB_BASE_RADIUS * BASE_MOB_SIZE * MOB_RARITY_TABLE[0].size;

// 兼容旧公式；仅用于超出表范围（例如测试或异常快照）的稀有度。
export const MOB_GROWTH = Object.freeze({
  damage: 1.5,
  size: 1.25,
  hp: 1.5,
});

// 全怪物共用的固定护甲表，按稀有度取值；伤害减去护甲，<=0 时不造成伤害。
// 某种怪物可在自己的 definition.armor 中提供私有表覆盖本表。
export const MOB_ARMOR_TABLE = Object.freeze([
  1, 2, 7, 22, 65, 194, 583, 583,
]);

const armorAt = (table, level) => {
  const values = Array.isArray(table) && table.length ? table : MOB_ARMOR_TABLE;
  const value = values[level] ?? values[values.length - 1] ?? 0;
  return Math.max(0, Number(value) || 0);
};

export const mobStats = (type, rarity = 0) => {
  const base = MOBS[type] || MOBS.ladybug;
  const level = Math.max(0, Number.isFinite(rarity) ? Math.floor(rarity) : 0);
  const row = MOB_RARITY_TABLE[level] || {
    hp: MOB_GROWTH.hp ** level,
    damage: MOB_GROWTH.damage ** level,
    size: MOB_GROWTH.size ** level,
  };
  const baseSize = Number.isFinite(base.baseSize) && base.baseSize > 0
      ? base.baseSize
      : MOB_BASE_SIZE,
    sizeRatio = row.size / (MOB_RARITY_TABLE[0]?.size || 1);
  return {
    hp: base.hp * row.hp,
    damage: base.damage * row.damage,
    radius: baseSize * sizeRatio,
    armor: armorAt(base.armor, level),
  };
};
