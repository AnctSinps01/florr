import {
  WORLD,
  MOBS,
  MOB_TYPES,
  PETAL_TYPES,
  PETALS,
  RARITIES,
  CRAFT_CHANCE,
  petalStats,
  keyOf,
  xpForLevel,
  slotsForLevel,
} from "../shared/catalog.js";
import { normalizeTalents, talentState, talentUnlockError, TALENT_NODES } from "../shared/talents.js";
import { playerStatsForLevel } from "../shared/progression.js";

import { advancePetal, projectPetalOutside } from "../shared/petal-physics.js";
import { PETAL_ORBIT } from "../shared/config/petals.js";
import { TICK_SECONDS, DROP_FLIGHT_SECONDS, SNAPSHOT_VIEW_MARGIN,
  TRAINING_DPS_RESET_SECONDS, TRAINING_DPS_MIN_SECONDS, PETAL_COLLISION_STEPS } from "../shared/simulation.js";
import { FLOWER_RADIUS, PLAYER_HIT_KNOCKBACK_DISTANCE, MOB_AGGRO_MULTIPLIER, PLAYER_BODY_HIT_INTERVAL,
  ALLY_RECALL_RADIUS, ALLY_FOLLOW_DISTANCE, ALLY_COMBAT_INTERVAL, ALLY_CONTACT_REACH, mobStats, mobXp } from "../shared/balance.js";

