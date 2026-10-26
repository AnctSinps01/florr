import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import {
  PETALS,
  RARITIES,
  slotsForLevel,
  xpForLevel,
} from "../shared/catalog.js";

export function freshProfile(name = "小花") {
  return {
    name,
    level: 1,
    xp: 0,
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
    quest: { kills: 0, target: 5, reward: 3, completed: 0 },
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
export function validateProfile(raw) {
  const p = freshProfile(cleanName(raw?.name));
  if (!raw || typeof raw !== "object") return p;
  p.level = Math.max(1, Math.min(100, Math.floor(Number(raw.level) || 1)));
  p.xp = Math.max(
    0,
    Math.min(xpForLevel(p.level) - 1, Math.floor(Number(raw.xp) || 0)),
  );
  p.kills = Math.max(0, Math.min(1e9, Math.floor(Number(raw.kills) || 0)));
  p.inventory = {};
  for (const [key, count] of Object.entries(raw.inventory || {})) {
    const [type, r] = key.split(":");
    const rarity = Number(r);
    if (
      Object.hasOwn(PETALS, type) &&
      Number.isInteger(rarity) &&
      rarity >= 0 &&
      rarity < RARITIES.length &&
      Number.isFinite(count) &&
      count > 0
    )
      p.inventory[key] = Math.min(1e6, Math.floor(count));
  }
  const used = {};
  const readBank = (items) =>
    Array.from({ length: slotsForLevel(p.level) }, (_, i) => {
      const item = items?.[i];
      if (!item) return null;
      const key = `${item.type}:${item.rarity}`;
      if (
        typeof item.type === "string" &&
        Object.hasOwn(PETALS, item.type) &&
        Number.isInteger(item.rarity) &&
        item.rarity >= 0 &&
        item.rarity < RARITIES.length &&
        (p.inventory[key] || 0) > (used[key] || 0)
      ) {
        used[key] = (used[key] || 0) + 1;
        return { type: item.type, rarity: item.rarity };
      }
      return null;
    });
  p.loadout = readBank(raw.loadout);
  p.reserve = readBank(raw.reserve);
  if (!Object.values(p.inventory).some((count) => count > 0)) {
    p.inventory["basic:0"] = 1;
    p.loadout[0] = { type: "basic", rarity: 0 };
  }
  if (raw.quest) {
    p.quest.completed = Math.max(
      0,
      Math.min(1e5, Math.floor(Number(raw.quest.completed) || 0)),
    );
    p.quest.target = 5 + Math.min(25, p.quest.completed * 3);
    p.quest.kills = Math.max(
      0,
      Math.min(p.quest.target, Math.floor(Number(raw.quest.kills) || 0)),
    );
    p.quest.reward = 3 + Math.min(7, p.quest.completed);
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
    if (!this.dirty) return;
    const temporary = this.file + ".tmp";
    fs.writeFileSync(
      temporary,
      JSON.stringify(Object.fromEntries(this.records), null, 2),
    );
    fs.renameSync(temporary, this.file);
    this.dirty = false;
  }
}
