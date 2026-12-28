import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../db', () => ({
  saveSession: vi.fn(async () => {}),
  loadSession: vi.fn(async () => undefined),
  listSessions: vi.fn(async () => []),
  deleteSession: vi.fn(async () => {}),
  exportSession: vi.fn(async () => ''),
}));

import { useGameStore } from '../../store/useGameStore';
import { getHandState, nextHandSetup } from '../engine';
import type { Session } from '../types';

async function newSession(players: { name: string; initial: number }[]) {
  await useGameStore.getState().createSession('Test', 'INR', players, 5, 10);
  const c = useGameStore.getState().current!;
  const id = (name: string) => c.players.find(p => p.name === name)!.id;
  const bal = (name: string) => useGameStore.getState().current!.players.find(p => p.name === name)!.currentBalance;
  return { c, id, bal };
}

function activeHand() {
  const c = useGameStore.getState().current!;
  return c.hands.find(h => h.id === c.currentHandId)!;
}

describe('store: automatic hand flow', () => {
  beforeEach(async () => {
    useGameStore.setState({ current: null, sessions: [] });
  });

  it('folding to one player auto-awards the pot and rotates dealer/blinds for the next hand', async () => {
    const { id, bal } = await newSession([
      { name: 'A', initial: 100 },
      { name: 'B', initial: 100 },
      { name: 'C', initial: 100 },
    ]);
    await useGameStore.getState().startHand();
    let c = useGameStore.getState().current!;
    let hand = activeHand();
    let st = getHandState(hand, c.players);
    expect(c.players.find(p => p.id === st.dealerId)!.name).toBe('A');
    expect(c.players.find(p => p.id === st.smallBlindId)!.name).toBe('B');
    expect(c.players.find(p => p.id === st.bigBlindId)!.name).toBe('C');
    expect(st.toAct).toBe(id('A'));

    await expect(useGameStore.getState().act(id('B'), 'fold')).rejects.toThrow(/not this player/i);
    await useGameStore.getState().act(id('A'), 'fold');
    const res = await useGameStore.getState().act(id('B'), 'fold');
    expect(res.handCompleted).toBe(true);
    expect(res.soleWinnerId).toBe(id('C'));

    c = useGameStore.getState().current!;
    hand = c.hands[0];
    expect(hand.status).toBe('completed');
    expect(c.currentHandId).toBeNull();
    expect(bal('A')).toBe(10000);
    expect(bal('B')).toBe(9500);
    expect(bal('C')).toBe(10500);

    // next hand: dealer rotates to B, SB C, BB A
    const setup = nextHandSetup(c)!;
    expect(c.players.find(p => p.id === setup.dealerId)!.name).toBe('B');
    expect(c.players.find(p => p.id === setup.smallBlindId)!.name).toBe('C');
    expect(c.players.find(p => p.id === setup.bigBlindId)!.name).toBe('A');
    await useGameStore.getState().startHand();
    hand = activeHand();
    const c2 = useGameStore.getState().current!;
    expect(hand.number).toBe(2);
    expect(c2.players.find(p => p.id === hand.dealerId)!.name).toBe('B');
    expect(c2.players.find(p => p.id === hand.smallBlindId)!.name).toBe('C');
    expect(c2.players.find(p => p.id === hand.bigBlindId)!.name).toBe('A');
  });

  it('showdown with main pot and side pot updates balances and recomputes on delete', async () => {
    const { id, bal } = await newSession([
      { name: 'A', initial: 100 },
      { name: 'B', initial: 300 },
      { name: 'C', initial: 500 },
    ]);
    await useGameStore.getState().startHand();
    await useGameStore.getState().act(id('A'), 'allin');
    await useGameStore.getState().act(id('B'), 'allin');
    const res = await useGameStore.getState().act(id('C'), 'allin');
    expect(res.newStage).toBe('showdown');
    expect(res.stageChanged).toBe(true);

    let c = useGameStore.getState().current!;
    const hand = activeHand();
    const st = getHandState(hand, c.players);
    expect(st.stage).toBe('showdown');
    expect(st.refund).toEqual({ playerId: id('C'), amount: 20000 });
    expect(st.pots).toHaveLength(2);
    expect(st.pots[0].amount).toBe(30000);
    expect(st.pots[1].amount).toBe(40000);

    // Main pot to A, side pot to B
    const winners: Record<string, string> = { 'pot-0': id('A'), 'pot-1': id('B') };
    await useGameStore.getState().endHand(st.pots.map(pot => ({
      potId: pot.id,
      playerIds: [winners[pot.id]],
      splitMode: 'equal' as const,
      payouts: [{ playerId: winners[pot.id], amount: pot.amount }],
    })));

    c = useGameStore.getState().current!;
    expect(bal('A')).toBe(30000); // 100 + 200 profit
    expect(bal('B')).toBe(40000); // 300 + 100 profit
    expect(bal('C')).toBe(20000); // 500 - 300
    expect(c.currentHandId).toBeNull();
    const done = c.hands[0];
    expect(done.uncalledRefund).toEqual({ playerId: id('C'), amount: 20000 });
    expect(done.status).toBe('completed');

    // Deleting the hand restores the original balances
    await useGameStore.getState().deleteHand(done.id);
    c = useGameStore.getState().current!;
    expect(c.players.find(p => p.name === 'A')!.currentBalance).toBe(10000);
    expect(c.players.find(p => p.name === 'B')!.currentBalance).toBe(30000);
    expect(c.players.find(p => p.name === 'C')!.currentBalance).toBe(50000);
  });

  it('split pot divides equally between multiple winners', async () => {
    const { id, bal } = await newSession([
      { name: 'A', initial: 100 },
      { name: 'B', initial: 100 },
    ]);
    await useGameStore.getState().startHand();
    await useGameStore.getState().act(id('A'), 'allin');
    const res = await useGameStore.getState().act(id('B'), 'allin');
    expect(res.newStage).toBe('showdown');
    const c = useGameStore.getState().current!;
    const hand = activeHand();
    const st = getHandState(hand, c.players);
    expect(st.pots[0].amount).toBe(20000);
    await useGameStore.getState().endHand([{
      potId: st.pots[0].id,
      playerIds: [id('A'), id('B')],
      splitMode: 'equal',
      payouts: [],
    }]);
    expect(bal('A')).toBe(10000);
    expect(bal('B')).toBe(10000);
  });

  it('rejects showdown payout when betting is not complete', async () => {
    await newSession([
      { name: 'A', initial: 100 },
      { name: 'B', initial: 100 },
    ]);
    await useGameStore.getState().startHand();
    await expect(useGameStore.getState().endHand([])).rejects.toThrow(/not complete/i);
  });

  it('undo last action restores the previous turn and street', async () => {
    const { id } = await newSession([
      { name: 'A', initial: 100 },
      { name: 'B', initial: 100 },
    ]);
    await useGameStore.getState().startHand();
    await useGameStore.getState().act(id('A'), 'call');
    await useGameStore.getState().act(id('B'), 'check');
    let c = useGameStore.getState().current!;
    let st = getHandState(activeHand(), c.players);
    expect(st.stage).toBe('flop');

    await useGameStore.getState().undoLast();
    c = useGameStore.getState().current!;
    st = getHandState(activeHand(), c.players);
    expect(st.stage).toBe('preflop');
    expect(st.toAct).toBe(id('B')); // big blind option restored

    await useGameStore.getState().undoLast();
    c = useGameStore.getState().current!;
    st = getHandState(activeHand(), c.players);
    expect(st.toAct).toBe(id('A')); // small blind to act again
    expect(st.seats.find(s => s.id === id('A'))!.roundContrib).toBe(500);

    await expect(useGameStore.getState().undoLast()).rejects.toThrow(/nothing to undo/i);
  });

  it('undo to a specific action removes that action and all after it', async () => {
    const { id } = await newSession([
      { name: 'A', initial: 100 },
      { name: 'B', initial: 100 },
      { name: 'C', initial: 100 },
    ]);
    await useGameStore.getState().startHand();
    await useGameStore.getState().act(id('A'), 'call');
    await useGameStore.getState().act(id('B'), 'call');
    await useGameStore.getState().act(id('C'), 'check');
    const c = useGameStore.getState().current!;
    const hand = activeHand();
    const st = getHandState(hand, c.players);
    expect(st.stage).toBe('flop');
    const bbCall = st.log.find(e => e.playerName === 'B' && e.text.includes('Call'))!;
    await useGameStore.getState().undoToAction(bbCall.actionId);
    const c2 = useGameStore.getState().current!;
    const st2 = getHandState(activeHand(), c2.players);
    expect(st2.stage).toBe('preflop');
    expect(st2.toAct).toBe(id('B'));
    expect(st2.seats.find(s => s.id === id('B'))!.roundContrib).toBe(500);
  });
});