import { mobCircles, resolveMobCrowds } from "../shared/mob-bodies.js";

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const round = (v) => Math.round(v * 10) / 10;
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
  } = {}) {
    this.random = random;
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
    this.players.delete(id);
  }
  rebuildPetals(p, initial = false, freshSlots = null) {
    const old = p.petals;
    const talents = talentState(p.profile),
      reloadScale = 1 - talents.reloadBonus,
      petalHpScale = 1 + talents.petalHealthBonus;
    const orbitCount = Math.max(1, p.profile.loadout.filter(Boolean).length);
    let orbitIndex = 0;
    p.petals = p.profile.loadout.map((item, i) => {
      if (!item) return null;
      const rank = orbitIndex++;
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
      const angle = p.angle + (TAU * rank) / orbitCount;
      const orbit =
        (p.stance === "attack"
          ? PETAL_ORBIT.attack + talents.rangeBonus
          : p.stance === "defend" ? PETAL_ORBIT.defend : PETAL_ORBIT.normal);
      const egg = PETALS[item.type]?.egg;
      if (egg) {
        const count = Math.max(1, Math.floor(egg.count)),
          reload = stats.reload * reloadScale;
        return {
          ...item,
          slot: i,
          egg: true,
          eggCount: count,
          charges: Array.from({ length: count }, (_, index) => ({
            index,
            state: "reload",
            cooldown: reload,
            popTimer: 0,
            mobId: null,
            x: p.x,
            y: p.y,
          })),
          hp: stats.hp * petalHpScale,
          maxHp: stats.hp * petalHpScale,
          ready: true,
          cooldown: 0,
          x: p.x + Math.cos(angle) * orbit,
          y: p.y + Math.sin(angle) * orbit,
          vx: 0,
          vy: 0,
          hits: new Map(),
        };
      }
      return {
        ...item,
        slot: i,
        hurtAt: -1,
        hp: initial ? stats.hp * petalHpScale : 0,
        maxHp: stats.hp * petalHpScale,
        ready: initial,
        cooldown: initial ? 0 : stats.reload * reloadScale,
        x: p.x + Math.cos(angle) * orbit,
        y: p.y + Math.sin(angle) * orbit,
        vx: 0,
        vy: 0,
        hits: new Map(),
      };
    });
    this.refreshStats(p);
    this.releaseOrphanAllies(p);
  }
  releaseOrphanAllies(p) {
    for (const m of [...this.mobs.values()]) {
      if (!m.ally || m.eggOwner !== p.id) continue;
      const petal = p.petals[m.eggSlot];
      if (!petal?.egg || petal.type !== m.eggType || petal.rarity !== m.eggRarity)
        this.killMob(m, null);
    }
  }
  refreshStats(p) {
    const growth = playerStatsForLevel(p.profile.level);
    p.bodyDamage = growth.bodyDamage;
    p.maxHp =
      growth.health * (1 + talentState(p.profile).healthBonus) +
      p.petals.reduce(
        (sum, item) =>
          sum + (item ? petalStats(item.type, item.rarity).bonusHp : 0),
        0,
      );
    p.hp = Math.min(p.hp, p.maxHp);
  }
  refreshPetalHealth(p) {
    const scale = 1 + talentState(p.profile).petalHealthBonus;
    for (const petal of p.petals) {
      if (!petal || petal.egg) continue;
      const ratio = petal.maxHp > 0 ? petal.hp / petal.maxHp : 1,
        maxHp = petalStats(petal.type, petal.rarity).hp * scale;
      petal.maxHp = maxHp;
      petal.hp = Math.min(maxHp, Math.max(0, maxHp * ratio));
    }
  }
  unlockTalent(p, msg) {
    if (!p.alive) return "复活后可以解锁天赋";
    const error = talentUnlockError(p.profile, msg?.node);
    if (error) return error;
    p.profile.talents = [...talentState(p.profile).unlocked, msg.node];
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
    let used = 0;
    for (const name of ["main", "reserve"])
      for (const [i, item] of (this.equipmentBank(p, name) || []).entries())
        if (
          !(name === bank && i === except) &&
          item?.type === type &&
          item.rarity === rarity
        )
          used++;
    return (p.profile.inventory[keyOf(type, rarity)] || 0) - used;
  }
  equip(p, msg) {
    const { slot, petal, rarity } = msg,
      bank = msg.bank === undefined ? "main" : msg.bank;
    if (!p.alive) return "复活后可以更换花瓣";
    if (!this.validSlot(p, bank, slot)) return "装备槽尚未解锁";
    const items = this.equipmentBank(p, bank);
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
    items[slot] = petal === null ? null : { type: petal, rarity };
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
      source[from.slot] = null;
      if (from.bank === "main") this.rebuildPetals(p);
      this.profile(p);
      return;
    }
    if (!this.validSlot(p, to.bank, to.slot)) return "装备槽尚未解锁";
    if (from.bank === to.bank && from.slot === to.slot) return;
    const destination = this.equipmentBank(p, to.bank);
    source[from.slot] = destination[to.slot] || null;
    destination[to.slot] = item;
    if (from.bank === "main" || to.bank === "main")
      this.rebuildPetals(p, false, new Set([from.bank === "main" ? from.slot : to.slot,
        to.bank === "main" ? to.slot : from.slot]));
    this.profile(p);
  }
  swap(p, msg) {
    if (!p.alive) return "复活后可以切换花瓣";
    if (!this.validSlot(p, "main", msg.slot)) return "装备槽尚未解锁";
    const main = p.profile.loadout,
      reserve = p.profile.reserve,
      i = msg.slot;
    [main[i], reserve[i]] = [reserve[i] || null, main[i] || null];
    this.rebuildPetals(p, false, new Set([i]));
    this.profile(p);
  }
  craft(p, msg) {
    const { petal, rarity } = msg;
    if (
      typeof petal !== "string" ||
      !Object.hasOwn(PETALS, petal) ||
      !Number.isInteger(rarity) ||
      rarity < 0 ||
      rarity >= CRAFT_CHANCE.length
    )
      return "此花瓣无法继续合成";
    let available = this.available(p, petal, rarity);
    if (available < 5) return "需要五个未装备的同类同稀有度花瓣";
    const all = msg.all === true, chance = CRAFT_CHANCE[rarity];
    let attempts = 0, successes = 0, consumed = 0;
    if (all && chance === 1) {
      successes = attempts = Math.floor(available / 5);
      consumed = attempts * 5;
    } else {
      do {
        const success = this.random() < chance;
        const cost = success ? 5 : 2;
        attempts++;
        if (success) successes++;
        consumed += cost;
        available -= cost;
      } while (all && available >= 5);
    }
    p.profile.inventory[keyOf(petal, rarity)] -= consumed;
    if (successes) {
      const key = keyOf(petal, rarity + 1);
      p.profile.inventory[key] = (p.profile.inventory[key] || 0) + successes;
    }
    this.profile(p);
    this.emit({ type: "craft", success: successes > 0, petal, rarity: rarity + 1,
      all, attempts, successes, failures: attempts - successes, consumed }, p.id);
  }
  respawn(p) {
    if (p.alive) return;
    p.x = WORLD.spawn.x;
    p.y = WORLD.spawn.y;
    p.alive = true;
    p.input = { x: 0, y: 0 };
    p.stance = "neutral";
    this.rebuildPetals(p, true);
    p.hp = p.maxHp;
    p.invulnerableUntil = 0;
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
      const roll = this.random();
      rarity = clamp(
        biome.rarityBase +
          (roll > 0.94 ? 3 : roll > 0.78 ? 2 : roll > 0.45 ? 1 : 0) +
          (distance > 0.8 ? 1 : 0),
        0,
        RARITIES.length - 1,
      );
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
      radius: stats.radius,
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
    charge.state = "reload";
    charge.mobId = null;
    charge.popTimer = 0;
    charge.cooldown = petalStats(petal.type, petal.rarity).reload *
      (1 - talentState(owner.profile).reloadBonus);
    charge.x = m.x;
    charge.y = m.y;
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
    if (killer && !contributors.includes(killer)) contributors.push(killer);
    for (const p of contributors) {
      p.profile.kills++;
      this.addXp(p, mobXp(m.type, m.rarity));
    }
    const count = !MOBS[m.type].drops.length ? 0 : MOBS[m.type].boss ? 8 : 1 + (this.random() < 0.3 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const types = MOBS[m.type].drops,
        type = types[Math.floor(this.random() * types.length)];
      const rarity = Math.max(0, m.rarity - (this.random() < 0.55 ? 1 : 0));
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
    if (MOBS[m.type].boss)
      this.emit({
        type: "notice",
        text: `${killer?.name || "花朵们"} 击败了${RARITIES[m.rarity].zh}${MOBS[m.type].zh}！`,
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
  simulateAlly(m, dt) {
    const base = MOBS[m.type],
      owner = this.players.get(m.eggOwner),
      speed = base.speed * (1 + m.rarity * 0.035);
    let target = null,
      best = (base.aggro * MOB_AGGRO_MULTIPLIER) ** 2;
    for (const other of this.mobs.values()) {
      if (other.ally || other.id === m.id || MOB_TYPES[other.type].training) continue;
      const d = mobCircles(other).reduce((nearest, circle) =>
        Math.min(nearest, dist2(circle, m)), Infinity);
      if (d < best) {
        target = other;
        best = d;
      }
    }
    const ownerDistance = owner ? dist2(owner, m) : Infinity;
    let desired = null;
    if (owner && ownerDistance > ALLY_RECALL_RADIUS ** 2) {
      desired = Math.atan2(owner.y - m.y, owner.x - m.x);
      m.aggro = false;
    } else if (target) {
      desired = Math.atan2(target.y - m.y, target.x - m.x);
      m.aggro = true;
    } else if (owner && ownerDistance > ALLY_FOLLOW_DISTANCE ** 2) {
      desired = Math.atan2(owner.y - m.y, owner.x - m.x);
      m.aggro = false;
    } else {
      m.aggro = false;
    }
    if (desired === null) return;
    m.angle = desired;
    m.x = clamp(m.x + Math.cos(desired) * speed * dt, m.radius, WORLD.width - m.radius);
    m.y = clamp(m.y + Math.sin(desired) * speed * dt, m.radius, WORLD.height - m.radius);
  }
  resolveAllyContacts() {
    const allies = [...this.mobs.values()].filter(m => m.ally);
    for (let i = 0; i < allies.length; i++) {
      const a = allies[i];
      if (!this.mobs.has(a.id)) continue;
      for (let j = i + 1; j < allies.length; j++) {
        const b = allies[j];
        if (!this.mobs.has(b.id)) continue;
        const reach = a.radius + b.radius,
          dx = a.x - b.x,
          dy = a.y - b.y,
          distance = Math.hypot(dx, dy);
        if (distance >= reach) continue;
        const overlap = reach - distance,
          nx = distance > 1e-8 ? dx / distance : 1,
          ny = distance > 1e-8 ? dy / distance : 0;
        a.x += nx * overlap * 0.5;
        a.y += ny * overlap * 0.5;
        b.x -= nx * overlap * 0.5;
        b.y -= ny * overlap * 0.5;
      }
    }
    for (const ally of allies) {
      if (!this.mobs.has(ally.id)) continue;
      const allyDamage = mobStats(ally.type, ally.rarity).damage;
      for (const other of [...this.mobs.values()]) {
        if (other.ally || other.id === ally.id || MOB_TYPES[other.type].training) continue;
        if (!this.mobs.has(other.id) || !this.mobs.has(ally.id)) continue;
        const reach = ally.radius + other.radius,
          dx = ally.x - other.x,
          dy = ally.y - other.y,
          distance = Math.hypot(dx, dy);
        if (distance > reach + ALLY_CONTACT_REACH) continue;
        const overlap = Math.max(0, reach - distance),
          nx = distance > 1e-8 ? dx / distance : 1,
          ny = distance > 1e-8 ? dy / distance : 0;
        if (overlap > 0) {
          ally.x += nx * overlap * 0.5;
          ally.y += ny * overlap * 0.5;
          other.x -= nx * overlap * 0.5;
          other.y -= ny * overlap * 0.5;
        }
        if (this.time - (ally.lastAllyHit ?? -Infinity) >= ALLY_COMBAT_INTERVAL) {
          ally.lastAllyHit = this.time;
          this.damageMob(other, allyDamage, this.players.get(ally.eggOwner), "ally");
        }
        if (!this.mobs.has(other.id) || !this.mobs.has(ally.id)) break;
        if (this.time - (ally.lastAllyHurt ?? -Infinity) >= ALLY_COMBAT_INTERVAL) {
          ally.lastAllyHurt = this.time;
          ally.hp -= mobStats(other.type, other.rarity).damage;
          ally.hurtAt = this.time;
          if (ally.hp <= 0) {
            ally.hp = 0;
            this.killMob(ally, other);
            break;
          }
        }
      }
    }
  }
  simulatePetals(living, dt) {
    const steps = Math.max(1, Math.floor(PETAL_COLLISION_STEPS) || 1),
      stepDt = dt / steps,
      obstacles = [...this.mobs.values()].filter(m => !m.ally).flatMap(mobCircles);
    for (const p of living) {
      if (!p.alive) continue;
      for (const petal of p.petals) {
        if (!petal?.ready || petal.egg) continue;
        const stats = petalStats(petal.type, petal.rarity);
        for (let step = 0; step < steps && petal.ready && petal.hp > 0; step++) {
          const hitTick = this.tick * steps + step;
          const contacts = advancePetal(
            petal,
            { x: petal.targetX, y: petal.targetY },
            obstacles,
            stats.radius,
            stepDt,
          );
          projectPetalOutside(petal, obstacles, stats.radius, contacts);
          for (const id of contacts) {
            const mob = this.mobs.get(id);
            if (!mob || mob.ally || petal.hits.get(id) === hitTick) continue;
            petal.hits.set(id, hitTick);
            this.damageMob(mob, stats.damage, p);
            const mobDamage = mobStats(mob.type, mob.rarity).damage;
            petal.hp -= mobDamage * 0.65;
            petal.hurtAt = this.time;
            this.emit({
              type: "hit",
              kind: "petal",
              id: p.id,
              owner: p.id,
              slot: petal.slot,
              x: petal.x,
              y: petal.y,
              damage: round(mobDamage * 0.65),
            });
            if (stats.poison && this.mobs.has(id)) {
              if (stats.poison > mob.poison) {
                mob.poison = stats.poison;
                mob.poisonOwner = p.id;
              }
              mob.poisonUntil = this.time + 3;
            }
            PETAL_TYPES[petal.type]?.effects?.onHit?.({
              ...this.contentContext(mob), petal, stats, owner: p,
            });
            if (petal.hp <= 0) {
              petal.hp = 0;
              petal.ready = false;
              petal.cooldown = stats.reload * (1 - talentState(p.profile).reloadBonus);
              petal.vx = petal.vy = 0;
              break;
            }
          }
        }
      }
    }
  }
  resolveBodyContacts(living) {
    for (const m of this.mobs.values()) {
      if (m.ally) continue;
      for (const p of living) {
        if (!p.alive) continue;
        for (const circle of mobCircles(m)) {
          if (dist2(circle, p) >= (circle.radius + FLOWER_RADIUS) ** 2) continue;
          if (this.time - p.lastBodyHit >= PLAYER_BODY_HIT_INTERVAL) {
            p.lastBodyHit = this.time;
            this.damageMob(m, p.bodyDamage || 0, p, "body");
            if (!this.mobs.has(m.id)) break;
          }
          const angle = Math.atan2(p.y - circle.y, p.x - circle.x);
          const overlap = circle.radius + FLOWER_RADIUS - Math.sqrt(dist2(circle, p));
          p.x = clamp(p.x + Math.cos(angle) * overlap * 0.7,
            FLOWER_RADIUS, WORLD.width - FLOWER_RADIUS);
          p.y = clamp(p.y + Math.sin(angle) * overlap * 0.7,
            FLOWER_RADIUS, WORLD.height - FLOWER_RADIUS);
          if (m.lastHit.get(p.id) === this.tick || p.invulnerableUntil > this.time) continue;
          const damage = mobStats(m.type, m.rarity).damage * (p.stance === "defend" ? 0.6 : 1);
          p.hp -= damage;
          if (damage > 0) {
            p.x = clamp(p.x + Math.cos(angle) * PLAYER_HIT_KNOCKBACK_DISTANCE,
              FLOWER_RADIUS, WORLD.width - FLOWER_RADIUS);
            p.y = clamp(p.y + Math.sin(angle) * PLAYER_HIT_KNOCKBACK_DISTANCE,
              FLOWER_RADIUS, WORLD.height - FLOWER_RADIUS);
          }
          m.lastHit.set(p.id, this.tick);
          this.emit({ type: "hit", x: p.x, y: p.y, damage: round(damage), kind: "player", id: p.id });
          if (p.hp <= 0) {
            p.hp = 0; p.alive = false; p.deathTime = this.time;
            p.input = { x: 0, y: 0 };
            p.vx = p.vy = 0;
            p.previousX = p.x;
            p.previousY = p.y;
            this.emit({ type: "death", id: p.id });
          }
        }
      }
    }
  }
  update(dt = TICK_SECONDS) {
    this.time += dt;
    this.tick++;
    const living = [...this.players.values()].filter((p) => p.alive);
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
        speed = 165 + equippedStats.reduce((sum, stats) => sum + (stats?.speed || 0), 0);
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
      const radius =
        p.stance === "attack"
          ? PETAL_ORBIT.attack + talents.rangeBonus
          : p.stance === "defend" ? PETAL_ORBIT.defend : PETAL_ORBIT.normal;
      let healing = 1;
      const orbitCount = Math.max(1, p.petals.reduce((count, petal) => {
        if (!petal) return count;
        if (!petal.egg) return count + 1;
        return count + petal.charges.filter(charge =>
          charge.state === "reload" || charge.state === "pop").length;
      }, 0));
      let orbitIndex = 0;
      for (let i = 0; i < p.petals.length; i++) {
        const petal = p.petals[i];
        if (!petal) continue;
        const stats = equippedStats[i];
        if (petal.egg) {
          const spec = PETALS[petal.type].egg,
            reload = stats.reload * (1 - talents.reloadBonus);
          for (const charge of petal.charges) {
            if (charge.state !== "reload" && charge.state !== "pop") continue;
            const angle = p.angle + (TAU * orbitIndex++) / orbitCount;
            charge.x = p.x + Math.cos(angle) * radius;
            charge.y = p.y + Math.sin(angle) * radius;
            if (charge.state === "reload") {
              charge.cooldown -= dt;
              if (charge.cooldown <= 0) {
                charge.cooldown = 0;
                charge.state = "pop";
                charge.popTimer = spec.popDelay;
              }
            } else {
              charge.popTimer -= dt;
              if (charge.popTimer <= 0) {
                const mob = this.spawnMob(
                  spec.mob,
                  Math.max(0, petal.rarity - 1),
                  { x: charge.x, y: charge.y },
                  { eggOwner: p.id, eggSlot: i, eggCharge: charge.index,
                    eggType: petal.type, eggRarity: petal.rarity },
                );
                charge.state = "ant";
                charge.mobId = mob.id;
                charge.popTimer = 0;
              }
            }
          }
          continue;
        }
        const angle = p.angle + (TAU * orbitIndex++) / orbitCount;
        petal.targetX = p.x + Math.cos(angle) * radius;
        petal.targetY = p.y + Math.sin(angle) * radius;
        if (!petal.ready) {
          petal.x = petal.targetX;
          petal.y = petal.targetY;
          petal.vx = petal.vy = 0;
          petal.cooldown -= dt;
          if (petal.cooldown <= 0) {
            petal.ready = true;
            petal.hp = stats.hp * petalHpScale;
            petal.hits.clear();
            petal.hurtAt = -1;
          }
        }
        if (petal.ready)
          healing += stats.heal * (p.stance === "attack" ? 0.5 : 1);
      }
      p.hp = Math.min(p.maxHp, p.hp + healing * dt);
      for (const drop of this.drops.values()) {
        if (drop.expires <= this.time || (drop.availableAt || 0) > this.time)
          continue;
        if (drop.owner && drop.owner !== p.id && drop.publicAt > this.time)
          continue;
        if (dist2(p, drop) < 95 ** 2) {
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
    for (const m of this.mobs.values()) {
      const base = MOBS[m.type];
      const behavior = MOB_TYPES[m.type].behavior;
      if (m.ally) {
        this.simulateAlly(m, dt);
        continue;
      }
      if (behavior?.update?.(this.contentContext(m, { dt, living })) === true) {
        // A type may own movement while poison/contact combat stays generic.
      } else if (base.training || base.speed <= 0) {
        m.x = m.homeX;
        m.y = m.homeY;
        m.angle = 0;
      } else {
        let target = null,
          best = (base.aggro * MOB_AGGRO_MULTIPLIER) ** 2;
        for (const p of living) {
          if (!p.alive) continue;
          const d = mobCircles(m).reduce((nearest, circle) => Math.min(nearest, dist2(circle, p)), Infinity);
          if (d < best) {
            target = p;
            best = d;
          }
        }
        for (const other of this.mobs.values()) {
          if (!other.ally || other.id === m.id) continue;
          const d = mobCircles(m).reduce((nearest, circle) =>
            Math.min(nearest, dist2(circle, other)), Infinity);
          if (d < best) {
            target = other;
            best = d;
          }
        }
        const previousAngle = m.angle;
        m.aggro = !!target;
        let speed = base.speed * (1 + m.rarity * 0.035);
        if (target) {
          m.angle = Math.atan2(target.y - m.y, target.x - m.x);
        } else {
          if (this.time > m.walkUntil) {
            m.walkAngle = this.random() * TAU;
            m.walkUntil = this.time + 2 + this.random() * 4;
          }
          m.angle = m.walkAngle;
          speed *= 0.3;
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
    resolveMobCrowds([...this.mobs.values()], WORLD,
      m => !!MOBS[m.type].training || MOBS[m.type].speed <= 0);
    for (const m of this.mobs.values()) {
      m.vx = dt > 0 ? (m.x - m.previousX) / dt : 0;
      m.vy = dt > 0 ? (m.y - m.previousY) / dt : 0;
    }
    this.simulatePetals(living, dt);
    this.resolveBodyContacts(living);
    this.resolveAllyContacts();
    for (const p of living) {
      if (!p.alive) { p.vx = p.vy = 0; continue; }
      p.vx = dt > 0 ? (p.x - p.previousX) / dt : 0;
      p.vy = dt > 0 ? (p.y - p.previousY) / dt : 0;
    }
    for (const drop of this.drops.values())
      if (drop.expires < this.time) this.drops.delete(drop.id);
    if (this.tick % 150 === 0)
      for (const p of this.players.values())
        for (const petal of p.petals)
          if (petal)
            for (const id of petal.hits.keys())
              if (!this.mobs.has(id)) petal.hits.delete(id);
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
        ready: false,
        cardDurability: (item.eggCount - reloading.length) / item.eggCount,
        cardDurabilityDiscrete: true,
        reloadDuration,
        reloadCooldown: latest ? latest.cooldown : null,
      };
    }
    return {
      ready: item.ready,
      cardDurability: item.maxHp > 0 ? clamp(item.hp / item.maxHp, 0, 1) : 0,
      cardDurabilityDiscrete: false,
      reloadDuration,
      reloadCooldown: item.ready ? null : Math.max(0, item.cooldown || 0),
    };
  }
  ringSnapshot(p) {
    const ring = [];
    for (let slot = 0; slot < p.petals.length; slot++) {
      const item = p.petals[slot];
      if (!item) continue;
      if (item.egg) {
        for (const charge of item.charges) if (charge.state === "pop")
          ring.push({
            key: `${slot}:${charge.index}`,
            type: item.type,
            rarity: item.rarity,
            slot,
            ring: true,
            ready: true,
            hp: 1,
            x: round(charge.x),
            y: round(charge.y),
            vx: 0,
            vy: 0,
          });
      } else {
        ring.push({
          key: `${slot}`,
          type: item.type,
          rarity: item.rarity,
          slot,
          ring: false,
          ready: item.ready,
          hp: round(item.hp),
          hurtAt: item.hurtAt,
          x: round(item.x),
          y: round(item.y),
          vx: Math.round((item.vx || 0) * 100) / 100,
          vy: Math.round((item.vy || 0) * 100) / 100,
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
              x: round(item.x),
              y: round(item.y),
              vx: item.egg ? 0 : Math.round((item.vx || 0) * 100) / 100,
              vy: item.egg ? 0 : Math.round((item.vy || 0) * 100) / 100,
              hp: item.egg ? 1 : round(item.hp),
              maxHp: item.egg ? 1 : round(item.maxHp),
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
            visible(d) &&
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
