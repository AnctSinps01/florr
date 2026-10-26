import { PETALS, RARITIES, petalStats } from "/shared/catalog.js";

export const PETAL_TOOLTIP_STYLE = Object.freeze({
  backgroundColor: "#000000",
  backgroundOpacity: 0.5,
  gap: 8,
  textColor: "#ffffff",
  outlineColor: "#000000",
  outlineWidth: 2.2,
});
const FONT = 'Inter,"Segoe UI","Microsoft YaHei",sans-serif';
const number = (value) => value.toLocaleString("zh-CN", { maximumFractionDigits: 3 });
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function roundedRect(ctx, width, height) {
  const radius = 6;
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.arcTo(width, 0, width, height, radius);
  ctx.arcTo(width, height, 0, height, radius);
  ctx.arcTo(0, height, 0, 0, radius);
  ctx.arcTo(0, 0, width, 0, radius);
  ctx.closePath();
}

function outlinedText(ctx, text, x, y, color = PETAL_TOOLTIP_STYLE.textColor, maxWidth) {
  ctx.globalAlpha = 1;
  ctx.strokeStyle = PETAL_TOOLTIP_STYLE.outlineColor;
  ctx.lineWidth = PETAL_TOOLTIP_STYLE.outlineWidth;
  ctx.lineJoin = "round";
  ctx.fillStyle = color;
  if (maxWidth === undefined) {
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  } else {
    ctx.strokeText(text, x, y, maxWidth);
    ctx.fillText(text, x, y, maxWidth);
  }
}

/** Passive tooltip; only the background uses opacity. */
export function drawPetalTooltip(ctx, {
  petal, mouse, anchor, width, height, drawPetal, profile = null, count = null,
} = {}) {
  if (!ctx || !petal || !PETALS[petal.type] ||
      !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  const anchored = anchor && [anchor.x, anchor.y, anchor.w, anchor.h].every(Number.isFinite)
    && anchor.w >= 0 && anchor.h >= 0;
  if (!anchored && (!mouse || !Number.isFinite(mouse.x) || !Number.isFinite(mouse.y))) return;
  const rarity = Number(petal.rarity ?? 0);
  if (!Number.isInteger(rarity) || !RARITIES[rarity]) return;
  const base = PETALS[petal.type], rank = RARITIES[rarity];
  const stats = petalStats(petal.type, rarity);
  const rows = [
    ["伤害", number(stats.damage)],
    ["耐久", number(stats.hp)],
    ["再生时间", `${number(stats.reload)} 秒`],
  ];
  if (stats.heal) rows.push(["治疗", `${number(stats.heal)} / 秒`]);
  if (stats.bonusHp) rows.push(["最大生命加成", `+${number(stats.bonusHp)}`]);
  if (stats.poison) rows.push(["毒伤", `${number(stats.poison)} / 秒 · 3 秒`]);
  if (stats.speed) rows.push(["移速加成", `+${number(stats.speed)} 单位 / 秒`]);
  if (stats.spin) rows.push(["公转速度加成", `+${number(stats.spin)} 弧度 / 秒`]);

  const panelWidth = 212, padding = 9, lineHeight = 17, headerHeight = 29;
  const panelHeight = headerHeight + rows.length * lineHeight + padding;
  const margin = Math.min(6, width * 0.02, height * 0.02);
  const fit = Math.min(1, (width - margin * 2) / panelWidth, (height - margin * 2) / panelHeight);
  const renderedWidth = panelWidth * fit, renderedHeight = panelHeight * fit;
  let x, y;
  if (anchored) {
    x = anchor.x;
    y = anchor.y - PETAL_TOOLTIP_STYLE.gap - renderedHeight;
    if (y < margin) y = anchor.y + anchor.h + PETAL_TOOLTIP_STYLE.gap;
  } else {
    x = mouse.x + 13;
    y = mouse.y + 13;
    if (x + renderedWidth > width - margin) x = mouse.x - 13 - renderedWidth;
    if (y + renderedHeight > height - margin) y = mouse.y - 13 - renderedHeight;
  }
  x = clamp(x, margin, width - margin - renderedWidth);
  y = clamp(y, margin, height - margin - renderedHeight);

  ctx.save();
  try {
    ctx.globalCompositeOperation = "source-over";
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.translate(x, y);
    ctx.scale(fit, fit);
    roundedRect(ctx, panelWidth, panelHeight);
    ctx.globalAlpha = clamp(PETAL_TOOLTIP_STYLE.backgroundOpacity, 0, 1);
    ctx.fillStyle = PETAL_TOOLTIP_STYLE.backgroundColor;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `700 13px ${FONT}`;
    const name = `${base.zh || base.name} · `,
      quantity = Number.isFinite(count) && count >= 0 ? ` x${count}` : "",
      titleWidth = ctx.measureText(name + rank.zh + quantity).width;
    if (titleWidth > panelWidth - padding * 2)
      ctx.font = `700 ${13 * (panelWidth - padding * 2) / titleWidth}px ${FONT}`;
    outlinedText(ctx, name, padding, 16);
    outlinedText(ctx, rank.zh, padding + ctx.measureText(name).width, 16, rank.color);
    if (quantity) outlinedText(ctx, quantity, padding + ctx.measureText(name + rank.zh).width, 16);

    rows.forEach(([label, value], index) => {
      const rowY = headerHeight + index * lineHeight + lineHeight / 2;
      ctx.font = `500 11px ${FONT}`;
      ctx.textAlign = "left";
      outlinedText(ctx, label, padding, rowY, PETAL_TOOLTIP_STYLE.textColor, 91);
      ctx.font = `600 11px ${FONT}`;
      ctx.textAlign = "right";
      outlinedText(ctx, value, panelWidth - padding, rowY, PETAL_TOOLTIP_STYLE.textColor, 103);
    });
  } finally {
    ctx.restore();
  }
}
