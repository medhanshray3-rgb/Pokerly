export interface NetResult {
  playerId: string;
  net: number; // paise, positive = should receive
}

export interface Payment {
  fromPlayerId: string;
  toPlayerId: string;
  amount: number;
}

export function computeSettlement(results: NetResult[]): Payment[] {
  const creditors = results.filter(r => r.net > 0).map(r => ({ id: r.playerId, remaining: r.net })).sort((a, b) => b.remaining - a.remaining);
  const debtors = results.filter(r => r.net < 0).map(r => ({ id: r.playerId, remaining: -r.net })).sort((a, b) => b.remaining - a.remaining);
  const payments: Payment[] = [];
  let i = 0, j = 0;
  while (i < creditors.length && j < debtors.length) {
    const amt = Math.min(creditors[i].remaining, debtors[j].remaining);
    if (amt > 0) {
      payments.push({ fromPlayerId: debtors[j].id, toPlayerId: creditors[i].id, amount: amt });
    }
    creditors[i].remaining -= amt;
    debtors[j].remaining -= amt;
    if (creditors[i].remaining <= 0) i++;
    if (debtors[j].remaining <= 0) j++;
  }
  return payments;
}

export function settlementBalances(payments: Payment[]): { received: Record<string, number>; paid: Record<string, number> } {
  const received: Record<string, number> = {};
  const paid: Record<string, number> = {};
  for (const p of payments) {
    received[p.toPlayerId] = (received[p.toPlayerId] || 0) + p.amount;
    paid[p.fromPlayerId] = (paid[p.fromPlayerId] || 0) + p.amount;
  }
  return { received, paid };
}