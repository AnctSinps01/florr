// This type owns its icon geometry and colors; the engine supplies orbit pose.
const ART = Object.freeze({
  red: "#e85e62",
  blue: "#5b96e5",
  silver: "#e6ebed",
  edge: "#454b58",
  capLine: "#89939f",
  outlineWidth: 1.5,
  capLineWidth: 1,
  outerX: 9,
  innerX: 4,
  topY: -9,
  shoulderY: 1,
  bottomY: 10,
  innerBottomY: 5,
  capHeight: 3.5,
});

export const order = 21;
export const definition = {
  name: "Magnet",
  zh: "磁铁",
  color: "#a8b8d9",
  damage: 2,
  hp: 18,
  reload: 2,
  radius: 8,
  pickupRadius: 160,
  pickupRadiusPerRarity: 120,
  extend: false,
  description: "增加拾取半径，每升一阶线性增加同等范围。进攻和延展时保留普通轨道，防御时正常收拢。",
};

export const effects = {
  bonuses({ definition, rarity = 0 }) {
    const level = Math.max(0, Number.isFinite(rarity) ? Math.floor(rarity) : 0);
    return { pickupRadius: definition.pickupRadius + definition.pickupRadiusPerRarity * level };
  },
};

// A red/blue horseshoe magnet, shared by inventory cards and physical petals.
export function draw(ctx, entity = {}, time = 0, def = definition) {
  ctx.save();
  try {
    const a = ART;
    ctx.lineJoin = "round";
    ctx.lineWidth = a.outlineWidth;
    ctx.strokeStyle = a.edge;

    ctx.beginPath();
    ctx.moveTo(-a.outerX, a.topY);
    ctx.lineTo(-a.outerX, a.shoulderY);
    ctx.bezierCurveTo(-a.outerX, 7, -5, a.bottomY, 0, a.bottomY);
    ctx.lineTo(0, a.innerBottomY);
    ctx.bezierCurveTo(-2.5, a.innerBottomY, -a.innerX, 3.5, -a.innerX, a.shoulderY);
    ctx.lineTo(-a.innerX, a.topY);
    ctx.closePath();
    ctx.fillStyle = a.red;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(a.outerX, a.topY);
    ctx.lineTo(a.outerX, a.shoulderY);
    ctx.bezierCurveTo(a.outerX, 7, 5, a.bottomY, 0, a.bottomY);
    ctx.lineTo(0, a.innerBottomY);
    ctx.bezierCurveTo(2.5, a.innerBottomY, a.innerX, 3.5, a.innerX, a.shoulderY);
    ctx.lineTo(a.innerX, a.topY);
    ctx.closePath();
    ctx.fillStyle = a.blue;
    ctx.fill();

    ctx.fillStyle = a.silver;
    ctx.fillRect(-a.outerX, a.topY, a.outerX - a.innerX, a.capHeight);
    ctx.fillRect(a.innerX, a.topY, a.outerX - a.innerX, a.capHeight);
    ctx.beginPath();
    ctx.moveTo(-a.outerX, a.topY + a.capHeight);
    ctx.lineTo(-a.innerX, a.topY + a.capHeight);
    ctx.moveTo(a.innerX, a.topY + a.capHeight);
    ctx.lineTo(a.outerX, a.topY + a.capHeight);
    ctx.strokeStyle = a.capLine;
    ctx.lineWidth = a.capLineWidth;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-a.outerX, a.topY);
    ctx.lineTo(-a.outerX, a.shoulderY);
    ctx.bezierCurveTo(-a.outerX, 7, -5, a.bottomY, 0, a.bottomY);
    ctx.bezierCurveTo(5, a.bottomY, a.outerX, 7, a.outerX, a.shoulderY);
    ctx.lineTo(a.outerX, a.topY);
    ctx.lineTo(a.innerX, a.topY);
    ctx.lineTo(a.innerX, a.shoulderY);
    ctx.bezierCurveTo(a.innerX, 3.5, 2.5, a.innerBottomY, 0, a.innerBottomY);
    ctx.bezierCurveTo(-2.5, a.innerBottomY, -a.innerX, 3.5, -a.innerX, a.shoulderY);
    ctx.lineTo(-a.innerX, a.topY);
    ctx.closePath();
    ctx.strokeStyle = a.edge;
    ctx.lineWidth = a.outlineWidth;
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}
