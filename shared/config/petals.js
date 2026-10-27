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
