// 纯属性解析，可供单张花瓣自己的测试使用，无需加载整个目录。
import { CONTACT_MOTION } from "../config/contact.js";
import { PETAL_SPEED_TABLE, PETAL_SPIN_TABLE } from "../config/petals.js";
import { RARITIES, SUPER_RARITY, UNIQUE_RARITY, rarityStatIndex } from "../config/rarities.js";
import { PETAL_STAT_FIELDS, validateNumericStats } from "./stat-contract.js";

const tableAt = (table, fallback, rarity) => {
  const values = Array.isArray(table) && table.length ? table : fallback,
    index = Math.max(0, Math.floor(Number(rarity) || 0));
  return Math.max(0, Number(values[index] ?? values[values.length - 1]) || 0);
};

// 普通成长字段保留顶阶三倍；表驱动的speed/spin直接取实际属性阶。
const HIGH_TIER_FIELDS = ["damage", "hp", "heal", "bonusHp", "poison", "pickupRadius"];

export function resolvePetalStats(module, rarity = 0, scale = 1) {
  rarity = rarityStatIndex(rarity);
  const factor = rarity === UNIQUE_RARITY
      ? RARITIES[UNIQUE_RARITY].scale / RARITIES[SUPER_RARITY].scale : 1,
    baseScale = scale / factor,
    p = module.definition;
  const stats = {
    ...p,
    damage: p.damage * baseScale,
    hp: p.hp * baseScale,
    // 接触权重仅由定义覆盖，所有稀有度共用，不参与属性成长。
    contactWeight: p.contactWeight ?? CONTACT_MOTION.petalWeight,
    // 回血复用伤害/耐久的完整稀有度倍率。
    heal: (p.heal || 0) * baseScale,
    bonusHp: (p.bonusHp || 0) * Math.sqrt(baseScale),
    poison: (p.poison || 0) * baseScale,
    speed: (p.speed || 0) * tableAt(p.speedTable, PETAL_SPEED_TABLE, rarity),
    spin: (p.spin || 0) * tableAt(p.spinTable, PETAL_SPIN_TABLE, rarity),
  };
  if (factor !== 1) for (const field of HIGH_TIER_FIELDS)
    if (stats[field] !== undefined) stats[field] *= factor;

  const where = `petals/${module.id || "unknown"}.js`;
  validateNumericStats("petals", p, `${where}: definition`);
  // 私有功能在通用成长后按实际属性阶0..8覆盖一次；唯一/永恒同取第九项。
  const extra = module.effects?.bonuses?.({ definition: p, stats: Object.freeze({ ...stats }), rarity });
  if (extra != null && (typeof extra !== "object" || Array.isArray(extra)))
    throw new Error(`${where}: bonuses must return a partial stats object`);
  if (extra) for (const field of Reflect.ownKeys(extra))
    if (!PETAL_STAT_FIELDS.includes(field))
      throw new Error(`${where}: bonuses cannot override ${String(field)}`);
  const result = extra ? { ...stats, ...extra } : stats;
  validateNumericStats("petals", result, `${where}: stats`);
  return result;
}
