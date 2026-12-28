export function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function toRupees(paise: number): number {
  return paise / 100;
}

export function formatMoney(paise: number, symbol = '₹'): string {
  const r = paise / 100;
  // format with 2 decimals, trim trailing zeros? keep 2 for consistency
  const fixed = r.toFixed(2);
  // remove .00? keep for money
  return `${symbol}${fixed}`;
}

export function formatMoneyCompact(paise: number, symbol = '₹'): string {
  const r = paise / 100;
  if (Number.isInteger(r)) return `${symbol}${r}`;
  return `${symbol}${r.toFixed(2)}`;
}