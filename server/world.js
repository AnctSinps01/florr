import {
  WORLD,
  MOBS,
  MOB_TYPES,
  PETAL_TYPES,
  PETALS,
  RARITIES,
  petalStats,
  keyOf,
  xpForLevel,
  slotsForLevel,
} from "../shared/catalog.js";
import { getCraftRecipe, CRAFT_FAILURE_COSTS } from "../shared/craft.js";
import { ULTRA_RARITY, SUPER_RARITY, rarityStatIndex } from "../shared/rarities.js";
import { normalizeTalents, talentState, talentUnlockError, TALENT_NODES } from "../shared/talents.js";
import { playerStatsForLevel } from "../shared/progression.js";

import { advancePetal } from "../shared/petal-physics.js";
import { resolvePetalBodyCount } from "../shared/presentation/multi-body.js";
import { freePetalCount, projectEquipmentMove } from "../shared/equipment.js";
import { SpatialIndex } from "../shared/spatial-index.js";
import { PETAL_ORBIT } from "../shared/config/petals.js";
import { TICK_SECONDS, DROP_FLIGHT_SECONDS, SNAPSHOT_VIEW_MARGIN,
  TRAINING_DPS_RESET_SECONDS, TRAINING_DPS_MIN_SECONDS, PETAL_COMBAT_HITS } from "../shared/simulation.js";
import { FLOWER_RADIUS, PLAYER_PICKUP_RADIUS, PLAYER_BASE_SPEED, PLAYER_HIT_KNOCKBACK_DISTANCE, PLAYER_RESPAWN_INVULNERABILITY_SECONDS, MOB_AGGRO_RADIUS, MOB_TARGET_LOCK_SECONDS, MOB_BASE_SPEED,
  PLAYER_BODY_HIT_INTERVAL, ALLY_RECALL_RADIUS, ALLY_RECALL_STATE_COOLDOWN, ALLY_FOLLOW_DISTANCE, ALLY_MOB_COMBAT_STEPS,
  MOB_WANDER_DISTANCE_MIN, MOB_WANDER_DISTANCE_MAX, MOB_WANDER_PAUSE_MIN, MOB_WANDER_PAUSE_MAX, MOB_WANDER_SPEED_FACTOR,
  NATURAL_SPAWN_RARITY_CHANCES, mobStats, allyRadius, mobXp } from "../shared/balance.js";

import { mobCircles, resolveMobCrowds } from "../shared/mob-bodies.js";
import { accumulateCircleContact, integrateContactMotion, CONTACT_MOTION } from "../shared/contact-forces.js";

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const round = (v) => Math.round(v * 10) / 10;
const activePetalUnits = item => {
  if (item.egg) return item.charges.filter(charge => charge.state === "pop" && charge.hp > 0);
  if (item.bodies) return item.bodies.filter(body => body.ready && body.hp > 0);
  return item.ready && item.hp > 0 ? [item] : [];
};
const petalUnitKey = (item, body) => item.egg
  ? `${item.slot}:${body.index}`
  : item.bodies ? `${item.slot}:body:${body.index}` : `${item.slot}`;
