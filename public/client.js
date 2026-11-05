import {
  RARITIES,
  PETALS,
  MOBS,
  WORLD,
  CRAFT_CHANCE,
  xpForLevel,
  slotsForLevel,
  petalStats,
} from "/shared/catalog.js";
import { freePetalCount } from "/shared/equipment.js";
import { resolvePetalBodyCount } from "/shared/presentation/multi-body.js";
import { createUIState, PANEL_IDS, uniqueCraftStatus, superCraftTargetState, craftResultMatchesRequest, craftMaterialRemaining } from "/ui-state.js";
import { getCraftRecipe, craftTargets } from "/shared/craft.js";
import { PendingCommands, CraftReceipts, requestProfileSync, requestSlotSwap } from "/commands.js";
import { rarityColor, SUPER_RARITY, UNIQUE_RARITY, ETERNAL_RARITY } from "/shared/rarities.js";
import { TALENT_NODES, talentState } from "/shared/talents.js";
import { FLOWER_RADIUS, MOB_BASE_RADIUS } from "/shared/balance.js";
import { compactStat } from "/shared/format.js";
import { drawExpandedBiomeDetail } from "/expanded-content-art.js";
import { drawPetalModel, drawMobModel, showMobLabel } from "/content-renderer.js";
import { CanvasUI } from "/canvas-ui.js";
import {
  UI_BREAKPOINTS, PLAYER_STATUS, MOB_STATUS, STATUS_BAR_STYLE,
  DAMAGE_TEXT, MOB_DEATH, PETAL_DEATH, PLAYER_ART, MOB_ART, SCENE_ART, MINIMAP_ART,
  PARTICLES, CLIENT_TIMING, AUDIO, UI_PALETTE, CRAFT_UI,
} from "/ui-config.js";
import { gameFont, paintText } from "/typography.js";
import { healthTrails, drawStatusBar } from "/status-bars.js";
import { SnapshotBuffer } from "/snapshot-buffer.js";
import { GameEffects, drawDropCard, effectIdentity } from "/game-effects.js";
import { drawFlowerBody } from "/flower-art.js";

const $ = (id) => document.getElementById(id),
  canvas = $("gameCanvas"),
  ctx = canvas.getContext("2d"),
  mini = $("minimap").getContext("2d");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
  lerp = (a, b, t) => a + (b - a) * t,
  TAU = Math.PI * 2;
const storage = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};
let inventoryExpanded = storage.get("florr-inventory-expanded") === "true";
let profileRevision = 0;
const uiStore = createUIState(), uiState = uiStore.state;
const dispatchUI = action => uiStore.dispatch(action);
const receipts = new CraftReceipts();
let talentPending = false, recoveryRequired = false;
let prefs = { sound: true, mouse: false, damage: true, motion: false };
try {
  Object.assign(prefs, JSON.parse(storage.get("florr-settings") || "{}"));
} catch {}
let world = WORLD,
  profile = null,
  myId = null,
  snapshot = null,
  previous = null,
  received = 0,
  joined = false,
  wanted = false,
  socket = null,
  retryTimer = null,
  retryCount = 0,
  connectTimer = null,
  craftMaterial = null,
  craftRequest = null,
  craftSettlement = null;
let width = innerWidth,
  height = innerHeight,
  dpr = 1,
  frameTime = 0,
  frameCount = 0,
  fps = CLIENT_TIMING.fallbackFps,
  lastHud = 0,
  lastMini = 0,
  latency = 0,
  networkIn = 0,
  networkOut = 0;
const camera = { x: CLIENT_TIMING.demoCamera.x, y: CLIENT_TIMING.demoCamera.y },
  keys = new Set(),
  pointer = { x: 0, y: 0, active: false, attack: false, defend: false },
  touch = { x: 0, y: 0, attack: false, defend: false },
  particles = [],
  floaters = [];
let audio = null,
  renderedPlayer = null,
  sceneTime = 0,
  snapshotInterval = CLIENT_TIMING.snapshotFallbackMs;
let ui = null,
  renderedScene = null;
const timeline = new SnapshotBuffer();
const effects = new GameEffects();
const damageBuckets = new Map();
function addDamageNumber(e) {
  if (e.kind && e.kind !== "mob") return;
  const victim = visibleMobs.get(e.id) || snapshot?.mobs.find(m => m.id === e.id);
  const origin = victim || e;
  const damage = Number(e.damage);
  if (!Number.isFinite(damage) || damage <= 0) return;
  const now = performance.now();
  const type = e.cause === "poison" ? "poison" : "physical";
  const key = JSON.stringify([e.kind || "mob", e.id ?? [e.x, e.y], type]);
  let f = damageBuckets.get(key);
  // Adding a hit never restarts the rise, fade or lifetime.
  if (!f || now - f.born >= DAMAGE_TEXT.mergeWindow) {
    const angle = (Math.random() * 2 - 1) * DAMAGE_TEXT.angleDegrees * Math.PI / 180;
    const speed = DAMAGE_TEXT.speedMin + Math.random() * (DAMAGE_TEXT.speedMax - DAMAGE_TEXT.speedMin);
    f = { key, born: now, value: 0, x: origin.x, y: origin.y,
      vx: Math.sin(angle) * speed, vy: -Math.cos(angle) * speed,
      life: DAMAGE_TEXT.duration / 1000, color: DAMAGE_TEXT[type] };
    damageBuckets.set(key, f);
    floaters.push(f);
  }
  f.value += damage;
  f.text = String(f.value < 1 ? Number(f.value.toFixed(2)) : Math.round(f.value));
}
import { mobCircles } from "/shared/mob-bodies.js";

const mobDeaths = new Map(), deadMobIds = new Map(), visibleMobs = new Map(),
  petalDeaths = new Map(), petalHp = new Map(), deadFlowerAngles = new Map();

// 场景绘制层级：数字越小越靠下。新增实体种类只需在 renderLayer 里归入
// 已有层级，或在 RENDER_LAYER 增加一层，不必改动排序逻辑。
const RENDER_LAYER = Object.freeze({
  MOB: 0,
  ALLY: 1,
  PLAYER: 2,
});

