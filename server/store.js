import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  PETALS,
  RARITIES,
  slotsForLevel,
  xpForLevel,
} from "../shared/catalog.js";
import { normalizeTalents } from "../shared/talents.js";
import { equippedCounts, freePetalCount } from "../shared/equipment.js";
import {
  SUPER_RARITY,
  UNIQUE_RARITY,
  ETERNAL_RARITY,
} from "../shared/config/rarities.js";
import {
  UNIQUE_PROTECTION_MS,
} from "../shared/config/craft.js";

const LEGACY_INVENTORY_CAP = 1e6;
const SAFE_COUNT_CAP = Number.MAX_SAFE_INTEGER;
const UNIQUE_META_KEY = "__unique";
const equipmentFields = { main: "loadout", reserve: "reserve" };
const keyOf = (type, rarity) => `${type}:${rarity}`;
const uniqueKey = type => keyOf(type, UNIQUE_RARITY);
const superKey = type => keyOf(type, SUPER_RARITY);
const validPetalType = type => typeof type === "string" && Object.hasOwn(PETALS, type);
const validTime = value => Number.isSafeInteger(value) && value >= 0;
const errorResult = (error, code) => ({ ok: false, error, code });

const inventoryCap = rarity => {
  if (rarity === UNIQUE_RARITY) return 1;
  if (rarity === SUPER_RARITY || rarity === ETERNAL_RARITY || rarity > SUPER_RARITY)
    return SAFE_COUNT_CAP;
  return LEGACY_INVENTORY_CAP;
};

export function freshProfile(name = "小花") {
  return {
    name,
    level: 1,
    xp: 0,
    talents: [],
    kills: 0,
    inventory: {
      "basic:0": 7,
      "light:0": 2,
      "rock:0": 1,
      "rose:0": 2,
      "leaf:0": 1,
    },
    loadout: [
      { type: "basic", rarity: 0 },
      { type: "basic", rarity: 0 },
      { type: "rose", rarity: 0 },
      { type: "light", rarity: 0 },
      { type: "rock", rarity: 0 },
    ],
    reserve: Array(5).fill(null),
  };
}
export function cleanName(value) {
  return typeof value === "string"
    ? value
        .replace(/[\p{Cc}\p{Cf}<>]/gu, "")
        .trim()
        .slice(0, 18) || "小花"
    : "小花";
}
// Historical IDs are migrated at the save boundary, never registered as content aliases.
const savedPetalType = type => type === "egg" ? "antEgg" : type;

export function validateProfile(raw) {
  const p = freshProfile(cleanName(raw?.name));
  if (!raw || typeof raw !== "object") return p;
  p.level = Math.max(1, Math.floor(Number(raw.level) || 1));
  const savedXp = Number(raw.xp);
  p.xp = Number.isFinite(savedXp) ? Math.max(0, Math.floor(savedXp)) : 0;
  while (p.xp >= xpForLevel(p.level)) {
    p.xp -= xpForLevel(p.level);
    p.level++;
  }
  p.xp = Math.min(xpForLevel(p.level) - 1, p.xp);
  p.talents = normalizeTalents(raw.talents, p.level);
  p.kills = Math.max(0, Math.min(1e9, Math.floor(Number(raw.kills) || 0)));
  p.inventory = {};
  for (const [key, count] of Object.entries(raw.inventory || {})) {
    const [savedType, r] = key.split(":");
    const type = savedPetalType(savedType);
    const rarity = Number(r);
    if (
      validPetalType(type) &&
      Number.isInteger(rarity) &&
      rarity >= 0 &&
      rarity < RARITIES.length &&
      Number.isFinite(count) &&
      count > 0
    ) {
      const canonicalKey = `${type}:${rarity}`;
      // Renamed inventories can legitimately exceed the former per-key cap
      // after merging. High rarities and every non-Unique antEgg tier also
      // need safe integer counts for refunds and unbounded ownership.
      const maximum = type === "antEgg" && rarity !== UNIQUE_RARITY
        ? SAFE_COUNT_CAP : inventoryCap(rarity);
      p.inventory[canonicalKey] = Math.min(maximum,
        (p.inventory[canonicalKey] || 0) + Math.min(maximum, Math.floor(count)));
    }
  }
  p.loadout = [];
  p.reserve = [];
  const readBank = (items, field) => {
    const result = Array(slotsForLevel(p.level)).fill(null);
    p[field] = result;
    for (let i = 0; i < result.length; i++) {
      const item = items?.[i];
      if (!item) continue;
      const type = savedPetalType(item.type);
      const key = `${type}:${item.rarity}`;
      if (
        validPetalType(type) &&
        Number.isInteger(item.rarity) &&
        item.rarity >= 0 &&
        item.rarity < RARITIES.length &&
        (p.inventory[key] || 0) > (equippedCounts(p)[key] || 0)
      ) result[i] = { type, rarity: item.rarity };
    }
  };
  readBank(raw.loadout, "loadout");
  readBank(raw.reserve, "reserve");
  if (!Object.values(p.inventory).some((count) => count > 0)) {
    p.inventory["basic:0"] = 1;
    p.loadout[0] = { type: "basic", rarity: 0 };
  }
  return p;
}

