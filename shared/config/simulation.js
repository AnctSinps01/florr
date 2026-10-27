// Shared simulation timing. TICK_RATE is authoritative server ticks per second;
// SNAPSHOT_RATE is the default network state rate.
export const TICK_RATE = 25;
export const TICK_SECONDS = 1 / TICK_RATE;
export const SNAPSHOT_RATE = 10;
export const DROP_FLIGHT_SECONDS = 0.5;