function renderLayer(kind, entity) {
  switch (kind) {
    case "mob":
    case "mob-death":
      return entity.ally === true ? RENDER_LAYER.ALLY : RENDER_LAYER.MOB;
    case "petal-death":
    case "flower":
    case "dead-flower":
      return RENDER_LAYER.PLAYER;
    default:
      return RENDER_LAYER.MOB;
  }
}
function queueMobDeath(e) {
  const now = performance.now();
  let source = visibleMobs.get(e.id) || snapshot?.mobs.find(m => m.id === e.id);
  if (!source && !e.id) {
    let nearest = Infinity;
    for (const m of visibleMobs.values()) {
      if (m.type !== e.mob || m.rarity !== e.rarity || deadMobIds.has(m.id)) continue;
      const distance = Math.hypot(m.x - e.x, m.y - e.y);
      if (distance <= Math.max(MOB_ART.deathMatchRadius, m.radius * 2) && distance < nearest) {
        source = m; nearest = distance;
      }
    }
  }
  const type = source?.type || e.mob;
  if (!MOBS[type]) return;
  const id = e.id || source?.id || ["death", type, e.x, e.y, now].join(":");
  if (deadMobIds.has(id)) return;
  const model = { ...source, id, type, rarity: source?.rarity ?? e.rarity ?? 0,
    x: source?.x ?? e.x, y: source?.y ?? e.y,
    radius: source?.radius ?? e.radius ?? MOB_BASE_RADIUS,
    angle: source?.angle ?? e.angle ?? 0, segments: source?.segments ?? e.segments,
    partIndex: source?.partIndex ?? e.partIndex, partCount: source?.partCount ?? e.partCount,
    egg: source?.egg ?? e.egg, ally: source?.ally ?? e.ally,
    aggro: source?.aggro ?? e.aggro };
  mobDeaths.set(id, { model, born: now, progress: 0,
    poseTime: prefs.motion ? 0 : sceneTime,
    flash: effects.flashStrength("mob", id, undefined, now) });
  deadMobIds.set(id, now + 2000);
}
function updatePetalDeaths(players, now) {
  const seen = new Set();
  for (const player of players) {
    player.ring = (player.ring || []).filter(petal => {
      const key = effectIdentity("petal", player.id, petal.key);
      if (!key) return true;
      const death = petalDeaths.get(key);
      // The hit can arrive before the next state. Its moving remnant takes over
      // this old sample; a new authoritative sample may contain a reloaded unit.
      if (death && snapshot?.tick === death.snapshotTick &&
          petal.type === death.petal.type && petal.rarity === death.petal.rarity) return false;
      seen.add(key);
      petalHp.set(key, { petal: { ...petal } });
      return true;
    });
  }
  for (const key of petalHp.keys()) if (!seen.has(key)) petalHp.delete(key);
  for (const [key, death] of petalDeaths) {
    death.progress = clamp((now - death.born) / MOB_DEATH.duration, 0, 1);
    if (death.progress >= 1) {
      if (snapshot?.tick !== death.snapshotTick) petalDeaths.delete(key);
      continue;
    }
    let targetX = death.targetX, targetY = death.targetY;
    if (death.contact) {
      // Resolve against the same sampled body that is actually drawn, including
      // an independent centipede segment or its still-visible death model.
      const circle = visibleMobs.get(death.contact.id) ||
        mobDeaths.get(death.contact.id)?.model || death.contact;
      targetX = circle.x + death.contactOffsetX;
      targetY = circle.y + death.contactOffsetY;
    }
    const travel = clamp(death.progress / PETAL_DEATH.contactTravelRatio, 0, 1);
    const approach = 1 - (1 - travel) ** 2;
    death.x = lerp(death.startX, targetX, approach);
    death.y = lerp(death.startY, targetY, approach);
  }
}
function notePetalDestruction(e) {
  if (!e.destroyed) return;
  const unitKey = e.unitKey ?? String(e.slot), key = effectIdentity("petal", e.owner, unitKey);
  if (!key) return;
  const rendered = renderedScene?.players.find(player => player.id === e.owner)?.ring?.find(petal => petal.key === unitKey),
    previous = petalHp.get(key)?.petal,
    source = rendered || previous || { type: e.petal, rarity: e.rarity, x: e.x, y: e.y,
      key: unitKey, bodyCount: 1, ring: !!PETALS[e.petal]?.egg };
  if (!PETALS[source.type] || !Number.isFinite(source.x) || !Number.isFinite(source.y)) return;
  queuePetalDeath(key, { ...source }, performance.now(), e);
}
function queuePetalDeath(key, petal, now, event) {
  const contact = event.contact;
  const hasContact = Number.isFinite(contact?.x) && Number.isFinite(contact?.y) &&
    Number.isFinite(contact?.radius) && contact.radius > 0;
  const targetX = Number.isFinite(event.x) ? event.x : petal.x,
    targetY = Number.isFinite(event.y) ? event.y : petal.y;
  petalDeaths.set(key, { petal, x: petal.x, y: petal.y,
    startX: petal.x, startY: petal.y, targetX, targetY,
    contact: hasContact ? { ...contact } : null,
    contactOffsetX: hasContact ? targetX - contact.x : 0,
    contactOffsetY: hasContact ? targetY - contact.y : 0,
    radius: petalStats(petal.type, petal.rarity).radius,
    snapshotTick: snapshot?.tick,
    born: now, progress: 0, poseTime: prefs.motion ? 0 : sceneTime });
}
function petalDeath(c, death) {
  if (death.progress >= 1) return;
  const progress = clamp(death.progress, 0, 1);
  c.save();
  try {
    c.translate(death.x, death.y);
    c.globalAlpha *= 1 - progress;
    if (!prefs.motion) {
      const scale = 1 + (MOB_DEATH.scale - 1) * (1 - (1 - progress) ** 2);
      c.scale(scale, scale);
      // 花瓣死亡只做透明/放大；避免在主画布上叠加 blur 造成整帧滤镜开销。
    }
    drawPetal(c, death.petal.type, death.petal.rarity,
      death.poseTime * PLAYER_ART.petalSpinFactor, death.petal);
  } finally {
    c.restore();
  }
}
function visible(id, show) {
  dispatchUI({ type: "visibility", id, show });
}
document.documentElement.style.setProperty("--craft-background", CRAFT_UI.background);
uiStore.subscribe(state => {
  for (const [key, id] of Object.entries(PANEL_IDS)) $(id)?.classList.toggle("hidden", !state.panels[key]);
  for (const [id, show] of Object.entries(state.visibility)) $(id)?.classList.toggle("hidden", !show);
  $("craftPanel").classList.toggle("hidden", !state.panels.craft);
  $("bagTab").classList.toggle("active", !state.panels.craft);
  $("craftTab").classList.toggle("active", state.panels.craft);
  $("connectionText").textContent = state.connectionText;
  $("craftResult").textContent = state.craftResult;
  $("respawnBtn").disabled = state.respawnPending;
  $("craftPreview").textContent = state.craft.preview;
  $("craftInfo").textContent = state.craft.info;
  $("craftBtn").textContent = state.craft.label;
  $("craftBtn").disabled = state.craft.disabled;
  const split = state.craft.targets.length === 2;
  $("craftBtn").classList.toggle("hidden", split);
  $("superCraftActions").classList.toggle("hidden", !split);
  for (const [id, rarity] of [["uniqueCraftBtn", UNIQUE_RARITY], ["eternalCraftBtn", ETERNAL_RARITY]]) {
    const target = state.craft.targets.find(candidate => candidate.targetRarity === rarity);
    $(id).textContent = target?.label || RARITIES[rarity].zh;
    $(id).style.color = target?.countdown ? CRAFT_UI.countdownColor : "";
    $(id).disabled = !target || target.disabled;
  }
});
function toast(text) {
  dispatchUI({ type: "toast", text, expires: performance.now() + CLIENT_TIMING.toastMs });
  const el = document.createElement("div");
  el.className = "toast"; el.textContent = text;
  $("toastArea").append(el);
  setTimeout(() => { el.remove(); dispatchUI({ type: "expireToasts", now: performance.now() }); }, CLIENT_TIMING.toastMs);
}
function sound(kind = "hit") {
  if (!prefs.sound) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    const o = audio.createOscillator(),
      g = audio.createGain();
    o.connect(g);
    g.connect(audio.destination);
    o.type = kind === "hit" ? "sine" : "triangle";
    const now = audio.currentTime;
    o.frequency.setValueAtTime(AUDIO.frequencies[kind] ?? AUDIO.frequencies.hit, now);
    o.frequency.exponentialRampToValueAtTime(
      AUDIO.ramps[kind] ?? AUDIO.ramps.hit,
      now + AUDIO.rampDuration,
    );
    g.gain.setValueAtTime(AUDIO.gain, now);
    g.gain.exponentialRampToValueAtTime(AUDIO.decayGain, now + AUDIO.duration);
    o.start();
    o.stop(now + AUDIO.stopAfter);
  } catch {}
}
function send(data) {
  if (socket?.readyState === WebSocket.OPEN) {
    try { socket.send(JSON.stringify(data)); networkOut++; return true; } catch { return false; }
  }
  return false;
}
const commands = new PendingCommands({
  send, timeoutMs: CLIENT_TIMING.moveTimeoutMs,
  onTimeout: entry => {
    if (entry.command !== "syncProfile") {
      recoveryRequired = true;
      renderCraft();
      toast("操作回执超时，正在同步资料…");
      syncProfile();
    }
  },
});
function syncProfile() {
  const ws = socket;
  requestProfileSync(commands, {
    onSuccess: () => { if (socket === ws) { recoveryRequired = false; renderProfile(); } },
    onFailure: () => {
      if (socket !== ws) return;
      toast("资料同步未完成，正在重新连接…");
      ws?.close(4002, "Profile synchronization failed");
    },
  });
}
function equipmentPending() {
  return ["movePetal", "equip", "swap"].some(command => commands.has(command));
}
function cancelMoves() { commands.cancel(); }
function moveEquipment(from, to) {
  const clearingSlot = to?.bank === "inventory" && from?.bank !== "inventory";
  if (recoveryRequired || equipmentPending() || (uiState.panels.craft && !clearingSlot) ||
      !snapshot?.players.find(p => p.id === myId)?.alive) return Promise.resolve(false);
  return commands.request("movePetal", { from, to }).promise.then(result => result.ok === true);
}
function swapSlot(slot, { keyboard = false } = {}) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= slotsForLevel(profile?.level || 1) ||
      recoveryRequired || !snapshot?.players.find(p => p.id === myId)?.alive) return false;
  const ticket = requestSlotSwap(commands, slot, { keyboard,
    beforeSend: () => ui?.cancel(false, false) });
  if (!ticket) return false;
  if (ticket.sent) ui?.animateSwap?.(slot);
  ticket.promise.then(() => renderProfile());
  return ticket.sent;
}
function toggleInventoryLayout() {
  inventoryExpanded = !inventoryExpanded;
  storage.set("florr-inventory-expanded", String(inventoryExpanded));
  renderInventory();
}
function closeCraft() {
  if (!craftRequest) releaseCraftMaterial();
  visible("craftWindow", false);
}
function togglePanel(name) {
  if (!PANEL_IDS[name]) return;
  const same = uiState.panels[name];
  if (uiState.panels.craft && (name !== "craft" || same) && !craftRequest) releaseCraftMaterial();
  ui?.cancel();
  dispatchUI({ type: "panel", name, open: !same });
  renderCraft();
}
function status(text) {
  dispatchUI({ type: "connection", text });
  visible("connection", true);
  $("startStatus").textContent = text;
}
function connect() {
  if (
    !wanted ||
    (socket &&
      (socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING))
  )
    return;
  clearTimeout(retryTimer);
  status(retryCount ? "正在重新连接花园…" : "正在连接花园…");
  $("startBtn").disabled = true;
  $("startBtn").textContent = "正在进入花园…";
  const ws = new WebSocket(
    `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`,
  );
  socket = ws;
  clearTimeout(connectTimer);
  connectTimer = setTimeout(() => {
    if (socket === ws && (!joined || ws.readyState !== WebSocket.OPEN)) {
      status("连接较慢，正在重试…");
      ws.close();
    }
  }, CLIENT_TIMING.connectTimeoutMs);
  ws.onopen = () => {
    if (socket !== ws) return;
    send({
      type: "join",
      name: ($("nameInput").value.trim() || "小花").slice(0, CLIENT_TIMING.nameMaxLength),
      ...(storage.get("florr-token")
        ? { token: storage.get("florr-token") }
        : {}),
    });
  };
  ws.onmessage = (e) => {
    if (socket !== ws) return;
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    networkIn++;
    handle(msg);
  };
  ws.onclose = (e) => {
    if (socket !== ws) return;
    clearTimeout(connectTimer);
    socket = null;
    dispatchUI({ type: "resetUnique" });
    cancelMoves();
    talentPending = false;
    abandonCraftRequest();
    ui?.cancel();
    keys.clear();
    pointer.attack = pointer.defend = false;
    if (e.code === 4001) {
      wanted = false;
      clearTimeout(retryTimer);
      status("存档已在另一窗口打开，点击重新连接可接管");
      $("startBtn").disabled = false;
      $("startBtn").textContent = "重新进入花园 →";
      return;
    }
    if (wanted) {
      status("连接已断开，正在重连…");
      $("startBtn").disabled = false;
      $("startBtn").textContent = "重新进入花园 →";
      retryTimer = setTimeout(
        connect,
        Math.min(
          CLIENT_TIMING.retryCapMs,
          CLIENT_TIMING.retryBaseMs * 2 ** Math.min(retryCount++, CLIENT_TIMING.retryExponentCap),
        ),
      );
    }
  };
  ws.onerror = () => {
    if (socket === ws) status("暂时无法连接，正在重试…");
  };
}
function handle(m) {
  switch (m.type) {
    case "welcome":
      cancelMoves();
      talentPending = false;
      clearTimeout(connectTimer);
      myId = m.id;
      world = m.world || WORLD;
      snapshotInterval = 1000 / (m.snapshotRate || CLIENT_TIMING.fallbackSnapshotRate);
      timeline.delay = Math.max(CLIENT_TIMING.timelineDelayMin, (snapshotInterval / 1000) * CLIENT_TIMING.timelineDelayFactor);
      previous = snapshot = null;
      effects.reset();
      damageBuckets.clear();
      floaters.length = 0;
      mobDeaths.clear();
      petalDeaths.clear();
      petalHp.clear();
      deadFlowerAngles.clear();
      deadMobIds.clear();
      visibleMobs.clear();
      ui?.cancel();
      if (m.token) storage.set("florr-token", m.token);
      profile = m.profile;
      dispatchUI({ type: "resetUnique" });
      if (m.uniqueState) dispatchUI({ type: "uniqueState", value: m.uniqueState });
      profileRevision++;
      joined = true;
      recoveryRequired = false;
      retryCount = 0;
      visible("connection", false);
      visible("startScreen", false);
      visible("gameHud", true);
      document.body.classList.add("playing");
      $("startBtn").disabled = false;
      storage.set("florr-name", profile.name || $("nameInput").value);
      camera.x = world.spawn.x;
      camera.y = world.spawn.y;
      timeline.reset();
      healthTrails.clear();
      renderedPlayer = renderedScene = null;
      renderProfile();
      toast("欢迎来到花间，向着好奇的方向出发。");
      sound("pickup");
      break;
    case "state":
      previous = snapshot;
      snapshot = m;
      if (
        previous &&
        Number.isFinite(m.time - previous.time) &&
        m.time > previous.time
      )
        snapshotInterval = clamp((m.time - previous.time) * 1000, CLIENT_TIMING.snapshotClampMinMs, CLIENT_TIMING.snapshotClampMaxMs);
      received = performance.now();
      effects.syncSnapshot(snapshot, received);
      timeline.push(snapshot, received);
      if (myId) {
        const p = m.players.find((p) => p.id === myId);
        if (p) {
          visible("deathScreen", !p.alive);
          if (p.alive && !commands.has("respawn")) dispatchUI({ type: "respawn", pending: false });
        }
      }
      break;
    case "commandResult": {
      const owned = commands.receive(m);
      if (!owned) break;
      if (m.uniqueState) dispatchUI({ type: "uniqueState", value: m.uniqueState });
      if (m.ok && ["movePetal", "equip"].includes(m.command) && ui?.pendingMove) ui.pendingMove.acknowledged = true;
      if (m.profile) applyProfile(m.profile);
      if (m.ok && m.command === "craft" && m.result)
        event({ ...m.result, requestId: m.requestId }, true);
      if (!m.ok) toast(m.error?.message || "操作暂时无法完成");
      break;
    }
    case "moveResult": {
      const entry = commands.pending.get(m.requestId);
      if (!entry) break;
      commands.receive({ ...m, command: entry.command });
      if (m.ok && ui?.pendingMove) ui.pendingMove.acknowledged = true;
      if (m.profile) applyProfile(m.profile);
      break;
    }
    case "uniqueState":
      dispatchUI({ type: "uniqueState", value: m });
      renderCraft();
      break;
    case "profile":
      applyProfile(m.profile);
      break;
    case "events":
      for (const e of m.events || []) event(e);
      break;
    case "pong":
      latency = Math.max(0, Date.now() - m.at);
      break;
    case "error":
      if (m.requestId) commands.fail(m.requestId, { message: m.message });
      toast(m.message || "操作暂时无法完成");
      if (!joined) {
        $("startStatus").textContent = m.message;
        $("startBtn").disabled = false;
        $("startBtn").textContent = "重试进入花园 →";
        clearTimeout(connectTimer);
        socket?.close();
      }
      renderCraft();
      break;
  }
}
function burst(x, y, color, n = PARTICLES.burstCount) {
  if (prefs.motion) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU,
      s = PARTICLES.speedMin + Math.random() * (PARTICLES.speedMax - PARTICLES.speedMin);
    particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: PARTICLES.lifeMin + Math.random() * PARTICLES.lifeMax,
      max: 1,
      color,
      r: PARTICLES.radiusMin + Math.random() * (PARTICLES.radiusMax - PARTICLES.radiusMin),
    });
  }
  if (particles.length > PARTICLES.max) particles.splice(0, particles.length - PARTICLES.max);
}
function event(e, modernCraft = false) {
  if (e.type === "dropSpawn") {
    effects.dropSpawn(e, performance.now());
    burst(e.fromX ?? e.x, e.fromY ?? e.y, rarityColor(e.rarity), PARTICLES.dropBurstCount);
  }
  if (e.type === "hit") {
    effects.hit(e, performance.now());
    if (e.kind === "petal") notePetalDestruction(e);
    if (e.kind === "mob" || e.kind === "player")
      healthTrails.noteDamage(`${e.kind}:${e.id}`, e.cause, performance.now());
    if (prefs.damage && e.kind === "mob") addDamageNumber(e);
    if (e.kind === "player" && e.cause !== "poison") sound("hit");
  }
  if (e.type === "kill") {
    queueMobDeath(e);
  }
  if (e.type === "pickup") {
    effects.pickupDrop(e, prefs, performance.now());
    sound("pickup");
  }
  if (e.type === "level" && e.id === myId) {
    toast(`等级提升 · Lv. ${e.level}`);
    if (renderedPlayer)
      burst(renderedPlayer.x, renderedPlayer.y, PARTICLES.levelBurstColor, PARTICLES.levelBurstCount);
    sound("level");
  }
  if (e.type === "death" && e.id === myId) {
    visible("deathScreen", true);
    keys.clear();
  }
  if (e.type === "craft") {
    if (!craftResultMatchesRequest(e, craftRequest)) return;
    // A no-ID legacy result belongs only to the active request. The stored
    // target also distinguishes Eternal from the adjacent Unique rarity.
    const receiptId = e.requestId || craftRequest.requestId;
    if (!receipts.accept(e, receiptId)) return;
    if (!modernCraft && craftRequest?.requestId && !e.requestId) {
      commands.receive({ type: "commandResult", requestId: craftRequest.requestId, command: "craft", ok: true });
    }
    const request = craftRequest;
    const material = request.material;
    const settlement = craftMaterialRemaining(material, e);
    if (settlement && profileRevision === request.profileRevision)
      craftSettlement = { type: material.type, rarity: material.rarity,
        count: Math.max(0, request.freeBefore - settlement.consumed) };
    craftMaterial = null;
    if (settlement) ui?.animateCraftRelease?.(material, settlement.remaining);
    craftRequest = null;
    if (!settlement) {
      recoveryRequired = true;
      syncProfile();
    }
    const text = e.all
      ? "批量合成 " + e.attempts + " 次：成功 " + e.successes + "，失败 " + e.failures
      : e.success
      ? `合成成功！获得${RARITIES[e.rarity]?.zh || ""}${PETALS[e.petal]?.zh || e.petal}`
      : settlement ? `合成未成功，消耗了 ${settlement.consumed} 枚花瓣`
      : "合成未成功，正在同步实际消耗…";
    dispatchUI({ type: "craftResult", text });
    toast(text);
    sound("craft");
    renderCraft();
  }
  if (e.type === "chat") chat(e.name, e.text, e.color);
  if (e.type === "notice") toast(e.text);
}
function chat(name, text, color = null) {
  dispatchUI({ type: "chat", name, text, color, limit: CLIENT_TIMING.chatHistoryMax });
  const row = document.createElement("div"),
    n = document.createElement("strong"),
    t = document.createElement("span");
  n.textContent = name;
  t.textContent = text;
  if (color) row.dataset.color = color;
  row.append(n, t);
  $("chatLog").append(row);
  while ($("chatLog").children.length > CLIENT_TIMING.chatHistoryMax) $("chatLog").firstChild.remove();
  $("chatLog").scrollTop = 1e6;
}
function displayProfile() { return ui?.projectProfile(profile) || profile; }
function freeCount(type, rarity) { return freePetalCount(displayProfile(), type, rarity); }
function applyProfile(next) {
  if (!next) return;
  profile = next; profileRevision++; craftSettlement = null;
  if (!craftRequest && craftMaterial) {
    const available = freeCount(craftMaterial.type, craftMaterial.rarity);
    if (!available) releaseCraftMaterial(0);
    else craftMaterial.count = Math.min(craftMaterial.count, available);
  }
  renderProfile();
}
function icon(c, type, rarity, entity = null) {
  const x = c.getContext("2d");
  c.width = c.height = CLIENT_TIMING.inventoryIconSize;
  x.translate(CLIENT_TIMING.inventoryIconSize / 2, CLIENT_TIMING.inventoryIconSize / 2);
  x.scale(CLIENT_TIMING.inventoryIconScale, CLIENT_TIMING.inventoryIconScale);
  drawPetal(x, type, rarity, 0, entity);
}
function unlockTalent(nodeId) {
  if (!joined || !profile || talentPending || recoveryRequired) return false;
  const node = TALENT_NODES.find((candidate) => candidate.id === nodeId);
  if (!node) return false;
  const state = talentState(profile);
  if (state.unlocked.includes(node.id)) {
    talentPending = requestTalent("refundTalent", node.id);
    if (!talentPending) toast("等待重新连接后再取消天赋");
    return talentPending;
  }
  if (state.available < node.cost ||
      (node.parent !== null && !state.unlocked.includes(node.parent))) return false;
  talentPending = requestTalent("unlockTalent", node.id);
  if (!talentPending) toast("等待重新连接后再解锁天赋");
  return talentPending;
}
function requestTalent(command, node) {
  const ticket = commands.request(command, { node });
  ticket.promise.then(() => { talentPending = false; renderProfile(); });
  return ticket.sent;
}
function renderProfile() {
  if (!profile) return;
  const talents = talentState(profile), info = $("talentInfo");
  if (info) info.textContent = `可用天赋点 ${talents.available} / ${talents.total} · 已用 ${talents.spent} · 生命+${Math.round(talents.healthBonus * 100)}% · 转速+${talents.spinBonus.toFixed(1)} · 冷却-${Math.round(talents.reloadBonus * 100)}% · 延伸+${Math.round(talents.rangeBonus)} · 花瓣生命+${Math.round(talents.petalHealthBonus * 100)}%`;
  $("playerName").textContent = profile.name;
  $("playerLevel").textContent = `Lv. ${profile.level}`;
  $("xpText").textContent = `${profile.xp} / ${xpForLevel(profile.level)} XP`;
  $("xpFill").style.width =
    `${clamp((profile.xp / xpForLevel(profile.level)) * 100, 0, 100)}%`;
  renderInventory();
  renderEquipment();
  renderCraft();
}
function renderEquipment() {
  const profile = displayProfile();
  $("equipment").replaceChildren();
  for (let i = 0; i < slotsForLevel(profile?.level || 1); i++) {
    const p = profile?.loadout?.[i],
      btn = document.createElement("button");
    btn.className = "equip-slot";
    btn.dataset.testid = `equip-slot-${i}`;
    btn.id = `slot-${i}`;
    const idx = document.createElement("span");
    idx.className = "slot-index";
    idx.textContent = i + 1;
    btn.append(idx);
    if (
      p &&
      PETALS[p.type] &&
      Number.isInteger(p.rarity) &&
      RARITIES[p.rarity]
    ) {
      btn.dataset.rarity = p.rarity;
      btn.style.setProperty("--rarity", rarityColor(p.rarity));
      const c = document.createElement("canvas");
      const runtime = renderedPlayer?.petals?.[i] || snapshot?.players?.find(player => player.id === myId)?.petals?.[i];
      icon(c, p.type, p.rarity, runtime?.type === p.type && runtime?.rarity === p.rarity ? runtime : p);
      btn.append(c);
      const n = document.createElement("span");
      n.className = "slot-name";
      n.textContent = PETALS[p.type]?.zh || p.type;
      btn.append(n);
      const dot = document.createElement("i");
      dot.className = "rarity-dot";
      dot.style.background = rarityColor(p.rarity);
      btn.append(dot);
      btn.title = `${RARITIES[p.rarity]?.zh} ${PETALS[p.type]?.zh} · 右键卸下`;
    } else {
      const n = document.createElement("span");
      n.textContent = "＋";
      btn.append(n);
      btn.title = "打开背包，点击花瓣即可装备";
    }
    btn.onclick = () => {
      if (!uiState.panels.inventory || uiState.panels.craft) togglePanel("inventory");
    };
    btn.oncontextmenu = (e) => {
      e.preventDefault();
      moveEquipment({ bank: "main", slot: i }, { bank: "inventory" });
    };
    $("equipment").append(btn);
  }
}
function renderInventory() {
  const profile = displayProfile();
  $("inventoryGrid").replaceChildren();
  for (const [key, count] of Object.entries(profile?.inventory || {}).sort(
    (a, b) => Number(b[0].split(":")[1]) - Number(a[0].split(":")[1]),
  )) {
    if (count <= 0) continue;
    const [type, r] = key.split(":"),
      rarity = Number(r);
    if (
      !r?.trim() ||
      !PETALS[type] ||
      !Number.isInteger(rarity) ||
      !RARITIES[rarity]
    )
      continue;
    const btn = document.createElement("button");
    btn.className = "petal-item";
    btn.dataset.testid = `petal-${type}-${rarity}`;
    btn.dataset.rarity = rarity;
    btn.style.setProperty("--rarity", rarityColor(rarity));
    const stats = petalStats(type, rarity), bonuses = talentState(profile),
      petalHp = stats.hp * (1 + bonuses.petalHealthBonus),
      bodyCount = resolvePetalBodyCount(stats, {}, bonuses),
      bodies = bodyCount > 1 ? `主体 ${bodyCount} · 每主体` : "";
    btn.title = `${RARITIES[rarity]?.zh} · ${PETALS[type].description}\n${bodies}伤害 ${compactStat(stats.damage)} · 耐久 ${compactStat(petalHp)}\n库存 ${count} · 未装备 ${freeCount(type, rarity)}`;
    const c = document.createElement("canvas");
    icon(c, type, rarity);
    const name = document.createElement("span");
    name.className = "petal-name";
    name.textContent = PETALS[type].zh;
    const quality = document.createElement("span");
    quality.className = "petal-quality";
    quality.textContent = RARITIES[rarity].zh;
    const total = document.createElement("span");
    total.className = "petal-count";
    total.textContent = `${freeCount(type, rarity)} / ${count} 枚`;
    const dot = document.createElement("i");
    dot.className = "petal-rarity";
    dot.style.background = rarityColor(rarity);
    btn.append(c, name, quality, total, dot);
    btn.onclick = e => {
      const origin = btn.getBoundingClientRect();
      const rect = { x: origin.x, y: origin.y, w: origin.width, h: origin.height };
      if (uiState.panels.craft) stageCraftMaterial({ type, rarity }, !!e.shiftKey, rect);
      else ui?.equipInventory({ type, rarity }, rect);
    };
    $("inventoryGrid").append(btn);
  }
}
function renderCraft() {
  let preview = "选择材料", info = "未装备总数满5可移入；普通点击最多移入5张，余量不足5时全部移入。Shift 点击移入全部同类同等级材料。",
    disabled = true, label = craftRequest ? "正在合成…" : "合成", targets = [];
  if (craftMaterial) {
    const { type, rarity, count: n, all } = craftMaterial, recipes = craftTargets(rarity), recipe = recipes[0];
    const blocked = !!craftRequest || recoveryRequired || equipmentPending() ||
      socket?.readyState !== WebSocket.OPEN || !snapshot?.players.find(player => player.id === myId)?.alive;
    preview = `${RARITIES[rarity].zh} · ${PETALS[type].zh} × ${n}`;
    disabled = n < 5 || !recipe || blocked;
    if (rarity === SUPER_RARITY) {
      const unique = uniqueCraftStatus(uiState.unique, type);
      info = `唯一：5换1，每种全服1张，取得后保护24小时；保护结束可夺取，原持有者返4枚超级。永恒：成功率 ${Math.round((getCraftRecipe(rarity, ETERNAL_RARITY)?.chance || 0) * 100)}%，失败等概率消耗1/2/3/4枚，可无限合成。Shift 批量，唯一仅合成一次。`;
      targets = recipes.map(target => superCraftTargetState(target, {
        count: n, bulk: all || shiftCraft(), pendingTargetRarity: craftRequest?.targetRarity,
        blocked, unique,
      }));
      label = "选择合成目标";
    } else {
      info = !recipe ? "已达到最高品质" : `5 合 1 · 成功率 ${Math.round(recipe.chance * 100)}% · 失败消耗1/2/3/4枚，各25%。已装备花瓣不参与合成。按住 Shift 点击可全部合成。`;
      label = craftRequest ? "正在合成…" : !recipe ? "已达最高品质"
        : n < 5 ? `还需要 ${5 - n} 枚未装备花瓣`
        : all || shiftCraft() ? `全部合成为${RARITIES[recipe.targetRarity].zh}花瓣` : `合成为${RARITIES[recipe.targetRarity].zh}花瓣`;
    }
  }
  dispatchUI({ type: "craft", value: { preview, info, disabled, label, targets } });
}
function craftAvailable(type, rarity) {
  if (craftRequest?.material.type === type && craftRequest.material.rarity === rarity)
    return craftRequest.freeBefore;
  if (craftSettlement?.type === type && craftSettlement.rarity === rarity)
    return Math.min(freeCount(type, rarity), craftSettlement.count);
  return freeCount(type, rarity);
}
function releaseCraftMaterial(returnCount = craftMaterial?.count || 0) {
  const material = craftMaterial;
  craftMaterial = null;
  if (material) ui?.animateCraftRelease?.(material, Math.min(material.count, Math.max(0, returnCount)));
  renderCraft();
}
function abandonCraftRequest() {
  craftRequest = null;
  craftSettlement = null;
  releaseCraftMaterial();
}
function stageCraftMaterial(petal, all = false, originRect) {
  if (!uiState.panels.craft || recoveryRequired || craftRequest || equipmentPending() || !PETALS[petal?.type] || !RARITIES[petal.rarity] || !craftTargets(petal.rarity).length ||
      !snapshot?.players.find(player => player.id === myId)?.alive) return;
  const available = craftAvailable(petal.type, petal.rarity);
  if (available < 5) return;
  const same = craftMaterial?.type === petal.type && craftMaterial.rarity === petal.rarity;
  const previousCount = same ? craftMaterial.count : 0,
    returning = ui?.craftReturningCount?.(petal.type, petal.rarity) || 0,
    remaining = Math.max(0, available - previousCount - returning),
    nextCount = all ? available : previousCount + Math.min(5, remaining);
  if (!all && remaining === 0) return;
  if (same && nextCount === previousCount && craftMaterial.all === !!all) return;
  if (!same && craftMaterial) releaseCraftMaterial();
  const material = { type: petal.type, rarity: petal.rarity, count: nextCount, all: !!all };
  craftMaterial = material;
  if (nextCount > previousCount) ui?.animateCraftStage?.(material, originRect, nextCount - previousCount);
  else if (nextCount < previousCount) ui?.animateCraftRelease?.(material, previousCount - nextCount);
  dispatchUI({ type: "craftResult", text: "" });
  renderCraft();
}
function toggle(id) {
  const panel = Object.keys(PANEL_IDS).find(key => PANEL_IDS[key] === id);
  visible(id, !(panel ? uiState.panels[panel] : uiState.visibility[id]));
}
function savePrefs() {
  storage.set("florr-settings", JSON.stringify(prefs));
  $("mouseLabel").textContent = `鼠标跟随 · ${prefs.mouse ? "开" : "关"}`;
  for (const [key, id] of Object.entries({
    sound: "soundSetting",
    mouse: "mouseSetting",
    damage: "damageSetting",
    motion: "motionSetting",
  }))
    $(id).checked = prefs[key];
}
$("nameInput").value = storage.get("florr-name") || "小花";
savePrefs();
$("startBtn").onclick = () => {
  wanted = true;
  sound("pickup");
  if (socket?.readyState === WebSocket.OPEN && !joined) {
    send({
      type: "join",
      name: $("nameInput").value.trim() || "小花",
      token: storage.get("florr-token") || undefined,
    });
    $("startStatus").textContent = "正在进入花园…";
  } else connect();
};
$("nameInput").onkeydown = (e) => {
  if (e.key === "Enter") $("startBtn").click();
};
$("reconnectBtn").onclick = () => {
  wanted = true;
  if (socket) {
    socket.close();
    socket = null;
  }
  clearTimeout(retryTimer);
  connect();
};
$("inventoryBtn").onclick = () => togglePanel("inventory");
$("closeInventory").onclick = () => visible("inventoryPanel", false);
$("closeCraft").onclick = closeCraft;
$("talentsBtn").onclick = (e) => {
  e.stopPropagation();
  togglePanel("talents");
};
$("closeTalents").onclick = (e) => {
  e.stopPropagation();
  visible("talentWindow", false);
};
$("closeSettings").onclick = () => visible("settingsModal", false);
$("settingsModal").onclick = (e) => {
  if (e.target === $("settingsModal")) visible("settingsModal", false);
};
$("mouseBtn").onclick = () => {
  prefs.mouse = !prefs.mouse;
  savePrefs();
};
for (const [key, id] of Object.entries({
  sound: "soundSetting",
  mouse: "mouseSetting",
  damage: "damageSetting",
  motion: "motionSetting",
}))
  $(id).onchange = (e) => {
    prefs[key] = e.target.checked;
    savePrefs();
  };
