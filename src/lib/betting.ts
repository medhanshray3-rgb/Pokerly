import type { Hand, Stage, Pot } from './types';

export function handContributionsByStage(hand: Hand): Record<string, Record<Stage, number>> {
  const out: Record<string, Record<Stage, number>> = {};
  for (const a of hand.actions) {
    if (!out[a.playerId]) {
      out[a.playerId] = { preflop: 0, flop: 0, turn: 0, river: 0 };
    }
    out[a.playerId][a.stage] += a.amount;
  }
  return out;
}

export function playerHandTotal(hand: Hand, playerId: string): number {
  return hand.actions.filter(a => a.playerId === playerId).reduce((s, a) => s + a.amount, 0);
}

export function allHandTotals(hand: Hand): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of hand.actions) {
    out[a.playerId] = (out[a.playerId] || 0) + a.amount;
  }
  return out;
}

export function stageTotal(hand: Hand, stage: Stage): number {
  return hand.actions.filter(a => a.stage === stage).reduce((s, a) => s + a.amount, 0);
}

export function isFolded(hand: Hand, playerId: string): boolean {
  return hand.actions.some(a => a.playerId === playerId && a.type === 'fold');
}

export function isAllIn(hand: Hand, playerId: string): boolean {
  return hand.actions.some(a => a.playerId === playerId && a.type === 'allin');
}

export function foldedPlayers(hand: Hand): Set<string> {
  const s = new Set<string>();
  for (const a of hand.actions) if (a.type === 'fold') s.add(a.playerId);
  return s;
}

export function calculatePotsFromTotals(totals: Record<string, number>, folded: Set<string>, allPlayerIds: string[]): Pot[] {
  const items = allPlayerIds
    .map(id => ({ id, amount: totals[id] || 0 }))
    .filter(x => x.amount > 0);

  // iterative side-pot algorithm
  const active = items.map(x => ({ ...x, remaining: x.amount }));
  const raw: { amount: number; eligible: string[] }[] = [];
  while (active.length > 0 && active.some(p => p.remaining > 0)) {
    const contributors = active.filter(p => p.remaining > 0);
    const minRemaining = Math.min(...contributors.map(p => p.remaining));
    const amount = minRemaining * contributors.length;
    const eligible = contributors.filter(p => !folded.has(p.id)).map(p => p.id);
    if (amount > 0) raw.push({ amount, eligible });
    for (const p of contributors) p.remaining -= minRemaining;
    // remove exhausted
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i].remaining <= 0) active.splice(i, 1);
    }
  }

  // Merge adjacent slices that have the same eligible players (e.g. a folded
  // player's partial contribution should not create a separate side pot).
  const merged: { amount: number; eligible: string[] }[] = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    const sameEligible =
      last &&
      last.eligible.length === r.eligible.length &&
      last.eligible.every(e => r.eligible.includes(e));
    if (sameEligible) {
      last.amount += r.amount;
    } else {
      merged.push({ amount: r.amount, eligible: [...r.eligible] });
    }
  }

  const pots: Pot[] = merged.map((r, idx) => ({
    id: `pot-${idx}`,
    label: idx === 0 ? 'Main Pot' : `Side Pot ${idx}`,
    amount: r.amount,
    eligiblePlayerIds: r.eligible,
  }));
  return pots;
}

export function calculatePots(hand: Hand, allPlayerIds: string[]): Pot[] {
  return calculatePotsFromTotals(allHandTotals(hand), foldedPlayers(hand), allPlayerIds);
}

// Pots for a hand saved before the automatic engine. If old data leaves a pot
// without an eligible winner, fall back to the players still in the hand so the
// hand can still be closed without losing money.
export function legacyPotsFromHand(hand: Hand, allPlayerIds: string[]): Pot[] {
  const totals = allHandTotals(hand);
  const folded = foldedPlayers(hand);
  const pots = calculatePotsFromTotals(totals, folded, allPlayerIds);
  const nonFolded = allPlayerIds.filter(id => !folded.has(id));
  return pots.map(pot =>
    pot.eligiblePlayerIds.length > 0
      ? pot
      : { ...pot, eligiblePlayerIds: nonFolded.length > 0 ? nonFolded : [...allPlayerIds] },
  );
}

// Uncalled bet: a player's contribution above what any other player matched is returned.
export function computeUncalledRefundFromTotals(
  totals: Record<string, number>,
  playerIds: string[],
): { playerId: string; amount: number } | null {
  if (playerIds.length < 2) return null;
  const sorted = playerIds
    .map(id => ({ id, amt: totals[id] || 0 }))
    .sort((a, b) => b.amt - a.amt);
  const top = sorted[0];
  const second = sorted[1].amt;
  if (top.amt > second) return { playerId: top.id, amount: top.amt - second };
  return null;
}

// Effective totals for a completed hand: excludes the uncalled bet that goes back to its owner.
export function handEffectiveTotals(hand: Hand, allPlayerIds: string[]) {
  const totals = allHandTotals(hand);
  let refund: { playerId: string; amount: number } | null = null;
  if (hand.dealerId) {
    const ids = hand.playerIds && hand.playerIds.length > 0 ? hand.playerIds : allPlayerIds;
    refund = computeUncalledRefundFromTotals(totals, ids);
  }
  if (refund && refund.amount > 0) {
    totals[refund.playerId] = Math.max(0, (totals[refund.playerId] || 0) - refund.amount);
  }
  return { totals, refund: refund && refund.amount > 0 ? refund : null };
}

// split amount among n winners, remainder to first `remainder`
export function splitEqually(amount: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(amount / n);
  const rem = amount - base * n;
  const out = new Array(n).fill(base);
  for (let i = 0; i < rem; i++) out[i] += 1;
  return out;
}