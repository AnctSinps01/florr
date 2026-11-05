import { PETALS, MOBS, RARITIES, petalStats } from "/shared/catalog.js";
import { rarityStatIndex } from "/shared/rarities.js";
import { compactStat } from "/shared/format.js";
import { talentState } from "/shared/talents.js";
import { resolvePetalBodyCount } from "/shared/presentation/multi-body.js";
import { gameFont, paintText } from "./typography.js";
import { PETAL_TOOLTIP } from "./ui-config.js";

export const PETAL_TOOLTIP_STYLE = PETAL_TOOLTIP;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function roundedRect(ctx, width, height) {
  const radius = PETAL_TOOLTIP.radius;
  ctx.beginPath();
  ctx.moveTo(radius, 0);
  ctx.arcTo(width, 0, width, height, radius);
  ctx.arcTo(width, height, 0, height, radius);
  ctx.arcTo(0, height, 0, 0, radius);
  ctx.arcTo(0, 0, width, 0, radius);
  ctx.closePath();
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
  const talents = talentState(profile),
    reload = stats.reload * (1 - talents.reloadBonus),
    hp = stats.hp * (1 + talents.petalHealthBonus);
  const egg = PETALS[petal.type].egg,
    bodyCount = resolvePetalBodyCount(stats, petal, talents);
  const rows = [
    [!egg && bodyCount > 1 ? "每主体伤害" : "伤害", compactStat(stats.damage)],
    [!egg && bodyCount > 1 ? "每主体耐久" : "耐久", compactStat(hp)],
    ["再生时间", `${compactStat(reload)} 秒`],
  ];
  if (egg) {
    rows.push(["虫卵", `${bodyCount} 枚 · 每枚独立耐久`]);
    rows.push(["孵化", `${RARITIES[Math.max(0, rarityStatIndex(rarity) - 1)].zh} ${MOBS[egg.mob]?.zh || egg.mob}`]);
  }
  if (!egg && bodyCount > 1) {
    rows.push(["主体", `${bodyCount} 枚 · 每枚独立耐久`]);
    rows.push(["总伤害", compactStat(stats.damage * bodyCount)]);
  }
  if (stats.heal) rows.push(["治疗", `${compactStat(stats.heal)} / 秒`]);
  if (stats.bonusHp) rows.push(["最大生命加成", `+${compactStat(stats.bonusHp)}`]);
  if (stats.poison) rows.push(["毒伤", `${compactStat(stats.poison)} / 秒 · 3 秒`]);
  if (stats.speed) rows.push(["移速加成", `+${compactStat(stats.speed)} 单位 / 秒`]);
  if (stats.spin) rows.push(["公转速度加成", `+${compactStat(stats.spin)} 弧度 / 秒`]);
  if (stats.pickupRadius) rows.push(["拾取半径加成", `+${compactStat(stats.pickupRadius)} 单位`]);

  const panelWidth = PETAL_TOOLTIP.panelWidth, padding = PETAL_TOOLTIP.padding,
    lineHeight = PETAL_TOOLTIP.lineHeight, headerHeight = PETAL_TOOLTIP.headerHeight;
  const panelHeight = headerHeight + rows.length * lineHeight + padding;
  const margin = Math.min(PETAL_TOOLTIP.marginMax, width * PETAL_TOOLTIP.marginRatio, height * PETAL_TOOLTIP.marginRatio);
  const fit = Math.min(1, (width - margin * 2) / panelWidth, (height - margin * 2) / panelHeight);
  const renderedWidth = panelWidth * fit, renderedHeight = panelHeight * fit;
  let x, y;
  if (anchored) {
    x = anchor.x;
    y = anchor.y - PETAL_TOOLTIP_STYLE.gap - renderedHeight;
    if (y < margin) y = anchor.y + anchor.h + PETAL_TOOLTIP_STYLE.gap;
  } else {
    x = mouse.x + PETAL_TOOLTIP.offset;
    y = mouse.y + PETAL_TOOLTIP.offset;
    if (x + renderedWidth > width - margin) x = mouse.x - PETAL_TOOLTIP.offset - renderedWidth;
    if (y + renderedHeight > height - margin) y = mouse.y - PETAL_TOOLTIP.offset - renderedHeight;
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
    let titleSize = PETAL_TOOLTIP.titleSize;
    ctx.font = gameFont(titleSize);
    const name = `${base.zh || base.name} · `,
      quantity = Number.isFinite(count) && count >= 0 ? ` x${count}` : "",
      titleWidth = ctx.measureText(name + rank.zh + quantity).width;
    if (titleWidth > panelWidth - padding * 2) {
      titleSize *= (panelWidth - padding * 2) / titleWidth;
      ctx.font = gameFont(titleSize);
    }
    paintText(ctx, name, padding, PETAL_TOOLTIP.titleY, titleSize, undefined, PETAL_TOOLTIP_STYLE.textColor);
    paintText(ctx, rank.zh, padding + ctx.measureText(name).width, PETAL_TOOLTIP.titleY, titleSize, undefined, rank.color);
    if (quantity) paintText(ctx, quantity, padding + ctx.measureText(name + rank.zh).width, PETAL_TOOLTIP.titleY, titleSize, undefined, PETAL_TOOLTIP_STYLE.textColor);

    rows.forEach(([label, value], index) => {
      const rowY = headerHeight + index * lineHeight + lineHeight / 2;
      ctx.font = gameFont(PETAL_TOOLTIP.rowFontSize);
      ctx.textAlign = "left";
      paintText(ctx, label, padding, rowY, PETAL_TOOLTIP.rowFontSize, PETAL_TOOLTIP.labelMaxWidth, PETAL_TOOLTIP_STYLE.textColor);
      ctx.textAlign = "right";
      paintText(ctx, value, panelWidth - padding, rowY, PETAL_TOOLTIP.rowFontSize, PETAL_TOOLTIP.valueMaxWidth, PETAL_TOOLTIP_STYLE.textColor);
    });
  } finally {
    ctx.restore();
  }
}
