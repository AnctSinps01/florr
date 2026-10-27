// Talent tree definition. Each level grants two points; nodes are validated by
// the server and the highest unlocked healthBonus replaces lower bonuses.
export const TALENT_NODES = [
  { id: "root", parent: null, label: "起点", cost: 1, healthBonus: 0, x: 0, y: 0 },
  ...[0.2, 0.4, 0.6, 0.8, 1].map((healthBonus, index) => ({
    id: `vitality${index + 1}`,
    parent: index === 0 ? "root" : `vitality${index}`,
    label: `生命 +${Math.round(healthBonus * 100)}%`,
    cost: 2,
    healthBonus,
    x: (index + 1) * 140,
    y: 0,
  })),
];

const talentPoints = (level) =>
  (Number.isFinite(level) ? Math.max(0, Math.min(100, Math.floor(level))) : 0) * 2;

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
  return {
    total,
    spent,
    available: total - spent,
    unlocked,
    // Nodes replace the previous base-health bonus instead of stacking it.
    healthBonus: Math.max(0, ...nodes.map((node) => node.healthBonus)),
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
