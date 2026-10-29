// Rarity colors and growth scale are the single source for UI and gameplay.
export const ULTRA_RARITY = 6;
export const SUPER_RARITY = 7;
export const UNIQUE_RARITY = 8;
export const ETERNAL_RARITY = 9;

// Eternal has its own identity and color, but shares Unique's one stat row.
export const rarityStatIndex = (rarity = 0) => {
  const index = Math.max(0, Math.floor(Number(rarity) || 0));
  return index === ETERNAL_RARITY ? UNIQUE_RARITY : index;
};

export const RARITY_COLORS = Object.freeze([
  "#83bd66", "#ffe66d", "#659cf0", "#b978e8", "#ed6262", "#64ddd2", "#ff78b3", "#81ffa4",
  "#4d515b", "#dedee3",
]);
export const rarityColor = (rarity = 0) =>
  RARITY_COLORS[Math.max(0, Math.min(RARITY_COLORS.length - 1, Math.floor(Number(rarity) || 0)))];
export const RARITIES = Object.freeze([
  { name: "Common", zh: "普通", scale: 1 },
  { name: "Unusual", zh: "罕见", scale: 3 },
  { name: "Rare", zh: "稀有", scale: 9 },
  { name: "Epic", zh: "史诗", scale: 27 },
  { name: "Legendary", zh: "传说", scale: 81 },
  { name: "Mythic", zh: "神话", scale: 243 },
  { name: "Ultra", zh: "究极", scale: 729 },
  { name: "Super", zh: "超级", scale: 2187 },
  { name: "Unique", zh: "唯一", scale: 6561 },
  { name: "Eternal", zh: "永恒", scale: 6561 },
].map((rarity, index) => Object.freeze({ ...rarity, color: RARITY_COLORS[index] })));