$("bagTab").onclick = () => togglePanel("inventory");
$("craftTab").onclick = () => togglePanel("craft");
function shiftCraft() {
  return keys.has("ShiftLeft") || keys.has("ShiftRight");
}
function requestCraft(all = false, targetRarity) {
  if (!uiState.panels.craft || recoveryRequired || craftRequest || equipmentPending() || !craftMaterial ||
      socket?.readyState !== WebSocket.OPEN || !snapshot?.players.find(player => player.id === myId)?.alive) return;
  const recipe = getCraftRecipe(craftMaterial.rarity, targetRarity ?? craftTargets(craftMaterial.rarity)[0]?.targetRarity);
  if (!recipe || (recipe.unique && !uniqueCraftStatus(uiState.unique, craftMaterial.type).available)) return;
  const bulk = !!(all || shiftCraft() || craftMaterial.all);
  if (bulk) stageCraftMaterial(craftMaterial, true);
  if (!craftMaterial || craftMaterial.count < 5 || craftAvailable(craftMaterial.type, craftMaterial.rarity) < 5) return;
  craftRequest = { material: { ...craftMaterial }, targetRarity: recipe.targetRarity,
    freeBefore: craftAvailable(craftMaterial.type, craftMaterial.rarity), profileRevision };
  const ticket = commands.request("craft", { petal: craftRequest.material.type,
    rarity: craftRequest.material.rarity, targetRarity: craftRequest.targetRarity, all: bulk });
  craftRequest.requestId = ticket.requestId;
  ticket.promise.then(result => {
    if (!result.ok && craftRequest?.requestId === ticket.requestId) {
      abandonCraftRequest();
      if (result.disconnected) toast("等待重新连接后再合成");
    }
  });
  renderCraft();
}
$("craftBtn").onclick = e => requestCraft(!!e.shiftKey);
$("uniqueCraftBtn").onclick = e => requestCraft(!!e.shiftKey, UNIQUE_RARITY);
$("eternalCraftBtn").onclick = e => requestCraft(!!e.shiftKey, ETERNAL_RARITY);
function requestRespawn() {
  if (commands.has("respawn")) return;
  const ticket = commands.request("respawn");
  dispatchUI({ type: "respawn", pending: ticket.sent });
  ticket.promise.then(() => dispatchUI({ type: "respawn", pending: false }));
  if (!ticket.sent) toast("正在重新连接，稍后即可再次盛开");
}
$("respawnBtn").onclick = requestRespawn;
function openChat() {
  if (!joined) return;
  visible("chatForm", true);
  visible("chatBtn", false);
  pointer.attack = pointer.defend = false;
  $("chatInput").focus();
}
function closeChat() {
  $("chatInput").blur();
  visible("chatForm", false);
  visible("chatBtn", true);
}
$("chatBtn").onclick = openChat;
function submitChat(e) {
  e?.preventDefault();
  if (ui?.composing) return;
  const text = $("chatInput").value.trim();
  if (text) send({ type: "chat", text });
  $("chatInput").value = "";
  closeChat();
}
$("chatForm").onsubmit = submitChat;
const MOVEMENT_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
function typing() {
  return ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName) ||
    document.activeElement?.isContentEditable === true;
}
window.addEventListener("keydown", (e) => {
  // Keep Alt from focusing the browser menu; a window blur used to clear all
  // movement keys and made a held direction stop instantly.
  if (joined && !typing() && !e.isComposing &&
      (e.code === "AltLeft" || e.code === "AltRight"))
    e.preventDefault();
  // Movement stays independent of focused UI, including the chat input.
  if (joined && MOVEMENT_KEYS.has(e.code) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    keys.add(e.code);
    if (!typing() && !e.isComposing && e.keyCode !== 229) e.preventDefault();
  }
  if (typing() || e.isComposing || e.keyCode === 229) {
    if (e.key === "Escape" && !e.isComposing) closeChat();
    return;
  }
  if (!joined || e.ctrlKey || e.metaKey || e.altKey) return;
  if (
    [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(
      e.key,
    )
  )
    e.preventDefault();
  keys.add(e.code);
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") renderCraft();
  if (e.repeat) return;
  const numberKey = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (numberKey) {
    e.preventDefault();
    const slot = numberKey[1] === "0" ? 9 : Number(numberKey[1]) - 1;
    swapSlot(slot, { keyboard: true });
    return;
  }
  if (e.code === "KeyZ") togglePanel("inventory");
  if (e.code === "KeyC") togglePanel("craft");
  if (e.code === "KeyX" && !uiState.visibility.chatForm) {
    e.preventDefault();
    togglePanel("talents");
  }
  if (e.code === "KeyM") {
    prefs.mouse = !prefs.mouse;
    savePrefs();
  }
  if (e.code === "Enter") {
    e.preventDefault();
    openChat();
  }
  if (e.code === "Escape") togglePanel("settings");
});
window.addEventListener("keyup", (e) => {
  if (!typing() && (e.code === "AltLeft" || e.code === "AltRight"))
    e.preventDefault();
  keys.delete(e.code);
  if (e.code === "ShiftLeft" || e.code === "ShiftRight") renderCraft();
});
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch") return;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
});
canvas.addEventListener("pointerleave", () => (pointer.active = false));
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") return;
  if (e.button === 0) pointer.attack = true;
  if (e.button === 2) pointer.defend = true;
});
window.addEventListener("pointerup", (e) => {
  if (e.button === 0) pointer.attack = false;
  if (e.button === 2) pointer.defend = false;
});
canvas.oncontextmenu = (e) => e.preventDefault();
window.addEventListener("blur", () => {
  // Do not clear movement keys here: Alt/Alt-Tab can blur the window while a
  // direction is still physically held. Pointer/touch state is still released.
  pointer.attack = pointer.defend = pointer.active = false;
  touch.x = touch.y = 0;
  touch.attack = touch.defend = false;
  $("joystickKnob").style.transform = "";
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pointer.attack = pointer.defend = pointer.active = false;
  }
});
let joyId = null;
function moveJoy(e) {
  const r = $("joystick").getBoundingClientRect(),
    dx = e.clientX - r.left - r.width / 2,
    dy = e.clientY - r.top - r.height / 2,
    len = Math.hypot(dx, dy),
    k = Math.min(1, CLIENT_TIMING.joystickRadius / (len || 1));
  touch.x = (dx * k) / CLIENT_TIMING.joystickRadius;
  touch.y = (dy * k) / CLIENT_TIMING.joystickRadius;
  $("joystickKnob").style.transform = `translate(${dx * k}px,${dy * k}px)`;
}
$("joystick").onpointerdown = (e) => {
  joyId = e.pointerId;
  $("joystick").setPointerCapture(e.pointerId);
  moveJoy(e);
};
$("joystick").onpointermove = (e) => {
  if (e.pointerId === joyId) moveJoy(e);
};
for (const event of ["pointerup", "pointercancel"])
  $("joystick").addEventListener(event, (e) => {
    if (e.pointerId === joyId) {
      joyId = null;
      touch.x = touch.y = 0;
      $("joystickKnob").style.transform = "";
    }
  });
