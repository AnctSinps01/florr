import { oval, shape, TAU } from "../drawing.js";

// 紫色鞘翅 + 六枚深色斑点 + 左右两根可开合的大颚。
// 局部 −X 为前方；所有坐标仍在半径24的基准空间内，外层统一按实际半径缩放。
const ART = Object.freeze({
  fallback: "#9a63c6",
  rim: "#75449a",
  seam: "#7a469e",
  spot: "#7a469e",
  mandible: "#303030",
  // 与蚂蚁友方共用同一组黄色：主体深黄、斑点和内侧浅黄。
  allyBody: "#f3dd7c",
  allyAccent: "#E6CC42",
  shapeScale: 1.2,
  bodyX: 0,
  bodyRx: 20,
  bodyRy: 15,
  bodyPower: 2.44,
  bodySegments: 48,
  rimWidth: 3.4,
  seamWidth: 2.2,
  arcWidth: 3.3,
  arc: Object.freeze([
    Object.freeze([-10.4, 0.5]),
    Object.freeze([0, -1.0]),
    Object.freeze([10.4, 0.5]),
  ]),
  mouthX: -6.4,
  mouthY: 1.0,
  mouthLength: 29.5,
  mouthOuterArc: 2.0,
  mouthInnerArc: 1.06,
  mouthMeanAngle: 0.2,
  mouthSwing: 0.096,
  mouthWidth: 4.0,
  slowSpeed: 8,
  fastSpeed: 28,
  phaseX: 0.023,
  phaseY: 0.017,
  spotRadius: 2.5,
  spots: Object.freeze([
    Object.freeze([-8.5, -6.4]),
    Object.freeze([0, -7.9]),
    Object.freeze([8.5, -6.4]),
    Object.freeze([-8.5, 6.4]),
    Object.freeze([0, 7.9]),
    Object.freeze([8.5, 6.4]),
  ]),
});

// 在路径 p 上追加一段真实圆弧：S→E，bulge 指定鼓出方向，centralAngle 是
// 这段圆弧的圆心角。月牙两侧都用它，不能用 quadraticCurveTo 的抛物线代替。
function appendArc(p, sx, sy, ex, ey, nx, ny, centralAngle) {
  const dx = ex - sx,
    dy = ey - sy,
    length = Math.hypot(dx, dy);
  if (length < 1e-6) return;
  const angle = Math.min(TAU - 1e-4, Math.max(1e-4, centralAngle)),
    radius = length / (2 * Math.sin(angle / 2)),
    bulge = radius * Math.cos(angle / 2),
    cx = (sx + ex) / 2 - nx * bulge,
    cy = (sy + ey) / 2 - ny * bulge,
    start = Math.atan2(sy - cy, sx - cx),
    end = Math.atan2(ey - cy, ex - cx);
  let sweep = (end - start) % TAU;
  if (sweep < 0) sweep += TAU;
  const ccw = Math.abs(TAU - sweep - angle) < Math.abs(sweep - angle);
  p.arc(cx, cy, radius, start, end, ccw);
}

export const order = 4;
export const definition = {
  name: "Beetle",
  zh: "甲虫",
  color: "#9a63c6",
  hp: 1,
  damage: 2,
  xp: 1,
  drops: ["rock", "iris", "beetleEgg", "magnet"],
  baseSize: 1.5,
};
export const spawns = { desert: 1, forest: 3, jungle: 1 };

// Caller supplies positioning/rotation; mobs use radius/24, petals their icon size.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const c = ctx,
      t = Number.isFinite(time) ? time : 0,
      phase = (entity.x || 0) * ART.phaseX + (entity.y || 0) * ART.phaseY,
      ally = entity.egg === true || entity.ally === true,
      body = ally ? ART.allyBody : def?.color || ART.fallback,
      rim = ally ? ART.allyAccent : ART.rim,
      seam = ally ? ART.allyAccent : ART.seam,
      spot = ally ? ART.allyAccent : ART.spot,
      mandible = ART.mandible,
      speed = entity.aggro ? ART.fastSpeed : ART.slowSpeed,
      open = 0.5 + 0.5 * Math.sin(t * speed + phase);

    c.scale(ART.shapeScale, ART.shapeScale);

    // 一对嘴关于局部 X 轴镜像对称；mouthMeanAngle 是相对 X 轴的均值张角，
    // mouthSwing 是以该均值为中心的正负开合幅度。两侧用真实圆弧，不用抛物线。
    const HALF_PI = Math.PI / 2;
    for (const side of [-1, 1]) {
      const rootX = ART.mouthX,
        rootY = side * ART.mouthY,
        offset = ART.mouthMeanAngle + ART.mouthSwing * open,
        angle = Math.PI + side * offset,
        dirX = Math.cos(angle),
        dirY = Math.sin(angle),
        tipX = rootX + dirX * ART.mouthLength,
        tipY = rootY + dirY * ART.mouthLength,
        outX = Math.cos(angle + side * HALF_PI),
        outY = Math.sin(angle + side * HALF_PI);

      const outer = (p) => {
        p.moveTo(rootX, rootY);
        appendArc(p, rootX, rootY, tipX, tipY, outX, outY, ART.mouthOuterArc);
      };
      const inner = (p) => {
        p.moveTo(tipX, tipY);
        appendArc(p, tipX, tipY, rootX, rootY, outX, outY, ART.mouthInnerArc);
      };
      shape(
        c,
        (p) => {
          outer(p);
          appendArc(p, tipX, tipY, rootX, rootY, outX, outY, ART.mouthInnerArc);
          p.closePath();
        },
        mandible,
        null,
      );
      shape(c, outer, null, mandible, ART.mouthWidth);
      shape(c, inner, null, mandible, ART.mouthWidth);
      // 用实心圆盖住两个端点，保证任何开合角度下都是圆头，不会露尖。
      const cap = ART.mouthWidth / 2;
      oval(c, rootX, rootY, cap, cap, mandible, null);
      oval(c, tipX, tipY, cap, cap, mandible, null);
    }

    // 方椭圆不是圆角矩形，也不是普通椭圆：用高次超椭圆让上下边更平、
    // 四角连续圆滑，避免出现直边或圆角矩形的接缝。
    shape(
      c,
      (p) => {
        const exponent = 2 / ART.bodyPower;
        for (let i = 0; i <= ART.bodySegments; i++) {
          const angle = (TAU * i) / ART.bodySegments,
            co = Math.cos(angle),
            si = Math.sin(angle),
            x = ART.bodyX +
              Math.sign(co) * Math.pow(Math.abs(co), exponent) * ART.bodyRx,
            y = Math.sign(si) * Math.pow(Math.abs(si), exponent) * ART.bodyRy;
          if (i === 0) p.moveTo(x, y);
          else p.lineTo(x, y);
        }
        p.closePath();
      },
      body,
      rim,
      ART.rimWidth,
    );

    // 背部只画一小段弧线，不是贯穿身体的弯折中缝。
    shape(
      c,
      (p) => {
        const [start, control, end] = ART.arc;
        p.moveTo(...start);
        p.quadraticCurveTo(...control, ...end);
      },
      null,
      seam,
      ART.arcWidth,
    );
    for (const [x, y] of ART.spots)
      oval(c, x, y, ART.spotRadius, ART.spotRadius, spot, null);
  } finally {
    ctx.restore();
  }
}
