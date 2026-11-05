// Talent tree definition. Each level grants two points; nodes are validated by
// the server and the highest unlocked healthBonus replaces lower bonuses.
export const TALENT_NODES = [
  { id: "root", parent: null, label: "起点", cost: 1, healthBonus: 0, x: 0, y: 0 },
  ...[0.2, 0.4, 0.6, 0.8, 1].map((healthBonus, index) => ({
    id: `vitality${index + 1}`,
    parent: index === 0 ? "root" : `vitality${index}`,
    label: `生命 +${Math.round(healthBonus * 100)}%`,
    short: `+${Math.round(healthBonus * 100)}%`,
    cost: 2,
    healthBonus,
    x: (index + 1) * 140,
    y: 0,
  })),
  ...[0.4, 0.8, 1.2, 1.6, 2.0, 2.4].map((spinBonus, index) => ({
    id: `spin${index + 1}`,
    parent: index === 0 ? "root" : `spin${index}`,
    label: `转速 +${spinBonus.toFixed(1)} 弧度/秒`,
    short: `转+${spinBonus.toFixed(1)}`,
    cost: 2,
    spinBonus,
    x: (index + 1) * 140,
    y: 80,
  })),
  ...[0.25, 0.5, 0.75].map((reloadBonus, index) => ({
    id: `reload${index + 1}`,
    parent: index === 0 ? "root" : `reload${index}`,
    label: `冷却 -${Math.round(reloadBonus * 100)}%`,
    short: `冷-${Math.round(reloadBonus * 100)}%`,
    cost: 2,
    reloadBonus,
    x: (index + 1) * 140,
    y: 180,
  })),
  ...[60, 120, 160].map((rangeBonus, index) => ({
    id: `range${index + 1}`,
    parent: index === 0 ? "root" : `range${index}`,
    label: `花瓣延伸 +${rangeBonus} 单位`,
    short: `延+${rangeBonus}`,
    cost: 2,
    rangeBonus,
    x: (index + 1) * 140,
    y: 280,
  })),
  ...[1, 2, 3].map((petalHealthBonus, index) => ({
    id: `petalHealth${index + 1}`,
    parent: index === 0 ? "root" : `petalHealth${index}`,
    label: `花瓣生命 +${Math.round(petalHealthBonus * 100)}%`,
    short: `瓣+${Math.round(petalHealthBonus * 100)}%`,
    cost: 2,
    petalHealthBonus,
    x: (index + 1) * 140,
    y: 380,
  })),
  ...[1, 2].map((duplicateBonus, index) => ({
    id: `duplicate${index + 1}`,
    parent: index === 0 ? "root" : `duplicate${index}`,
    label: `Duplicate · 多主体花瓣 +${duplicateBonus} 主体`,
    short: `复制+${duplicateBonus}`,
    cost: 2,
    duplicateBonus,
    x: (index + 1) * 140,
    y: 480,
  })),
];

const talentPoints = (level) =>
  (Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0) * 2;

export function normalizeTalents(ids, level) {
  const requested = new Set(Array.isArray(ids) ? ids : []);
  const unlocked = new Set();
  let available = talentPoints(level);
  for (const node of TALENT_NODES) {
    if (
      !requested.has(node.id) ||
      (node.parent !== null && !unlocked.has(node.parent)) ||
      node.cost > available
    ) continue;
    unlocked.add(node.id);
    available -= node.cost;
  }
  return [...unlocked];
}

export function talentState(profile) {
  const total = talentPoints(profile?.level);
  const unlocked = normalizeTalents(profile?.talents, profile?.level);
  const nodes = TALENT_NODES.filter((node) => unlocked.includes(node.id));
  const spent = nodes.reduce((sum, node) => sum + node.cost, 0);
  const best = (field) => Math.max(0, ...nodes.map((node) => node[field] || 0));
  return {
    total,
    spent,
    available: total - spent,
    unlocked,
    // Nodes replace the previous tier of the same branch instead of stacking.
    healthBonus: best("healthBonus"),
    spinBonus: best("spinBonus"),
    reloadBonus: best("reloadBonus"),
    rangeBonus: best("rangeBonus"),
    petalHealthBonus: best("petalHealthBonus"),
    duplicateBonus: best("duplicateBonus"),
  };
}

export function talentUnlockError(profile, nodeId) {
  const node = typeof nodeId === "string"
    ? TALENT_NODES.find((candidate) => candidate.id === nodeId)
    : undefined;
  if (!node) return "未知天赋";
  const state = talentState(profile);
  if (state.unlocked.includes(node.id)) return "天赋已解锁";
  if (node.parent !== null && !state.unlocked.includes(node.parent))
    return "请先解锁前置天赋";
  if (state.available < node.cost) return "天赋点不足";
}
