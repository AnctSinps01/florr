// 通用 Canvas UI 调参入口。修改后刷新页面生效。
// 长度单位：CSS 像素；duration / reducedDuration 和带 Ms 的字段：毫秒。
// 透明度与归一化位置：0–1；缩放/倍率按字段取值；旋转角：弧度。
// prefs.motion 为 true 时使用减少动态效果的参数。

// reload 两条射线的角速度为 nω、(n+1)ω，ω 仍由各花瓣的 reload 时长决定。
export const CARD_RELOAD_SPIN_N = 3;
// 每个 RGB 通道固定减少的数值（0–255），越大越暗，透明度不变。
export const CARD_DARKEN_AMOUNT = 42;

export const UI_COLORS = Object.freeze({
  ink: "#ffffff", muted: "#ffffff", cream: "#fffdf2", line: "#d6dfc8",
});

export const PANEL_LAYOUT = Object.freeze({
  cardSize: 44, gap: 5, padding: 6, margin: 12,
  inventoryWidth: 260, inventoryHeight: 360, inventoryColumns: 5,
  craftWidth: 386, craftHeight: 520, craftControlsHeight: 176, craftPreviewSize: 64,
});
export const CRAFT_UI = Object.freeze({
  // 沿用原上半预览区底色，材料网格与滚动留白使用同一色。
  background: "#a9b88b",
  countdownColor: "#ff3b3b",
  splitButtons: Object.freeze({ xInset: 10, y: 121, height: 30, gap: 8, fontSize: 11 }),
  superMinControlsHeight: 168,
  superInfo: Object.freeze({ chanceY: 80, rulesY: 100, resultY: 165 }),
});
export const PANEL_THEMES = Object.freeze({
  inventory: Object.freeze({ fill: "#97b183", edge: "#426047", well: "#c8d5b6" }),
  craft: Object.freeze({ fill: CRAFT_UI.background, edge: "#506447", well: CRAFT_UI.background }),
  talents: Object.freeze({ fill: "#a9b88b", edge: "#506447", well: "#d2dbbc" }),
  settings: Object.freeze({ fill: "#a0b38a", edge: "#476247", well: "#ccd8b6" }),
});

// 全游戏字体与黑色描边。outlineRatio是Canvas线宽/实际字号；DOM可见外缘用其一半。
export const GAME_TEXT = Object.freeze({
  family: '\"Segoe UI\", \"Microsoft YaHei\", sans-serif', weight: 700,
  outlineRatio: 0.10, outlineColor: "#000000",
});
export const STATUS_BAR_STYLE = Object.freeze({
  emptyColor: "#000000", borderColor: "#000000",
  healthColor: "#7eff5a", damageColor: "#ff3b3b", xpColor: "#fffd75",
  lowFillOpacityPower: 0.7, damageHeightRatio: 0.9, defaultBorderWidth: 3,
});
export const UI_TEXT_FILL = Object.freeze({
  settings: "#ffffff", right: "#ffffff", slotName: "#ffffff",
});
export const HEALTH_TRAIL = Object.freeze({
  holdMs: 250, chaseMs: 260, reducedHoldMs: 0, reducedChaseMs: 120,
  greenChaseMs: 75, reducedGreenChaseMs: 25,
  snapThreshold: 0.001, stateTtlMs: 15000, pruneIntervalMs: 2000,
});