describe('store: legacy saved hands', () => {
  function legacySession(): Session {
    const players = ['A', 'B', 'C'].map((name, i) => ({
      id: `p${i}`,
      name,
      initialBalance: 10000,
      currentBalance: 10000,
      totalBuyIn: 10000,
      totalInvested: 0,
      totalWon: 0,
    }));
    const session: Session = {
      id: 's1',
      name: 'Old Session',
      currency: 'INR',
      players,
      hands: [{
        id: 'h1',
        number: 1,
        status: 'active',
        stage: 'flop',
        actions: [
          { id: 'a1', playerId: 'p0', stage: 'preflop', type: 'bet', amount: 2000, timestamp: 1 },
          { id: 'a2', playerId: 'p1', stage: 'preflop', type: 'call', amount: 2000, timestamp: 2 },
          { id: 'a3', playerId: 'p2', stage: 'preflop', type: 'fold', amount: 0, timestamp: 3 },
        ],
        winners: [],
      }],
      buyIns: players.map(p => ({ id: `b-${p.id}`, playerId: p.id, amount: 10000, timestamp: 0 })),
      transactions: [],
      currentHandId: 'h1',
      status: 'active',
      settlements: [],
      createdAt: 1,
    };
    useGameStore.setState({ current: session, sessions: [session] });
    return session;
  }

  beforeEach(() => {
    useGameStore.setState({ current: null, sessions: [] });
  });

  it('rejects engine actions on a legacy active hand but finishes it with correct balances', async () => {
    legacySession();
    await expect(useGameStore.getState().act('p0', 'call')).rejects.toThrow(/old format/i);
    await expect(useGameStore.getState().undoLast()).rejects.toThrow(/old format/i);
    await useGameStore.getState().endHand([{ potId: 'pot-0', playerIds: ['p0'], splitMode: 'equal', payouts: [] }]);
    const c = useGameStore.getState().current!;
    expect(c.players.find(p => p.id === 'p0')!.currentBalance).toBe(12000);
    expect(c.players.find(p => p.id === 'p1')!.currentBalance).toBe(8000);
    expect(c.players.find(p => p.id === 'p2')!.currentBalance).toBe(10000);
    expect(c.hands[0].status).toBe('completed');
    expect(c.hands[0].winners[0].payouts).toEqual([{ playerId: 'p0', amount: 4000 }]);
    expect(c.currentHandId).toBeNull();
    expect(c.players.reduce((s, p) => s + p.currentBalance, 0)).toBe(30000);

    await useGameStore.getState().startHand();
    const next = useGameStore.getState().current!;
    const h2 = next.hands.find(h => h.id === next.currentHandId)!;
    expect(h2.number).toBe(2);
    expect(h2.dealerId).toBeDefined();
    expect(h2.smallBlindId).toBeDefined();
    expect(h2.bigBlindId).toBeDefined();
  });

  it('pays a legacy pot when the only remaining player contributed nothing', async () => {
    const session = legacySession();
    session.hands[0].actions = [
      { id: 'a1', playerId: 'p0', stage: 'preflop', type: 'bet', amount: 1000, timestamp: 1 },
      { id: 'a2', playerId: 'p1', stage: 'preflop', type: 'call', amount: 1000, timestamp: 2 },
      { id: 'a3', playerId: 'p0', stage: 'preflop', type: 'fold', amount: 0, timestamp: 3 },
      { id: 'a4', playerId: 'p1', stage: 'preflop', type: 'fold', amount: 0, timestamp: 4 },
    ];
    useGameStore.setState({ current: session });
    await useGameStore.getState().endHand([{ potId: 'pot-0', playerIds: ['p2'], splitMode: 'equal', payouts: [] }]);
    const c = useGameStore.getState().current!;
    expect(c.players.find(p => p.id === 'p2')!.currentBalance).toBe(12000);
    expect(c.players.find(p => p.id === 'p0')!.currentBalance).toBe(9000);
    expect(c.players.find(p => p.id === 'p1')!.currentBalance).toBe(9000);
  });

  it('discard removes a legacy active hand without changing balances', async () => {
    legacySession();
    await useGameStore.getState().discardHand();
    const c = useGameStore.getState().current!;
    expect(c.hands).toHaveLength(0);
    expect(c.currentHandId).toBeNull();
    expect(c.players.map(p => p.currentBalance)).toEqual([10000, 10000, 10000]);
  });

  it('closes a legacy hand with no recorded actions without money movement', async () => {
    const session = legacySession();
    session.hands[0].actions = [];
    useGameStore.setState({ current: session });
    await useGameStore.getState().endHand([]);
    const c = useGameStore.getState().current!;
    expect(c.hands[0].status).toBe('completed');
    expect(c.currentHandId).toBeNull();
    expect(c.players.map(p => p.currentBalance)).toEqual([10000, 10000, 10000]);
  });
});

