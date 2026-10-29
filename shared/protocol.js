// Shared browser/server command contract. Invalid or missing IDs use legacy replies.
export const MAX_REQUEST_ID_LENGTH = 64;
// Replay is limited to these in-memory LRU windows. Never automatically retry
// mutations after an unknown outcome: syncProfile first, then a new user action.
export const COMMAND_REPLAY_LIMIT = 128;
export const COMMAND_REPLAY_BYTES = 2 * 1024 * 1024;
export const COMMAND_REPLAY_TOKEN_LIMIT = 64;
export const PROFILE_COMMANDS = Object.freeze([
  "craft", "movePetal", "equip", "swap", "unlockTalent", "refundTalent",
  "respawn", "syncProfile",
]);
export function isValidRequestId(value) {
  return typeof value === "string" && value.length > 0 &&
    value.length <= MAX_REQUEST_ID_LENGTH;
}
export function isProfileCommand(command) {
  return PROFILE_COMMANDS.includes(command);
}
export function commandResult({ requestId, command, ok, profile, result, error, uniqueState }) {
  if (!isValidRequestId(requestId) || !isProfileCommand(command))
    throw new TypeError("Invalid command response identity");
  return {
    type: "commandResult", requestId, command, ok: !!ok,
    ...(profile !== undefined ? { profile } : {}),
    ...(result !== undefined ? { result } : {}),
    ...(error !== undefined ? { error } : {}),
    ...(uniqueState !== undefined ? { uniqueState } : {}),
  };
}
export const RESYNC_CLOSE_CODE = 4002;