// 左上角无底板的胶囊状态条。exp 显示的是本级进度。
export const PLAYER_HUD = Object.freeze({
  x: 14, y: 20, healthWidth: 165, mobileHealthWidth: 150,
  xpWidth: 135, mobileXpWidth: 132, healthHeight: 34, xpHeight: 16, gap: 1.5,
  idFontSize: 18, xpFontSize: 11, padding: 15,
  avatarRadius: 24, avatarGap: 4, // 左侧花花主体半径；血条从花朵右侧弹出
  healthBorderWidth: 5  , xpBorderWidth: 2.5,
  healthBorderColor: "#000000", xpBorderColor: "#000000",
  textColor: "#fffdf2",
});
export const PLAYER_STATUS = Object.freeze({
  width: 64, height: 8, offsetY: 12, labelGap: 13, nameFontSize: 11, levelFontSize: 10,
  borderWidth: 1.25, textColor: "#fffdf2",
});
export const MOB_STATUS = Object.freeze({
  maxWidth: 140, minWidth: 60, height: 7, radiusWidthScale: 0.5,
  offsetY: 16, offsetYScale: 0.09, labelGap: 4, levelGap: 9, dpsGap: 11,
  nameFontSize: 11, levelFontSize: 10, dpsFontSize: 10,
  borderWidth: 1.0, textColor: "#fffdf2", dpsColor: "#fffdf2",
});
export const TALENT_LAYOUT = Object.freeze({
  width: 620, height: 520, rootX: 54, rootY: 138,
  nodeSize: 64, padding: 22, linkWidth: 3,
});
// 卡片库存和天赋点数共用同一套右上角倾斜角标。
export const COUNT_BADGE = Object.freeze({
  rightInset: 3, talentRightInset: -6, topOffset: 7, angle: 0.22,
  minFontSize: 10, maxFontSize: 14, fontRatio: 0.29, color: "#ffffff",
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
  craft: Object.freeze({ duration: 300, reducedDuration: 100, lift: 20, spin: Math.PI * 2 }),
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
  // 花瓣耐久变化平滑；不影响服务端结算。
  durabilityTimeMs: 120, reducedDurabilityTimeMs: 50,
});

export const CARD_ICON_CACHE = Object.freeze({
  // 位图尺寸由 logicalSize × pixelRatio 推导，当前为 80×80。
  // 仅影响图案缓存清晰度与内存，不改变卡片尺寸；三个值都应为正数，maxEntries 为整数。
  logicalSize: 40, pixelRatio: 2, maxEntries: 192,
});

// ============================================================================
// 以下为场景、实体、特效和面板绘制配置。数值与上方 UI 配置一样只在模块加载
// 时读取一次，绘制时直接使用，不会因为集中配置而增加每帧开销。
// ============================================================================

// 面板/按钮/图标/地图的统一调色板。语义名对应用途，不是独立主题系统。
export const UI_PALETTE = Object.freeze({
  shadow: "#264b3224",
  closeFill: "#c5d5ae", closeHover: "#e5edcc",
  closeStroke: "#4b6849", closeText: UI_COLORS.ink,
  primary: "#477759", primaryHover: "#568362",
  primaryDisabled: "#b6c4a6", primaryStroke: "#31533c",
  secondary: "#cbdab8", secondaryHover: "#e1e9ce", secondaryStroke: "#5b7752",
  barTrack: "#dce5cd", emptyPlus: UI_COLORS.ink, indexChip: "#fffdf2c9",
  scrollTrack: "#dce4ce", scrollThumb: "#91a582",
  panelHighlight: "#edf4d77a", panelTitle: UI_COLORS.ink,
  inventoryWellEdge: "#5c795866", craftWellEdge: "#6a7d5866",
  checkboxOn: "#fffdf1", checkboxOff: "#89968a",
  checkboxStroke: "#48664b", checkboxInner: "#4b674c",
  previewIdle: "#f0eddf", previewReady: "#dfe2dd", divider: "#5c7454",
  linkOn: "#52764d", linkOff: "#82956f",
  nodeOwned: "#c5dea0", nodeBuyable: "#f1dc9b", nodeLocked: "#c4ccb4",
  nodeOwnedEdge: "#4f7448", nodeLockedEdge: "#718360",
  settingsRow: "#cddbb780", settingsRowEdge: "#617b5366",
  toggleOn: "#7fa16b", toggleOff: "#d7dfca",  chatLog: "#a7bd8f99", chatLogEdge: "#53734c99",
  chatInput: "#bfd0a599", chatInputEdge: "#53734caa",
  backdropDeath: "#213e3550",
  touchBase: "#fffdf267", touchBaseEdge: "#fffdf28c",
  touchKnob: "#fffdf2cc", touchKnobEdge: "#a7b896",
  touchIdle: "#fffdf2be", touchIdleEdge: "#fffdf2c0", touchActive: "#91b078",
  toast: "#bdcfa6ed", toastEdge: "#4c6b48",
  rail: "#91ad7e", railHover: "#b9cda0", railActive: "#bfd19b",
  railEdge: "#466446", railInset: "#e4efd177",
  hint: "#e5eacbf5", hintEdge: "#56734c",
  iconBagBody: "#d3a15b", iconBagOutline: "#735238", iconBagStrap: "#805b35",
  iconBagPocket: "#b98147", iconBagGold: "#f5d88b", iconBagLine: "#f0cc85",
  iconTalentStem: "#466446", iconTalentLeaf: "#d6e8b1", iconTalentGold: "#f0ca62",
  iconCraftLeaf: "#67975e", iconCraftLeafEdge: "#436d46",
  iconCraftPetalEdge: "#96677a", iconCraftPetalA: "#f3cdd5", iconCraftPetalB: "#e9adc4",
  iconCraftGold: "#f0ca62", iconCraftGoldEdge: "#a07d3d", iconCraftGoldLight: "#fff1b7",
  iconSettings: "#98b5b7", iconSettingsEdge: "#4b716c",
  iconSettingsInner: "#e7e6bd", iconSettingsDot: "#698d77",
  mapBackground: "#cbd5ac", mapMob: "#7b6c4a66", mapBoss: "#b86657",
  mapPlayer: "#fff9dc", mapOther: "#fcf5cf", mapStroke: "#477759",
  mapSelfRing: "#fffbe890", mapGrid: "#4c6e4520", mapBorder: "#355b3c22",
  equipmentLabel: UI_COLORS.ink, transparent: "#ffffff00",
});

