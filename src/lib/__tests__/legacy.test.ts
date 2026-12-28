import { describe, it, expect } from 'vitest';
import type { Hand, Player, Session, Action } from '../types';
import { normalizeSession } from '../session';
import { handEffectiveTotals, legacyPotsFromHand } from '../betting';
import { nextHandSetup } from '../engine';

function mkPlayers(): Player[] {
  return ['p1', 'p2', 'p3'].map(id => ({
    id,
    name: id.toUpperCase(),
    initialBalance: 10000,
    currentBalance: 10000,
    totalBuyIn: 10000,
    totalInvested: 0,
    totalWon: 0,
  }));
}

function mkLegacyAction(id: string, playerId: string, type: Action['type'], amount: number, stage: Action['stage'] = 'preflop'): Action {
  return { id, playerId, stage, type, amount, timestamp: 1000 };
}

function mkLegacySession(hand: Partial<Hand> & { actions?: Action[] }, extra: Partial<Session> = {}): Session {
  return {
    id: 's1',
    name: 'Old Session',
    currency: 'INR',
    players: mkPlayers(),
    hands: [{
      id: 'h1',
      number: 1,
      status: 'active',
      stage: 'preflop',
      actions: [],
      winners: [],
      ...hand,
    } as Hand],
    buyIns: [],
    transactions: [],
    currentHandId: 'h1',
    status: 'active',
    settlements: [],
    createdAt: 500,
    ...extra,
  };
}

describe('legacy saved hands', () => {
  it('normalizes missing arrays and clears a stale current hand id', () => {
    const raw = {
      id: 's1',
      name: 'Old',
      currency: 'INR',
      players: [{ id: 'p1', name: 'A' }, { id: 'p2', name: 'B' }],
      hands: [
        { id: 'h1', number: 1, status: 'completed', actions: [{ id: 'a1', playerId: 'p1', type: 'bet', amount: 500 }], winners: [{ potId: 'pot-0', playerIds: ['p1'], payouts: [{ playerId: 'p1', amount: 500 }] }] },
      ],
      currentHandId: 'h1',
      status: 'active',
    } as unknown as Session;
    const s = normalizeSession(raw);
    expect(s.currentHandId).toBeNull();
    expect(s.buyIns).toEqual([]);
    expect(s.settlements).toEqual([]);
    expect(s.players[0].currentBalance).toBe(0);
    expect(s.players[0].totalBuyIn).toBe(0);
    expect(s.hands[0].stage).toBe('river');
    expect(s.hands[0].actions[0].stage).toBe('river');
    expect(s.hands[0].actions[0].amount).toBe(500);
    expect(s.hands[0].winners[0].splitMode).toBe('equal');
    expect(s.hands[0].winners[0].payouts).toEqual([{ playerId: 'p1', amount: 500 }]);
  });

  it('keeps a legacy active hand active when it is the current hand', () => {
    const raw = mkLegacySession({
      actions: [mkLegacyAction('a1', 'p1', 'bet', 1000), mkLegacyAction('a2', 'p2', 'call', 1000)],
    });
    const s = normalizeSession(raw);
    expect(s.currentHandId).toBe('h1');
    expect(s.hands[0].dealerId).toBeUndefined();
    expect(s.hands[0].status).toBe('active');
    expect(s.hands[0].actions.map(a => a.type)).toEqual(['bet', 'call']);
  });

  it('maps an old "all-in" action type and stale action stage', () => {
    const raw = mkLegacySession({
      stage: 'flop',
      actions: [{ id: 'a1', playerId: 'p1', stage: 'bogus' as Action['stage'], type: 'all-in' as Action['type'], amount: 2000, timestamp: 0 }],
    });
    const s = normalizeSession(raw);
    expect(s.hands[0].actions[0].type).toBe('allin');
    expect(s.hands[0].actions[0].stage).toBe('flop');
  });

  it('legacy completed hand keeps raw totals (no refund) and rewards recorded payouts', () => {
    const hand: Hand = {
      id: 'h1', number: 1, status: 'completed', stage: 'river',
      actions: [
        mkLegacyAction('a1', 'p1', 'bet', 2000),
        mkLegacyAction('a2', 'p2', 'call', 2000),
        mkLegacyAction('a3', 'p3', 'fold', 0),
      ],
      winners: [{ potId: 'pot-0', playerIds: ['p1'], splitMode: 'equal', payouts: [{ playerId: 'p1', amount: 4000 }] }],
    };
    const { totals, refund } = handEffectiveTotals(hand, ['p1', 'p2', 'p3']);
    expect(refund).toBeNull();
    expect(totals).toEqual({ p1: 2000, p2: 2000, p3: 0 });
    const pots = legacyPotsFromHand(hand, ['p1', 'p2', 'p3']);
    expect(pots).toHaveLength(1);
    expect(pots[0]).toMatchObject({ label: 'Main Pot', amount: 4000 });
    expect([...pots[0].eligiblePlayerIds].sort()).toEqual(['p1', 'p2']);
  });

  it('gives a pot with no eligible winner a safe fallback so the hand can close', () => {
    // Old hand where both contributors folded and a third player never acted.
    const hand: Hand = {
      id: 'h1', number: 1, status: 'active', stage: 'preflop',
      actions: [
        mkLegacyAction('a1', 'p1', 'bet', 1000),
        mkLegacyAction('a2', 'p2', 'call', 1000),
        mkLegacyAction('a3', 'p1', 'fold', 0),
        mkLegacyAction('a4', 'p2', 'fold', 0),
      ],
      winners: [],
    };
    const pots = legacyPotsFromHand(hand, ['p1', 'p2', 'p3']);
    expect(pots).toHaveLength(1);
    expect(pots[0].amount).toBe(2000);
    expect(pots[0].eligiblePlayerIds).toEqual(['p3']);
  });

  it('legacy hands do not affect the engine hand configuration of new hands', () => {
    const raw = mkLegacySession({
      status: 'completed',
      actions: [mkLegacyAction('a1', 'p1', 'bet', 1000)],
      winners: [],
    }, { currentHandId: null });
    const s = normalizeSession(raw);
    const setup = nextHandSetup(s)!;
    expect(setup.participantIds).toEqual(['p1', 'p2', 'p3']);
    expect(setup.dealerId).toBe('p1');
    expect(setup.smallBlindId).toBe('p2');
    expect(setup.bigBlindId).toBe('p3');
  });
});
