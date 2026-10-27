// Petal spring and contact tuning shared by the server simulation and client
// prediction. These are gameplay values, not per-petal artwork settings.
export const PETAL_MOTION = Object.freeze({
  stiffness: 300,
  damping: 8,
  maxSpeed: 1200,
  skin: 0.015,
  iterations: 10,
});

export const PETAL_ATTRACTION = Object.freeze({
  radiusMultiplier: 4.5,
  weight: 56,
});

// Petal orbit distances by stance. Only attack (the extended position) receives
// the range talent; defend and normal stay fixed.
export const PETAL_ORBIT = Object.freeze({
  attack: 112,
  defend: 42,
  normal: 68,
});

// Utility bonuses are linear by rarity. A petal can override either table with
// its own definition.speedTable / definition.spinTable.
export const PETAL_SPEED_TABLE = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
export const PETAL_SPIN_TABLE = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