// Canvas 面板的通用内边距/尺寸。面板内部的路径坐标仍留在绘制函数中。
export const PANEL_ART = Object.freeze({
  frameRadius: 10, frameEdgeWidth: 2.5, frameEdgeInset: 1.25, frameEdgeRadius: 9,
  frameInnerInset: 4, frameInnerRadius: 7,
  frameInnerWidth: 1, frameShadowBlur: 18, frameShadowOffsetY: 5,
  mapPanel: Object.freeze({
    desktop: 154, mobile: 106, short: 76, topY: 12,
    xInset: 12, heightExtra: 38,
    headerInset: 9, footerInset: 6, contentInset: 7, contentTop: 25,
    titleCompact: 10, title: 12, onlineFont: 10, footerCompact: 8, footer: 9,
  }),
  rail: Object.freeze({
    gap: 11, desktop: 44, mobile: 40, min: 20, inset: 12, bottomOffset: 8,
    iconReference: 42, hintHeight: 16, hintFont: 10, hintPadding: 4,
    hintRight: 1, hintYOffset: 11,
  }),
  chat: Object.freeze({
    closedHeight: 29, openHeight: 36, logShort: 44, logMobile: 72, logDesktop: 105,
    minWidthMobile: 180, minWidthDesktop: 218, widthMobile: 218, widthDesktop: 282,
    gap: 8, x: 12, bottom: 12, rowHeight: 19, rowTop: 11,
    leftGuard: 24, rightGuard: 36, widthInset: 24,
    buttonWidthMobile: 145, buttonWidth: 190, buttonHeight: 29,
    logFont: 10, textInset: 7, inputHeight: 36, inputInset: 48,
    sendWidth: 43, sendHeight: 28, sendRight: 47, sendY: 4,
    inputTextY: 18, inputX: 9, inputTop: 3, inputH: 30, valueFont: 12,
    clipX: 8, clipWidthInset: 65, clipHeight: 30, valueWidthInset: 76,
    cursorTop: 9, cursorBottom: 26, radius: 8, buttonFont: 11,
  }),
  scrollbar: Object.freeze({ width: 4, inset: 5, top: 2, thumbMin: 22, hitWidth: 14 }),
  cardText: Object.freeze({
    labelMinWidth: 47, labelBottom: 9, labelFontMin: 8, labelFontMax: 10,
    labelFontRatio: 0.17, labelInset: 7, indexInset: 3, indexSize: 15, indexFont: 10,
    indexRadius: 5, emptyPlusMax: 25, emptyPlusRatio: 0.5,
  }),
  death: Object.freeze({
    width: 184, height: 62, inset: 12, startOffset: 20, font: 16,
    bodyGap: 70, radius: 14, borderWidth: 4,
  }),
  connection: Object.freeze({
    width: 490, inset: 24, height: 48, topShort: 5, top: 12, textInset: 13,
    textY: 24, textFont: 11, textWidthInset: 109,
    buttonRight: 92, buttonY: 9, buttonWidth: 80, buttonHeight: 30, buttonFont: 11,
  }),
  touch: Object.freeze({
    joystickShort: 72, joystick: 92, yMin: 150, offset: 51, mobileX: 62, desktopX: 14,
    knobSize: 36, knobTravel: 28, sideShort: 48, side: 55, gap: 8, rightInset: 14,
    textFont: 12, opacity: 0.76, baseRadius: 18,
  }),
  toast: Object.freeze({
    max: 3, widthInset: 32, padding: 30, topMin: 62, topRatio: 0.15,
    gap: 42, height: 34, font: 12, fontY: 17, textInset: 20, radius: 8,
  }),
  equipmentLabel: Object.freeze({ inset: 10, minX: 7, font: 10 }),
  settings: Object.freeze({
    width: 260, generalHeight: 218, soundHeight: 172, controlsHeight: 290,
    tabY: 46, tabHeight: 26, tabGap: 4, inset: 10,
    contentTop: 82, contentBottom: 10, rowStep: 38, rowHeight: 34,
    hintStep: 19, hintTop: 28,
  }),
  inventory: Object.freeze({
    header: 33, titleX: 6, titleY: 17, titleFont: 16, closeInset: 30, closeY: 5,
    closeSize: 24, widthExtra: 8, contentPad: 5, wellRadius: 5, wellInset: 1,
    rowTopExtra: 3, layoutSideMax: 26, layoutSideInset: 10, layoutBoxY: 3,
    layoutLabelFont: 8, layoutLabelOffset: 5, emptyLabelFont: 8, emptyLabelInset: 4,
    emptyHintY: 22,
  }),
});

