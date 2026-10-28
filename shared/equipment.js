// Pure equipment rules. Inventory stores total ownership, including equipped cards.
const equipmentFields = { main: "loadout", reserve: "reserve" };
const keyOf = (type, rarity) => `${type}:${rarity}`;
const validItem = item => item && typeof item.type === "string" &&
  Number.isInteger(item.rarity) && item.rarity >= 0;

export function equippedCounts(profile, { exclude } = {}) {
  const counts = {};
  for (const [bank, field] of Object.entries(equipmentFields)) {
    const items = Array.isArray(profile?.[field]) ? profile[field] : [];
    for (const [slot, item] of items.entries()) {
      if (exclude?.bank === bank && exclude.slot === slot) continue;
      if (!validItem(item)) continue;
      const key = keyOf(item.type, item.rarity);
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  return counts;
}

export function freePetalCount(profile, type, rarity, options = {}) {
  const key = keyOf(type, rarity), owned = profile?.inventory?.[key];
  return Math.max(0, (Number.isFinite(owned) ? owned : 0) -
    (equippedCounts(profile, options)[key] || 0));
}

// Projects only equipment changes. Callers validate ownership, content IDs and
// unlocked slots before applying an authoritative result. Invalid moves are no-ops.
// UI-only reservations (dragging/crafting) do not belong to these base rules.
export function projectEquipmentMove(profile, from, to) {
  const result = {
    ...profile,
    loadout: Array.isArray(profile?.loadout) ? [...profile.loadout] : [],
    reserve: Array.isArray(profile?.reserve) ? [...profile.reserve] : [],
  };
  const validEndpoint = endpoint => endpoint && (
    endpoint.bank === "inventory" ||
    (Object.hasOwn(equipmentFields, endpoint.bank) &&
      Number.isSafeInteger(endpoint.slot) && endpoint.slot >= 0 &&
      endpoint.slot < result[equipmentFields[endpoint.bank]].length)
  );
  if (!validEndpoint(from) || !validEndpoint(to)) return result;
  if (from.bank === "inventory") {
    if (to.bank === "inventory") return result;
    const item = { type: from.petal, rarity: from.rarity };
    if (validItem(item)) result[equipmentFields[to.bank]][to.slot] = item;
    return result;
  }
  const source = result[equipmentFields[from.bank]], item = source[from.slot] ?? null;
  if (item !== null && !validItem(item)) return result;
  if (to.bank === "inventory") {
    if (validItem(item)) source[from.slot] = null;
  } else {
    const target = result[equipmentFields[to.bank]], other = target[to.slot] ?? null;
    if (other !== null && !validItem(other)) return result;
    source[from.slot] = other;
    target[to.slot] = item;
  }
  return result;
}
