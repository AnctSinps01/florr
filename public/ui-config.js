// 通用 Canvas UI 调参入口。修改后刷新页面生效。
// 长度单位：CSS 像素；duration / reducedDuration 和带 Ms 的字段：毫秒。
// 透明度与归一化位置：0–1；缩放/倍率按字段取值；旋转角：弧度。
// prefs.motion 为 true 时使用减少动态效果的参数。

// reload 两条射线的角速度为 nω、(n+1)ω，ω 仍由各花瓣的 reload 时长决定。
export const CARD_RELOAD_SPIN_N = 3;
// 每个 RGB 通道固定减少的数值（0–255），越大越暗，透明度不变。
export const CARD_DARKEN_AMOUNT = 42;

export const UI_COLORS = Object.freeze({
  ink: "#244b3d", muted: "#71836a", cream: "#fffdf2", line: "#d6dfc8",
});

export const PANEL_LAYOUT = Object.freeze({
  cardSize: 44, gap: 5, padding: 6, margin: 12,
  inventoryWidth: 260, inventoryHeight: 360, inventoryColumns: 5,
  craftWidth: 386, craftHeight: 520, craftControlsHeight: 176, craftPreviewSize: 64,
});
export const PANEL_THEMES = Object.freeze({
  inventory: Object.freeze({ fill: "#97b183", edge: "#426047", well: "#c8d5b6" }),
  craft: Object.freeze({ fill: "#a9b88b", edge: "#506447", well: "#d2dbbc" }),
  settings: Object.freeze({ fill: "#a0b38a", edge: "#476247", well: "#ccd8b6" }),
});

export const CARD_STYLE = Object.freeze({
  borderWidth: 2.6, emptyBorderWidth: 1.6, borderInset: 1,
  borderBrightness: 0.62,
  backgroundRadius: Object.freeze({ min: 7, ratio: 0.16 }),
  clipRadius: Object.freeze({ min: 5, ratio: 0.14 }),
  borderRadius: Object.freeze({ min: 6, ratio: 0.15 }),
  fadedOpacity: 0.32,
  largeCardWidth: 62, iconReferenceSize: 37, smallIconReferenceSize: 35,
  iconCenterY: Object.freeze({ noLabel: 0.5, large: 0.4, small: 0.48 }),
  colors: Object.freeze({
    emptyFill: "#e6ead9b8", invalidShade: "#687862",
    invalidRarityBorder: "#52634c", emptyBorder: "#849679",
  }),
});
// 线宽以路径为中心向两侧延伸；耐久填色起点跟随真实的边框内侧。
// 不单独调这个派生值，修改上面的 borderInset / borderWidth 即可。
export const CARD_INNER_INSET = CARD_STYLE.borderInset + CARD_STYLE.borderWidth / 2;

export const CARD_MOTION = Object.freeze({
  equip: Object.freeze({ duration: 280, reducedDuration: 120, lift: 18, reducedLift: 0 }),
  return: Object.freeze({
    duration: 310, reducedDuration: 130, lift: 14, reducedLift: 0,
    startSize: 48, fallbackTargetSize: 40,
  }),
  bounce: Object.freeze({ duration: 180, reducedDuration: 100, lift: 14, reducedLift: 0, scale: 0.08 }),
  craft: Object.freeze({ duration: 300, reducedDuration: 100, lift: 20 }),
  drag: Object.freeze({ opacity: 0.95 }),
});
export const SLOT_SWAP_MOTION = Object.freeze({
  duration: 230, reducedDuration: 100, bend: 12,
  repeatGuardMs: 650, acknowledgementGuardMs: 1500,
});
export const DEATH_BUTTON_MOTION = Object.freeze({ duration: 360, reducedDuration: 0 });

export const SLOT_LAYOUT = Object.freeze({
  desktopSize: 56, mobileSize: 52, shortSize: 43,
  desktopGap: 7, mobileGap: 5, widthInset: 34,
  reserveScale: 0.76, bankGap: 12,
  stackedBottomGap: 12, bottomInset: 14, topPadding: 10,
  target: Object.freeze({ padding: 3, borderWidth: 3, radius: 12, color: "#fffbe6" }),
});
export const UI_BREAKPOINTS = Object.freeze({ mobileWidth: 700, shortHeight: 560 });

export const UI_INPUT = Object.freeze({
  dragThreshold: 6,
  slotSnapMinDistance: 18, slotSnapWidthRatio: 0.4,
  touchScroll: Object.freeze({ distance: 6, verticalRatio: 1.2, windowMs: 180 }),
});
export const UI_MOTION = Object.freeze({
  scrollTimeMs: 75, panelTimeMs: 65, reducedPanelTimeMs: 25,
  dragFollowTimeMs: 55, reducedDragFollowTimeMs: 25,
  scrollSnapDistance: 0.1, panelSnapEpsilon: 0.002,
  // 仅限制 UI 平滑用的帧间隔，不改变世界模拟步长。
  maxFrameDtMs: 50, fallbackFps: 60,
  // reload 网络采样与本地平滑的重新校准阈值。
  reloadSyncThresholdMs: 75, reloadIncreaseThresholdMs: 10,
});

export const CARD_ICON_CACHE = Object.freeze({
  // 位图尺寸由 logicalSize × pixelRatio 推导，当前为 80×80。
  // 仅影响图案缓存清晰度与内存，不改变卡片尺寸；三个值都应为正数，maxEntries 为整数。
  logicalSize: 40, pixelRatio: 2, maxEntries: 192,
});