// 世界/地形/装饰。颜色按语义分组；绘制路径和随机分布细节留在场景代码中。
export const SCENE_ART = Object.freeze({
  base: "#a9c28c", gridColor: "#476e4820", gridSize: 80, gridWidth: 1,
  borderColor: "#58734b99", borderWidth: 5,
  detailCell: 100, detailSeedX: 19.37, detailSeedY: 73.31, detailOffset: 90,
  detailSway: 2, grassWidth: 1.4,
  grassThreshold: 0.48, rockThreshold: 0.64, flowerThreshold: 0.84, bushThreshold: 0.96,
  flowerPaleThreshold: 0.74,
  rockHighlight: "#ffffff27", flowerPale: "#f3ebbf", flowerPink: "#e7c2bf",
  flowerCenter: "#e6ce78", grassAlpha: "88", rockAlpha: "55", flowerAlpha: "99", bushAlpha: "33",
  helperStroke: "#365440", helperLine: "#3e4f3b", helperWidth: 2,
});

// 玩家花朵。尺寸按 radius/24 的局部空间或 CSS 像素使用。
export const PLAYER_ART = Object.freeze({
  shadowColor: "#325b3320", shadowX: 2, shadowY: 9, shadowRx: 27, shadowRy: 17,
  invulnerableColor: "#fff7cb99", invulnerableWidth: 3,
  invulnerableRadius: 13, invulnerablePulse: 2, invulnerableSpeed: 4,
  rarityGlowRadius: 15, rarityGlowAlpha: "38", rarityGlowMin: 2,
  bodyFill: "#f6d75f", bodyStroke: "#8c8b46", bodyWidth: 2.8,
  deadEyeCross: 3,
  bodyHighlight: "#ffe995", bodyHighlightX: -8, bodyHighlightY: -7,
  bodyHighlightRx: 8, bodyHighlightRy: 4,
  eyeColor: "#3d5136", eyeRx: 2.5, eyeRy: 4,
  mouthColor: "#5c603a", mouthRadius: 7, mouthWidth: 2,
  cheekColor: "#eab36c88", cheekX: 13, cheekY: 4, cheekRx: 3, cheekRy: 1.7,
  flashBounds: Object.freeze({ x: -22, y: -22, width: 44, height: 44 }),
  petalSpinFactor: 0.8,
});

