// Shared simulation timing. TICK_RATE is authoritative server ticks per second;
// SNAPSHOT_RATE is the default network state rate.
export const TICK_RATE = 25;
export const TICK_SECONDS = 1 / TICK_RATE;
export const SNAPSHOT_RATE = 10;
export const DROP_FLIGHT_SECONDS = 0.5;
// Training-dummy DPS: start at first hit, reset after this much inactivity.
export const TRAINING_DPS_RESET_SECONDS = 6;
export const TRAINING_DPS_MIN_SECONDS = 1;
// Snapshot visibility must reach beyond the viewport by enough margin that a
// large body is delivered before its first visible corner enters the screen.
export const SNAPSHOT_VIEW_MARGIN = 2600;
