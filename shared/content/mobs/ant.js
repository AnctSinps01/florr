import { ellipse } from "../drawing.js";

// 两个主圆 + 半透明椭圆翅膀 + 两条圆弧口器。局部绘图以半径24为基准，
// 实际碰撞圆半径由 mobStats 的 baseSize × 稀有度体型比决定；引擎按
// 实际半径 / 24 缩放。两圆心中点落在碰撞圆圆心，头部最外缘 24.5
// 略超出基准24，因此缩放后也略超出实际碰撞圆。
const ART = Object.freeze({
  fallback: "#3b3b3b",
  ink: "#3b3b3b",
  shapeScale: 1.2,
  mouth: "#1b1b1b",
  inner: "#555555",
  allyInk: "#dab737",
  allyInner: "#f3dd7c",
  wingColor: "#ffffff66",
  wingX: 8,
  wingY: 7,
  wingRx: 12,
  wingRy: 6,
  wingAngle: 0.32,
  wingFlutter: 0.06,
  wingSpeed: 9,
  abdomenX: 7,
  abdomenRadius: 12,
  headX: -7,
  headRadius: 15,
  innerRadius: 5.5,
  headInnerRadius: 8.5,
  mouthWidth: 5.6,
  mouthCenterX: -12.6,
  mouthCenterY: 17,
  mouthRadius: 24,
  mouthArc: 1.0,
  mouthSwing: 0.05,
  slowSpeed: 8,
  fastSpeed: 28,
  slowOpen: 1.4,
  fastOpen: 2.8,
});

export const order = 3;
export const definition = {
  name: "Ant",
  zh: "蚂蚁",
  color: "#3b3b3b",
  hp: 1,
  damage: 1,
  speed: 60,
  aggro: 210,
  xp: 18,
  drops: ["egg", "leaf"],
};
export const spawns = { garden: 2, desert: 2, forest: 1, antHell: 2 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      egg = entity.egg === true || entity.ally === true,
      body = egg ? ART.allyInk : ART.ink,
      inner = egg ? ART.allyInner : ART.inner,
      open = (entity.aggro ? ART.fastOpen : ART.slowOpen) *
        (0.5 + 0.5 * Math.sin(t * (entity.aggro ? ART.fastSpeed : ART.slowSpeed))),
      flutter = Math.sin(t * ART.wingSpeed) * ART.wingFlutter;

    // 所有局部坐标、线宽和翅膀最后统一乘这个小数；碰撞圆不跟着变。
    c.scale(ART.shapeScale, ART.shapeScale);

    // 口器是圆环的一段，先画，随后头部会盖住其根部。
    c.save();
    try {
      c.strokeStyle = ART.mouth;
      c.lineWidth = ART.mouthWidth;
      c.lineCap = "round";
      for (const side of [-1, 1]) {
        c.save();
        try {
          c.translate(ART.mouthCenterX, side * ART.mouthCenterY);
          c.scale(1, side);
          // 默认中点半径为竖直方向，切线因此与蚂蚁身体方向平行。
          const mid = -Math.PI / 2,
            half = ART.mouthArc / 2,
            start = mid - half,
            end = mid + half,
            mx = Math.cos(mid) * ART.mouthRadius,
            my = Math.sin(mid) * ART.mouthRadius;
          c.translate(mx, my);
          c.rotate(open * ART.mouthSwing);
          c.translate(-mx, -my);
          c.beginPath();
          c.arc(0, 0, ART.mouthRadius, start, end);
          c.stroke();
        } finally {
          c.restore();
        }
      }
    } finally {
      c.restore();
    }

    ellipse(c, ART.abdomenX, 0, ART.abdomenRadius, ART.abdomenRadius, body, null);
    if (ART.innerRadius > 0)
      ellipse(c, ART.abdomenX, 0, ART.innerRadius, ART.innerRadius, inner, null);

    // 翅膀盖住腹部，但位于头部下方。
    for (const side of [-1, 1]) {
      c.save();
      try {
        c.translate(ART.wingX, side * ART.wingY);
        c.rotate(side * (ART.wingAngle + flutter));
        ellipse(c, 0, 0, ART.wingRx, ART.wingRy, ART.wingColor, null);
      } finally {
        c.restore();
      }
    }

    ellipse(c, ART.headX, 0, ART.headRadius, ART.headRadius, body, null);
    if (ART.headInnerRadius > 0)
      ellipse(c, ART.headX, 0, ART.headInnerRadius, ART.headInnerRadius, inner, null);
  } finally {
    ctx.restore();
  }
}
