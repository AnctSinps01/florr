// Rarity colors and growth scale are the single source for UI and gameplay.
export const RARITY_COLORS = Object.freeze([
  "#83bd66", "#ffe66d", "#659cf0", "#b978e8", "#ed6262", "#64ddd2", "#ff78b3",
]);
export const rarityColor = (rarity = 0) =>
  RARITY_COLORS[Math.max(0, Math.min(RARITY_COLORS.length - 1, Math.floor(Number(rarity) || 0)))];
export const RARITIES = Object.freeze([
  { name: "Common", zh: "普通", scale: 1 },
  { name: "Unusual", zh: "罕见", scale: 1.65 },
  { name: "Rare", zh: "稀有", scale: 2.7 },
  { name: "Epic", zh: "史诗", scale: 4.4 },
  { name: "Legendary", zh: "传说", scale: 7.1 },
  { name: "Mythic", zh: "神话", scale: 11.5 },
  { name: "Ultra", zh: "究极", scale: 18.5 },
].map((rarity, index) => Object.freeze({ ...rarity, color: RARITY_COLORS[index] })));
