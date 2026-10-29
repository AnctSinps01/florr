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
import { equippedCounts } from "../shared/equipment.js";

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
      Object.hasOwn(PETALS, type) &&
      Number.isInteger(rarity) &&
      rarity >= 0 &&
      rarity < RARITIES.length &&
      Number.isFinite(count) &&
      count > 0
    ) {
      const canonicalKey = type === "antEgg" ? `${type}:${rarity}` : key;
      // Renamed inventories can legitimately exceed the former per-key cap
      // after merging. Keep that sum stable on every later validation pass.
      const maximum = type === "antEgg" ? Number.MAX_SAFE_INTEGER : 1e6;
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
        typeof type === "string" &&
        Object.hasOwn(PETALS, type) &&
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
    }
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
  flush() {
    if (!this.dirty) return false;
    const temporary = this.file + ".tmp";
    // Never unlink the old save to make rename succeed. On failure both dirty
    // state and the previous save remain available for recovery/retry.
    try {
      const text = JSON.stringify(Object.fromEntries(this.records), null, 2);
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