const SNAPSHOT_FIELDS = new Set(["id", "type", "mob", "rarity", "x", "y", "vx", "vy", "hp", "maxHp", "radius", "angle", "hurtAt", "egg", "ally", "aggro"]);
const mobSnapshot = (mob, world) => {
  const extra = MOB_TYPES[mob.type]?.behavior?.snapshot?.(world.contentContext(mob)) || {};
  if (typeof extra !== "object" || Array.isArray(extra))
    throw new Error(`mobs/${mob.type}.js: snapshot must return a metadata object`);
  for (const key of Object.keys(extra)) if (SNAPSHOT_FIELDS.has(key))
    throw new Error(`mobs/${mob.type}.js: snapshot cannot override core field ${key}`);
  return extra;
};
const pointInBiome = (biome, random) => ({
  x: biome.x + 160 + random() * (biome.w - 320),
  y: biome.y + 160 + random() * (biome.h - 320),
});
export class GameWorld {
  constructor({
    random = Math.random,
    onProfile = () => {},
    onEvent = () => {},
    claimUnique = null,
  } = {}) {
    this.random = random;
    this.claimUnique = claimUnique;
    this.onProfile = onProfile;
    this.onEvent = onEvent;
    this.players = new Map();
    this.mobs = new Map();
    this.drops = new Map();
    this.time = 0;
    this.tick = 0;
    this.sequence = 0;
    this.events = [];
    this.spawnTimer = 0;
    this.contentServices = {
      bounds: WORLD, entities: this.mobs, players: this.players,
      random: this.random, nextId: () => this.id("m"),
      emit: (event, target) => this.emit(event, target),
      spawnMob: (...args) => this.spawnMob(...args),
      damageMob: (...args) => this.damageMob(...args),
    };
    this.encounters = Object.entries(MOB_TYPES).flatMap(([type, module]) => {
      const specs = typeof module.encounters === "function" ? module.encounters(WORLD) : module.encounters || [];
      if (!Array.isArray(specs)) throw new Error(`mobs/${type}.js: encounters must return an array`);
      return specs.map((spec, index) => ({ ...spec, type, key: `${type}:${spec.id ?? index}` }));
    });
    for (const biome of WORLD.biomes)
      for (let i = 0; i < biome.population; i++)
        this.spawnMob(undefined, undefined, pointInBiome(biome, this.random));
    this.spawnMob("ladybug", 0, { x: 1060, y: 1980 });
    this.spawnMob("ladybug", 0, { x: 1050, y: 2220 });
    this.spawnMob("ant", 0, { x: 1230, y: 2100 });
    for (const encounter of this.encounters) this.spawnEncounter(encounter);
  }
  contentContext(mob, extra = {}) {
    return { ...this.contentServices, mob, definition: mob ? MOBS[mob.type] : undefined, time: this.time, ...extra };
  }
  spawnEncounter(encounter, respawn = false) {
    const position = respawn && typeof encounter.respawn === "object" ? encounter.respawn : encounter.position;
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y))
      throw new Error(`mobs/${encounter.type}.js: encounter ${encounter.key} requires a finite position`);
    return this.spawnMob(encounter.type, encounter.rarity ?? 0, position, { encounterId: encounter.key });
  }
  id(prefix) {
    return `${prefix}${++this.sequence}`;
  }
  emit(event, target) {
    this.onEvent(event, target);
  }
  profile(player) {
    this.onProfile(player);
  }
  addPlayer(id, profile) {
    profile.talents = normalizeTalents(profile.talents, profile.level);
    profile.loadout = Array.from(
      { length: slotsForLevel(profile.level) },
      (_, i) => profile.loadout?.[i] || null,
    );
    profile.reserve = Array.from(
      { length: slotsForLevel(profile.level) },
      (_, i) => profile.reserve?.[i] || null,
    );
    const player = {
      id,
      profile,
      name: profile.name,
      x: WORLD.spawn.x + (this.random() - 0.5) * 100,
      y: WORLD.spawn.y + (this.random() - 0.5) * 100,
      hp: 100,
      maxHp: 100,
      alive: true,
      vx: 0, vy: 0,
      pushVx: 0, pushVy: 0,
      angle: this.random() * TAU,
      stance: "neutral",
      input: { x: 0, y: 0 },
      inputAt: this.time,
      invulnerableUntil: 0,
      petals: [],
      lastBodyHit: 0,
      deathTime: 0,
    };
    this.players.set(id, player);
    this.rebuildPetals(player, true);
    player.hp = player.maxHp;
    return player;
  }
  removePlayer(id) {
    const player = this.players.get(id);
    if (player) this.clearPlayerAllies(player);
    this.players.delete(id);
  }
  clearPlayerAllies(player) {
    for (const mob of [...this.mobs.values()])
      if (mob.ally && mob.eggOwner === player.id) this.killMob(mob, null);
  }
  syncPetalBodyCounts(p) {
    const talents = talentState(p.profile),
      reloadScale = 1 - talents.reloadBonus,
      petalHpScale = 1 + talents.petalHealthBonus;
    for (const item of p.petals) {
      if (!item) continue;
      const stats = petalStats(item.type, item.rarity),
        target = resolvePetalBodyCount(stats, {}, talents),
        current = item.egg ? item.charges.length : item.bodies?.length || 1;
      if (target === current) continue;
      if (item.egg) {
        if (target > current) for (let index = current; index < target; index++)
          item.charges.push({ type: item.type, rarity: item.rarity, slot: item.slot, index, state: "reload", hp: 0,
            maxHp: stats.hp * petalHpScale, hurtAt: -1,
            cooldown: stats.reload * reloadScale, mobId: null, x: p.x, y: p.y, vx: 0, vy: 0 });
        else {
          for (const charge of item.charges.splice(target)) {
            if (charge.mobId) {
              const mob = this.mobs.get(charge.mobId);
              if (mob) this.killMob(mob, null);
            }
          }
        }
        item.eggCount = target;
        continue;
      }
      if (!item.bodies) {
        item.bodies = [{ ...item, index: 0 }];
        item.bodyCount = 1;
      }
      if (target > current) for (let index = current; index < target; index++)
        item.bodies.push({ type: item.type, rarity: item.rarity, slot: item.slot, index, hurtAt: -1, hp: 0,
          maxHp: stats.hp * petalHpScale, ready: false,
          cooldown: stats.reload * reloadScale, x: p.x, y: p.y, vx: 0, vy: 0 });
      else item.bodies.splice(target);
      item.bodyCount = target;
    }
  }
  rebuildPetals(p, initial = false, freshSlots = null) {
    const old = p.petals;
    const talents = talentState(p.profile),
      reloadScale = 1 - talents.reloadBonus,
      petalHpScale = 1 + talents.petalHealthBonus;
    p.petals = p.profile.loadout.map((item, i) => {
      if (!item) return null;
      const stats = petalStats(item.type, item.rarity);
      const existing = old[i];
      if (
        existing &&
        existing.type === item.type &&
        existing.rarity === item.rarity &&
        !freshSlots?.has(i) &&
        (existing.egg || !initial)
      )
        return existing;
      const egg = PETALS[item.type]?.egg;
      if (egg) {
        const count = resolvePetalBodyCount(stats, {}, talents),
          reload = stats.reload * reloadScale;
        return {
          ...item,
          slot: i,
          egg: true,
          eggCount: count,
          charges: Array.from({ length: count }, (_, index) => ({
            ...item,
            slot: i,
            index,
            state: "reload",
            hp: 0,
            maxHp: stats.hp * petalHpScale,
            hurtAt: -1,
            cooldown: reload,
            mobId: null,
            x: p.x,
            y: p.y,
            vx: 0,
            vy: 0,
          })),
        };
      }
      const bodyCount = resolvePetalBodyCount(stats, {}, talents);
      if (bodyCount > 1) return {
        ...item,
        slot: i,
        bodyCount,
        bodies: Array.from({ length: bodyCount }, (_, index) => ({
          ...item,
          slot: i, index, hurtAt: -1,
          hp: initial ? stats.hp * petalHpScale : 0,
          maxHp: stats.hp * petalHpScale,
          ready: initial,
          cooldown: initial ? 0 : stats.reload * reloadScale,
          x: p.x, y: p.y, vx: 0, vy: 0,
        })),
      };
      return {
        ...item,
        slot: i,
        hurtAt: -1,
        hp: initial ? stats.hp * petalHpScale : 0,
        maxHp: stats.hp * petalHpScale,
        ready: initial,
        cooldown: initial ? 0 : stats.reload * reloadScale,
        x: p.x,
        y: p.y,
        vx: 0,
        vy: 0,
      };
    });
    this.refreshStats(p, !initial);
    this.releaseOrphanAllies(p, freshSlots);
  }
  releaseOrphanAllies(p, freshSlots = null) {
    for (const m of [...this.mobs.values()]) {
      if (!m.ally || m.eggOwner !== p.id) continue;
      const petal = p.petals[m.eggSlot];
      if (freshSlots?.has(m.eggSlot) || !petal?.egg ||
          petal.type !== m.eggType || petal.rarity !== m.eggRarity)
        this.killMob(m, null);
    }
  }
  refreshStats(p, preserveHealthRatio = false) {
    const previousMaxHp = p.maxHp,
      growth = playerStatsForLevel(p.profile.level);
    p.bodyDamage = growth.bodyDamage;
    p.maxHp =
      growth.health * (1 + talentState(p.profile).healthBonus) +
      p.petals.reduce(
        (sum, item) =>
          sum + (item ? petalStats(item.type, item.rarity).bonusHp : 0),
        0,
      );
    p.hp = preserveHealthRatio && previousMaxHp > 0 && p.maxHp !== previousMaxHp
      ? p.maxHp * clamp(p.hp / previousMaxHp, 0, 1)
      : Math.min(p.hp, p.maxHp);
  }
  refreshPetalHealth(p) {
    const scale = 1 + talentState(p.profile).petalHealthBonus;
    for (const petal of p.petals) {
      if (!petal) continue;
      const maxHp = petalStats(petal.type, petal.rarity).hp * scale;
      for (const body of petal.egg ? petal.charges : petal.bodies || [petal]) {
        const ratio = body.maxHp > 0 ? body.hp / body.maxHp : 1;
        body.maxHp = maxHp;
        body.hp = Math.min(maxHp, Math.max(0, maxHp * ratio));
      }
    }
  }
  unlockTalent(p, msg) {
    if (!p.alive) return "复活后可以解锁天赋";
    const error = talentUnlockError(p.profile, msg?.node);
    if (error) return error;
    p.profile.talents = [...talentState(p.profile).unlocked, msg.node];
    this.syncPetalBodyCounts(p);
    this.refreshStats(p);
    this.refreshPetalHealth(p);
    this.profile(p);
  }
  refundTalent(p, msg) {
    if (!p.alive) return "复活后可以取消天赋";
    const node = TALENT_NODES.find(candidate => candidate.id === msg?.node);
    if (!node) return "未知天赋";
    const unlocked = new Set(normalizeTalents(p.profile.talents, p.profile.level));
    if (!unlocked.has(node.id)) return "天赋未解锁";
    const removed = new Set([node.id]);
    for (let changed = true; changed;) {
      changed = false;
      for (const candidate of TALENT_NODES) {
        if (candidate.parent && removed.has(candidate.parent) && !removed.has(candidate.id)) {
          removed.add(candidate.id);
          changed = true;
        }
      }
    }
    p.profile.talents = normalizeTalents(
      [...unlocked].filter(id => !removed.has(id)),
      p.profile.level,
    );
    this.syncPetalBodyCounts(p);
    this.refreshStats(p);
    this.refreshPetalHealth(p);
    this.profile(p);
  }
  input(p, msg) {
    if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return false;
    let x = clamp(msg.x, -1, 1),
      y = clamp(msg.y, -1, 1);
    const mag = Math.hypot(x, y);
    if (mag > 1) {
      x /= mag;
      y /= mag;
    }
    p.input = { x, y };
    p.inputAt = this.time;
    p.stance = ["neutral", "attack", "defend"].includes(msg.stance)
      ? msg.stance
      : "neutral";
    return true;
  }
  equipmentBank(p, name) {
    if (name === "main") return p.profile.loadout;
    if (name === "reserve") return p.profile.reserve;
    return null;
  }
  validSlot(p, bank, slot) {
    return (
      !!this.equipmentBank(p, bank) &&
      Number.isInteger(slot) &&
      slot >= 0 &&
      slot < slotsForLevel(p.profile.level)
    );
  }
  available(p, type, rarity, except = -1, bank = "main") {
    return freePetalCount(p.profile, type, rarity, { exclude: { bank, slot: except } });
  }
  applyEquipmentMove(p, from, to) {
    const projected = projectEquipmentMove(p.profile, from, to);
    p.profile.loadout = projected.loadout;
    p.profile.reserve = projected.reserve;
  }
  equip(p, msg) {
    const { slot, petal, rarity } = msg,
      bank = msg.bank === undefined ? "main" : msg.bank;
    if (!p.alive) return "复活后可以更换花瓣";
    if (!this.validSlot(p, bank, slot)) return "装备槽尚未解锁";
    if (petal !== null) {
      if (
        typeof petal !== "string" ||
        !Object.hasOwn(PETALS, petal) ||
        !Number.isInteger(rarity) ||
        rarity < 0 ||
        rarity >= RARITIES.length
      )
        return "未知花瓣";
      if (this.available(p, petal, rarity, slot, bank) < 1)
        return "没有可用的同类花瓣";
    }
    if (petal === null) this.applyEquipmentMove(p, { bank, slot }, { bank: "inventory" });
    else this.applyEquipmentMove(p, { bank: "inventory", petal, rarity }, { bank, slot });
    if (bank === "main") this.rebuildPetals(p, false, new Set([slot]));
    this.profile(p);
  }
  movePetal(p, msg) {
    if (!p.alive) return "复活后可以更换花瓣";
    const { from, to } = msg;
    if (!from || !to || typeof from !== "object" || typeof to !== "object")
      return "无效的拖动";
    if (from.bank === "inventory") {
      if (
        typeof from.petal !== "string" ||
        !Object.hasOwn(PETALS, from.petal) ||
        !Number.isInteger(from.rarity) ||
        from.rarity < 0 ||
        from.rarity >= RARITIES.length
      )
        return "无效的来源花瓣";
      if (to.bank === "inventory") return;
      if (!this.validSlot(p, to.bank, to.slot)) return "装备槽尚未解锁";
      // Inventory is a count, not a physical slot: replacing a target returns
      // its previous card to the free inventory without changing total counts.
      return this.equip(p, {
        bank: to.bank,
        slot: to.slot,
        petal: from.petal,
        rarity: from.rarity,
      });
    }
    if (!this.validSlot(p, from.bank, from.slot)) return "无效的来源槽";
    const source = this.equipmentBank(p, from.bank),
      item = source[from.slot];
    if (!item) return "来源槽没有花瓣";
    if (to.bank === "inventory") {
      this.applyEquipmentMove(p, from, to);
      if (from.bank === "main") this.rebuildPetals(p);
      this.profile(p);
      return;
    }
    if (!this.validSlot(p, to.bank, to.slot)) return "装备槽尚未解锁";
    if (from.bank === to.bank && from.slot === to.slot) return;
    this.applyEquipmentMove(p, from, to);
    if (from.bank === "main" || to.bank === "main")
      this.rebuildPetals(p, false, new Set([from.bank === "main" ? from.slot : to.slot,
        to.bank === "main" ? to.slot : from.slot]));
    this.profile(p);
  }
  swap(p, msg) {
    if (!p.alive) return "复活后可以切换花瓣";
    if (!this.validSlot(p, "main", msg.slot)) return "装备槽尚未解锁";
    const i = msg.slot;
    this.applyEquipmentMove(p, { bank: "main", slot: i }, { bank: "reserve", slot: i });
    this.rebuildPetals(p, false, new Set([i]));
    this.profile(p);
  }
  craft(p, msg) {
    const { petal, rarity } = msg;
    const recipe = getCraftRecipe(rarity, msg.targetRarity);
    if (typeof petal !== "string" || !Object.hasOwn(PETALS, petal) || !recipe)
      return "此花瓣无法按所选路径合成";
    let available = this.available(p, petal, rarity);
    if (available < 5) return "需要五个未装备的同类同稀有度花瓣";
    const all = msg.all === true, { chance, targetRarity } = recipe;
    if (recipe.unique) {
      if (!this.claimUnique) return "唯一合成暂不可用";
      const outcome = this.claimUnique(p, petal);
      if (!outcome?.ok) return outcome?.error || "唯一合成未完成";
      // The store transaction already deducted five Super and granted one Unique.
      this.profile(p);
      this.emit({ type: "craft", success: true, petal, rarity: targetRarity,
        sourceRarity: rarity, targetRarity, all, attempts: 1, successes: 1,
        failures: 0, consumed: 5, protectedUntil: outcome.protectedUntil }, p.id);
      return;
    }
    let attempts = 0, successes = 0, consumed = 0;
    if (all && chance === 1) {
      successes = attempts = Math.floor(available / 5);
      consumed = attempts * 5;
    } else {
      do {
        const success = this.random() < chance;
        const cost = success ? 5
          : CRAFT_FAILURE_COSTS[Math.floor(this.random() * CRAFT_FAILURE_COSTS.length)];
        attempts++;
        if (success) successes++;
        consumed += cost;
        available -= cost;
      } while (all && available >= 5);
    }
    p.profile.inventory[keyOf(petal, rarity)] -= consumed;
    if (successes) {
      const key = keyOf(petal, targetRarity);
      p.profile.inventory[key] = (p.profile.inventory[key] || 0) + successes;
    }
    this.profile(p);
    this.emit({ type: "craft", success: successes > 0, petal, rarity: targetRarity,
      sourceRarity: rarity, targetRarity,
      all, attempts, successes, failures: attempts - successes, consumed }, p.id);
  }
  respawn(p) {
    if (p.alive) return;
    p.x = WORLD.spawn.x;
    p.y = WORLD.spawn.y;
    p.alive = true;
    p.vx = p.vy = p.pushVx = p.pushVy = 0;
    p.previousX = p.x;
    p.previousY = p.y;
    p.input = { x: 0, y: 0 };
    p.stance = "neutral";
    this.rebuildPetals(p, false,
      new Set(p.profile.loadout.map((_, slot) => slot)));
    p.hp = p.maxHp;
    p.invulnerableUntil = this.time + PLAYER_RESPAWN_INVULNERABILITY_SECONDS;
    this.emit({ type: "notice", text: "在花园重生。背包和经验已保留。" }, p.id);
  }
  spawnMob(type, rarity, position, { encounterId, eggOwner, eggSlot, eggCharge, eggType, eggRarity } = {}) {
    let x = position?.x ?? 360 + this.random() * (WORLD.width - 500),
      y = position?.y ?? 160 + this.random() * (WORLD.height - 320);
    const biome = WORLD.biomes.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h)
      || WORLD.biomes[0];
    if (!type) {
      const types = biome.mobs;
      type = types[Math.floor(this.random() * types.length)];
    }
    if (rarity === undefined) {
      const distance = clamp(Math.max(
        (x - WORLD.spawn.x) / (WORLD.width - WORLD.spawn.x),
        (y - WORLD.spawn.y) / (WORLD.height - WORLD.spawn.y),
      ), 0, 1);
      const { ultra, super: superChance } = NATURAL_SPAWN_RARITY_CHANCES;
      const highTierChance = ultra + superChance;
      let roll = this.random();
      if (roll < superChance) rarity = SUPER_RARITY;
      else if (roll < highTierChance) rarity = ULTRA_RARITY;
      else {
        // 将剩余抽样区间重新映射到 0～1，保持原地区条件分布。
        roll = (roll - highTierChance) / (1 - highTierChance);
        rarity = clamp(
          biome.rarityBase +
            (roll > 0.94 ? 3 : roll > 0.78 ? 2 : roll > 0.45 ? 1 : 0) +
            (distance > 0.8 ? 1 : 0),
          0,
          SUPER_RARITY,
        );
      }
    }
    if (!MOB_TYPES[type]) throw new Error(`Unknown mob type: ${type}`);
    const stats = mobStats(type, rarity);
    const m = {
      id: this.id("m"),
      type,
      rarity,
      biomeId: biome.id,
      x,
      y,
      homeX: x,
      homeY: y,
      hp: stats.hp,
      maxHp: stats.hp,
      radius: eggOwner !== undefined ? allyRadius(type, rarity) : stats.radius,
      angle: this.random() * TAU,
      walkAngle: this.random() * TAU,
      walkUntil: 0,
      poison: 0,
      poisonUntil: 0,
      poisonOwner: null,
      contributors: new Map(),
      lastHit: new Map(),
      trainingDps: MOBS[type].training ? new Map() : null,
      hurtAt: -1,
      egg: eggOwner !== undefined,
      ally: eggOwner !== undefined,
      eggOwner,
      eggSlot,
      eggCharge,
      eggType,
      eggRarity,
    };
    const bodies = MOB_TYPES[type].behavior?.initialize?.(this.contentContext(m)) || [m];
    if (!Array.isArray(bodies) || !bodies.includes(m)) throw new Error(`mobs/${type}.js: initialize must return the head and its entities`);
    const ids = new Set();
    for (const body of bodies) {
      if (!body.id || ids.has(body.id) || this.mobs.has(body.id) || !MOBS[body.type] ||
          !Number.isFinite(body.x) || !Number.isFinite(body.y) || !(body.radius > 0))
        throw new Error(`mobs/${type}.js: initialize produced an invalid circular entity`);
      ids.add(body.id);
    }
    for (const body of bodies) {
      if (encounterId) body.encounterId = encounterId;
      if (eggOwner !== undefined) {
        body.egg = true;
        body.ally = true;
        body.eggOwner = eggOwner;
        body.eggSlot = eggSlot;
        body.eggCharge = eggCharge;
        body.eggType = eggType;
        body.eggRarity = eggRarity;
      }
      this.mobs.set(body.id, body);
    }
    return m;
  }
  addXp(p, xp) {
    p.profile.xp += xp;
    while (
      p.profile.xp >= xpForLevel(p.profile.level)
    ) {
      p.profile.xp -= xpForLevel(p.profile.level);
      p.profile.level++;
      while (p.profile.loadout.length < slotsForLevel(p.profile.level))
        p.profile.loadout.push(null);
      while (p.profile.reserve.length < slotsForLevel(p.profile.level))
        p.profile.reserve.push(null);
      this.refreshStats(p);
      p.hp = p.maxHp;
      this.emit({ type: "level", id: p.id, level: p.profile.level });
    }
    this.profile(p);
  }
  returnEgg(m) {
    if (m.eggOwner === undefined) return;
    const owner = this.players.get(m.eggOwner),
      petal = owner?.petals?.[m.eggSlot],
      charge = petal?.egg ? petal.charges?.[m.eggCharge] : null;
    if (!owner || !petal?.egg || petal.type !== m.eggType ||
        petal.rarity !== m.eggRarity ||
        !charge || charge.state !== "ant") return;
    this.reloadEggCharge(owner, petal, charge);
    charge.x = m.x;
    charge.y = m.y;
  }
  hatchEggCharge(owner, petal, charge) {
    if (!owner?.alive || !petal?.egg || charge?.state !== "pop") return null;
    const spec = PETALS[petal.type].egg;
    const mob = this.spawnMob(spec.mob, Math.max(0, rarityStatIndex(petal.rarity) - 1),
      { x: charge.x, y: charge.y },
      { eggOwner: owner.id, eggSlot: petal.slot, eggCharge: charge.index,
        eggType: petal.type, eggRarity: petal.rarity });
    charge.state = "ant";
    charge.mobId = mob.id;
    charge.hp = 0;
    charge.cooldown = 0;
    charge.vx = charge.vy = 0;
    return mob;
  }
  reloadEggCharge(owner, petal, charge) {
    charge.state = "reload";
    charge.hp = 0;
    charge.mobId = null;
    charge.cooldown = petalStats(petal.type, petal.rarity).reload *
      (1 - talentState(owner.profile).reloadBonus);
    charge.vx = charge.vy = 0;
  }
  killMob(m, killer) {
    if (MOBS[m.type].training) return;
    if (!this.mobs.delete(m.id)) return;
    this.returnEgg(m);
    if (m.ally) {
      this.emit({ type: "kill", id: m.id, x: m.x, y: m.y, mob: m.type,
        rarity: m.rarity, radius: m.radius, angle: m.angle, egg: true, ally: true,
        ...mobSnapshot(m, this) });
      return;
    }
    MOB_TYPES[m.type].behavior?.beforeDeath?.(this.contentContext(m));
    const contributors = [...m.contributors]
      .filter(([id, at]) => this.players.get(id)?.alive && this.time - at < 15)
      .map(([id]) => this.players.get(id));
    // Assist contributors must be alive. An explicit killer retains attribution
    // while connected, including a dead caster whose existing poison finishes a mob.
    if (killer && !contributors.includes(killer)) contributors.push(killer);
    for (const p of contributors) {
      p.profile.kills++;
      this.addXp(p, mobXp(m.type, m.rarity));
    }
    const count = !MOBS[m.type].drops.length ? 0 : MOBS[m.type].boss ? 8 : 1 + (this.random() < 0.3 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const types = MOBS[m.type].drops,
        type = types[Math.floor(this.random() * types.length)];
      const rarity = clamp(m.rarity - (this.random() < 0.55 ? 1 : 0), 0, SUPER_RARITY);
      const scatterAngle = this.random() * TAU;
      const scatterRadius = 18 + this.random() * 26;
      const drop = {
        id: this.id("d"),
        type,
        rarity,
        x: m.x + Math.cos(scatterAngle) * scatterRadius,
        y: m.y + Math.sin(scatterAngle) * scatterRadius,
        fromX: m.x,
        fromY: m.y,
        born: this.time,
        availableAt: this.time + DROP_FLIGHT_SECONDS,
        owner: killer?.id || contributors[0]?.id,
        expires: this.time + 90,
        publicAt: this.time + 18,
      };
      this.drops.set(drop.id, drop);
      this.emit(
        {
          type: "dropSpawn",
          id: drop.id,
          petal: drop.type,
          rarity: drop.rarity,
          x: drop.x,
          y: drop.y,
          fromX: drop.fromX,
          fromY: drop.fromY,
          born: drop.born,
          duration: DROP_FLIGHT_SECONDS,
        },
        drop.owner,
      );
    }
    this.emit({ type: "kill", id: m.id, x: m.x, y: m.y, mob: m.type,
      rarity: m.rarity, radius: m.radius, angle: m.angle, egg: !!m.egg, ...mobSnapshot(m, this) });
    if (m.rarity === SUPER_RARITY)
      this.emit({
        type: "chat",
        name: "公告",
        text: `${killer?.name || "花朵们"} 击败了超级${MOBS[m.type].zh}！`,
        color: RARITIES[SUPER_RARITY].color,
      });
  }
  damageMob(m, damage, p, kind = "mob") {
    if (m.ally) return;
    const training = MOBS[m.type].training,
      armor = training ? 0 : mobStats(m.type, m.rarity).armor,
      dealt = Math.max(0, damage - armor);
    if (!training && dealt <= 0) return;
    if (training) this.recordTrainingDamage(m, p, dealt);
    m.hp = training ? m.maxHp : m.hp - dealt;
    m.hurtAt = this.time;
    if (p && !training) m.contributors.set(p.id, this.time);
    this.emit({
      type: "hit",
      id: m.id,
      x: m.x,
      y: m.y,
      damage: round(dealt),
      kind: "mob",
      cause: kind,
    });
    if (m.hp <= 0) this.killMob(m, p);
  }
  recordTrainingDamage(m, p, damage) {
    if (!m.trainingDps || !p || !(damage > 0)) return;
    const now = this.time, state = m.trainingDps.get(p.id);
    if (!state || now - state.last > TRAINING_DPS_RESET_SECONDS)
      m.trainingDps.set(p.id, { damage, start: now, last: now });
    else {
      state.damage += damage;
      state.last = now;
    }
  }
  trainingDpsFor(m, playerId) {
    const state = m.trainingDps?.get(playerId);
    if (!state) return null;
    if (this.time - state.last > TRAINING_DPS_RESET_SECONDS) {
      m.trainingDps.delete(playerId);
      return null;
    }
    const elapsed = Math.max(TRAINING_DPS_MIN_SECONDS, this.time - state.start);
    return Math.round((state.damage / elapsed) * 10) / 10;
  }
  rebuildMobIndex() {
    const index = new SpatialIndex(), records = new Map();
    for (const mob of this.mobs.values()) {
      const bodies = mobCircles(mob).map(circle => ({ mob, circle }));
      records.set(mob, bodies);
      for (const record of bodies) index.insert(record.circle, record);
    }
    return { index, records };
  }
  refreshMobIndex(spatial, mob) {
    const previous = spatial.records.get(mob) || [];
    if (!this.mobs.has(mob.id)) {
      for (const record of previous) spatial.index.remove(record);
      spatial.records.delete(mob);
      return;
    }
    const circles = mobCircles(mob);
    const current = circles.map(circle => previous.find(record => record.circle === circle) || { mob, circle });
    for (const record of previous) if (!current.includes(record)) spatial.index.remove(record);
    for (const record of current) spatial.index.update(record.circle, record);
    spatial.records.set(mob, current);
  }
  selectAggroTarget(m, candidates, sticky = false, allowNew = true) {
    const previous = m.aggroTarget;
    if (previous && candidates.has(previous) && (sticky || this.time < m.aggroTargetUntil))
      return previous;
    if (!allowNew) {
      m.aggroTarget = null;
      m.aggroTargetUntil = 0;
      return null;
    }
    const choices = [...candidates];
    if (choices.length > 1 && candidates.has(previous))
      choices.splice(choices.indexOf(previous), 1);
    const target = choices.length === 1 ? choices[0]
      : choices.length ? choices[Math.floor(this.random() * choices.length)] : null;
    m.aggroTarget = target;
    m.aggroTargetUntil = target ? this.time + MOB_TARGET_LOCK_SECONDS : 0;
    return target;
  }
  startWander(m) {
    m.wanderState = "walk";
    m.wanderAngle = this.random() * TAU;
    m.wanderDistance = MOB_WANDER_DISTANCE_MIN +
      this.random() * (MOB_WANDER_DISTANCE_MAX - MOB_WANDER_DISTANCE_MIN);
  }
  wanderStep(m, base, dt) {
    const speed = base.speed ?? MOB_BASE_SPEED;
    if (!(speed > 0) || base.training) return null;
    if (m.wanderState === "pause") {
      m.wanderTimer -= dt;
      if (m.wanderTimer > 0) return { angle: m.wanderAngle, speed: 0 };
      this.startWander(m);
    } else if (m.wanderState !== "walk" || !(m.wanderDistance > 0)) {
      this.startWander(m);
    }
    const maxSpeed = speed * MOB_WANDER_SPEED_FACTOR,
      step = Math.min(m.wanderDistance, maxSpeed * dt);
    m.wanderDistance -= step;
    if (m.wanderDistance <= 1e-6) {
      m.wanderDistance = 0;
      m.wanderState = "pause";
      m.wanderTimer = MOB_WANDER_PAUSE_MIN +
        this.random() * (MOB_WANDER_PAUSE_MAX - MOB_WANDER_PAUSE_MIN);
    }
    return { angle: m.wanderAngle, speed: step / dt };
  }
  simulateAlly(m, dt, spatial = this.rebuildMobIndex()) {
    const base = MOBS[m.type],
      owner = this.players.get(m.eggOwner),
      speed = base.speed ?? MOB_BASE_SPEED,
      ownerDistance = owner ? dist2(owner, m) : Infinity,
      recall = !!(owner && ownerDistance > ALLY_RECALL_RADIUS ** 2);
    if (recall) {
      // 召回优先，但不清除已有目标；回到范围内且目标仍有效时立即恢复索敌。
      m.recallUntil = this.time + ALLY_RECALL_STATE_COOLDOWN;
    }
    const holdingRecall =
        recall || (!!owner && this.time < (m.recallUntil || 0)),
      candidates = new Set();
    if (!recall) {
      for (const { mob: other, circle } of spatial.index.queryCircle(m.x, m.y, MOB_AGGRO_RADIUS)) {
        if (other.ally || other.id === m.id || !this.mobs.has(other.id)) continue;
        if (dist2(circle, m) < MOB_AGGRO_RADIUS ** 2) candidates.add(other);
      }
    }
    // 已有目标在召回范围内保持索敌；冷却只限制召回后重新获取新目标。
    const target = recall ? null
      : this.selectAggroTarget(m, candidates, true, !holdingRecall);
    let desired = null,
      moveSpeed = speed;
    if (recall) {
      desired = Math.atan2(owner.y - m.y, owner.x - m.x);
      m.aggro = false;
    } else if (target) {
      desired = Math.atan2(target.y - m.y, target.x - m.x);
      m.aggro = true;
    } else if (holdingRecall && owner) {
      desired = Math.atan2(owner.y - m.y, owner.x - m.x);
      m.aggro = false;
    } else if (owner && ownerDistance > ALLY_FOLLOW_DISTANCE ** 2) {
      desired = Math.atan2(owner.y - m.y, owner.x - m.x);
      m.aggro = false;
    } else {
      const wander = this.wanderStep(m, base, dt);
      if (wander) {
        desired = wander.angle;
        moveSpeed = wander.speed;
      }
      m.aggro = false;
    }
    if (desired === null) return;
    m.angle = desired;
    m.x = clamp(m.x + Math.cos(desired) * moveSpeed * dt, m.radius, WORLD.width - m.radius);
    m.y = clamp(m.y + Math.sin(desired) * moveSpeed * dt, m.radius, WORLD.height - m.radius);
  }
  resolveAllyCombats(contacts) {
    for (const [ally, mob] of contacts.values()) {
      if (!this.mobs.has(ally.id) || !this.mobs.has(mob.id) || !ally.ally || mob.ally) continue;
      const allyDamage = mobStats(ally.type, ally.rarity).damage,
        owner = this.players.get(ally.eggOwner);
      for (let step = 0; step < ALLY_MOB_COMBAT_STEPS; step++) {
        if (!this.mobs.has(ally.id) || !this.mobs.has(mob.id)) break;
        this.damageMob(mob, allyDamage, owner, "ally");
        if (!this.mobs.has(mob.id) || !this.mobs.has(ally.id)) break;
        ally.hp -= mobStats(mob.type, mob.rarity).damage;
        ally.hurtAt = this.time;
        if (ally.hp <= 0) {
          ally.hp = 0;
          this.killMob(ally, mob);
          break;
        }
      }
    }
  }
  simulatePetals(living, dt, spatial = this.rebuildMobIndex(), orbitMotions = null) {
    const hits = Math.max(1, Math.floor(PETAL_COMBAT_HITS) || 1);
    const pushBefore = new Map();
    const query = (x, y, radius) => spatial.index.queryCircle(x, y, radius)
      .filter(({ mob }) => !mob.ally && this.mobs.has(mob.id))
      .map(({ mob, circle }) => {
        const pushX = circle.pushVx || 0, pushY = circle.pushVy || 0;
        if (!pushBefore.has(circle)) pushBefore.set(circle, { x: pushX, y: pushY });
        const before = pushBefore.get(circle);
        return { id: mob.id, x: circle.x, y: circle.y, radius: circle.radius,
          pushVx: pushX, pushVy: pushY, contactBody: circle,
          fixed: !!MOBS[mob.type].training || MOBS[mob.type].speed <= 0,
          // Snapshot velocities already contain this tick's integrated motion.
          // Only impulses added during this petal phase belong on top of them.
          vx: (circle.vx || 0) + pushX - before.x,
          vy: (circle.vy || 0) + pushY - before.y };
      });
    const onObstacleImpulse = (obstacle, dx, dy) => {
      if (obstacle.fixed || !this.mobs.has(obstacle.id)) return;
      const circle = obstacle.contactBody;
      circle.pushVx = (circle.pushVx || 0) + dx;
      circle.pushVy = (circle.pushVy || 0) + dy;
    };
    for (const p of living) {
      if (!p.alive) continue;
      for (const petal of p.petals) {
        if (!petal) continue;
        const stats = petalStats(petal.type, petal.rarity);
        for (const body of activePetalUnits(petal)) {
          const unitKey = petalUnitKey(petal, body);
          // Every physical unit advances once, then shares that contact set.
          const contacts = advancePetal(body,
            { x: body.targetX, y: body.targetY, motion: orbitMotions?.get(body) }, query, stats.radius, dt,
            undefined, { weight: stats.contactWeight, bounds: WORLD, obstacleStep: dt, onObstacleImpulse });
          const targets = [...contacts].map(id => this.mobs.get(id))
            .filter(mob => mob && !mob.ally);
          combat:
          for (let hit = 0; hit < hits; hit++) {
            for (const mob of targets) {
              if (body.hp <= 0) break combat;
              if (!this.mobs.has(mob.id) || mob.ally) continue;
              if (stats.damage > 0) this.damageMob(mob, stats.damage, p);
              const damage = mobStats(mob.type, mob.rarity).damage * 0.65;
              const hatch = !!petal.egg && damage > 0;
              body.hp -= damage;
              if (damage > 0) {
                body.hurtAt = this.time;
                const destroyed = hatch || body.hp <= 0;
                this.emit({
                  type: "hit", kind: "petal", id: p.id, owner: p.id,
                  slot: petal.slot, unitKey, petal: petal.type, rarity: petal.rarity,
                  ring: !!petal.egg, x: body.x, y: body.y,
                  damage: round(damage), destroyed,
                  ...(destroyed ? { contact: {
                    id: mob.id, x: mob.x, y: mob.y, radius: mob.radius,
                  } } : {}),
                });
              }
              if (stats.poison && this.mobs.has(mob.id)) {
                if (stats.poison > mob.poison) {
                  mob.poison = stats.poison;
                  mob.poisonOwner = p.id;
                }
                mob.poisonUntil = this.time + 3;
              }
              PETAL_TYPES[petal.type]?.effects?.onHit?.({
                ...this.contentContext(mob), petal: body, stats, owner: p,
              });
              if (hatch) {
                this.hatchEggCharge(p, petal, body);
                break combat;
              }
              if (body.hp <= 0) {
                body.hp = 0;
                if (petal.egg) this.reloadEggCharge(p, petal, body);
                else {
                  body.ready = false;
                  body.cooldown = stats.reload * (1 - talentState(p.profile).reloadBonus);
                  body.vx = body.vy = 0;
                }
                break combat;
              }
            }
          }
        }
      }
    }
  }
  collectBodyContacts(living, dt = 0) {
    const contacts = [];
    for (const m of this.mobs.values()) {
      if (m.ally) continue;
      for (const p of living) {
        if (!p.alive) continue;
        for (const circle of mobCircles(m)) {
          if (dist2(circle, p) >= (circle.radius + FLOWER_RADIUS) ** 2) continue;
          // Preserve the original one-way obstacle relationship. Only the flower
          // receives contact motion; friendly mobs remain outside this pair set.
          const contact = accumulateCircleContact(p, circle, {
            radiusA: FLOWER_RADIUS, radiusB: circle.radius, fixedB: true,
            bounds: WORLD, dt,
            velocityA: {
              x: (dt > 0 ? (p.x - p.previousX) / dt : 0) + (p.pushVx || 0),
              y: (dt > 0 ? (p.y - p.previousY) / dt : 0) + (p.pushVy || 0),
            },
            velocityB: { x: circle.vx || 0, y: circle.vy || 0 },
          });
          if (contact) contacts.push({ mob: m, player: p, ...contact });
        }
      }
    }
    return contacts;
  }
  resolveBodyContacts(living, contacts = null) {
    // Keep the contacts sampled before motion. A strong response may already
    // have separated a pair; that must not erase this step's combat contact.
    for (const { mob: m, player: p, nx, ny } of contacts ?? this.collectBodyContacts(living)) {
      if (!p.alive || !this.mobs.has(m.id)) continue;
      if (this.time - p.lastBodyHit >= PLAYER_BODY_HIT_INTERVAL) {
        p.lastBodyHit = this.time;
        this.damageMob(m, p.bodyDamage || 0, p, "body");
        if (!this.mobs.has(m.id)) continue;
      }
      if (m.lastHit.get(p.id) === this.tick || p.invulnerableUntil > this.time) continue;
      const damage = mobStats(m.type, m.rarity).damage * (p.stance === "defend" ? 0.6 : 1);
      p.hp -= damage;
      if (damage > 0) {
        // Exponential drag integrates this impulse to the existing configured
        // knockback distance, instead of moving that entire distance at once.
        p.pushVx += nx * PLAYER_HIT_KNOCKBACK_DISTANCE * CONTACT_MOTION.drag;
        p.pushVy += ny * PLAYER_HIT_KNOCKBACK_DISTANCE * CONTACT_MOTION.drag;
      }
      m.lastHit.set(p.id, this.tick);
      this.emit({ type: "hit", x: p.x, y: p.y, damage: round(damage), kind: "player", id: p.id });
      if (p.hp <= 0) {
        p.hp = 0; p.alive = false; p.deathTime = this.time;
        p.input = { x: 0, y: 0 };
        p.vx = p.vy = p.pushVx = p.pushVy = 0;
        p.previousX = p.x;
        p.previousY = p.y;
        this.clearPlayerAllies(p);
        this.emit({ type: "death", id: p.id });
      }
    }
  }
  update(dt = TICK_SECONDS) {
    this.time += dt;
    this.tick++;
    const living = [...this.players.values()].filter((p) => p.alive),
      orbitMotions = new Map();
    for (const p of living) {
      p.previousX = p.x;
      p.previousY = p.y;
      if (this.time - p.inputAt > 0.7) {
        p.input = { x: 0, y: 0 };
        p.stance = "neutral";
      }
      const equippedStats = p.petals.map(item => item ? petalStats(item.type, item.rarity) : null),
        talents = talentState(p.profile),
        petalHpScale = 1 + talents.petalHealthBonus,
        pickupRadius = PLAYER_PICKUP_RADIUS + equippedStats.reduce((sum, stats) => sum + (stats?.pickupRadius || 0), 0),
        speed = PLAYER_BASE_SPEED + equippedStats.reduce((sum, stats) => sum + (stats?.speed || 0), 0);
      p.x = clamp(
        p.x + p.input.x * speed * dt,
        FLOWER_RADIUS,
        WORLD.width - FLOWER_RADIUS,
      );
      p.y = clamp(
        p.y + p.input.y * speed * dt,
        FLOWER_RADIUS,
        WORLD.height - FLOWER_RADIUS,
      );
      const spin = 1.9 +
        equippedStats.reduce((sum, stats) => sum + (stats?.spin || 0), 0) +
        talents.spinBonus;
      p.angle = (p.angle + spin * dt) % TAU;
      const startVx = p.vx || 0, startVy = p.vy || 0,
        endVx = dt > 0 ? (p.x - p.previousX) / dt : startVx,
        endVy = dt > 0 ? (p.y - p.previousY) / dt : startVy;
      const setOrbitTarget = (body, angle, radius) => {
        const offsetX = Math.cos(angle) * radius, offsetY = Math.sin(angle) * radius,
          startAngle = angle - spin * dt,
          startOffsetX = Math.cos(startAngle) * radius,
          startOffsetY = Math.sin(startAngle) * radius;
        body.targetX = p.x + offsetX;
        body.targetY = p.y + offsetY;
        // Both endpoints use the current radius/slot phase: changing stance or
        // slot layout becomes spring error rather than an instantaneous carry.
        orbitMotions.set(body, {
          startX: p.previousX + startOffsetX,
          startY: p.previousY + startOffsetY,
          startVx: startVx - spin * startOffsetY,
          startVy: startVy + spin * startOffsetX,
          endVx: endVx - spin * offsetY,
          endVy: endVy + spin * offsetX,
        });
      };
      let healing = 1;
      const orbitCount = Math.max(1, p.petals.reduce((count, petal) => {
        if (!petal) return count;
        if (!petal.egg) return count + (petal.bodies?.length || 1);
        return count + petal.charges.filter(charge =>
          charge.state === "reload" || charge.state === "pop").length;
      }, 0));
      let orbitIndex = 0;
      for (let i = 0; i < p.petals.length; i++) {
        const petal = p.petals[i];
        if (!petal) continue;
        const stats = equippedStats[i];
        const radius =
          p.stance === "attack" && stats.extend !== false
            ? PETAL_ORBIT.attack + talents.rangeBonus
            : p.stance === "defend" ? PETAL_ORBIT.defend : PETAL_ORBIT.normal;
        if (petal.egg) {
          for (const charge of petal.charges) {
            if (charge.state !== "reload" && charge.state !== "pop") continue;
            const angle = p.angle + (TAU * orbitIndex++) / orbitCount;
            setOrbitTarget(charge, angle, radius);
            if (charge.state === "reload") {
              charge.x = p.x;
              charge.y = p.y;
              charge.vx = charge.vy = 0;
              charge.cooldown -= dt;
              if (charge.cooldown <= 0) {
                charge.cooldown = 0;
                charge.state = "pop";
                charge.maxHp = stats.hp * petalHpScale;
                charge.hp = charge.maxHp;
                charge.hurtAt = -1;
              }
            }
          }
          continue;
        }
        const bodies = petal.bodies || [petal];
        let cardReady = false;
        for (const body of bodies) {
          const angle = p.angle + (TAU * orbitIndex++) / orbitCount;
          setOrbitTarget(body, angle, radius);
          if (!body.ready) {
            body.x = p.x;
            body.y = p.y;
            body.vx = body.vy = 0;
            body.cooldown -= dt;
            if (body.cooldown <= 0) {
              body.ready = true;
              body.maxHp = stats.hp * petalHpScale;
              body.hp = body.maxHp;
              body.hurtAt = -1;
              body.x = p.x;
              body.y = p.y;
              body.vx = body.vy = 0;
            }
          }
          if (body.ready) cardReady = true;
        }
        if (cardReady)
          healing += stats.heal * (p.stance === "attack" ? 0.5 : 1);

      }
      p.hp = Math.min(p.maxHp, p.hp + healing * dt);
      for (const drop of this.drops.values()) {
        if (drop.expires <= this.time || (drop.availableAt || 0) > this.time)
          continue;
        if (drop.owner && drop.owner !== p.id && drop.publicAt > this.time)
          continue;
        if (dist2(p, drop) < pickupRadius ** 2) {
          const key = keyOf(drop.type, drop.rarity);
          p.profile.inventory[key] = (p.profile.inventory[key] || 0) + 1;
          this.drops.delete(drop.id);
          this.profile(p);
          this.emit(
            {
              type: "pickup",
              dropId: drop.id,
              x: drop.x,
              y: drop.y,
              petal: drop.type,
              rarity: drop.rarity,
            },
            p.id,
          );
        }
      }
    }
    for (const m of this.mobs.values()) {
      m.previousX = m.x;
      m.previousY = m.y;
    }
    const spatial = this.rebuildMobIndex();
    const playerIndex = new SpatialIndex().rebuild(living);
    for (const m of this.mobs.values()) {
      const base = MOBS[m.type];
      const behavior = MOB_TYPES[m.type].behavior;
      if (m.ally) {
        if (behavior?.update?.(this.contentContext(m, { dt, living })) !== true)
          this.simulateAlly(m, dt, spatial);
        this.refreshMobIndex(spatial, m);
        continue;
      }
      if (behavior?.update?.(this.contentContext(m, { dt, living })) === true) {
        // A type may own movement while poison/contact combat stays generic.
      } else if (base.training || base.speed <= 0) {
        m.x = m.homeX;
        m.y = m.homeY;
        m.angle = 0;
      } else {
        const candidates = new Set();
        for (const circle of mobCircles(m)) {
          for (const p of playerIndex.queryCircle(circle.x, circle.y, MOB_AGGRO_RADIUS)) {
            if (p.alive && dist2(circle, p) < MOB_AGGRO_RADIUS ** 2) candidates.add(p);
          }
          for (const { mob: other } of spatial.index.queryCircle(circle.x, circle.y, MOB_AGGRO_RADIUS)) {
            if (!other.ally || other.id === m.id || !this.mobs.has(other.id)) continue;
            if (dist2(circle, other) < MOB_AGGRO_RADIUS ** 2) candidates.add(other);
          }
        }
        const target = this.selectAggroTarget(m, candidates);
        const previousAngle = m.angle;
        m.aggro = !!target;
        let speed = base.speed ?? MOB_BASE_SPEED;
        if (target) {
          m.angle = Math.atan2(target.y - m.y, target.x - m.x);
        } else {
          const wander = this.wanderStep(m, base, dt);
          m.aggro = false;
          if (wander) {
            m.angle = wander.angle;
            speed = wander.speed;
          } else {
            speed = 0;
          }
        }
        m.angle = behavior?.steer?.(this.contentContext(m, {
          dt, target, speed, previousAngle, desiredAngle: m.angle,
        })) ?? m.angle;
        m.x = clamp(
          m.x + Math.cos(m.angle) * speed * dt,
          m.radius,
          WORLD.width - m.radius,
        );
        m.y = clamp(
          m.y + Math.sin(m.angle) * speed * dt,
          m.radius,
          WORLD.height - m.radius,
        );
      }
      this.refreshMobIndex(spatial, m);
      if (m.poisonUntil > this.time && m.poison > 0) {
        const damage = m.poison * dt;
        if (base.training) this.recordTrainingDamage(m, this.players.get(m.poisonOwner), damage);
        m.hp = base.training ? m.maxHp : m.hp - damage;
        m.hurtAt = this.time;
        this.emit({
          type: "hit", id: m.id, kind: "mob", cause: "poison",
          x: m.x, y: m.y, damage,
        });
        if (m.hp <= 0) {
          this.killMob(m, this.players.get(m.poisonOwner));
          continue;
        }
      }
      // Bound cooldown maps by the live entity set, even during long sessions.
      if (this.tick % 300 === 0) {
        for (const id of m.lastHit.keys())
          if (!this.players.has(id)) m.lastHit.delete(id);
        for (const id of m.contributors.keys())
          if (!this.players.has(id)) m.contributors.delete(id);
      }
    }
    const constraintGroups = new Map();
    for (const mob of this.mobs.values()) if (MOB_TYPES[mob.type].behavior?.constraints) {
      if (!constraintGroups.has(mob.type)) constraintGroups.set(mob.type, new Map());
      constraintGroups.get(mob.type).set(mob.id, mob);
    }
    for (const [type, entities] of constraintGroups)
      MOB_TYPES[type].behavior.constraints(this.contentContext(undefined, { entities, allEntities: this.mobs, definition: MOBS[type], dt }));
    // Control/constraint velocity is separate from persistent contact velocity.
    // Publish actual world velocity only after contact integration below.
    for (const m of this.mobs.values()) for (const circle of mobCircles(m)) {
      circle.vx = dt > 0 ? (circle.x - (circle.previousX ?? circle.x)) / dt : 0;
      circle.vy = dt > 0 ? (circle.y - (circle.previousY ?? circle.y)) / dt : 0;
    }
    const allyContacts = new Map();
    resolveMobCrowds([...this.mobs.values()], WORLD,
      m => !!MOBS[m.type].training || MOBS[m.type].speed <= 0,
      (a, b) => {
        const ally = a.ally ? a : b.ally ? b : null,
          mob = ally === a ? b : a;
        if (!ally || !mob || mob.ally) return;
        allyContacts.set(`${ally.id}:${mob.id}`, [ally, mob]);
      }, { dt });
    this.resolveAllyCombats(allyContacts);
    for (const m of this.mobs.values()) {
      m.vx = dt > 0 ? (m.x - m.previousX) / dt : 0;
      m.vy = dt > 0 ? (m.y - m.previousY) / dt : 0;
    }
    const bodyContacts = this.collectBodyContacts(living, dt);
    for (const p of living) {
      const { dx, dy } = integrateContactMotion(p, dt, WORLD, FLOWER_RADIUS);
      if (dx === 0 && dy === 0) continue;
      // Contact translation is part of the flower's nominal motion, not an
      // extra spring error or a hard post-physics correction of its petals.
      for (const item of p.petals) {
        if (!item) continue;
        for (const body of (item.egg ? item.charges : item.bodies || [item])) {
          const motion = orbitMotions.get(body);
          if (!motion) continue;
          body.targetX += dx;
          body.targetY += dy;
          if (dt > 0) {
            motion.endVx += dx / dt;
            motion.endVy += dy / dt;
          }
        }
      }
    }
    // Contact motion and link constraints have finished before petal queries.
    const combatSpatial = this.rebuildMobIndex();
    this.simulatePetals(living, dt, combatSpatial, orbitMotions);
    // Petal reactions stay in mob push velocity for its next world step.
    // Do not integrate mobs again here or publish pending push as actual motion.
    this.resolveBodyContacts(living, bodyContacts);
    for (const p of living) {
      if (!p.alive) { p.vx = p.vy = 0; continue; }
      p.vx = dt > 0 ? (p.x - p.previousX) / dt : 0;
      p.vy = dt > 0 ? (p.y - p.previousY) / dt : 0;
    }
    for (const drop of this.drops.values())
      if (drop.expires <= this.time) this.drops.delete(drop.id);
    this.spawnTimer += dt;
    if (this.spawnTimer >= 2) {
      this.spawnTimer = 0;
      const population = new Map(WORLD.biomes.map(b => [b.id, 0]));
      for (const m of this.mobs.values())
        if (!MOBS[m.type].training && !m.encounterId &&
            (MOB_TYPES[m.type].behavior?.countsForPopulation?.(this.contentContext(m)) ?? true))
          population.set(m.biomeId, (population.get(m.biomeId) || 0) + 1);
      const region = WORLD.biomes
        .map(biome => ({ biome, missing: biome.population - (population.get(biome.id) || 0) }))
        .filter(entry => entry.missing > 0)
        .sort((a, b) => b.missing - a.missing)[0]?.biome;
      if (region) this.spawnMob(undefined, undefined, pointInBiome(region, this.random));
      for (const encounter of this.encounters) if (encounter.respawn !== false &&
          ![...this.mobs.values()].some(mob => mob.encounterId === encounter.key))
        this.spawnEncounter(encounter, true);
    }
  }
  petalCardSnapshot(item, reloadBonus) {
    const stats = petalStats(item.type, item.rarity),
      reloadDuration = Math.max(0, stats.reload * (1 - reloadBonus));
    if (item.egg) {
      const reloading = item.charges.filter(charge => charge.state === "reload"),
        latest = reloading.reduce((best, charge) =>
          (best === null || charge.cooldown > best.cooldown ? charge : best), null);
      return {
        bodyCount: item.charges.length,
        ready: false,
        cardDurability: (item.eggCount - reloading.length) / item.eggCount,
        cardDurabilityDiscrete: true,
        reloadDuration,
        reloadCooldown: latest ? latest.cooldown : null,
      };
    }
    if (item.bodies) {
      const maxHp = item.bodies.reduce((sum, body) => sum + body.maxHp, 0),
        hp = item.bodies.reduce((sum, body) => sum + body.hp, 0),
        reloading = item.bodies.filter(body => !body.ready),
        latest = reloading.reduce((best, body) =>
          (best === null || body.cooldown > best.cooldown ? body : best), null);
      return {
        bodyCount: item.bodies.length,
        hp: round(hp),
        maxHp: round(maxHp),
        ready: reloading.length === 0,
        cardDurability: maxHp > 0 ? clamp(hp / maxHp, 0, 1) : 0,
        cardDurabilityDiscrete: false,
        reloadDuration,
        reloadCooldown: latest ? latest.cooldown : null,
      };
    }
    return {
      bodyCount: 1,
      ready: item.ready,
      cardDurability: item.maxHp > 0 ? clamp(item.hp / item.maxHp, 0, 1) : 0,
      cardDurabilityDiscrete: false,
      reloadDuration,
      reloadCooldown: item.ready ? null : Math.max(0, item.cooldown || 0),
    };
  }
  ringSnapshot(p) {
    const ring = [];
    for (const item of p.petals) {
      if (!item) continue;
      for (const body of activePetalUnits(item)) {
        const unitKey = petalUnitKey(item, body);
        ring.push({
          key: unitKey,
          unitKey,
          ...(item.egg ? { chargeIndex: body.index } : {}),
          type: item.type,
          rarity: item.rarity,
          slot: item.slot,
          bodyCount: 1,
          ring: !!item.egg,
          ready: true,
          hp: round(body.hp),
          maxHp: round(body.maxHp),
          hurtAt: body.hurtAt,
          x: round(body.x),
          y: round(body.y),
          vx: Math.round((body.vx || 0) * 100) / 100,
          vy: Math.round((body.vy || 0) * 100) / 100,
        });
      }
    }
    return ring;
  }
  snapshot(viewer) {
    const visible = (e) => !viewer || mobCircles(e).some(circle =>
      dist2(circle, viewer) < (SNAPSHOT_VIEW_MARGIN + (circle.radius || 0)) ** 2);
    return {
      type: "state",
      tick: this.tick,
      time: Math.round(this.time * 1000) / 1000,
      online: this.players.size,
      players: [...this.players.values()]
        .filter((p) => p.id === viewer?.id || visible(p))
        .map((p) => {
          const reloadBonus = talentState(p.profile).reloadBonus;
          return {
          id: p.id,
          name: p.name,
          x: round(p.x),
          y: round(p.y),
          vx: p.alive ? Math.round((p.vx || 0) * 100) / 100 : 0,
          vy: p.alive ? Math.round((p.vy || 0) * 100) / 100 : 0,
          hp: round(p.hp),
          maxHp: round(p.maxHp),
          level: p.profile.level,
          highestRarity: Math.max(0, ...[...p.profile.loadout, ...p.profile.reserve]
            .filter(Boolean).map((item) => item.rarity)),
          angle: Math.round(p.angle * 10000) / 10000,
          stance: p.stance,
          alive: p.alive,
          invulnerable: p.invulnerableUntil > this.time,
          petals: p.petals.map((item) => {
            if (!item) return null;
            return {
              type: item.type,
              rarity: item.rarity,
              slot: item.slot,
              hp: item.egg ? item.charges.filter(charge => charge.state !== "reload").length : round(item.hp),
              maxHp: item.egg ? item.eggCount : round(item.maxHp),
              cooldown: Math.max(0, Math.round((item.cooldown || 0) * 1000) / 1000),
              hurtAt: item.hurtAt,
              ...this.petalCardSnapshot(item, reloadBonus),
            };
          }),
          ring: this.ringSnapshot(p),
          };
        }),
      mobs: [...this.mobs.values()].filter(visible).map((m) => ({
        id: m.id,
        type: m.type,
        rarity: m.rarity,
        x: round(m.x),
        y: round(m.y),
        vx: Math.round((m.vx || 0) * 100) / 100,
        vy: Math.round((m.vy || 0) * 100) / 100,
        hp: round(m.hp),
        maxHp: round(m.maxHp),
        radius: round(m.radius),
        angle: Math.round(m.angle * 10000) / 10000,
        hurtAt: m.hurtAt,
        ...(m.egg ? { egg: true } : {}),
        ...(m.ally ? { ally: true } : {}),
        ...(m.aggro ? { aggro: true } : {}),
        ...(MOBS[m.type].training ? { dps: this.trainingDpsFor(m, viewer?.id) } : {}),
        ...mobSnapshot(m, this),
      })),
      drops: [...this.drops.values()]
        .filter(
          (d) =>
            d.expires > this.time && visible(d) &&
            (!d.owner || d.owner === viewer?.id || d.publicAt <= this.time),
        )
        .map(({ id, type, rarity, x, y, fromX, fromY, born, availableAt }) => ({
          id,
          type,
          rarity,
          x: round(x),
          y: round(y),
          fromX: fromX ?? x,
          fromY: fromY ?? y,
          born: born ?? -1,
          availableAt: availableAt ?? 0,
        })),
      leaderboard: [...this.players.values()]
        .sort(
          (a, b) =>
            b.profile.level - a.profile.level ||
            b.profile.kills - a.profile.kills,
        )
        .slice(0, 5)
        .map((p) => ({
          name: p.name,
          level: p.profile.level,
          kills: p.profile.kills,
        })),
    };
  }
}
