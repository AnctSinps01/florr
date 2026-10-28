// Explicit UI state. DOM mirrors these values; only real inputs own editing/focus.
export const PANEL_IDS = Object.freeze({ inventory: "inventoryPanel", craft: "craftWindow", talents: "talentWindow", settings: "settingsModal" });
export function createUIState() {
  const state = {
    panels: { inventory: false, craft: false, talents: false, settings: false },
    visibility: { connection: false, deathScreen: false, chatForm: false, chatBtn: true },
    connectionText: "正在连接花园…", craftResult: "", settingsPage: "general",
    craft: { label: "合成", disabled: true, preview: "选择材料", info: "" },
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

export function projectDisplayProfile(profile, moves, projectMove) {
  return moves.reduce((display, move) => projectMove(display, move.from, move.to), profile);
}
