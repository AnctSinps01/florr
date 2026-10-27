// Rarity colors and growth scale are the single source for UI and gameplay.
export const RARITY_COLORS = Object.freeze([
  "#83bd66", "#ffe66d", "#659cf0", "#b978e8", "#ed6262", "#64ddd2", "#ff78b3", "#81ffa4",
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
].map((rarity, index) => Object.freeze({ ...rarity, color: RARITY_COLORS[index] })));