// 怪物通用阴影/白闪边界。图案本身仍由各 mob 模块配置。
export const MOB_ART = Object.freeze({
  shadowColor: "#294b3526", shadowOffsetX: 2, shadowOffsetYFactor: 0.45,
  shadowRxFactor: 0.94, shadowRyFactor: 0.5, deathMatchRadius: 64,
  eggColor: "#ffd52a",
  flashBounds: Object.freeze({ x: -50, y: -50, width: 100, height: 100 }),
});

// 小地图/右上地图面板。DOM 迷你地图与 Canvas 面板各有一套标记尺寸。
export const MINIMAP_ART = Object.freeze({
  dom: Object.freeze({
    size: 184, clipInset: 1, clipSize: 182, scaleArea: 160, center: 92,
    gridStep: 23, gridWidth: 0.5, borderWidth: 0.5,
    mobRadius: 1.6, bossRadius: 3.5, playerRadius: 2.7, selfRadius: 4.5,
    selfRingRadius: 7.5, selfRingWidth: 1, strokeWidth: 1,
  }),
  hud: Object.freeze({ mobRadius: 1, bossRadius: 2.8, playerRadius: 2, selfRadius: 3.3, strokeWidth: 1 }),
});

// 怪物伤害数字；合并窗口/生命周期/字号/重力等全部可调。
export const DAMAGE_TEXT = Object.freeze({
  mergeWindow: 300, duration: 1000, fontMin: 6, fontMax: 36, fontGain: 1.5,
  speedMin: 190, speedMax: 310, angleDegrees: 35, gravity: 480,
  fadeScale: 1.3, physical: "#df504a", poison: "#a665d8",
});
export const MOB_DEATH = Object.freeze({ duration: 240, scale: 1.45 });
// Reach contact halfway through the existing fade, while still visible.
export const PETAL_DEATH = Object.freeze({ contactTravelRatio: 0.5 });

// 粒子和掉落物/拾取卡。粒子上限用于限制低端设备上的绘制量。
export const PARTICLES = Object.freeze({
  burstCount: 12, dropBurstCount: 16, levelBurstCount: 35, levelBurstColor: "#ffe9a0",
  speedMin: 20, speedMax: 90, lifeMin: 0.5, lifeMax: 0.5,
  radiusMin: 2, radiusMax: 3, max: 450, drag: 2, fade: 2,
  pickupRarityGlow: 16, pickupRarityGlowRy: 10, pickupGlowY: 4, pickupGlowAlpha: "33",
});
export const EFFECTS = Object.freeze({
  dropDuration: 0.5, dropMinDuration: 0.2, dropMaxDuration: 1,
  flashDuration: 0.16, flashOpacity: 0.4, flashRiseSeconds: 0.035,
  flashAgeTolerance: 0.01,
  pendingDropTtlMs: 1250, dropFrameCount: 256, arcMax: 12, arcRatio: 0.16,
  dropScaleBase: 0.8, dropScaleGain: 0.2, dropScaleWave: 0.05, dropSpinTurns: 2,
  dropCardSize: 30, dropCardBorderColor: "#36544088", dropCardLineWidth: 2,
  dropCardRadius: 7, maxLayers: 24, cardTextureSize: 38,
  cardTextureResolution: 2, flashMaxScale: 16, flashMaxDimension: 2048, flashWhite: "#fff",
  removedDropTtlMs: 10000, cardTextureCacheMax: 192,
});
// 花瓣提示窗。
export const PETAL_TOOLTIP = Object.freeze({
  backgroundColor: "#000000", backgroundOpacity: 0.5, gap: 8, textColor: "#ffffff",
  panelWidth: 212, padding: 9, lineHeight: 17, headerHeight: 29,
  marginMax: 6, marginRatio: 0.02, titleSize: 13, rowFontSize: 11,
  titleY: 16, offset: 13, radius: 6, labelMaxWidth: 91, valueMaxWidth: 103,
});