for (const [id, key] of [
  ["touchAttack", "attack"],
  ["touchDefend", "defend"],
]) {
  const el = $(id);
  el.onpointerdown = (e) => {
    el.setPointerCapture(e.pointerId);
    touch[key] = true;
  };
  el.onpointerup = el.onpointercancel = () => (touch[key] = false);
}
function input() {
  let x = 0,
    y = 0;
  if (!uiState.visibility.deathScreen) {
    x =
      Number(keys.has("KeyD") || keys.has("ArrowRight")) -
      Number(keys.has("KeyA") || keys.has("ArrowLeft"));
    y =
      Number(keys.has("KeyS") || keys.has("ArrowDown")) -
      Number(keys.has("KeyW") || keys.has("ArrowUp"));
    if (touch.x || touch.y) {
      x = touch.x;
      y = touch.y;
    } else if (
      !x &&
      !y &&
      prefs.mouse &&
      pointer.active &&
      !ui?.blocksMouseFollow()
    ) {
      const sx = renderedPlayer
          ? renderedPlayer.x - camera.x + width / 2
          : width / 2,
        sy = renderedPlayer
          ? renderedPlayer.y - camera.y + height / 2
          : height / 2,
        dx = pointer.x - sx,
        dy = pointer.y - sy,
        len = Math.hypot(dx, dy);
      const denominator = Math.max(CLIENT_TIMING.mouseFollowSlowRadius, len);
      x = dx / denominator;
      y = dy / denominator;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
  }
  const active =
      !typing() &&
      !uiState.panels.settings &&
      !uiState.visibility.deathScreen,
    stance =
      active &&
      (keys.has("ShiftLeft") ||
        keys.has("ShiftRight") ||
        pointer.defend ||
        touch.defend)
        ? "defend"
        : active && (keys.has("Space") || pointer.attack || touch.attack)
          ? "attack"
          : "neutral";
  return { x, y, stance };
}
setInterval(() => {
  if (joined) {
    const i = input();
    send({ type: "input", ...i });
    $("stanceLabel").textContent =
      i.stance === "attack"
        ? "舒展花瓣 · ATTACK"
        : i.stance === "defend"
          ? "守护花心 · DEFEND"
          : "自在盛开 · NEUTRAL";
  }
}, CLIENT_TIMING.inputSendMs);
setInterval(() => {
  if (joined) send({ type: "ping", at: Date.now() });
}, CLIENT_TIMING.pingMs);
function resize() {
  width = innerWidth;
  height = innerHeight;
  dpr = Math.min(CLIENT_TIMING.dprMax, devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
}
window.addEventListener("resize", resize);
resize();
function ellipse(c, x, y, rx, ry, fill, stroke = SCENE_ART.helperStroke, lw = SCENE_ART.helperWidth) {
  c.beginPath();
  c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = lw;
    c.stroke();
  }
}
function line(c, points, color = SCENE_ART.helperLine, lw = SCENE_ART.helperWidth) {
  c.beginPath();
  c.moveTo(...points[0]);
  for (const p of points.slice(1)) c.lineTo(...p);
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.stroke();
}
function drawPetal(c, type = "basic", rarity = 0, t = 0, entity = null) {
  const model = { ...entity,
    bodyCount: resolvePetalBodyCount(PETALS[type], entity || {}, talentState(profile)) };
  c.save();
  try { c.rotate(t); drawPetalModel(c, type, rarity, t, null, model); }
  finally { c.restore(); }
}
function flower(c, p, t, self = false) {
  c.save();
  c.translate(p.x, p.y);
  const radius = FLOWER_RADIUS, bodyScale = radius / 24;
  ellipse(c, PLAYER_ART.shadowX * bodyScale, PLAYER_ART.shadowY * bodyScale,
    PLAYER_ART.shadowRx * bodyScale, PLAYER_ART.shadowRy * bodyScale,
    PLAYER_ART.shadowColor, null);
  if (p.invulnerable) {
    c.beginPath();
    c.arc(0, 0, radius + PLAYER_ART.invulnerableRadius +
      Math.sin(t * PLAYER_ART.invulnerableSpeed) * PLAYER_ART.invulnerablePulse, 0, TAU);
    c.strokeStyle = PLAYER_ART.invulnerableColor;
    c.lineWidth = PLAYER_ART.invulnerableWidth;
    c.stroke();
  }
  for (const [slot, petal] of (p.ring || []).entries()) {
    if (!petal || petal.ready === false || petal.hp <= 0) continue;
    const flash = effects.flashStrength(
      "petal",
      p.id,
      petal.key ?? String(petal.slot ?? slot),
      frameTime,
    );
    c.save();
    c.translate(petal.x - p.x, petal.y - p.y);
    if ((petal.rarity || 0) > PLAYER_ART.rarityGlowMin) {
      ellipse(c, 0, 0, PLAYER_ART.rarityGlowRadius, PLAYER_ART.rarityGlowRadius,
        `${rarityColor(petal.rarity)}${PLAYER_ART.rarityGlowAlpha}`, null);
    }
    effects.drawFlashed(
      c,
      `petal:${petal.type}`,
      (body) => drawPetal(body, petal.type, petal.rarity,
        t * PLAYER_ART.petalSpinFactor, { ...petal, bodyCount: petal.bodyCount ?? 1 }),
      flash,
      PLAYER_ART.flashBounds,
      effectIdentity("petal", p.id, petal.key ?? String(petal.slot ?? slot)),
    );
    c.restore();
  }
  c.save();
  c.scale(bodyScale, bodyScale);
  const a = p.angle || 0;
  let ex = Math.cos(a) * 2, ey = Math.sin(a) * 2;
  if (self) {
    const dx = pointer.x - (p.x - camera.x + width / 2),
      dy = pointer.y - (p.y - camera.y + height / 2),
      distance = Math.max(radius, Math.hypot(dx, dy));
    ex = pointer.active ? dx / distance * 2 : 0;
    ey = pointer.active ? dy / distance * 2 : 0;
  }
  drawFlowerBody(c, { lookX: ex, lookY: ey, player: p });
  c.restore();
  const status = PLAYER_STATUS,
    barX = -status.width / 2,
    barY = radius + status.offsetY,
    border = status.borderWidth,
    health = healthTrails.sample("player:" + p.id, p.hp, p.maxHp, frameTime, prefs.motion);
  drawStatusBar(c, { x: barX, y: barY, w: status.width, h: status.height }, { ...health, borderWidth: border });
  if (!self) {
    const highestRarity = Number.isInteger(p.highestRarity) ? p.highestRarity
      : (p.petals || []).reduce((highest, petal) =>
        Math.max(highest, Number.isInteger(petal?.rarity) ? petal.rarity : 0), 0);
    const labelY = barY + status.height + status.labelGap,
      level = `lv${p.level ?? 1}`;
    c.textBaseline = "alphabetic";
    c.font = gameFont(status.levelFontSize);
    const nameWidth = Math.max(0, status.width - c.measureText(level).width - border * 2);
    c.textAlign = "right";
    paintText(c, level, barX + status.width, labelY, status.levelFontSize, undefined, rarityColor(highestRarity));
    if (p.name && nameWidth > 0) {
      c.font = gameFont(status.nameFontSize);
      c.textAlign = "left";
      paintText(c, p.name, barX, labelY, status.nameFontSize, nameWidth, status.textColor);
    }
  }
  c.restore();
}
function deadFlower(c, p, angle) {
  const radius = FLOWER_RADIUS, bodyScale = radius / 24;
  c.save();
  try {
    c.translate(p.x, p.y);
    ellipse(c, PLAYER_ART.shadowX * bodyScale, PLAYER_ART.shadowY * bodyScale + 5,
      PLAYER_ART.shadowRx * bodyScale * 1.1, PLAYER_ART.shadowRy * bodyScale * 0.8,
      PLAYER_ART.shadowColor, null);
    c.rotate(angle);
    c.scale(bodyScale, bodyScale);
    drawFlowerBody(c, { dead: true, player: p });
  } finally {
    c.restore();
  }
}
function mob(c, m, t, death = null) {
  const baseDef = MOBS[m.type] || MOBS.ladybug,
    def = (m.egg || m.ally) ? { ...baseDef, color: MOB_ART.eggColor } : baseDef,
    r = m.radius || MOB_BASE_RADIUS;
  c.save();
  c.translate(m.x, m.y);
  if (death) {
    const p = death.progress;
    c.globalAlpha *= 1 - p;
    if (!prefs.motion) {
      const scale = 1 + (MOB_DEATH.scale - 1) * (1 - (1 - p) ** 2);
      c.scale(scale, scale);
    }
  } else for (const circle of mobCircles(m))
    ellipse(c, circle.x - m.x + MOB_ART.shadowOffsetX,
      circle.y - m.y + circle.radius * MOB_ART.shadowOffsetYFactor,
      circle.radius * MOB_ART.shadowRxFactor, circle.radius * MOB_ART.shadowRyFactor,
      MOB_ART.shadowColor, null);
  c.save();
  if (m.segments?.length) {
    const flash = death ? death.flash * (1 - death.progress) : effects.flashStrength("mob", m.id, undefined, frameTime);
    for (let index = m.segments.length - 1; index >= 0; index--) {
      const circle = m.segments[index];
      c.save();
      c.translate(circle.x - m.x, circle.y - m.y);
      c.rotate((circle.angle || 0) + Math.PI);
      c.scale(circle.radius / 24, circle.radius / 24);
      effects.drawFlashed(c, index === 0 ? "mob:centipede:head" : "mob:centipede:body",
        body => drawMobModel(body, { ...m, partIndex: index, partCount: m.segments.length }, t, def), flash,
        MOB_ART.flashBounds);
      c.restore();
    }
  } else {
  // Models face local -X; movement angles point along local +X.
  c.rotate((m.angle || 0) + Math.PI);
  const s = r / 24;
  c.scale(s, s);
  effects.drawFlashed(
    c,
    `mob:${m.type}`,
    (body) => drawMobModel(body, m, t, def),
    death ? death.flash * (1 - death.progress) : effects.flashStrength("mob", m.id, undefined, frameTime),
    MOB_ART.flashBounds,
    effectIdentity("mob", m.id),
  );
  }
  c.restore();
  if (death) { c.restore(); return; }
  const status = MOB_STATUS,
    barWidth = Math.min(status.maxWidth,
      Math.max(status.minWidth, r * 2 * status.radiusWidthScale)),
    barX = -barWidth / 2,
    barY = r + status.offsetY + r * status.offsetYScale,
    health = healthTrails.sample("mob:" + m.id, m.hp, m.maxHp, frameTime, prefs.motion);
  drawStatusBar(c, { x: barX, y: barY, w: barWidth, h: status.height }, { ...health, borderWidth: status.borderWidth });
  if (!showMobLabel(m)) { c.restore(); return; }
  const nameY = barY - status.labelGap,
    levelY = barY + status.height + status.levelGap,
    level = RARITIES[m.rarity ?? 0]?.zh || RARITIES[0].zh,
    dpsText = MOBS[m.type]?.training && Number.isFinite(m.dps)
      ? `DPS ${compactStat(m.dps)}` : "";
  c.textBaseline = "alphabetic";
  c.font = gameFont(status.levelFontSize);
  const nameWidth = Math.max(0, barWidth - status.borderWidth * 2);
  c.textAlign = "right";
  paintText(c, level, barX + barWidth, levelY, status.levelFontSize, undefined, rarityColor(m.rarity));
  if (nameWidth > 0) {
    c.font = gameFont(status.nameFontSize); c.textAlign = "left";
    paintText(c, def.zh, barX, nameY, status.nameFontSize, nameWidth, status.textColor);
  }
  if (dpsText) {
    c.font = gameFont(status.dpsFontSize);
    c.textAlign = "center";
    paintText(c, dpsText, barX + barWidth / 2, levelY + status.dpsGap,
      status.dpsFontSize, undefined, status.dpsColor);
  }
  c.restore();
}
const rand = (n) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
function terrain(t) {
  ctx.fillStyle = SCENE_ART.base;
  ctx.fillRect(0, 0, width, height);
  const left = camera.x - width / 2,
    top = camera.y - height / 2;
  for (const b of world.biomes) {
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x - left, b.y - top, b.w, b.h);
  }
  ctx.save();
  ctx.translate(-left, -top);
  ctx.strokeStyle = SCENE_ART.gridColor;
  ctx.lineWidth = SCENE_ART.gridWidth;
  const grid = SCENE_ART.gridSize;
  ctx.beginPath();
  for (let x = Math.floor(left / grid) * grid; x < left + width; x += grid) {
    ctx.moveTo(x, top);
    ctx.lineTo(x, top + height);
  }
  for (let y = Math.floor(top / grid) * grid; y < top + height; y += grid) {
    ctx.moveTo(left, y);
    ctx.lineTo(left + width, y);
  }
  ctx.stroke();
  for (let gx = Math.floor(left / SCENE_ART.detailCell) - 1; gx < (left + width) / SCENE_ART.detailCell + 1; gx++)
    for (
      let gy = Math.floor(top / SCENE_ART.detailCell) - 1;
      gy < (top + height) / SCENE_ART.detailCell + 1;
      gy++
    ) {
      const seed = gx * SCENE_ART.detailSeedX + gy * SCENE_ART.detailSeedY,
        x = gx * SCENE_ART.detailCell + rand(seed) * SCENE_ART.detailOffset,
        y = gy * SCENE_ART.detailCell + rand(seed + 1) * SCENE_ART.detailOffset,
        biome =
          world.biomes.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) ||
          world.biomes[0];
      ctx.save();
      ctx.translate(x, y);
      const n = rand(seed + 2);
      if (drawExpandedBiomeDetail(ctx, biome, 0, 0, n)) { ctx.restore(); continue; }
      if (n < SCENE_ART.grassThreshold) {
        const sway = prefs.motion ? 0 : Math.sin(t + seed) * SCENE_ART.detailSway;
        ctx.strokeStyle = biome.dark + SCENE_ART.grassAlpha;
        ctx.lineWidth = SCENE_ART.grassWidth;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(i * 4 - 4, 4);
          ctx.quadraticCurveTo(
            i * 4 - 7 + sway,
            -3,
            i * 6 - 8 + sway,
            -8 - (i % 2) * 4,
          );
          ctx.stroke();
        }
      } else if (n < SCENE_ART.rockThreshold) {
        ellipse(
          ctx,
          0,
          1,
          5 + rand(seed) * 5,
          3 + rand(seed + 3) * 3,
          biome.dark + SCENE_ART.rockAlpha,
          null,
        );
        ellipse(ctx, -1, -1, 3, 1, SCENE_ART.rockHighlight, null);
      } else if (n < SCENE_ART.flowerThreshold) {
        ctx.strokeStyle = biome.dark + SCENE_ART.flowerAlpha;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, 4);
        ctx.lineTo(0, -3);
        ctx.stroke();
        for (let i = 0; i < 5; i++) {
          const a = (i * TAU) / 5;
          ellipse(
            ctx,
            Math.cos(a) * 3,
            Math.sin(a) * 3 - 4,
            2.3,
            2.3,
            n < SCENE_ART.flowerPaleThreshold ? SCENE_ART.flowerPale : SCENE_ART.flowerPink,
            null,
          );
        }
        ellipse(ctx, 0, -4, 1.8, 1.8, SCENE_ART.flowerCenter, null);
      } else if (n > SCENE_ART.bushThreshold) {
        ellipse(ctx, 0, 0, 13, 7, biome.dark + SCENE_ART.bushAlpha, null);
        ellipse(ctx, -5, -3, 7, 6, biome.dark + SCENE_ART.bushAlpha, null);
      }
      ctx.restore();
    }
  ctx.strokeStyle = SCENE_ART.borderColor;
  ctx.lineWidth = SCENE_ART.borderWidth;
  ctx.strokeRect(0, 0, world.width, world.height);
  ctx.restore();
}
const demoMobs = [
  { type: "ladybug", x: 365, y: 1850 },
  { type: "ladybug", x: 1120, y: 2230 },
  { type: "bee", x: 1180, y: 1930 },
  { type: "ant", x: 420, y: 2390 },
  { type: "beetle", x: 1270, y: 2370 },
  { type: "spider", x: 180, y: 2100 },
  { type: "cactus", x: 1000, y: 1760 },
  { type: "scorpion", x: 1390, y: 2090 },
  { type: "queen", x: 160, y: 1760 },
];
function demo(t) {
  const players = [
    {
      x: 720,
      y: 2100,
      name: "",
      hp: 100,
      maxHp: 100,
      angle: 0.4,
      ring: Array.from({ length: 5 }, (_, i) => {
        const a = t * 0.5 + (i * TAU) / 5;
        return {
          type: ["basic", "rose", "leaf", "basic", "light"][i],
          rarity: 0,
          x: 720 + Math.cos(a) * 75,
          y: 2100 + Math.sin(a) * 75,
          hp: 20,
          ready: true,
        };
      }),
    },
    {
      x: 260,
      y: 2250,
      name: "",
      hp: 100,
      maxHp: 100,
      angle: -0.7,
      ring: Array.from({ length: 5 }, (_, i) => {
        const a = -t * 0.5 + (i * TAU) / 5;
        return {
          type: "basic",
          x: 260 + Math.cos(a) * 65,
          y: 2250 + Math.sin(a) * 65,
          hp: 20,
          ready: true,
        };
      }),
    },
  ];
  for (const m of demoMobs)
    mob(
      ctx,
      {
        ...m,
        x: m.x + Math.sin(t * 0.22 + m.x) * 12,
        y: m.y + Math.cos(t * 0.3 + m.y) * 10,
        radius: MOB_BASE_RADIUS,
        hp: MOBS[m.type].hp,
        maxHp: MOBS[m.type].hp,
        rarity: 0,
        angle: Math.sin(m.x) * 3,
      },
      t,
    );
  for (const p of players) flower(ctx, p, t);
}
function drawMini() {
  if (!joined || !renderedScene) return;
  const c = mini,
    art = MINIMAP_ART.dom,
    w = art.size,
    h = art.size;
  c.clearRect(0, 0, w, h);
  c.save();
  c.beginPath();
  c.rect(art.clipInset, art.clipInset, art.clipSize, art.clipSize);
  c.clip();
  c.fillStyle = UI_PALETTE.mapBackground;
  c.fillRect(0, 0, w, h);
  const scale = Math.min(art.scaleArea / world.width, art.scaleArea / world.height),
    ox = art.center - (world.width * scale) / 2,
    oy = art.center - (world.height * scale) / 2;
  for (const b of world.biomes) {
    c.fillStyle = b.color;
    c.fillRect(ox + b.x * scale, oy + b.y * scale, b.w * scale, b.h * scale);
  }
  c.strokeStyle = UI_PALETTE.mapBorder;
  c.lineWidth = art.borderWidth;
  for (let i = 0; i < art.size; i += art.gridStep) {
    line(
      c,
      [
        [i, 0],
        [i, art.size],
      ],
      UI_PALETTE.mapGrid,
      art.gridWidth,
    );
    line(
      c,
      [
        [0, i],
        [art.size, i],
      ],
      UI_PALETTE.mapGrid,
      art.gridWidth,
    );
  }
  for (const m of renderedScene.mobs)
    ellipse(
      c,
      ox + m.x * scale,
      oy + m.y * scale,
      MOBS[m.type]?.boss ? art.bossRadius : art.mobRadius,
      MOBS[m.type]?.boss ? art.bossRadius : art.mobRadius,
      MOBS[m.type]?.boss ? UI_PALETTE.mapBoss : UI_PALETTE.mapMob,
      null,
    );
  for (const p of renderedScene.players) {
    if (!p.alive) continue;
    const x = ox + p.x * scale,
      y = oy + p.y * scale;
    ellipse(
      c,
      x,
      y,
      p.id === myId ? art.selfRadius : art.playerRadius,
      p.id === myId ? art.selfRadius : art.playerRadius,
      p.id === myId ? UI_PALETTE.mapPlayer : UI_PALETTE.mapOther,
      UI_PALETTE.mapStroke,
      art.strokeWidth,
    );
    if (p.id === myId) {
      c.beginPath();
      c.arc(x, y, art.selfRingRadius, 0, TAU);
      c.strokeStyle = UI_PALETTE.mapSelfRing;
      c.lineWidth = art.selfRingWidth;
      c.stroke();
    }
  }
  c.restore();
}
function hud() {
  if (!renderedPlayer) return;
  const p = renderedPlayer;
  $("healthFill").style.width = `${clamp((p.hp / p.maxHp) * 100, 0, 100)}%`;
  $("healthText").textContent = `${Math.ceil(p.hp)} / ${Math.round(p.maxHp)}`;
  $("healthFill").style.background = STATUS_BAR_STYLE.healthColor;
  $("onlineText").textContent = `● ${snapshot?.online ?? 1} 在线`;
  $("latency").textContent = `${latency || "—"} ms`;
  $("coords").textContent = `${Math.round(p.x)}, ${Math.round(p.y)}`;
  const b = world.biomes.find((b) => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h);
  $("biomeLabel").textContent = b?.name || "花园";
}
function frame(now) {
  const dt = Math.min(CLIENT_TIMING.maxFrameDt, (now - (frameTime || now)) / 1000);
  frameTime = now;
  sceneTime += dt;
  frameCount++;
  fps = lerp(fps, 1 / (dt || 1 / CLIENT_TIMING.fallbackFps), CLIENT_TIMING.fpsSmoothing);
  const t = prefs.motion ? 0 : sceneTime;
  let players = [],
    mobs = [],
    drops = [];
  if (joined && snapshot) {
    const scene = timeline.sample(now);
    renderedScene = scene;
    players = scene.players;
    for (const player of players) {
      if (player.alive) deadFlowerAngles.delete(player.id);
      else if (!deadFlowerAngles.has(player.id))
        deadFlowerAngles.set(player.id, Math.random() * TAU);
    }
    for (const [id, until] of deadMobIds) if (now >= until && !scene.mobs.some(m => m.id === id)) deadMobIds.delete(id);
    for (const [id, death] of mobDeaths) {
      death.progress = clamp((now - death.born) / MOB_DEATH.duration, 0, 1);
      if (death.progress >= 1) mobDeaths.delete(id);
    }
    mobs = scene.mobs.filter(m => !deadMobIds.has(m.id));
    scene.mobs = mobs;
    visibleMobs.clear();
    for (const m of mobs) visibleMobs.set(m.id, m);
    drops = effects.getDrops(now);
    // Ring entries share authoritative soft-contact motion and timeline sampling.
    // Do not project sampled overlaps away on the client.
    const selfIndex = players.findIndex((p) => p.id === myId),
      selfPlayer = players[selfIndex];
    if (selfPlayer && renderedPlayer && selfPlayer.id === renderedPlayer.id &&
        selfPlayer.alive === renderedPlayer.alive && CLIENT_TIMING.selfPositionTimeMs > 0 &&
        Math.hypot(selfPlayer.x - renderedPlayer.x, selfPlayer.y - renderedPlayer.y) <= CLIENT_TIMING.selfPositionSnapDistance) {
      const k = 1 - Math.exp(-dt * 1000 / CLIENT_TIMING.selfPositionTimeMs),
        x = lerp(renderedPlayer.x, selfPlayer.x, k),
        y = lerp(renderedPlayer.y, selfPlayer.y, k),
        offsetX = x - selfPlayer.x,
        offsetY = y - selfPlayer.y;
      // 主体和整环共用显示平移，保留花瓣相对主体的原采样位移，不另加追赶或公转平滑。
      players[selfIndex] = { ...selfPlayer, x, y,
        ring: (selfPlayer.ring || []).map(petal => ({ ...petal,
          x: petal.x + offsetX, y: petal.y + offsetY })) };
    }
    // 缓存实际可见位置，让破壳/死亡残影仍从当前显示位置衔接至权威接触点。
    updatePetalDeaths(players, now);
    renderedPlayer = players[selfIndex] || renderedPlayer;
    if (renderedPlayer) {
      camera.x = renderedPlayer.x;
      camera.y = renderedPlayer.y;
    }
  } else {
    camera.x = CLIENT_TIMING.demoCamera.x + Math.sin(t * CLIENT_TIMING.demoCamera.speedX) * CLIENT_TIMING.demoCamera.swayX;
    camera.y = CLIENT_TIMING.demoCamera.y + Math.cos(t * CLIENT_TIMING.demoCamera.speedY) * CLIENT_TIMING.demoCamera.swayY;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  terrain(t);
  ctx.save();
  ctx.translate(width / 2 - camera.x, height / 2 - camera.y);
  if (!joined) demo(t);
  else {
    for (const d of drops) {
      const pose = effects.dropPose(d, effects.worldNow(now), prefs);
      ctx.save();
      ctx.translate(pose.x, pose.y);
      const color = rarityColor(d.rarity);
      ellipse(ctx, 0, PARTICLES.pickupGlowY, PARTICLES.pickupRarityGlow,
        PARTICLES.pickupRarityGlowRy, color + PARTICLES.pickupGlowAlpha, null);
      ctx.rotate(pose.angle);
      ctx.scale(pose.scale, pose.scale);
      const bodyCount = resolvePetalBodyCount(PETALS[d.type], d, talentState(profile));
      effects.drawCard(ctx, `${d.type}:${d.rarity ?? 0}:${bodyCount}`, color,
        body => drawPetal(body, d.type, d.rarity, 0, { ...d, bodyCount }));
      ctx.restore();
    }
    // Pickup cards belong below every flower, including their petals.
    for (const flight of effects.getPickupFlights(renderedPlayer, now, prefs)) {
      ctx.save();
      ctx.globalAlpha = flight.alpha;
      ctx.translate(flight.x, flight.y);
      ctx.rotate(flight.angle);
      ctx.scale(flight.scale, flight.scale);
      const bodyCount = resolvePetalBodyCount(PETALS[flight.type], flight, talentState(profile));
      effects.drawCard(ctx, `${flight.type}:${flight.rarity ?? 0}:${bodyCount}`, rarityColor(flight.rarity),
        body => drawPetal(body, flight.type, flight.rarity, 0, { ...flight, bodyCount }));
      ctx.restore();
    }
    const entities = [
      ...mobs.map((m) => ({ kind: "mob", e: m })),
      ...[...mobDeaths.values()].map(death => ({ kind: "mob-death", e: death.model, death })),
      ...[...petalDeaths.values()].map(death => ({ kind: "petal-death", e: death })),
      ...players.filter((p) => p.alive).map((p) => ({ kind: "flower", e: p })),
      ...players.filter((p) => !p.alive).map((p) => ({ kind: "dead-flower", e: p })),
    ]
      .map((entry) => ({ ...entry, layer: renderLayer(entry.kind, entry.e) }))
      .sort((a, b) => a.layer - b.layer || a.e.y - b.e.y);
    for (const { kind, e, death } of entities) {
      const bodyReach = e.segments?.reduce((reach, circle) => Math.max(reach,
        Math.hypot(circle.x - e.x, circle.y - e.y) + circle.radius * 2), 0) || 0;
      const margin = Math.max(kind === "mob-death"
        ? Math.max(CLIENT_TIMING.cullMargin, e.radius * CLIENT_TIMING.cullRadiusFactor)
        : CLIENT_TIMING.cullMargin + (e.radius || 0),
        bodyReach * (kind === "mob-death" ? MOB_DEATH.scale : 1));
      if (
        Math.abs(e.x - camera.x) > width / 2 + margin ||
        Math.abs(e.y - camera.y) > height / 2 + margin
      )
        continue;
      if (kind === "mob-death") mob(ctx, e, death.poseTime, death);
      else if (kind === "petal-death") petalDeath(ctx, e);
      else if (kind === "dead-flower") deadFlower(ctx, e, deadFlowerAngles.get(e.id) || 0);
      else if (kind === "mob") mob(ctx, e, t);
      else flower(ctx, e, t, e.id === myId);
    }
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 1 - dt * PARTICLES.drag;
    p.vy *= 1 - dt * PARTICLES.drag;
    ctx.globalAlpha = Math.min(1, p.life * PARTICLES.fade);
    ellipse(ctx, p.x, p.y, p.r * p.life, p.r * p.life, p.color, null);
  }
  ctx.globalAlpha = 1;
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life = DAMAGE_TEXT.duration / 1000 - (now - f.born) / 1000;
    if (f.life <= 0) {
      floaters.splice(i, 1);
      if (damageBuckets.get(f.key) === f) damageBuckets.delete(f.key);
      continue;
    }
    const age = (now - f.born) / 1000;
    const x = f.x + f.vx * age;
    const y = f.y + f.vy * age + 0.5 * DAMAGE_TEXT.gravity * age * age;
    const fade = clamp(1 - f.life / (DAMAGE_TEXT.duration / 1000 * 0.4), 0, 1);
    const scale = 1 + (DAMAGE_TEXT.fadeScale - 1) * fade;
    const fontSize = clamp(DAMAGE_TEXT.fontMin + DAMAGE_TEXT.fontGain * Math.log2(1 + f.value), DAMAGE_TEXT.fontMin, DAMAGE_TEXT.fontMax);
    ctx.globalAlpha = 1 - fade;
    ctx.font = gameFont(fontSize * scale);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    paintText(ctx, f.text, x, y, fontSize * scale, undefined, f.color);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  if (now - lastHud > CLIENT_TIMING.hudRefreshMs) {
    hud();
    if (uiState.panels.craft && craftMaterial?.rarity === SUPER_RARITY) renderCraft();
    lastHud = now;
  }
  if (now - lastMini > CLIENT_TIMING.minimapRefreshMs) {
    drawMini();
    lastMini = now;
  }
  ui?.draw(ctx, width, height, now);
  requestAnimationFrame(frame);
}
ui = new CanvasUI({
  canvas,
  drawPetal,
  getState: () => ({
    joined,
    profile: displayProfile(),
    authoritativeProfile: profile,
    recoveryRequired,
    ui: uiState,
    renderedScene,
    talentPending,
    craftMaterial,
    craftAvailable: craftRequest ? { type: craftRequest.material.type, rarity: craftRequest.material.rarity, count: craftRequest.freeBefore } : craftSettlement,
    craftMode: uiState.panels.craft,
    craftPending: craftRequest !== null,
    prefs,
    world,
    snapshot,
    id: myId,
    player: renderedPlayer || snapshot?.players.find((p) => p.id === myId),
    // Same eye/mouth offset the world flower uses for self; HUD avatar copies it.
    hudLook: (() => {
      const p = renderedPlayer || snapshot?.players.find((candidate) => candidate.id === myId);
      if (!p) return null;
      let ex = 0, ey = 0;
      if (pointer.active) {
        const dx = pointer.x - (p.x - camera.x + width / 2),
          dy = pointer.y - (p.y - camera.y + height / 2),
          distance = Math.max(FLOWER_RADIUS, Math.hypot(dx, dy));
        ex = (dx / distance) * 2;
        ey = (dy / distance) * 2;
      }
      return { x: ex, y: ey };
    })(),
    dead:
      !!snapshot?.players.find((p) => p.id === myId) &&
      !snapshot.players.find((p) => p.id === myId).alive,
    connected: socket?.readyState === WebSocket.OPEN,
    inventoryExpanded,
    profileRevision,
    latency,
    touch,
    coarse:
      matchMedia("(pointer: coarse)").matches ||
      (width < UI_BREAKPOINTS.mobileWidth && navigator.maxTouchPoints > 0),
  }),
  actions: {
    click: id => ({
      closeInventory: () => visible("inventoryPanel", false), closeCraft,
      closeTalents: () => visible("talentWindow", false), closeSettings: () => visible("settingsModal", false),
      chatBtn: openChat, respawnBtn: requestRespawn,
      reconnectBtn: () => { wanted = true; socket?.close(); socket = null; clearTimeout(retryTimer); connect(); },
    })[id]?.(),
    submitChat,
    displayChanged: renderProfile,
    settingsPage: page => dispatchUI({ type: "settingsPage", page }),
    craft: requestCraft,
    unlockTalent,
    togglePanel,
    toggleInventoryLayout,
    stageCraft: stageCraftMaterial,
    releaseCraft: () => { if (uiState.panels.craft && !craftRequest) releaseCraftMaterial(); },
    freeCount,
    move: moveEquipment,
    swapSlot,
    openInventory: () => { if (!uiState.panels.inventory || uiState.panels.craft) togglePanel("inventory"); },
    openChat,
    closeChat,
    setting: (key) => {
      prefs[key] = !prefs[key];
      savePrefs();
    },
    trackPointer: (p) => {
      pointer.x = p.x;
      pointer.y = p.y;
      pointer.active = true;
    },
    clearPointer: (forgetPosition = false) => {
      pointer.attack = pointer.defend = false;
      if (forgetPosition) pointer.active = false;
    },
    touch: (key, value) => {
      if (key === "joystick") {
        touch.x = value.x;
        touch.y = value.y;
      } else touch[key] = value;
    },
  },
});
requestAnimationFrame(frame);
window.__florrDebug = {
  get ring() {
    return (renderedScene?.players || []).flatMap(player => (player.ring || []).map(petal => ({
      ...petal, owner: player.id,
      flashIdentity: effectIdentity("petal", player.id, petal.key),
      flashStrength: effects.flashStrength("petal", player.id, petal.key, performance.now()),
    })));
  },
  get uiState() { return uiState; },
  get pendingCommands() { return [...commands.pending.values()].map(({ requestId, command }) => ({ requestId, command })); },
  get renderedScene() {
    return renderedScene;
  },
  get smoothing() {
    return { ...timeline.stats, delay: timeline.delay };
  },
  get effects() {
    const now = performance.now(),
      time = effects.worldNow(now);
    return {
      worldTime: time,
      drops: effects
        .getDrops(now)
        .map((d) => ({ ...d, pose: effects.dropPose(d, time, prefs) })),
      flashes: [...effects.flashes.keys()],
      cachedLayers: effects.layers.size,
    };
  },
  get ui() {
    return ui;
  },
  get hitRegions() {
    return ui.hitRegions;
  },
  get state() {
    return {
      joined,
      connected: socket?.readyState === WebSocket.OPEN,
      id: myId,
      snapshot,
      renderedScene,
      profile: displayProfile(),
      authoritativeProfile: profile,
      ui: uiState,
      craftMaterial,
    craftAvailable: craftRequest ? { type: craftRequest.material.type, rarity: craftRequest.material.rarity, count: craftRequest.freeBefore } : craftSettlement,
      prefs: { ...prefs },
      input: input(),
      connection: socket?.readyState ?? 3,
    };
  },
  get player() {
    return (
      renderedPlayer || snapshot?.players?.find((p) => p.id === myId) || null
    );
  },
  get metrics() {
    return {
      fps: Math.round(fps),
      frames: frameCount,
      particles: particles.length,
      networkIn,
      networkOut,
      latency,
      canvas: { width, height, dpr },
      entities: snapshot
        ? {
            players: snapshot.players.length,
            mobs: snapshot.mobs.length,
            drops: snapshot.drops.length,
          }
        : null,
    };
  },
  get catalog() {
    return { RARITIES, PETALS, MOBS, WORLD, CRAFT_CHANCE };
  },
  get camera() {
    return { ...camera };
  },
  disconnect() {
    socket?.close();
  },
  reconnect() {
    wanted = true;
    if (socket) {
      socket.close();
      socket = null;
    }
    clearTimeout(retryTimer);
    connect();
  },
  send,
  freeCount,
};
// Content uses asynchronous module discovery: expose the start action only when ready.
$("startBtn").disabled = false;
