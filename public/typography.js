import { GAME_TEXT, UI_TEXT_FILL, UI_COLORS } from "./ui-config.js";

export function gameFont(size) {
  return `${GAME_TEXT.weight} ${size}px ${GAME_TEXT.family}`;
}

// 普通文字默认白色；等级、伤害等有语义的颜色必须显式传入，不继承上次绘图的填色。
export function paintText(ctx, text, x, y, size, maxWidth, color = UI_COLORS.ink) {
  ctx.save();
  try {
    let actualSize = size;
    ctx.font = gameFont(actualSize);
    if (maxWidth !== undefined && maxWidth > 0) {
      const measuredWidth = ctx.measureText(text).width;
      if (measuredWidth > maxWidth) {
        actualSize *= maxWidth / measuredWidth;
        ctx.font = gameFont(actualSize);
      }
    }
    ctx.fillStyle = color;
    ctx.strokeStyle = GAME_TEXT.outlineColor;
    ctx.lineJoin = "round";
    ctx.lineWidth = actualSize * GAME_TEXT.outlineRatio;
    if (maxWidth === undefined) {
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    } else {
      ctx.strokeText(text, x, y, maxWidth);
      ctx.fillText(text, x, y, maxWidth);
    }
  } finally {
    ctx.restore();
  }
}

export function applyTypography() {
  const style = document.documentElement.style;
  style.setProperty("--ui-text-fill", UI_COLORS.ink);
  style.setProperty("--ui-muted-text-fill", UI_COLORS.muted);
  style.setProperty("--ui-settings-text-fill", UI_TEXT_FILL.settings);
  style.setProperty("--ui-right-text-fill", UI_TEXT_FILL.right);
  style.setProperty("--ui-slot-name-fill", UI_TEXT_FILL.slotName);
  style.setProperty("--game-font-family", GAME_TEXT.family);
  style.setProperty("--game-font-weight", String(GAME_TEXT.weight));
  style.setProperty("--game-text-outline-width", `${GAME_TEXT.outlineRatio / 2}em`);
  style.setProperty("--game-text-outline-color", GAME_TEXT.outlineColor);
}