// 客户端时序/网络/输入。不影响服务端 tick。
export const CLIENT_TIMING = Object.freeze({
  hudRefreshMs: 120, minimapRefreshMs: 200, maxFrameDt: 0.05,
  cameraFollowRate: 6, fpsSmoothing: 0.04, dprMax: 2,
  selfPositionTimeMs: 50, selfPositionSnapDistance: 500,
  demoCamera: Object.freeze({ x: 720, y: 2100, swayX: 30, swayY: 24, speedX: 0.065, speedY: 0.075 }),
  snapshotFallbackMs: 100, fallbackSnapshotRate: 10, fallbackFps: 60,
  snapshotClampMinMs: 20, snapshotClampMaxMs: 500,
  timelineDelayFactor: 1.4, timelineDelayMin: 0.14,
  moveTimeoutMs: 8000, connectTimeoutMs: 9000,
  retryBaseMs: 800, retryCapMs: 5000, retryExponentCap: 3,
  inputSendMs: 50, pingMs: 3000, respawnCooldownMs: 1200, toastMs: 3500,
  chatHistoryMax: 12, nameMaxLength: 18,
  joystickRadius: 38, mouseFollowSlowRadius: 34,
  cullMargin: 180, cullRadiusFactor: 2.5,
  inventoryIconSize: 64, inventoryIconScale: 1.8,
});

// 地形装饰细节（expanded-content-art.js）。
export const BIOME_DETAIL_ART = Object.freeze({
  oceanGrassA: "#6c9d7b", oceanGrassB: "#467e70", oceanGrassWidth: 2.3,
  oceanLeafFill: "#c9d6bd", oceanLeafStroke: "#638e80", oceanLeafWidth: 1,
  oceanVein: "#83a899", oceanVeinWidth: 0.8,
  oceanBubbleFill: "#cce5d322", oceanBubbleStroke: "#bad8ca", oceanBubbleWidth: 1,
  oceanGlint: "#e1edd7",
  jungleStem: "#487449", jungleStemWidth: 1.2,
  jungleLeaf: "#588553",
  jungleFrondFill: "#53824e", jungleFrondStroke: "#466d43", jungleFrondWidth: 1,
  jungleVeinA: "#89a86b", jungleVeinAWidth: 1,
  jungleVeinB: "#76965b", jungleVeinBWidth: 0.8,
  jungleFlowerStem: "#587d4b", jungleFlowerStemWidth: 1.4,
  jungleFlowerLeaf: "#6f9456",
  junglePetal: "#c79082", junglePetalStroke: "#7f7954", junglePetalWidth: 0.7,
  jungleFlowerCenter: "#d8be75",
  antPebble: "#aa8856", antPebbleStroke: "#866f48", antPebbleWidth: 0.7,
  antTrail: "#806847", antTrailWidth: 1, antTrailFineWidth: 0.8,
  antMoundOuter: "#b19463", antMoundOuterWidth: 4,
  antMoundInner: "#806c48", antMoundInnerWidth: 1.1,
  antMoundDot: "#665c3d",
});

// 音频合成为纯代码音效，不依赖外部资源。
export const AUDIO = Object.freeze({
  gain: 0.045, decayGain: 0.001, duration: 0.2, stopAfter: 0.21, rampDuration: 0.15,
  frequencies: Object.freeze({ hit: 180, level: 660, pickup: 880, craft: 520 }),
  ramps: Object.freeze({ hit: 80, level: 1320, pickup: 1100, craft: 80 }),
});