export class ProfileStore {
  constructor(directory) {
    this.directory = directory;
    this.records = new Map();
    this.uniqueClaims = new Map();
    this.dirty = false;
    fs.mkdirSync(directory, { recursive: true });
    this.file = path.join(directory, "players.json");
    if (fs.existsSync(this.file)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      } catch (error) {
        throw new Error(
          `存档文件无法读取，已保留原文件，请先修复或备份：${error.message}`,
        );
      }
      for (const [token, p] of Object.entries(parsed))
        if (/^[a-f0-9]{48}$/.test(token))
          this.records.set(token, validateProfile(p));
      this._readUniqueClaims(parsed[UNIQUE_META_KEY]);
      this._normalizeUniqueOwnership();
    }
  }

  _readUniqueClaims(raw) {
    this.uniqueClaims.clear();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    for (const [type, entry] of Object.entries(raw)) {
      if (!validPetalType(type) || !entry || typeof entry !== "object") continue;
      const ownerToken = typeof entry.ownerToken === "string"
        ? entry.ownerToken
        : typeof entry.token === "string" ? entry.token : null;
      const claimedAt = entry.claimedAt;
      const protectedUntil = entry.protectedUntil;
      if (!ownerToken || !validTime(claimedAt) || !validTime(protectedUntil) ||
          protectedUntil < claimedAt ||
          protectedUntil - claimedAt > UNIQUE_PROTECTION_MS)
        continue;
      this.uniqueClaims.set(type, { ownerToken, claimedAt, protectedUntil });
    }
  }

  _profileHasUnique(profile, type) {
    if ((profile?.inventory?.[uniqueKey(type)] || 0) > 0) return true;
    return Object.values(equipmentFields).some(field =>
      (Array.isArray(profile?.[field]) ? profile[field] : [])
        .some(item => item?.type === type && item.rarity === UNIQUE_RARITY));
  }

  _normalizeProfileUnique(profile, type) {
    const key = uniqueKey(type);
    let changed = false;
    let count = Number(profile.inventory?.[key]);
    if (!Number.isFinite(count) || count <= 0) count = 0;
    let retainedSlot = false;
    for (const field of Object.values(equipmentFields)) {
      const items = Array.isArray(profile[field]) ? profile[field] : [];
      for (let slot = 0; slot < items.length; slot++) {
        const item = items[slot];
        if (item?.type !== type || item.rarity !== UNIQUE_RARITY) continue;
        if (retainedSlot) {
          items[slot] = null;
          changed = true;
        } else {
          retainedSlot = true;
        }
      }
    }
    if (count > 1) {
      profile.inventory[key] = 1;
      changed = true;
    } else if (retainedSlot && count < 1) {
      profile.inventory[key] = 1;
      changed = true;
    }
    return changed;
  }

  _removeUnique(profile, type) {
    const key = uniqueKey(type);
    if (profile.inventory && Object.hasOwn(profile.inventory, key))
      delete profile.inventory[key];
    const removedMainSlots = [];
    for (const [field, bank] of [["loadout", "main"], ["reserve", "reserve"]]) {
      const items = Array.isArray(profile[field]) ? profile[field] : [];
      for (let slot = 0; slot < items.length; slot++) {
        const item = items[slot];
        if (item?.type !== type || item.rarity !== UNIQUE_RARITY) continue;
        if (bank === "main") removedMainSlots.push(slot);
        items[slot] = null;
      }
    }
    return removedMainSlots;
  }

  _sameClaimMaps(left, right) {
    if (left.size !== right.size) return false;
    for (const [type, claim] of left) {
      const other = right.get(type);
      if (!other || other.ownerToken !== claim.ownerToken ||
          other.claimedAt !== claim.claimedAt ||
          other.protectedUntil !== claim.protectedUntil) return false;
    }
    return true;
  }

  _normalizeUniqueOwnership() {
    let changed = false;
    for (const profile of this.records.values()) {
      for (const type of Object.keys(PETALS))
        if (this._normalizeProfileUnique(profile, type)) changed = true;
    }

    const claims = new Map();
    // A valid persisted claim wins over an unindexed legacy profile. Invalid
    // metadata is discarded, so it cannot reserve a type forever.
    for (const [type, claim] of this.uniqueClaims) {
      const profile = this.records.get(claim.ownerToken);
      if (!validPetalType(type) || !profile || !this._profileHasUnique(profile, type)) {
        changed = true;
        continue;
      }
      if (!claims.has(type)) claims.set(type, { ...claim });
      else changed = true;
    }
    // Recover old saves which contain Unique inventory but no __unique entry.
    // Record iteration order is deterministic, and losing duplicate copies are
    // removed rather than creating a second global owner.
    for (const [token, profile] of this.records) {
      for (const type of Object.keys(PETALS)) {
        if (!this._profileHasUnique(profile, type)) continue;
        const claim = claims.get(type);
        if (!claim) {
          claims.set(type, { ownerToken: token, claimedAt: 0, protectedUntil: 0 });
          changed = true;
        } else if (claim.ownerToken !== token) {
          this._removeUnique(profile, type);
          changed = true;
        }
      }
    }
    if (!this._sameClaimMaps(this.uniqueClaims, claims)) changed = true;
    this.uniqueClaims = claims;
    if (changed) this.dirty = true;
    return changed;
  }

  acquire(token, name) {
    let profile = this.records.get(token);
    if (!profile) {
      token = randomBytes(24).toString("hex");
      profile = freshProfile(cleanName(name));
      this.records.set(token, profile);
    } else if (name) profile.name = cleanName(name);
    this.dirty = true;
    return { token, profile };
  }
  mark() {
    this.dirty = true;
  }

  uniqueState(token, now = Date.now()) {
    const state = {};
    for (const type of Object.keys(PETALS)) {
      const claim = this.uniqueClaims.get(type);
      const owner = claim ? this.records.get(claim.ownerToken) : null;
      state[type] = {
        ownerName: owner?.name || null,
        owned: !!claim && claim.ownerToken === token && this._profileHasUnique(owner, type),
        claimedAt: claim?.claimedAt ?? null,
        protectedUntil: claim?.protectedUntil ?? null,
      };
    }
    return state;
  }

  claimUnique(token, petalType, now = Date.now()) {
    this._normalizeUniqueOwnership();
    if (!this.records.has(token)) return errorResult("角色令牌无效", "TOKEN_NOT_FOUND");
    if (!validPetalType(petalType)) return errorResult("未知花瓣类型", "INVALID_PETAL_TYPE");
    if (!validTime(now) || now + UNIQUE_PROTECTION_MS > SAFE_COUNT_CAP)
      return errorResult("无效的请求时间", "INVALID_TIME");

    const profile = this.records.get(token);
    const currentKey = uniqueKey(petalType);
    const currentClaim = this.uniqueClaims.get(petalType);
    if (this._profileHasUnique(profile, petalType) || currentClaim?.ownerToken === token)
      return errorResult("你已经拥有该种唯一花瓣", "ALREADY_OWNED");
    if (currentClaim && now < currentClaim.protectedUntil)
      return errorResult("该唯一花瓣仍受保护", "UNIQUE_PROTECTED");
    if (freePetalCount(profile, petalType, SUPER_RARITY) < 5)
      return errorResult("需要五张未装备的超级花瓣", "INSUFFICIENT_SUPER");

    const previousOwnerToken = currentClaim?.ownerToken || null;
    const previousProfile = previousOwnerToken ? this.records.get(previousOwnerToken) : null;
    if (previousOwnerToken && !previousProfile)
      return errorResult("唯一归属资料不存在", "OWNER_NOT_FOUND");
    if (previousProfile) {
      const oldSuper = Number(previousProfile.inventory?.[superKey(petalType)] || 0);
      if (!Number.isSafeInteger(oldSuper) || oldSuper > SAFE_COUNT_CAP - 4)
        return errorResult("旧主超级库存已达安全整数上限", "REFUND_OVERFLOW");
    }
    const snapshots = new Map();
    for (const owner of [profile, previousProfile]) {
      if (!owner || snapshots.has(owner)) continue;
      snapshots.set(owner, {
        inventory: { ...owner.inventory },
        loadout: [...owner.loadout],
        reserve: [...owner.reserve],
      });
    }
    const oldClaim = currentClaim ? { ...currentClaim } : null;
    let removedMainSlots = [];
    const claimedAt = now;
    const protectedUntil = now + UNIQUE_PROTECTION_MS;
    try {
      const materials = freePetalCount(profile, petalType, SUPER_RARITY);
      if (materials < 5) throw new Error("唯一合成材料在事务开始后失效");
      const materialKey = superKey(petalType);
      profile.inventory[materialKey] = materials +
        (equippedCounts(profile)[materialKey] || 0) - 5;
      if (profile.inventory[materialKey] <= 0) delete profile.inventory[materialKey];
      profile.inventory[currentKey] = 1;

      if (previousProfile) {
        removedMainSlots = this._removeUnique(previousProfile, petalType);
        const oldSuperKey = superKey(petalType);
        const oldSuper = Number(previousProfile.inventory[oldSuperKey]) || 0;
        previousProfile.inventory[oldSuperKey] = oldSuper + 4;
      }
      this.uniqueClaims.set(petalType, {
        ownerToken: token,
        claimedAt,
        protectedUntil,
      });
      this.dirty = true;
      if (this.flush() === false) throw new Error("唯一归属事务未持久化");
    } catch (cause) {
      for (const [owner, snapshot] of snapshots) {
        for (const key of Object.keys(owner.inventory)) delete owner.inventory[key];
        Object.assign(owner.inventory, snapshot.inventory);
        owner.loadout.splice(0, owner.loadout.length, ...snapshot.loadout);
        owner.reserve.splice(0, owner.reserve.length, ...snapshot.reserve);
      }
      if (oldClaim) this.uniqueClaims.set(petalType, oldClaim);
      else this.uniqueClaims.delete(petalType);
      this.dirty = true;
      throw cause;
    }
    return {
      ok: true,
      previousOwnerToken,
      removedMainSlots,
      protectedUntil,
      claimedAt,
    };
  }

  flush() {
    if (!this.dirty) return false;
    this._normalizeUniqueOwnership();
    const temporary = this.file + ".tmp";
    // Never unlink the old save to make rename succeed. On failure both dirty
    // state and the previous save remain available for recovery/retry.
    try {
      const output = Object.fromEntries(this.records);
      if (this.uniqueClaims.size) {
        output[UNIQUE_META_KEY] = Object.fromEntries(
          [...this.uniqueClaims].map(([type, claim]) => [type, { ...claim }]),
        );
      }
      const text = JSON.stringify(output, null, 2);
      const descriptor = fs.openSync(temporary, "w", 0o600);
      try {
        fs.writeFileSync(descriptor, text, "utf8");
        fs.fsyncSync(descriptor);
      } finally {
        fs.closeSync(descriptor);
      }
      fs.renameSync(temporary, this.file);
    } catch (cause) {
      this.dirty = true;
      throw new Error(`存档未保存，原文件已保留：${cause.message}`, { cause });
    }
    this.dirty = false;
    return true;
  }
}
