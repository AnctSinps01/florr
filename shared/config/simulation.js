// 共享模拟时序。TICK_RATE 是服务端权威 tick 频率；
// SNAPSHOT_RATE 是默认网络快照频率。
export const TICK_RATE = 25;
export const TICK_SECONDS = 1 / TICK_RATE;
export const SNAPSHOT_RATE = 10;
export const DROP_FLIGHT_SECONDS = 0.5;
// 训练假人 DPS：首次命中开始，持续无伤害这么久后重置。
export const TRAINING_DPS_RESET_SECONDS = 6;
export const TRAINING_DPS_MIN_SECONDS = 1;
// 快照可见范围必须比视口多留出余量，保证大体型单位在首个边角进入屏幕前送达。
export const SNAPSHOT_VIEW_MARGIN = 2600;
// 每片花瓣每 tick 的整数战斗结算次数。位置只计算一次，接触集合复用，
// 每次结算完整应用怪物扣血和花瓣耐久损耗。
export const PETAL_COMBAT_HITS = 10;
