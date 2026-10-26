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
import { projectPetalOutside } from "/shared/petal-physics.js";
import { FLOWER_RADIUS } from "/shared/balance.js";
import { CanvasUI } from "/canvas-ui.js";
import { SnapshotBuffer } from "/snapshot-buffer.js";
import { GameEffects, drawDropCard } from "/game-effects.js";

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
let profileRevision = 0, moveSequence = 0;
const pendingMoves = new Map();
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
  selected = null,
  craftMode = false,
  craftPending = false;
let width = innerWidth,
  height = innerHeight,
  dpr = 1,
  frameTime = 0,
  frameCount = 0,
  fps = 60,
  lastHud = 0,
  lastMini = 0,
  latency = 0,
  networkIn = 0,
  networkOut = 0;
const camera = { x: 720, y: 2100 },
  keys = new Set(),
  pointer = { x: 0, y: 0, active: false, attack: false, defend: false },
  touch = { x: 0, y: 0, attack: false, defend: false },
  particles = [],
  floaters = [],
  recent = [];
let audio = null,
  renderedPlayer = null,
  sceneTime = 0,
  snapshotInterval = 100;
let ui = null,
  renderedScene = null;
const timeline = new SnapshotBuffer();
const effects = new GameEffects();
const DAMAGE_TEXT = Object.freeze({
  mergeWindow: 200,
  duration: 1000,
  fontMin: 6,
  fontMax: 30,
  fontGain: 1.5,
  speedMin: 190,
  speedMax: 230,
  angleDegrees: 20,
  gravity: 480,
  fadeScale: 1.3,
  physical: "#df504a",
  poison: "#a665d8",
});
const damageBuckets = new Map();
function addDamageNumber(e) {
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
    f = { key, born: now, value: 0, x: e.x, y: e.y,
      vx: Math.sin(angle) * speed, vy: -Math.cos(angle) * speed,
      life: DAMAGE_TEXT.duration / 1000, color: DAMAGE_TEXT[type] };
    damageBuckets.set(key, f);
    floaters.push(f);
  }
  f.value += damage;
  f.text = String(f.value < 1 ? Number(f.value.toFixed(2)) : Math.round(f.value));
}
const MOB_DEATH = Object.freeze({ duration: 240, scale: 1.45, blur: 1.2 });
const mobDeaths = new Map(), deadMobIds = new Map(), visibleMobs = new Map();
function queueMobDeath(e) {
  const now = performance.now();
  let source = visibleMobs.get(e.id) || snapshot?.mobs.find(m => m.id === e.id);
  if (!source && !e.id) {
    let nearest = Infinity;
    for (const m of visibleMobs.values()) {
      if (m.type !== e.mob || m.rarity !== e.rarity || deadMobIds.has(m.id)) continue;
      const distance = Math.hypot(m.x - e.x, m.y - e.y);
      if (distance <= Math.max(64, m.radius * 2) && distance < nearest) {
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
    radius: source?.radius ?? e.radius ?? MOBS[type].radius,
    angle: source?.angle ?? e.angle ?? 0 };
  mobDeaths.set(id, { model, born: now, progress: 0,
    poseTime: prefs.motion ? 0 : sceneTime,
    flash: effects.flashStrength("mob", id, undefined, now) });
  deadMobIds.set(id, now + 2000);
}
function visible(el, show) {
  $(el).classList.toggle("hidden", !show);
}
function toast(text) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  $("toastArea").append(el);
  setTimeout(() => el.remove(), 3500);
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
    o.frequency.setValueAtTime(
      kind === "level"
        ? 660
        : kind === "pickup"
          ? 880
          : kind === "craft"
            ? 520
            : 180,
      now,
    );
    o.frequency.exponentialRampToValueAtTime(
      kind === "level" ? 1320 : kind === "pickup" ? 1100 : 80,
      now + 0.15,
    );
    g.gain.setValueAtTime(0.045, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    o.start();
    o.stop(now + 0.21);
  } catch {}
}
function send(data) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(data));
    networkOut++;
    return true;
  }
  return false;
}
function finishMove(requestId, ok) {
  const pending = pendingMoves.get(requestId);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingMoves.delete(requestId);
  pending.resolve(ok);
}
function cancelMoves() {
  for (const id of pendingMoves.keys()) finishMove(id, false);
}
function moveEquipment(from, to) {
  if (pendingMoves.size || craftMode || !snapshot?.players.find(p => p.id === myId)?.alive)
    return Promise.resolve(false);
  const requestId = "move-" + Date.now() + "-" + (++moveSequence);
  return new Promise(resolve => {
    const timer = setTimeout(() => finishMove(requestId, false), 8000);
    pendingMoves.set(requestId, { resolve, timer });
    if (!send({ type: "movePetal", from, to, requestId })) finishMove(requestId, false);
  });
}
function toggleInventoryLayout() {
  inventoryExpanded = !inventoryExpanded;
  storage.set("florr-inventory-expanded", String(inventoryExpanded));
  renderInventory();
}
function closeCraft() {
  visible("craftWindow", false);
  visible("craftPanel", false);
  craftMode = false;
}
function togglePanel(name) {
  const ids = { inventory: "inventoryPanel", craft: "craftWindow", settings: "settingsModal" };
  const id = ids[name];
  if (!id) return;
  const same = !$(id).classList.contains("hidden");
  ui?.cancel();
  for (const panel of Object.values(ids)) visible(panel, false);
  craftMode = !same && name === "craft";
  visible("craftPanel", craftMode);
  $("bagTab").classList.toggle("active", !craftMode);
  $("craftTab").classList.toggle("active", craftMode);
  if (!same) visible(id, true);
  renderCraft();
}
function status(text) {
  $("connectionText").textContent = text;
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
  }, 9000);
  ws.onopen = () => {
    if (socket !== ws) return;
    send({
      type: "join",
      name: ($("nameInput").value.trim() || "小花").slice(0, 18),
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
    cancelMoves();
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
        Math.min(5000, 800 * 2 ** Math.min(retryCount++, 3)),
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
      clearTimeout(connectTimer);
      myId = m.id;
      world = m.world || WORLD;
      snapshotInterval = 1000 / (m.snapshotRate || 10);
      timeline.delay = Math.max(0.14, (snapshotInterval / 1000) * 1.4);
      previous = snapshot = null;
      effects.reset();
      damageBuckets.clear();
      floaters.length = 0;
      mobDeaths.clear();
      deadMobIds.clear();
      visibleMobs.clear();
      ui?.cancel();
      if (m.token) storage.set("florr-token", m.token);
      profile = m.profile;
      profileRevision++;
      joined = true;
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
        snapshotInterval = clamp((m.time - previous.time) * 1000, 20, 500);
      received = performance.now();
      effects.syncSnapshot(snapshot, received);
      timeline.push(snapshot, received);
      if (myId) {
        const p = m.players.find((p) => p.id === myId);
        if (p) {
          visible("deathScreen", !p.alive);
          if (p.alive) $("respawnBtn").disabled = false;
        }
      }
      break;
    case "moveResult":
      if (m.ok && m.profile) {
        profile = m.profile;
        profileRevision++;
        renderProfile();
      }
      finishMove(m.requestId, !!m.ok);
      break;
    case "profile":
      profile = m.profile;
      profileRevision++;
      craftPending = false;
      renderProfile();
      break;
    case "events":
      for (const e of m.events || []) event(e);
      break;
    case "pong":
      latency = Math.max(0, Date.now() - m.at);
      break;
    case "error":
      if (m.requestId) finishMove(m.requestId, false);
      craftPending = false;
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
function burst(x, y, color, n = 12) {
  if (prefs.motion) return;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU,
      s = 20 + Math.random() * 90;
    particles.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 0.5 + Math.random() * 0.5,
      max: 1,
      color,
      r: 2 + Math.random() * 3,
    });
  }
  if (particles.length > 450) particles.splice(0, particles.length - 450);
}
function event(e) {
  if (e.type === "dropSpawn") {
    effects.dropSpawn(e, performance.now());
    burst(e.fromX ?? e.x, e.fromY ?? e.y, RARITIES[e.rarity]?.color || RARITIES[0].color, 16);
  }
  if (e.type === "hit") {
    effects.hit(e, performance.now());
    if (prefs.damage && e.kind !== "petal") addDamageNumber(e);
    if (e.kind !== "petal" && e.cause !== "poison")
      burst(e.x, e.y, e.kind === "player" ? "#f3ac85" : "#fff4ca", 4);
    if (e.kind === "player" && e.cause !== "poison") sound("hit");
  }
  if (e.type === "kill") {
    queueMobDeath(e);
  }
  if (e.type === "pickup") {
    effects.removeDrop(e.dropId);
    const type = e.petal;
    recent.unshift({ type, rarity: e.rarity, time: Date.now() });
    recent.splice(5);
    renderDrops();
    sound("pickup");
  }
  if (e.type === "level" && e.id === myId) {
    toast(`等级提升 · Lv. ${e.level}`);
    if (renderedPlayer)
      burst(renderedPlayer.x, renderedPlayer.y, "#ffe9a0", 35);
    sound("level");
  }
  if (e.type === "death" && e.id === myId) {
    visible("deathScreen", true);
    keys.clear();
  }
  if (e.type === "craft") {
    craftPending = false;
    const text = e.all
      ? "批量合成 " + e.attempts + " 次：成功 " + e.successes + "，失败 " + e.failures
      : e.success
      ? `合成成功！获得${RARITIES[e.rarity]?.zh || ""}${PETALS[e.petal]?.zh || e.petal}`
      : "合成未成功，消耗了 2 枚花瓣";
    $("craftResult").textContent = text;
    toast(text);
    sound("craft");
    renderCraft();
  }
  if (e.type === "chat") chat(e.name, e.text);
  if (e.type === "notice") toast(e.text);
}
function chat(name, text) {
  const row = document.createElement("div"),
    n = document.createElement("strong"),
    t = document.createElement("span");
  n.textContent = name;
  t.textContent = text;
  row.append(n, t);
  $("chatLog").append(row);
  while ($("chatLog").children.length > 12) $("chatLog").firstChild.remove();
  $("chatLog").scrollTop = 1e6;
}
function freeCount(type, rarity) {
  const total = profile?.inventory?.[`${type}:${rarity}`] || 0;
  return Math.max(
    0,
    total -
      [...(profile?.loadout || []), ...(profile?.reserve || [])].filter(
        (p) => p && p.type === type && p.rarity === rarity,
      ).length,
  );
}
function icon(c, type, rarity) {
  const x = c.getContext("2d");
  c.width = c.height = 64;
  x.translate(32, 32);
  x.scale(1.8, 1.8);
  drawPetal(x, type, rarity, 0);
}
function renderProfile() {
  if (!profile) return;
  $("playerName").textContent = profile.name;
  $("playerLevel").textContent = `Lv. ${profile.level}`;
  $("xpText").textContent = `${profile.xp} / ${xpForLevel(profile.level)} XP`;
  $("xpFill").style.width =
    `${clamp((profile.xp / xpForLevel(profile.level)) * 100, 0, 100)}%`;
  renderInventory();
  renderEquipment();
  renderCraft();
  const q = profile.quest || { kills: 0, target: 10 };
  $("questText").textContent = `${q.kills} / ${q.target}`;
  $("questFill").style.width = `${clamp((q.kills / q.target) * 100, 0, 100)}%`;
  $("claimQuestBtn").disabled = q.kills < q.target;
  $("claimQuestBtn").title = q.reward ? `领取 ${q.reward} 枚花瓣` : "";
}
function renderEquipment() {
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
      btn.style.setProperty("--rarity", RARITIES[p.rarity].color);
      const c = document.createElement("canvas");
      icon(c, p.type, p.rarity);
      btn.append(c);
      const n = document.createElement("span");
      n.className = "slot-name";
      n.textContent = PETALS[p.type]?.zh || p.type;
      btn.append(n);
      const dot = document.createElement("i");
      dot.className = "rarity-dot";
      dot.style.background = RARITIES[p.rarity]?.color;
      btn.append(dot);
      btn.title = `${RARITIES[p.rarity]?.zh} ${PETALS[p.type]?.zh} · 右键卸下`;
    } else {
      const n = document.createElement("span");
      n.textContent = "＋";
      btn.append(n);
      btn.title = "选择背包花瓣后点击装备";
    }
    btn.onclick = () => {
      if (selected) {
        if (
          !send({
            type: "equip",
            slot: i,
            petal: selected.type,
            rarity: selected.rarity,
          })
        )
          toast("等待重新连接后再装备");
      } else {
        visible("inventoryPanel", true);
        toast("先选择背包中的花瓣，再点击槽位");
      }
    };
    btn.oncontextmenu = (e) => {
      e.preventDefault();
      send({ type: "equip", slot: i, petal: null });
    };
    $("equipment").append(btn);
  }
}
function renderInventory() {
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
    btn.className = `petal-item${selected?.type === type && selected?.rarity === rarity ? " selected" : ""}`;
    btn.dataset.testid = `petal-${type}-${rarity}`;
    btn.dataset.rarity = rarity;
    btn.style.setProperty("--rarity", RARITIES[rarity].color);
    btn.setAttribute(
      "aria-pressed",
      String(selected?.type === type && selected?.rarity === rarity),
    );
    btn.title = `${RARITIES[rarity]?.zh} · ${PETALS[type].description}\n伤害 ${Math.round(petalStats(type, rarity).damage)} · 耐久 ${Math.round(petalStats(type, rarity).hp)}\n库存 ${count} · 未装备 ${freeCount(type, rarity)}`;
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
    dot.style.background = RARITIES[rarity]?.color;
    btn.append(c, name, quality, total, dot);
    btn.onclick = () => {
      selected = { type, rarity };
      // Keep the existing card, focus, and list scroll position when selecting.
      for (const item of $("inventoryGrid").children) {
        item.classList.toggle("selected", item === btn);
        item.setAttribute("aria-pressed", String(item === btn));
      }
      renderCraft();
      $("inventoryHint").textContent = craftMode
        ? "未装备数量达到 5 枚即可合成"
        : `已选择${RARITIES[rarity].zh}${PETALS[type].zh} · 点击槽位装备`;
    };
    $("inventoryGrid").append(btn);
  }
}
function renderCraft() {
  if (!selected) {
    $("craftBtn").disabled = true;
    return;
  }
  const { type, rarity } = selected,
    n = freeCount(type, rarity),
    chance = CRAFT_CHANCE[rarity];
  $("craftPreview").textContent =
    `${RARITIES[rarity].zh} · ${PETALS[type].zh} × ${n}`;
  $("craftInfo").textContent =
    chance === undefined
      ? "已达到最高品质"
      : `5 合 1 · 成功率 ${Math.round(chance * 100)}% · 失败消耗 2 枚。已装备花瓣不参与合成。按住 Shift 点击可全部合成。`;
  $("craftBtn").disabled = n < 5 || chance === undefined || craftPending;
  $("craftBtn").textContent = craftPending
    ? "正在合成…"
    : chance === undefined
      ? "已达最高品质"
      : n < 5
        ? `还需要 ${5 - n} 枚未装备花瓣`
        : shiftCraft()
          ? `全部合成为${RARITIES[rarity + 1].zh}花瓣`
          : `合成为${RARITIES[rarity + 1].zh}花瓣`;
}
function renderDrops() {
  $("recentDrops").replaceChildren();
  for (const d of recent) {
    const row = document.createElement("div");
    row.className = "drop-row";
    const dot = document.createElement("i");
    dot.style.background = RARITIES[d.rarity]?.color;
    const name = document.createElement("span");
    name.textContent = `${PETALS[d.type]?.zh || d.type}`;
    const r = document.createElement("small");
    r.textContent = RARITIES[d.rarity]?.zh || "";
    row.append(dot, name, r);
    $("recentDrops").append(row);
  }
}
function toggle(id) {
  visible(id, $(id).classList.contains("hidden"));
}
function savePrefs() {
  storage.set("florr-settings", JSON.stringify(prefs));
  $("soundBtn").textContent = prefs.sound ? "♫" : "♪";
  $("soundBtn").style.opacity = prefs.sound ? "1" : ".5";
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
$("settingsBtn").onclick = () => togglePanel("settings");
$("closeSettings").onclick = () => visible("settingsModal", false);
$("settingsModal").onclick = (e) => {
  if (e.target === $("settingsModal")) visible("settingsModal", false);
};
$("soundBtn").onclick = () => {
  prefs.sound = !prefs.sound;
  savePrefs();
  sound("pickup");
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
$("fullscreenBtn").onclick = async () => {
  try {
    if (!document.fullscreenElement)
      await document.documentElement.requestFullscreen();
    else await document.exitFullscreen();
  } catch {
    toast("当前浏览器暂不支持全屏");
  }
};
$("bagTab").onclick = () => togglePanel("inventory");
$("craftTab").onclick = () => togglePanel("craft");
function shiftCraft() {
  return keys.has("ShiftLeft") || keys.has("ShiftRight");
}
function requestCraft(all = false) {
  if (!craftMode || craftPending || !selected || CRAFT_CHANCE[selected.rarity] === undefined ||
      freeCount(selected.type, selected.rarity) < 5) return;
  craftPending = send({ type: "craft", petal: selected.type,
    rarity: selected.rarity, all: all || shiftCraft() });
  renderCraft();
}
$("craftBtn").onclick = e => requestCraft(!!e.shiftKey);
$("claimQuestBtn").onclick = () => send({ type: "claimQuest" });
$("respawnBtn").onclick = () => {
  if (send({ type: "respawn" })) {
    $("respawnBtn").disabled = true;
    setTimeout(() => ($("respawnBtn").disabled = false), 1200);
  } else toast("正在重新连接，稍后即可再次盛开");
};
function openChat() {
  if (!joined) return;
  visible("chatForm", true);
  visible("chatBtn", false);
  keys.clear();
  pointer.attack = pointer.defend = false;
  $("chatInput").focus();
}
function closeChat() {
  $("chatInput").blur();
  visible("chatForm", false);
  visible("chatBtn", true);
}
$("chatBtn").onclick = openChat;
$("chatForm").onsubmit = (e) => {
  e.preventDefault();
  if (ui?.composing) return;
  const text = $("chatInput").value.trim();
  if (text) send({ type: "chat", text });
  $("chatInput").value = "";
  closeChat();
};
function typing() {
  return ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
}
window.addEventListener("keydown", (e) => {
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
    if (
      slot < slotsForLevel(profile?.level || 1) &&
      snapshot?.players.find((p) => p.id === myId)?.alive
    ) {
      ui?.cancel();
      if (!pendingMoves.size && send({ type: "swap", slot })) ui?.animateSwap?.(slot);
    }
    return;
  }
  if (e.code === "KeyB") togglePanel("inventory");
  if (e.code === "KeyC") togglePanel("craft");
  if (e.code === "KeyO") togglePanel("settings");
  if (e.code === "KeyM") {
    prefs.mouse = !prefs.mouse;
    savePrefs();
  }
  if (e.code === "Enter") {
    e.preventDefault();
    openChat();
  }
  if (e.code === "Escape") {
    visible("inventoryPanel", false);
    closeCraft();
    visible("settingsModal", false);
  }
});
window.addEventListener("keyup", (e) => {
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
  keys.clear();
  pointer.attack = pointer.defend = false;
  touch.x = touch.y = 0;
  touch.attack = touch.defend = false;
  $("joystickKnob").style.transform = "";
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    keys.clear();
    pointer.attack = pointer.defend = false;
  }
});
let joyId = null;
function moveJoy(e) {
  const r = $("joystick").getBoundingClientRect(),
    dx = e.clientX - r.left - r.width / 2,
    dy = e.clientY - r.top - r.height / 2,
    len = Math.hypot(dx, dy),
    k = Math.min(1, 38 / (len || 1));
  touch.x = (dx * k) / 38;
  touch.y = (dy * k) / 38;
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
  if (
    !typing() &&
    $("settingsModal").classList.contains("hidden") &&
    $("deathScreen").classList.contains("hidden")
  ) {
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
      !ui?.blocksWorldPointer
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
      if (len > 34) {
        x = dx / len;
        y = dy / len;
      }
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
  }
  const active =
      !typing() &&
      $("settingsModal").classList.contains("hidden") &&
      $("deathScreen").classList.contains("hidden"),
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
}, 50);
setInterval(() => {
  if (joined) send({ type: "ping", at: Date.now() });
}, 3000);
function resize() {
  width = innerWidth;
  height = innerHeight;
  dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
}
window.addEventListener("resize", resize);
resize();
function ellipse(c, x, y, rx, ry, fill, stroke = "#365440", lw = 2) {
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
function line(c, points, color = "#3e4f3b", lw = 2) {
  c.beginPath();
  c.moveTo(...points[0]);
  for (const p of points.slice(1)) c.lineTo(...p);
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.stroke();
}
function drawPetal(c, type = "basic", rarity = 0, t = 0) {
  c.save();
  c.rotate(t);
  const p = PETALS[type] || PETALS.basic,
    col = p.color;
  c.lineWidth = 1.6;
  const border = "#64745a";
  if (type === "leaf") {
    c.rotate(-0.5);
    ellipse(c, 0, 0, 6, 11, col, border, 1.5);
    line(
      c,
      [
        [0, 8],
        [0, -8],
      ],
      "#609849",
      1,
    );
  } else if (type === "stinger") {
    c.beginPath();
    c.moveTo(0, -11);
    c.lineTo(7, 8);
    c.lineTo(-7, 8);
    c.closePath();
    c.fillStyle = col;
    c.fill();
    c.strokeStyle = border;
    c.stroke();
  } else if (type === "rock") {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      c.lineTo(Math.cos(a) * (10 + (i % 2)), Math.sin(a) * (10 + (i % 2)));
    }
    c.closePath();
    c.fillStyle = col;
    c.fill();
    c.strokeStyle = border;
    c.stroke();
    line(
      c,
      [
        [-5, -4],
        [0, -7],
        [5, -3],
      ],
      "#c0c5c7",
      2,
    );
  } else if (type === "rose" || type === "iris") {
    for (let i = 0; i < 5; i++) {
      c.save();
      c.rotate((i * TAU) / 5);
      ellipse(c, 0, -4.5, 5, 6, col, border, 1.3);
      c.restore();
    }
    ellipse(c, 0, 0, 3.5, 3.5, type === "rose" ? "#ffd7aa" : "#e5d49a", null);
  } else if (type === "cactus") {
    ellipse(c, 0, 0, 8, 10, col, border, 1.5);
    for (let i = -1; i <= 1; i++)
      line(
        c,
        [
          [i * 4, -5],
          [i * 4, 5],
        ],
        "#418656",
        0.8,
      );
    for (let i = 0; i < 5; i++) {
      const a = (i * TAU) / 5;
      line(
        c,
        [
          [Math.cos(a) * 7, Math.sin(a) * 8],
          [Math.cos(a) * 11, Math.sin(a) * 12],
        ],
        border,
        1.2,
      );
    }
  } else if (type === "egg") {
    ellipse(c, 0, 0, 8, 11, col, border, 1.4);
    ellipse(c, -2, -3, 2, 3, "#faf2dc", null);
  } else {
    ellipse(
      c,
      0,
      0,
      type === "light" ? 6 : 9,
      type === "light" ? 6 : 9,
      col,
      border,
      1.6,
    );
    ellipse(c, -2, -3, 2, 2, "#ffffffb0", null);
  }
  c.restore();
}
function flower(c, p, t, self = false) {
  c.save();
  c.translate(p.x, p.y);
  const radius = FLOWER_RADIUS, bodyScale = radius / 24;
  ellipse(c, 2 * bodyScale, 9 * bodyScale, 27 * bodyScale, 17 * bodyScale, "#325b3320", null);
  if (p.invulnerable) {
    c.beginPath();
    c.arc(0, 0, radius + 13 + Math.sin(t * 4) * 2, 0, TAU);
    c.strokeStyle = "#fff7cb99";
    c.lineWidth = 3;
    c.stroke();
  }
  for (const [slot, petal] of (p.petals || []).entries()) {
    if (!petal) continue;
    const flash = effects.flashStrength(
      "petal",
      p.id,
      petal.slot ?? slot,
      frameTime,
    );
    if ((petal.ready === false || petal.hp <= 0) && flash <= 0) continue;
    c.save();
    c.translate(petal.x - p.x, petal.y - p.y);
    if ((petal.rarity || 0) > 1) {
      ellipse(c, 0, 0, 15, 15, `${RARITIES[petal.rarity].color}38`, null);
    }
    effects.drawFlashed(
      c,
      `petal:${petal.type}`,
      (body) => drawPetal(body, petal.type, petal.rarity, t * 0.8),
      flash,
      { x: -22, y: -22, width: 44, height: 44 },
    );
    c.restore();
  }
  c.save();
  c.scale(bodyScale, bodyScale);
  ellipse(c, 0, 0, 24, 24, "#f6d75f", "#8c8b46", 2.8);
  ellipse(c, -8, -7, 8, 4, "#ffe995", null);
  c.save();
  const a = p.angle || 0,
    ex = Math.cos(a) * 2,
    ey = Math.sin(a) * 2;
  ellipse(c, -7 + ex, -3 + ey, 2.5, 4, "#3d5136", null);
  ellipse(c, 7 + ex, -3 + ey, 2.5, 4, "#3d5136", null);
  c.beginPath();
  c.arc(ex, 3 + ey, 7, 0.15 * Math.PI, 0.85 * Math.PI);
  c.strokeStyle = "#5c603a";
  c.lineWidth = 2;
  c.stroke();
  ellipse(c, -13, 4, 3, 1.7, "#eab36c88", null);
  ellipse(c, 13, 4, 3, 1.7, "#eab36c88", null);
  c.restore();
  c.restore();
  if (p.name) {
    c.font = '600 11px "Microsoft YaHei", sans-serif';
    c.textAlign = "center";
    c.fillStyle = "#2f503b";
    c.fillText(p.name, 0, -radius - 23);
    if (!self) {
      c.fillStyle = "#49654540";
      c.fillRect(-radius + 2, radius + 12, (radius - 2) * 2, 4);
      c.fillStyle = "#d2e3a0";
      c.fillRect(-radius + 2, radius + 12, (radius - 2) * 2 * clamp(p.hp / p.maxHp, 0, 1), 4);
    }
  }
  c.restore();
}
function mob(c, m, t, death = null) {
  const def = MOBS[m.type] || MOBS.ladybug,
    r = m.radius || def.radius;
  c.save();
  c.translate(m.x, m.y);
  if (death) {
    const p = death.progress;
    c.globalAlpha *= 1 - p;
    if (!prefs.motion) {
      const scale = 1 + (MOB_DEATH.scale - 1) * (1 - (1 - p) ** 2);
      c.scale(scale, scale);
      c.filter = "blur(" + MOB_DEATH.blur * p + "px)";
    }
  } else ellipse(c, 2, r * 0.45, r * 0.94, r * 0.5, "#294b3526", null);
  c.save();
  // Models face local -X; movement angles point along local +X.
  c.rotate((m.angle || 0) + Math.PI);
  const s = r / 24;
  c.scale(s, s);
  effects.drawFlashed(
    c,
    `mob:${m.type}`,
    (c) => {
      const dark = "#3e4938",
        walk = Math.sin(t * 9 + (m.x || 0)) * 3;
      if (m.type === "dummy") {
        ellipse(c, 0, 0, 24, 24, "#d6bd8c", dark, 2);
        ellipse(c, 0, 0, 17, 17, "#f2e5c4", "#826d49", 1.5);
        ellipse(c, 0, 0, 10, 10, "#c67c66", "#826d49", 1.5);
        ellipse(c, 0, 0, 3, 3, "#f9f0dc", dark, 1);
        line(c, [[-7, 0], [7, 0]], "#674d3e", 1);
        line(c, [[0, -7], [0, 7]], "#674d3e", 1);
      } else if (m.type === "ladybug") {
        ellipse(c, -17, 0, 10, 14, "#434d3c", dark, 2);
        line(
          c,
          [
            [-20, -9],
            [-28, -16],
            [-31, -16],
          ],
          dark,
          2,
        );
        line(
          c,
          [
            [-20, 9],
            [-28, 16],
            [-31, 16],
          ],
          dark,
          2,
        );
        for (let i = -1; i <= 1; i++) {
          line(
            c,
            [
              [i * 13, -14],
              [i * 14 + walk, -24],
            ],
            dark,
            2,
          );
          line(
            c,
            [
              [i * 13, 14],
              [i * 14 - walk, 24],
            ],
            dark,
            2,
          );
        }
        ellipse(c, 2, 0, 23, 21, def.color, dark, 2.5);
        line(
          c,
          [
            [-18, 0],
            [24, 0],
          ],
          dark,
          2,
        );
        for (const [x, y] of [
          [-5, -10],
          [12, -11],
          [-5, 10],
          [12, 11],
        ])
          ellipse(c, x, y, 4.5, 4.5, "#424c3d", null);
        ellipse(c, -21, -5, 2, 2, "#f5f3d1", null);
        ellipse(c, -21, 5, 2, 2, "#f5f3d1", null);
      } else if (m.type === "bee") {
        ellipse(c, 1, -14, 14, 9, "#fffdeab0", "#e7eace", 1.5);
        ellipse(c, 1, 14, 14, 9, "#fffdeab0", "#e7eace", 1.5);
        ellipse(c, 1, 0, 23, 14, "#f0cc5e", dark, 2);
        c.save();
        c.beginPath();
        c.ellipse(1, 0, 23, 14, 0, 0, TAU);
        c.clip();
        for (let x = -4; x <= 15; x += 10) {
          c.fillStyle = "#635c3c";
          c.fillRect(x, -18, 5, 36);
        }
        c.restore();
        ellipse(c, -20, 0, 10, 11, "#d8b44a", dark, 2);
        for (const side of [-1, 1]) {
          ellipse(c, -23, side * 4, 2, 2, dark, null);
          line(c, [[-24, side * 8], [-29, side * 16]], dark, 1.5);
        }
        line(
          c,
          [
            [23, 0],
            [31, 0],
          ],
          dark,
          2,
        );
      } else if (m.type === "cactus") {
        for (let i = 0; i < 9; i++) {
          const a = (i * TAU) / 9;
          line(
            c,
            [
              [Math.cos(a) * 19, Math.sin(a) * 19],
              [Math.cos(a) * 28, Math.sin(a) * 28],
            ],
            "#e1d8a4",
            2,
          );
        }
        ellipse(c, 0, 0, 23, 24, "#70a76f", "#4d7f55", 2.5);
        for (let x = -12; x <= 12; x += 8) {
          c.beginPath();
          c.ellipse(x, 0, 3, 20, 0, 0, TAU);
          c.strokeStyle = "#558b5e";
          c.lineWidth = 1.4;
          c.stroke();
        }
        ellipse(c, -3, -16, 4, 4, "#f0cbd0", null);
        ellipse(c, 4, -17, 4, 4, "#f0cbd0", null);
        ellipse(c, 0, -21, 4, 4, "#f0cbd0", null);
      } else if (m.type === "spider" || m.type === "scorpion") {
        for (let side of [-1, 1])
          for (let i = 0; i < 4; i++) {
            const x = -15 + i * 10;
            line(
              c,
              [
                [x, side * 8],
                [x + walk - 8, side * (20 + (i % 2) * 4)],
                [x + walk + 2, side * 33],
              ],
              dark,
              2.4,
            );
          }
        ellipse(c, 9, 0, 17, 15, def.color, dark, 2);
        ellipse(c, -12, 0, 12, 11, def.color, dark, 2);
        for (let y of [-5, 0, 5]) ellipse(c, -20, y, 1.5, 1.5, "#eddbb4", null);
        if (m.type === "scorpion") {
          line(
            c,
            [
              [19, 0],
              [31, -4],
              [35, -17],
              [28, -26],
              [18, -25],
            ],
            "#a77c47",
            7,
          );
          ellipse(c, 17, -24, 5, 4, "#514a35", dark, 1);
          for (let s of [-1, 1]) {
            line(
              c,
              [
                [-18, s * 6],
                [-32, s * 14],
              ],
              "#b88d50",
              5,
            );
            ellipse(c, -34, s * 17, 7, 5, "#cf9a54", dark, 1.5);
            line(
              c,
              [
                [-34, s * 17],
                [-42, s * 17],
              ],
              dark,
              1.5,
            );
          }
        }
      } else {
        const queen = m.type === "queen";
        for (let side of [-1, 1])
          for (let i = 0; i < 3; i++) {
            const x = -12 + i * 12;
            line(
              c,
              [
                [x, side * 6],
                [x + walk - 4, side * 17],
                [x + walk + 5, side * 24],
              ],
              dark,
              2,
            );
          }
        if (m.type === "beetle") {
          ellipse(c, 4, 0, 21, 18, def.color, dark, 2.5);
          line(
            c,
            [
              [-13, 0],
              [25, 0],
            ],
            "#564a62",
            2,
          );
          ellipse(c, -17, 0, 10, 12, "#645b71", dark, 2);
          line(
            c,
            [
              [-22, -8],
              [-31, -12],
              [-27, -19],
            ],
            dark,
            2,
          );
          line(
            c,
            [
              [-22, 8],
              [-31, 12],
              [-27, 19],
            ],
            dark,
            2,
          );
        } else {
          if (queen) {
            ellipse(c, 3, -13, 19, 9, "#f9efd58a", "#c9b58b", 1);
            ellipse(c, 3, 13, 19, 9, "#f9efd58a", "#c9b58b", 1);
          }
          ellipse(
            c,
            15,
            0,
            queen ? 22 : 14,
            queen ? 15 : 11,
            def.color,
            dark,
            2,
          );
          ellipse(c, -5, 0, 9, 8, def.color, dark, 2);
          ellipse(c, -19, 0, 11, 11, def.color, dark, 2);
          for (const side of [-1, 1]) {
            line(
              c,
              [
                [-23, side * 6],
                [-31, side * 12],
                [-34, side * 8],
              ],
              dark,
              1.7,
            );
            ellipse(c, -24, side * 4, 1.7, 1.7, "#fff0cc", null);
          }
          if (queen) {
            c.fillStyle = "#f0ce6b";
            c.beginPath();
            c.moveTo(-26, -9);
            c.lineTo(-29, -19);
            c.lineTo(-22, -16);
            c.lineTo(-19, -23);
            c.lineTo(-15, -16);
            c.lineTo(-9, -20);
            c.lineTo(-12, -9);
            c.fill();
          }
        }
      }
    },
    death ? death.flash * (1 - death.progress) : effects.flashStrength("mob", m.id, undefined, frameTime),
    { x: -48, y: -40, width: 96, height: 80 },
  );
  c.restore();
  if (death) { c.restore(); return; }
  if (m.hp < m.maxHp || def.boss) {
    c.fillStyle = "#34513a44";
    c.fillRect(-r, r + 13, r * 2, 4);
    c.fillStyle = RARITIES[m.rarity || 0]?.color || "#a5cc85";
    c.fillRect(-r, r + 13, r * 2 * clamp(m.hp / m.maxHp, 0, 1), 4);
  }
  c.font = `${def.boss ? "600 12" : "10"}px "Microsoft YaHei",sans-serif`;
  c.textAlign = "center";
  c.fillStyle = "#294a38";
  c.fillText(
    `${def.zh}${m.rarity ? " · " + RARITIES[m.rarity]?.zh : ""}`,
    0,
    -r - 12,
  );
  c.restore();
}
const rand = (n) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};
function terrain(t) {
  ctx.fillStyle = "#a9c28c";
  ctx.fillRect(0, 0, width, height);
  const left = camera.x - width / 2,
    top = camera.y - height / 2;
  for (const b of world.biomes) {
    ctx.fillStyle = b.color;
    ctx.fillRect(b.x - left, b.y - top, b.w, b.h);
  }
  ctx.save();
  ctx.translate(-left, -top);
  ctx.strokeStyle = "#476e4820";
  ctx.lineWidth = 1;
  const grid = 80;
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
  for (let gx = Math.floor(left / 100) - 1; gx < (left + width) / 100 + 1; gx++)
    for (
      let gy = Math.floor(top / 100) - 1;
      gy < (top + height) / 100 + 1;
      gy++
    ) {
      const seed = gx * 19.37 + gy * 73.31,
        x = gx * 100 + rand(seed) * 90,
        y = gy * 100 + rand(seed + 1) * 90,
        biome =
          world.biomes.find((b) => x >= b.x && x < b.x + b.w) ||
          world.biomes[0];
      ctx.save();
      ctx.translate(x, y);
      const n = rand(seed + 2);
      if (n < 0.48) {
        const sway = prefs.motion ? 0 : Math.sin(t + seed) * 2;
        ctx.strokeStyle = biome.dark + "88";
        ctx.lineWidth = 1.4;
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
      } else if (n < 0.64) {
        ellipse(
          ctx,
          0,
          1,
          5 + rand(seed) * 5,
          3 + rand(seed + 3) * 3,
          biome.dark + "55",
          null,
        );
        ellipse(ctx, -1, -1, 3, 1, "#ffffff27", null);
      } else if (n < 0.84) {
        ctx.strokeStyle = biome.dark + "99";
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
            n < 0.74 ? "#f3ebbf" : "#e7c2bf",
            null,
          );
        }
        ellipse(ctx, 0, -4, 1.8, 1.8, "#e6ce78", null);
      } else if (n > 0.96) {
        ellipse(ctx, 0, 0, 13, 7, biome.dark + "33", null);
        ellipse(ctx, -5, -3, 7, 6, biome.dark + "33", null);
      }
      ctx.restore();
    }
  const sp = world.spawn;
  ctx.beginPath();
  ctx.arc(sp.x, sp.y, world.safeRadius || 300, 0, TAU);
  ctx.fillStyle = "#eff9cf12";
  ctx.fill();
  ctx.setLineDash([5, 11]);
  ctx.strokeStyle = "#eef5d263";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = '600 12px "Microsoft YaHei",sans-serif';
  ctx.fillStyle = "#edf4d38a";
  ctx.textAlign = "center";
  ctx.fillText(
    "✦  安 全 花 园  ✦",
    sp.x,
    sp.y - (world.safeRadius || 300) + 28,
  );
  ctx.strokeStyle = "#58734b99";
  ctx.lineWidth = 5;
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
      petals: Array.from({ length: 5 }, (_, i) => {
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
      petals: Array.from({ length: 5 }, (_, i) => {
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
        radius: MOBS[m.type].radius,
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
  if (!joined || !snapshot) return;
  const c = mini,
    w = 184,
    h = 184;
  c.clearRect(0, 0, w, h);
  c.save();
  c.beginPath();
  c.arc(92, 92, 91, 0, TAU);
  c.clip();
  c.fillStyle = "#cbd5ac";
  c.fillRect(0, 0, w, h);
  const scale = Math.min(160 / world.width, 160 / world.height),
    ox = 92 - (world.width * scale) / 2,
    oy = 92 - (world.height * scale) / 2;
  for (const b of world.biomes) {
    c.fillStyle = b.color;
    c.fillRect(ox + b.x * scale, oy + b.y * scale, b.w * scale, b.h * scale);
  }
  c.strokeStyle = "#355b3c22";
  c.lineWidth = 0.5;
  for (let i = 0; i < 184; i += 23) {
    line(
      c,
      [
        [i, 0],
        [i, 184],
      ],
      "#4c6e4520",
      0.5,
    );
    line(
      c,
      [
        [0, i],
        [184, i],
      ],
      "#4c6e4520",
      0.5,
    );
  }
  const sp = world.spawn;
  ellipse(
    c,
    ox + sp.x * scale,
    oy + sp.y * scale,
    world.safeRadius * scale,
    world.safeRadius * scale,
    "#f7f5c844",
    null,
  );
  for (const m of snapshot.mobs)
    ellipse(
      c,
      ox + m.x * scale,
      oy + m.y * scale,
      MOBS[m.type]?.boss ? 3.5 : 1.6,
      MOBS[m.type]?.boss ? 3.5 : 1.6,
      MOBS[m.type]?.boss ? "#b86657" : "#7b6c4a66",
      null,
    );
  for (const p of snapshot.players) {
    if (!p.alive) continue;
    const x = ox + p.x * scale,
      y = oy + p.y * scale;
    ellipse(
      c,
      x,
      y,
      p.id === myId ? 4.5 : 2.7,
      p.id === myId ? 4.5 : 2.7,
      p.id === myId ? "#fff9dc" : "#fcf5cf",
      "#4b7254",
      1,
    );
    if (p.id === myId) {
      c.beginPath();
      c.arc(x, y, 7.5, 0, TAU);
      c.strokeStyle = "#fffbe890";
      c.lineWidth = 1;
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
  $("healthFill").style.background =
    p.hp / p.maxHp < 0.3 ? "#da8b71" : "#82ab6b";
  $("onlineText").textContent = `● ${snapshot?.online ?? 1} 在线`;
  $("latency").textContent = `${latency || "—"} ms`;
  $("coords").textContent = `${Math.round(p.x)}, ${Math.round(p.y)}`;
  const b = world.biomes.find((b) => p.x >= b.x && p.x < b.x + b.w);
  $("biomeLabel").textContent = b?.name || "花园";
}
function frame(now) {
  const dt = Math.min(0.05, (now - (frameTime || now)) / 1000);
  frameTime = now;
  sceneTime += dt;
  frameCount++;
  fps = lerp(fps, 1 / (dt || 1 / 60), 0.04);
  const t = prefs.motion ? 0 : sceneTime;
  let players = [],
    mobs = [],
    drops = [];
  if (joined && snapshot) {
    const scene = timeline.sample(now);
    renderedScene = scene;
    players = scene.players;
    for (const [id, until] of deadMobIds) if (now >= until && !scene.mobs.some(m => m.id === id)) deadMobIds.delete(id);
    for (const [id, death] of mobDeaths) {
      death.progress = clamp((now - death.born) / MOB_DEATH.duration, 0, 1);
      if (death.progress >= 1) mobDeaths.delete(id);
    }
    mobs = scene.mobs.filter(m => !deadMobIds.has(m.id));
    visibleMobs.clear();
    for (const m of mobs) visibleMobs.set(m.id, m);
    drops = effects.getDrops(now);
    for (const player of players) {
      if (!player.alive) continue;
      for (const petal of player.petals || []) {
        if (petal?.ready)
          projectPetalOutside(
            petal,
            mobs,
            petalStats(petal.type, petal.rarity).radius,
          );
      }
    }
    renderedPlayer = players.find((p) => p.id === myId) || renderedPlayer;
    if (renderedPlayer) {
      const k = 1 - Math.exp(-dt * 6);
      camera.x = lerp(camera.x, renderedPlayer.x, k);
      camera.y = lerp(camera.y, renderedPlayer.y, k);
    }
  } else {
    camera.x = 720 + Math.sin(t * 0.065) * 30;
    camera.y = 2100 + Math.cos(t * 0.075) * 24;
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
      const color = RARITIES[d.rarity]?.color || "#e3d98c";
      ellipse(ctx, 0, 4, 16, 10, color + "33", null);
      ctx.rotate(pose.angle);
      ctx.scale(pose.scale, pose.scale);
      drawDropCard(ctx, color, (body) => drawPetal(body, d.type, d.rarity, 0));
      ctx.restore();
    }
    const entities = [
      ...mobs.map((m) => ({ kind: "mob", e: m })),
      ...[...mobDeaths.values()].map(death => ({ kind: "mob-death", e: death.model, death })),
      ...players.filter((p) => p.alive).map((p) => ({ kind: "flower", e: p })),
    ].sort((a, b) => a.e.y - b.e.y);
    for (const { kind, e, death } of entities) {
      const margin = kind === "mob-death" ? Math.max(180, e.radius * 2.5) : 180;
      if (
        Math.abs(e.x - camera.x) > width / 2 + margin ||
        Math.abs(e.y - camera.y) > height / 2 + margin
      )
        continue;
      if (kind === "mob-death") mob(ctx, e, death.poseTime, death);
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
    p.vx *= 1 - dt * 2;
    p.vy *= 1 - dt * 2;
    ctx.globalAlpha = Math.min(1, p.life * 2);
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
    ctx.font = '700 ' + (fontSize * scale) + 'px "Segoe UI",sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.strokeStyle = "#445d3b99";
    ctx.lineWidth = 3 * scale;
    ctx.strokeText(f.text, x, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, x, y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  if (now - lastHud > 120) {
    hud();
    lastHud = now;
  }
  if (now - lastMini > 200) {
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
    profile,
    selected,
    craftMode,
    craftPending,
    prefs,
    world,
    snapshot,
    id: myId,
    player: renderedPlayer || snapshot?.players.find((p) => p.id === myId),
    dead:
      !!snapshot?.players.find((p) => p.id === myId) &&
      !snapshot.players.find((p) => p.id === myId).alive,
    connected: socket?.readyState === WebSocket.OPEN,
    recent,
    inventoryExpanded,
    profileRevision,
    latency,
    touch,
    coarse:
      matchMedia("(pointer: coarse)").matches ||
      (width < 700 && navigator.maxTouchPoints > 0),
  }),
  actions: {
    click: (id) => $(id)?.click(),
    craft: requestCraft,
    togglePanel,
    toggleInventoryLayout,
    select: (petal) => {
      selected = { ...petal };
      renderInventory();
      renderCraft();
    },
    freeCount,
    move: moveEquipment,
    openInventory: () => { if ($("inventoryPanel").classList.contains("hidden") || craftMode) togglePanel("inventory"); },
    openChat,
    closeChat,
    setting: (key) => {
      prefs[key] = !prefs[key];
      savePrefs();
    },
    clearPointer: () => {
      pointer.attack = pointer.defend = pointer.active = false;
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
      profile,
      selected,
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