describe('store: any number of players', () => {
  beforeEach(async () => {
    useGameStore.setState({ current: null, sessions: [] });
  });

  it('plays a heads-up hand with 2 players', async () => {
    const { id } = await newSession([
      { name: 'A', initial: 1000 },
      { name: 'B', initial: 1000 },
    ]);
    await useGameStore.getState().startHand();
    let c = useGameStore.getState().current!;
    let st = getHandState(activeHand(), c.players);
    expect(st.participantIds).toHaveLength(2);
    expect(c.players.find(p => p.id === st.dealerId)!.name).toBe('A');
    expect(st.smallBlindId).toBe(id('A'));
    expect(st.bigBlindId).toBe(id('B'));
    expect(st.toAct).toBe(id('A'));
    await useGameStore.getState().act(id('A'), 'call');
    await useGameStore.getState().act(id('B'), 'check');
    c = useGameStore.getState().current!;
    st = getHandState(activeHand(), c.players);
    expect(st.stage).toBe('flop');
    expect(st.toAct).toBe(id('B'));
  });

  it('starts a hand with 12 players and lets a player join mid-session', async () => {
    const players = Array.from({ length: 11 }, (_, i) => ({ name: `P${i + 1}`, initial: 1000 }));
    await newSession(players);
    await expect(useGameStore.getState().addPlayer('   ', 100)).rejects.toThrow(/name/i);
    await useGameStore.getState().addPlayer('Late Join', 250);
    let c = useGameStore.getState().current!;
    expect(c.players).toHaveLength(12);
    const late = c.players.find(p => p.name === 'Late Join')!;
    expect(late.currentBalance).toBe(25000);
    expect(late.totalBuyIn).toBe(25000);
    expect(late.initialBalance).toBe(25000);
    expect(c.buyIns.filter(b => b.playerId === late.id)).toHaveLength(1);

    await useGameStore.getState().startHand();
    c = useGameStore.getState().current!;
    const st = getHandState(activeHand(), c.players);
    expect(st.participantIds).toHaveLength(12);
    expect(c.players.find(p => p.id === st.dealerId)!.name).toBe('P1');
    expect(c.players.find(p => p.id === st.smallBlindId)!.name).toBe('P2');
    expect(c.players.find(p => p.id === st.bigBlindId)!.name).toBe('P3');
    expect(c.players.find(p => p.id === st.toAct)!.name).toBe('P4');
    expect(st.participantIds).toContain(late.id);
    expect(c.players.reduce((s, p) => s + p.currentBalance, 0))
      .toBe(c.players.reduce((s, p) => s + p.totalBuyIn, 0));
  });
});
