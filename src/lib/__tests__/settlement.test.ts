import { describe, it, expect } from 'vitest';
import { computeSettlement } from '../settlement';

describe('computeSettlement', () => {
  it('balances', () => {
    const res = computeSettlement([
      { playerId: 'A', net: 30000 },
      { playerId: 'B', net: 20000 },
      { playerId: 'C', net: -10000 },
      { playerId: 'D', net: -25000 },
      { playerId: 'E', net: -15000 },
    ]);
    const totalPaid = res.reduce((s, p) => s + p.amount, 0);
    expect(totalPaid).toBeGreaterThan(0);
    expect(totalPaid).toBe(50000);
    // verify each creditor receives exact
    const recv: Record<string, number> = {};
    const paid: Record<string, number> = {};
    for (const p of res) { recv[p.toPlayerId] = (recv[p.toPlayerId]||0)+p.amount; paid[p.fromPlayerId]=(paid[p.fromPlayerId]||0)+p.amount; }
    expect(recv['A']).toBe(30000);
    expect(recv['B']).toBe(20000);
    expect(paid['C']).toBe(10000);
    expect(paid['D']).toBe(25000);
    expect(paid['E']).toBe(15000);
  });
});