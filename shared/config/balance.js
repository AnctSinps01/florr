// 服务端与客户端共用的玩法平衡配置。
// 此配置层不依赖内容目录，类型模块可安全导入常量及按定义解析器。

export const FLOWER_RADIUS = 20;
export const PLAYER_BASE_SPEED = 160;
export const PLAYER_HIT_KNOCKBACK_DISTANCE = 6;
export const MOB_AGGRO_RADIUS_MULTIPLIER = 12;
// 所有 mob 的默认移速；definition.speed 可提供同等级固定的私有绝对值。
export const MOB_BASE_SPEED = 128;
// 玩家体伤对接触怪物的结算间隔。
export const PLAYER_BODY_HIT_INTERVAL = 0.25;
// 蛋孵出的友方单位：召回半径、跟随停止距离、每tick每对接触的战斗次数。
export const ALLY_RECALL_RADIUS = 700;
export const ALLY_FOLLOW_DISTANCE = 72;
export const ALLY_MOB_COMBAT_STEPS = 1;

// 每阶稀有度的怪物表。所有 mob 的基础 hp/damage 统一为1，
// 因此本表的 hp/damage 就是各阶最终值；size 仍是相对基础体型的倍率。
// 索引对应 RARITIES：0 普通 … 7 超级。
export const BASE_MOB_SIZE = 1;
// 统一基础半径：同稀有度的所有 mob 都使用同一尺寸。
export const MOB_BASE_RADIUS = 24;
//  71   82  100  132  210 354 570 924
//   1 1.15 1.41 1.85    3   5   8  13  *0.72
// dummy: 0.72 0.83 1.02 1.34 2.16 3.6 5.76 9.36
// lv XP: 15 210 340 490 670
export const MOB_RARITY_TABLE = Object.freeze([
  Object.freeze({ hp: 100, damage: 10, size: 0.72 }),
  Object.freeze({ hp: 375, damage: 30, size: 0.83 }),
  Object.freeze({ hp: 1350, damage: 90, size: 1.02 }),
  Object.freeze({ hp: 5400, damage: 270, size: 1.34 }),
  Object.freeze({ hp: 32400, damage: 810, size: 2.16 }),
  Object.freeze({ hp: 315900, damage: 2430, size: 3.6 }),
  Object.freeze({ hp: 14580000, damage: 7290, size: 5.76 }),
  Object.freeze({ hp: 437400000, damage: 21870, size: 9.36 }),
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

// 按稀有度的经验倍率表；基础经验仍来自每个怪物的 definition.xp，
// 单个类型可用 definition.xpTable 覆盖本表。
export const MOB_XP_TABLE = Object.freeze([
  1, 2, 6, 44, 400, 5400, 227000, 14000000,
]);

const xpAt = (table, level) => {
  const values = Array.isArray(table) && table.length ? table : MOB_XP_TABLE;
  return Math.max(0, Number(values[level] ?? values[values.length - 1]) || 0);
};

const armorAt = (table, level) => {
  const values = Array.isArray(table) && table.length ? table : MOB_ARMOR_TABLE;
  const value = values[level] ?? values[values.length - 1] ?? 0;
  return Math.max(0, Number(value) || 0);
};

// 按 definition 解析属性，不查询目录；调用方负责提供已注册定义。
export const resolveMobStats = (base, rarity = 0) => {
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

export const resolveMobXp = (base, rarity = 0) => {
  const level = Math.max(0, Number.isFinite(rarity) ? Math.floor(rarity) : 0);
  return Math.max(0, Math.round((base.xp || 0) * xpAt(base.xpTable, level)));
};
