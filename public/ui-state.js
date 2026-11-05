// Explicit UI state. DOM mirrors these values; only real inputs own editing/focus.
export const PANEL_IDS = Object.freeze({ inventory: "inventoryPanel", craft: "craftWindow", talents: "talentWindow", settings: "settingsModal" });
export function createUIState() {
  const state = {
    panels: { inventory: false, craft: false, talents: false, settings: false },
    visibility: { connection: false, deathScreen: false, chatForm: false, chatBtn: true },
    connectionText: "正在连接花园…", craftResult: "", settingsPage: "general",
    craft: { label: "合成", disabled: true, preview: "选择材料", info: "", targets: [] },
    unique: { ready: false, serverTime: 0, receivedAt: 0, claims: {} },
    respawnPending: false, chatRows: [], toasts: [],
  };
  let sequence = 0;
  const listeners = new Set();
  const notify = () => { for (const listener of listeners) listener(state); };
  return {
    state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    dispatch(action) {
      if (action.type === "visibility") {
        const panel = Object.keys(PANEL_IDS).find(key => PANEL_IDS[key] === action.id);
        if (panel) state.panels[panel] = !!action.show;
        else state.visibility[action.id] = !!action.show;
      } else if (action.type === "panel") {
        for (const key of Object.keys(state.panels)) state.panels[key] = key === action.name && !!action.open;
      } else if (action.type === "connection") state.connectionText = action.text;
      else if (action.type === "craft") Object.assign(state.craft, action.value);
      else if (action.type === "uniqueState") {
        const value = action.value;
        if (Number.isFinite(value?.serverTime) && value.claims && typeof value.claims === "object") {
          const claims = Object.fromEntries(Object.entries(value.claims).map(([type, claim]) => [type, {
            ownerName: typeof claim?.ownerName === "string" ? claim.ownerName : "",
            owned: claim?.owned === true,
            claimedAt: Number.isFinite(claim?.claimedAt) ? claim.claimedAt : 0,
            protectedUntil: Number.isFinite(claim?.protectedUntil) ? claim.protectedUntil : 0,
          }]));
          state.unique = { ready: true, serverTime: value.serverTime,
            receivedAt: action.now ?? Date.now(), claims };
        }
      } else if (action.type === "resetUnique") state.unique = { ready: false, serverTime: 0, receivedAt: 0, claims: {} };
      else if (action.type === "craftResult") state.craftResult = action.text;
      else if (action.type === "respawn") state.respawnPending = !!action.pending;
      else if (action.type === "settingsPage") state.settingsPage = action.page;
      else if (action.type === "chat") {
        state.chatRows.push({ name: action.name, text: action.text, color: action.color || null });
        state.chatRows.splice(0, Math.max(0, state.chatRows.length - action.limit));
      } else if (action.type === "toast") state.toasts.push({ id: ++sequence, text: action.text, expires: action.expires });
      else if (action.type === "expireToasts") state.toasts = state.toasts.filter(row => row.expires > action.now);
      notify();
      return state;
    },
  };
}

export function uniqueCraftStatus(unique, type, now = Date.now()) {
  const claim = unique?.claims?.[type];
  const serverNow = unique?.ready ? unique.serverTime + (now - unique.receivedAt) : 0;
  const remainingMs = unique?.ready ? Math.max(0, (claim?.protectedUntil || 0) - serverNow) : 0;
  const seconds = Math.ceil(remainingMs / 1000);
  const waiting = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
  const owned = claim?.owned === true;
  return { owned, remainingMs, available: !!unique?.ready && !owned && remainingMs === 0,
    label: owned ? remainingMs > 0 ? `唯一 · 保护${waiting}` : "唯一 · 已拥有"
      : !unique?.ready ? "唯一 · 同步中"
      : remainingMs > 0 ? `唯一 · 等待${waiting}` : "唯一 · 5换1" };
}

export function superCraftTargetState(recipe, { count, bulk, pendingTargetRarity, blocked, unique }) {
  const pending = pendingTargetRarity === recipe.targetRarity;
  return { targetRarity: recipe.targetRarity,
    countdown: recipe.unique && unique.remainingMs > 0,
    label: recipe.unique ? unique.label : pending ? "永恒 · 合成中"
      : count < 5 ? `永恒 · 还需${5 - count}枚`
      : `永恒 · ${bulk ? "批量 " : ""}${Math.round(recipe.chance * 100)}%`,
    disabled: count < 5 || !!blocked || (recipe.unique && !unique.available) };
}

// The requested target owns the receipt; Super can produce either 8 or 9.
export function craftResultMatchesRequest(event, request) {
  if (!request || (event.requestId && event.requestId !== request.requestId)) return false;
  return event.petal === request.material.type &&
    (event.sourceRarity === undefined || event.sourceRarity === request.material.rarity) &&
    (event.targetRarity ?? event.rarity) === request.targetRarity &&
    event.rarity === request.targetRarity;
}

export function craftMaterialRemaining(material, event) {
  const successes = Number.isFinite(event.successes) ? event.successes : event.success ? 1 : 0;
  const failures = Number.isFinite(event.failures) ? event.failures
    : Number.isFinite(event.attempts) ? Math.max(0, event.attempts - successes) : event.success ? 0 : 1;
  if (!Number.isFinite(event.consumed) && failures > 0) return null;
  const consumed = Number.isFinite(event.consumed) ? Math.max(0, event.consumed) : successes * 5;
  return { consumed, remaining: Math.max(0, material.count - consumed) };
}

export function projectDisplayProfile(profile, moves, projectMove) {
  return moves.reduce((display, move) => projectMove(display, move.from, move.to), profile);
}
