import { describe, it, expect } from 'vitest';
import { calculatePots, splitEqually, allHandTotals } from '../betting';
import type { Hand, Action } from '../types';

function makeHand(actions: Action[]): Hand {
  return { id: 'h', number: 1, status: 'active', stage: 'preflop', actions, winners: [] };
}

describe('calculatePots', () => {
  it('main pot only', () => {
    const hand = makeHand([
      { id: '1', playerId: 'A', stage: 'preflop', type: 'bet', amount: 100, timestamp: 0 },
      { id: '2', playerId: 'B', stage: 'preflop', type: 'call', amount: 100, timestamp: 0 },
    ]);
    const pots = calculatePots(hand, ['A', 'B']);
    expect(pots.length).toBe(1);
    expect(pots[0].amount).toBe(200);
    expect(pots[0].eligiblePlayerIds.sort()).toEqual(['A', 'B']);
  });

  it('side pot with all-in', () => {
    const hand = makeHand([
      { id: '1', playerId: 'A', stage: 'preflop', type: 'bet', amount: 100, timestamp: 0 },
      { id: '2', playerId: 'B', stage: 'preflop', type: 'bet', amount: 200, timestamp: 0 },
      { id: '3', playerId: 'C', stage: 'preflop', type: 'bet', amount: 200, timestamp: 0 },
    ]);
    // simulate A all-in 100 by marking? amount only; all-in status not in action type here. Add allin action? Let's set A action type allin
    hand.actions[0].type = 'allin';
    const pots = calculatePots(hand, ['A', 'B', 'C']);
    // main pot 100*3=300 eligible B,C (A all-in but not folded, still eligible for main pot)
    expect(pots[0].amount).toBe(300);
    expect(pots[0].eligiblePlayerIds).toContain('A');
    expect(pots[1].amount).toBe(200);
    expect(pots[1].eligiblePlayerIds).toEqual(['B', 'C']);
  });

  it('folded cannot win', () => {
    // B folded but contributed? need contribution. Add B bet then fold? Let's make B contributed 50 then fold
    const h2 = makeHand([
      { id: '1', playerId: 'A', stage: 'preflop', type: 'bet', amount: 100, timestamp: 0 },
      { id: '2', playerId: 'B', stage: 'preflop', type: 'bet', amount: 50, timestamp: 0 },
      { id: '3', playerId: 'B', stage: 'preflop', type: 'fold', amount: 0, timestamp: 0 },
    ]);
    const pots = calculatePots(h2, ['A', 'B']);
    expect(pots[0].eligiblePlayerIds).toEqual(['A']);
  });
});

describe('splitEqually', () => {
  it('handles odd', () => {
    expect(splitEqually(10, 3)).toEqual([4, 3, 3]);
  });
});

describe('calculatePots edge cases', () => {
  it('multiple all-ins create multiple side pots', () => {
    const hand = makeHand([
      { id: '1', playerId: 'A', stage: 'preflop', type: 'bet', amount: 100, timestamp: 0 },
      { id: '2', playerId: 'B', stage: 'preflop', type: 'bet', amount: 200, timestamp: 0 },
      { id: '3', playerId: 'C', stage: 'preflop', type: 'bet', amount: 300, timestamp: 0 },
    ]);
    const pots = calculatePots(hand, ['A', 'B', 'C']);
    const total = pots.reduce((s, p) => s + p.amount, 0);
    expect(total).toBe(600);
    expect(pots.length).toBe(3);
  });

  it('folded player money stays in pot but ineligible', () => {
    const hand = makeHand([
      { id: '1', playerId: 'A', stage: 'preflop', type: 'bet', amount: 100, timestamp: 0 },
      { id: '2', playerId: 'B', stage: 'preflop', type: 'bet', amount: 100, timestamp: 0 },
      { id: '3', playerId: 'B', stage: 'preflop', type: 'fold', amount: 0, timestamp: 0 },
    ]);
    const pots = calculatePots(hand, ['A', 'B']);
    expect(pots[0].amount).toBe(200);
    expect(pots[0].eligiblePlayerIds).toEqual(['A']);
  });
});

describe('allHandTotals', () => {
  it('sums', () => {
    const hand = makeHand([
      { id: '1', playerId: 'A', stage: 'preflop', type: 'bet', amount: 20, timestamp: 0 },
      { id: '2', playerId: 'A', stage: 'flop', type: 'bet', amount: 30, timestamp: 0 },
    ]);
    expect(allHandTotals(hand)).toEqual({ A: 50 });
  });
});