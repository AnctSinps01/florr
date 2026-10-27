// 数量显示共用缩写。向下保留最多一位小数，避免把尚未达到的经验显示为已达到。
export function compactNumber(value) {
  const number = Math.max(0, Math.floor(Number(value) || 0));
  for (const [unit, divisor] of [["b", 1e9], ["m", 1e6], ["k", 1e3]]) {
    if (number >= divisor) return `${Math.floor(number / divisor * 10) / 10}${unit}`;
  }
  return String(number);
}

// Attribute values keep decimals below 1k and use the same k/m/b suffixes above.
export function compactStat(value) {
  const number = Math.floor((Number(value) || 0) * 1000) / 1000;
  return number >= 1e3
    ? compactNumber(number)
    : number.toLocaleString("zh-CN", { maximumFractionDigits: 3 });
}
