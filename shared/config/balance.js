// 服务端与客户端共用的玩法平衡配置。
// 此配置层不依赖内容目录，类型模块可安全导入常量及按定义解析器。
import { SUPER_RARITY, UNIQUE_RARITY, rarityStatIndex } from "./rarities.js";

export const FLOWER_RADIUS = 20;
// 玩家基础拾取距离；功能花瓣在此基础上叠加半径加成。
export const PLAYER_PICKUP_RADIUS = 95;
export const PLAYER_BASE_SPEED = 225;
export const PLAYER_HIT_KNOCKBACK_DISTANCE = 12;
// 玩家死亡后重生获得的无敌时长（秒），不应用于首次进入游戏。
export const PLAYER_RESPAWN_INVULNERABILITY_SECONDS = 2;
// 敌对与友方共用的固定索敌距离（世界单位），不随体型或稀有度变化。
export const MOB_AGGRO_RADIUS = 700;
// 有效仇恨目标的锁定秒数；到期后在范围内随机选择其他可用目标。
export const MOB_TARGET_LOCK_SECONDS = 5;
// 所有 mob 的默认移速；definition.speed 可提供同等级固定的私有绝对值。
export const MOB_BASE_SPEED = 192;
// 玩家体伤对接触怪物的结算间隔。
export const PLAYER_BODY_HIT_INTERVAL = 0.25;
// 蛋孵出的友方单位：召回半径、跟随停止距离、每tick每对接触的战斗次数。
export const ALLY_RECALL_RADIUS = 800;
export const ALLY_FOLLOW_DISTANCE = 240;
export const ALLY_MOB_COMBAT_STEPS = 1;
// 召回后重新获取新目标的冷却；已有目标在召回期间保留，回到范围内立即恢复索敌。
export const ALLY_RECALL_STATE_COOLDOWN = 3;
// 无目标、无牵引时的闲逛循环：走一段距离、随机停一会儿、随机转向。
export const MOB_WANDER_DISTANCE_MIN = 80;
export const MOB_WANDER_DISTANCE_MAX = 220;
export const MOB_WANDER_PAUSE_MIN = 1.2;
export const MOB_WANDER_PAUSE_MAX = 3.5;
export const MOB_WANDER_SPEED_FACTOR = 0.3;


// 测试用全图自然刷怪比例：先直接抽取超级/究极，剩余概率沿用原地区规则。
// 因原地区规则也可能刷出高阶，最终高阶比例可以高于这里的直接抽取比例。
// 两项取值为 0～1，合计不超过 1；都设为 0 即恢复原来的稀有度分布。
export const NATURAL_SPAWN_RARITY_CHANCES = Object.freeze({
  ultra: 0.1, // 究极：20% 直接抽取概率，全图一致。
  super: 0.1, // 超级：20% 直接抽取概率，全图一致。
});

// 每阶稀有度的怪物表。所有 mob 的基础 hp/damage 统一为1，
// 因此本表的 hp/damage 就是各阶最终值；size 仍是相对基础体型的倍率。
// 索引对应属性阶：0 普通 … 7 超级、8 唯一/永恒。
export const BASE_MOB_SIZE = 1;
// 归一化半径基准；敌对与友方分别取自己的 size 表，物种可覆盖基础大小。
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
  Object.freeze({ hp: 437400000 * 3, damage: 21870 * 3, size: 9.36 * 3 }),
]);
// 友方单位独立的逐属性阶 size 表；永恒通过 rarityStatIndex 复用唯一行。
// 与敌对表分别调参，不改变 hp/damage/armor 的解析来源。
export const ALLY_SIZE_TABLE = Object.freeze([
  0.72, 0.83, 0.95, 1.08, 1.23, 1.41, 1.64, 1.95, 1.95 * 3,
]);

// 默认最低阶（普通）半径；definition.baseSize 是相对它的倍率，1.0 表示默认。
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
  1, 2, 7, 22, 65, 194, 583, 583, 583 * 3,
]);

// 按稀有度的基准经验值表；最终经验 = 表值 × 怪物 definition.xp（物种倍率）。
// 各可奖励mob当前倍率统一为1；私有 definition.xpTable 可覆盖基准表，xp:0不给经验。
export const MOB_XP_TABLE = Object.freeze([
  1, 2, 6, 44, 400, 5400, 227000, 14000000, 14000000 * 3,
]);

// Private short tables keep their old last-value fallback through Super;
// a missing Unique row extends that resolved Super value by exactly three.
const tableValue = (values, level) => level === UNIQUE_RARITY && values[level] === undefined
  ? (values[SUPER_RARITY] ?? values[values.length - 1]) * 3
  : values[level] ?? values[values.length - 1];

const xpAt = (table, level) => {
  const values = Array.isArray(table) && table.length ? table : MOB_XP_TABLE;
  return Math.max(0, Number(tableValue(values, level)) || 0);
};

const armorAt = (table, level) => {
  const values = Array.isArray(table) && table.length ? table : MOB_ARMOR_TABLE;
  return Math.max(0, Number(tableValue(values, level)) || 0);
};

// 按 definition 解析属性，不查询目录；调用方负责提供已注册定义。
export const resolveMobStats = (base, rarity = 0) => {
  const level = rarityStatIndex(Number.isFinite(rarity) ? rarity : 0);
  const row = MOB_RARITY_TABLE[level] || {
    hp: MOB_GROWTH.hp ** level,
    damage: MOB_GROWTH.damage ** level,
    size: MOB_GROWTH.size ** level,
  };
  const baseSizeScale = Number.isFinite(base.baseSize) && base.baseSize > 0
      ? base.baseSize
      : 1,
    baseSize = MOB_BASE_SIZE * baseSizeScale,
    sizeRatio = row.size / (MOB_RARITY_TABLE[0]?.size || 1);
  return {
    hp: base.hp * row.hp,
    damage: base.damage * row.damage,
    radius: baseSize * sizeRatio,
    armor: armorAt(base.armor, level),
  };
};

// baseSize 是相对默认最低阶半径的倍率：1.0 表示默认大小，不写也按 1 处理。
// 友方不读取敌对稀有度表。
export const resolveAllyRadius = (base, rarity = 0) => {
  const level = rarityStatIndex(Number.isFinite(rarity) ? rarity : 0);
  const size = ALLY_SIZE_TABLE[Math.min(level, ALLY_SIZE_TABLE.length - 1)];
  const defaultBaseSize = MOB_BASE_RADIUS * BASE_MOB_SIZE * ALLY_SIZE_TABLE[0];
  const baseSizeScale = Number.isFinite(base.baseSize) && base.baseSize > 0
    ? base.baseSize
    : 1;
  return defaultBaseSize * baseSizeScale * (size / ALLY_SIZE_TABLE[0]);
};

export const resolveMobXp = (base, rarity = 0) => {
  if (base.training || base.xp === 0) return 0;
  const level = rarityStatIndex(Number.isFinite(rarity) ? rarity : 0);
  return Math.max(0, Math.round((base.xp || 0) * xpAt(base.xpTable, level)));
};
