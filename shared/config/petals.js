// 服务端模拟和客户端预测共用的花瓣弹簧与接触参数。
// 这些是玩法数值，不是单张花瓣的绘图配置。
export const PETAL_MOTION = Object.freeze({
  stiffness: 300,
  damping: 8,
  maxSpeed: 1200,
  skin: 0.015,
  iterations: 10,
});

export const PETAL_ATTRACTION = Object.freeze({
  radiusMultiplier: 4.5,
  weight: 32,
});

// 各姿态下的花瓣轨道距离。只有进攻/延展位吃延伸天赋，
// 普通位和防御位保持固定。
export const PETAL_ORBIT = Object.freeze({
  attack: 104,
  defend: 32,
  normal: 56,
});

// 功能加成按0..8共九个属性阶取表，唯一/永恒共用索引8。
// 单张花瓣可用自己的九项 definition.speedTable / definition.spinTable 覆盖对应表。
export const PETAL_SPEED_TABLE = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 24]);
export const PETAL_SPIN_TABLE = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 24]);
