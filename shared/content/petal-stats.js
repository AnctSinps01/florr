// 纯属性解析，可供单张花瓣自己的测试使用，无需加载整个目录。
import { CONTACT_MOTION } from "../config/contact.js";
import { PETAL_SPEED_TABLE, PETAL_SPIN_TABLE } from "../config/petals.js";
import { PETAL_STAT_FIELDS, validateNumericStats } from "./stat-contract.js";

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
    // 接触权重仅由定义覆盖，所有稀有度共用，不参与属性成长。
    contactWeight: p.contactWeight ?? CONTACT_MOTION.petalWeight,
    // 回血复用伤害/耐久的完整稀有度倍率。
    heal: (p.heal || 0) * scale,
    bonusHp: (p.bonusHp || 0) * Math.sqrt(scale),
    poison: (p.poison || 0) * scale,
    speed: (p.speed || 0) * tableAt(p.speedTable, PETAL_SPEED_TABLE, rarity),
    spin: (p.spin || 0) * tableAt(p.spinTable, PETAL_SPIN_TABLE, rarity),
  };
  const where = `petals/${module.id || "unknown"}.js`;
  validateNumericStats("petals", p, `${where}: definition`);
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
