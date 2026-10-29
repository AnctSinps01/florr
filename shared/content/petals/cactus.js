import { TAU, ellipse, legacyLine as line } from "../drawing.js";

// 仙人掌私有表：每张花瓣增加的最大生命值，直接修改各阶数值。
// 索引8由唯一和永恒共用，直接取表值，不再额外乘成长倍率。
const BONUS_HP_TABLE = Object.freeze([
  30,                 // 0 普通
  90,   // 1 罕见
  270,                 // 2 稀有
  810,   // 3 史诗
  2430,                // 4 传说
  7290,   // 5 神话
  21870,                // 6 究极
  65610,  // 7 超级
  196830, // 8 唯一/永恒
]);

const ART = Object.freeze({
  borderColor: "#64745a",
  strokeWidth: 1.6,
  bodyRx: 8,
  bodyRy: 10,
  bodyStroke: 1.5,
  rib: "#418656",
  ribStroke: 0.8,
  spikeCount: 5,
  spikeStroke: 1.2,
});

export const order = 6;
export const definition = {
  name: "Cactus",
  zh: "仙人掌",
  color: "#63b77e",
  damage: 15,
  hp: 70,
  reload: 3.5,
  radius: 12,
  description: "增加花朵最大生命值。",
};

export const effects = {
  bonuses({ rarity = 0 }) {
    const level = Math.max(0, Math.min(BONUS_HP_TABLE.length - 1, rarity));
    return { bonusHp: BONUS_HP_TABLE[level] };
  },
};

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      p = def,
      type = "cactus",
      col = p.color,
      border = ART.borderColor;
    c.lineWidth = ART.strokeWidth;

    ellipse(c, 0, 0, ART.bodyRx, ART.bodyRy, col, border, ART.bodyStroke);
    for (let i = -1; i <= 1; i++)
      line(
        c,
        [
          [i * 4, -5],
          [i * 4, 5],
        ],
        ART.rib,
        ART.ribStroke,
      );
    for (let i = 0; i < ART.spikeCount; i++) {
      const a = (i * TAU) / ART.spikeCount;
      line(
        c,
        [
          [Math.cos(a) * 7, Math.sin(a) * 8],
          [Math.cos(a) * 11, Math.sin(a) * 12],
        ],
        border,
        ART.spikeStroke,
      );
    }
  } finally {
    ctx.restore();
  }
}
