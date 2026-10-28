import { line, polygon } from "../drawing.js";

const ART = Object.freeze({
  fallbackBody: "#8c9295",
  border: "#535e55",
  bodyStroke: 1.8,
  facet: "#b9beb9",
  crease: "#656f68",
  creaseStroke: 1.5,
});

export const order = 17;
export const definition = {
  name: "Heavy",
  zh: "重型",
  color: "#727a85",
  damage: 30,
  hp: 130,
  reload: 5.4,
  radius: 13,
  description: "厚重的花瓣兼具伤害与耐久，破碎后需很久才能恢复。",
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, _entity, _time, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      col = def?.color;

    polygon(
      c,
      [
        [-10, -4],
        [-4, -10],
        [5, -9],
        [10, -2],
        [8, 8],
        [-3, 10],
        [-10, 5],
      ],
      col || ART.fallbackBody,
      ART.border,
      ART.bodyStroke,
    );
    polygon(
      c,
      [
        [-7, -3],
        [-3, -7],
        [4, -6],
        [1, -1],
      ],
      ART.facet,
      null,
    );
    line(
      c,
      [
        [2, 1],
        [7, 4],
        [6, 7],
      ],
      ART.crease,
      ART.creaseStroke,
    );
  } finally {
    ctx.restore();
  }
}
