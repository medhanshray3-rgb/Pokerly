import { describe, it, expect } from 'vitest';
import type { Hand, Player, Session, Action, ActionType } from '../types';
import { getHandState, validateActionRequest, nextHandSetup } from '../engine';
import { splitEqually } from '../betting';
import type { HandState } from '../engine';

function mkPlayers(stacks: Record<string, number>): Player[] {
  return Object.entries(stacks).map(([name, balance]) => ({
    id: name,
    name,
    initialBalance: balance,
    currentBalance: balance,
    totalBuyIn: balance,
    totalInvested: 0,
    totalWon: 0,
  }));
}

interface StartOpts { dealerId: string; sb?: number; bb?: number; }

function startHand(players: Player[], opts: StartOpts): Hand {
  const ids = players.map(p => p.id);
  const sb = opts.sb ?? 500;
  const bb = opts.bb ?? 1000;
  const dealerIdx = ids.indexOf(opts.dealerId);
  let sbId: string, bbId: string;
  if (ids.length === 2) {
    sbId = opts.dealerId;
    bbId = ids.find(id => id !== opts.dealerId)!;
  } else {
    sbId = ids[(dealerIdx + 1) % ids.length];
    bbId = ids[(dealerIdx + 2) % ids.length];
  }
  const hand: Hand = {
    id: 'h1', number: 1, status: 'active', stage: 'preflop', actions: [], winners: [],
    playerIds: ids, dealerId: opts.dealerId, smallBlindId: sbId, bigBlindId: bbId,
    smallBlind: sb, bigBlind: bb,
  };
  const post = (pid: string, amt: number, kind: 'sb' | 'bb') => {
    const p = players.find(x => x.id === pid)!;
    const posted = Math.min(amt, p.currentBalance);
    const allIn = posted >= p.currentBalance;
    hand.actions.push({
      id: `blind-${kind}`, playerId: pid, stage: 'preflop',
      type: allIn ? 'allin' : kind, amount: posted, timestamp: 0,
      ...(allIn ? { blind: kind } : {}),
    } as Action);
  };
  post(sbId, sb, 'sb');
  post(bbId, bb, 'bb');
  return hand;
}

function apply(hand: Hand, players: Player[], playerId: string, type: ActionType, raiseToPaise?: number): HandState {
  const state = getHandState(hand, players);
  const req = validateActionRequest(state, playerId, type, raiseToPaise);
  hand.actions.push({
    id: `a${hand.actions.length + 1}`, playerId, stage: state.street,
    type: req.type, amount: req.amount, timestamp: 0,
  });
  return getHandState(hand, players);
}

describe('automatic turn order and blinds', () => {
  it('heads-up: dealer posts small blind and acts first pre-flop; big blind acts first post-flop', () => {
    const players = mkPlayers({ A: 100000, B: 100000 });
    const hand = startHand(players, { dealerId: 'A' });
    let st = getHandState(hand, players);
    expect(st.smallBlindId).toBe('A');
    expect(st.bigBlindId).toBe('B');
    expect(st.toAct).toBe('A');
    expect(st.currentBet).toBe(1000);
    // A calls 500 more; B gets the option
    st = apply(hand, players, 'A', 'call');
    expect(st.seats.find(s => s.id === 'A')!.roundContrib).toBe(1000);
    expect(st.toAct).toBe('B');
    // B checks -> flop, big blind (B) acts first post-flop in heads-up
    st = apply(hand, players, 'B', 'check');
    expect(st.stage).toBe('flop');
    expect(st.toAct).toBe('B');
  });

  it('3-player: UTG (left of big blind) acts first pre-flop, small blind first post-flop', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 100000 });
    const hand = startHand(players, { dealerId: 'A' }); // SB B, BB C
    let st = getHandState(hand, players);
    expect(st.smallBlindId).toBe('B');
    expect(st.bigBlindId).toBe('C');
    expect(st.toAct).toBe('A');
    st = apply(hand, players, 'A', 'call');
    expect(st.toAct).toBe('B');
    st = apply(hand, players, 'B', 'call');
    expect(st.toAct).toBe('C');
    st = apply(hand, players, 'C', 'check');
    expect(st.stage).toBe('flop');
    expect(st.toAct).toBe('B');
  });

  it('10-player: pre-flop order starts left of the big blind', () => {
    const players = mkPlayers(Object.fromEntries('ABCDEFGHIJ'.split('').map(k => [k, 100000])));
    const hand = startHand(players, { dealerId: 'A' }); // SB B, BB C, UTG D
    let st = getHandState(hand, players);
    expect(st.toAct).toBe('D');
    for (const id of ['D', 'E', 'F', 'G', 'H', 'I', 'J']) {
      expect(st.toAct).toBe(id);
      st = apply(hand, players, id, 'fold');
    }
    // back to A (dealer) then B (SB) then C (BB)
    expect(st.toAct).toBe('A');
    st = apply(hand, players, 'A', 'call');
    expect(st.toAct).toBe('B');
    st = apply(hand, players, 'B', 'fold');
    expect(st.toAct).toBe('C');
    st = apply(hand, players, 'C', 'check');
    expect(st.stage).toBe('flop');
    // first active after dealer A is C (B folded, D..J folded)
    expect(st.toAct).toBe('C');
  });

  it('12-player: pre-flop order works for more than 10 players', () => {
    const ids = 'ABCDEFGHIJKL'.split('');
    const players = mkPlayers(Object.fromEntries(ids.map(k => [k, 100000])));
    const hand = startHand(players, { dealerId: 'A' }); // SB B, BB C, UTG D
    let st = getHandState(hand, players);
    expect(st.participantIds).toHaveLength(12);
    expect(st.toAct).toBe('D');
    for (const id of ['D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L']) {
      expect(st.toAct).toBe(id);
      st = apply(hand, players, id, 'fold');
    }
    // back to A (dealer), then B (SB) and C (BB)
    expect(st.toAct).toBe('A');
    st = apply(hand, players, 'A', 'call');
    expect(st.toAct).toBe('B');
    st = apply(hand, players, 'B', 'call');
    expect(st.toAct).toBe('C');
    st = apply(hand, players, 'C', 'check');
    expect(st.stage).toBe('flop');
  });

  it('rejects acting out of turn, after folding, and after all-in', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 100000 });
    const hand = startHand(players, { dealerId: 'A' });
    const st = getHandState(hand, players);
    expect(() => validateActionRequest(st, 'B', 'call')).toThrow(/not this player/i);
    apply(hand, players, 'A', 'fold');
    const st2 = getHandState(hand, players);
    expect(() => validateActionRequest(st2, 'A', 'call')).toThrow();
    apply(hand, players, 'B', 'allin');
    const st3 = getHandState(hand, players);
    expect(st3.toAct).toBe('C');
    expect(() => validateActionRequest(st3, 'B', 'call')).toThrow();
  });
});

describe('betting amounts and minimum raise', () => {
  it('call amount accounts for the player’s existing contribution', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 100000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    // A raises to 20 (2000 paise); B has 500 posted -> needs 1500 to call
    let st = apply(hand, players, 'A', 'raise', 2000);
    expect(st.toAct).toBe('B');
    expect(st.currentBet).toBe(2000);
    expect(st.legal!.callAmount).toBe(1500);
    expect(st.legal!.minRaiseTo).toBe(3000);
    expect(st.legal!.minRaiseIncrement).toBe(1000);
    st = apply(hand, players, 'B', 'call');
    expect(st.toAct).toBe('C');
    expect(st.legal!.callAmount).toBe(1000);
  });

  it('minimum raise: example with BB 10, bet 20, raise to 25 is rejected, 30 is legal', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 100000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    let st = apply(hand, players, 'A', 'raise', 2000);
    expect(st.toAct).toBe('B');
    expect(() => validateActionRequest(st, 'B', 'raise', 2500)).toThrow(/Minimum raise/i);
    expect(st.legal!.minRaiseTo).toBe(3000);
    st = apply(hand, players, 'B', 'raise', 3000);
    expect(st.currentBet).toBe(3000);
    expect(st.legal!.minRaiseTo).toBe(4000);
    // C cannot re-raise to 35; minimum is 40
    expect(() => validateActionRequest(st, 'C', 'raise', 3500)).toThrow(/Minimum raise/i);
    st = apply(hand, players, 'C', 'raise', 4000);
    expect(st.currentBet).toBe(4000);
  });

  it('post-flop opening bet minimum is the big blind', () => {
    const players = mkPlayers({ A: 100000, B: 100000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    apply(hand, players, 'A', 'call');
    apply(hand, players, 'B', 'check');
    const st = getHandState(hand, players);
    expect(st.stage).toBe('flop');
    expect(st.legal!.canBet).toBe(true);
    expect(st.legal!.minRaiseTo).toBe(1000);
    expect(() => validateActionRequest(st, st.toAct!, 'bet', 500)).toThrow(/Minimum bet/i);
    const after = apply(hand, players, st.toAct!, 'bet', 1000);
    expect(after.currentBet).toBe(1000);
    // next player can raise to at least 2000
    expect(after.legal!.minRaiseTo).toBe(2000);
    expect(() => validateActionRequest(after, after.toAct!, 'raise', 1500)).toThrow(/Minimum raise/i);
  });

  it('prevents betting more than the available balance', () => {
    const players = mkPlayers({ A: 10000, B: 10000, C: 10000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    const st = getHandState(hand, players);
    expect(() => validateActionRequest(st, 'A', 'raise', 20000)).toThrow(/exceeds/i);
    expect(() => validateActionRequest(st, 'A', 'allin')).not.toThrow();
  });
});

describe('round completion', () => {
  it('everyone checking advances flop, turn, river, showdown automatically', () => {
    const players = mkPlayers({ A: 100000, B: 100000 });
    const hand = startHand(players, { dealerId: 'A' });
    apply(hand, players, 'A', 'call');
    apply(hand, players, 'B', 'check');
    let st = getHandState(hand, players);
    expect(st.stage).toBe('flop');
    apply(hand, players, 'B', 'check');
    st = apply(hand, players, 'A', 'check');
    expect(st.stage).toBe('turn');
    apply(hand, players, 'B', 'check');
    st = apply(hand, players, 'A', 'check');
    expect(st.stage).toBe('river');
    apply(hand, players, 'B', 'check');
    st = apply(hand, players, 'A', 'check');
    expect(st.stage).toBe('showdown');
    expect(st.potTotal).toBe(2000);
  });

  it('folding to one player ends the hand and refunds the uncalled part of the blind', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 100000 });
    const hand = startHand(players, { dealerId: 'A' });
    apply(hand, players, 'A', 'fold');
    apply(hand, players, 'B', 'fold');
    const st = getHandState(hand, players);
    expect(st.handOverByFold).toBe(true);
    expect(st.soleWinnerId).toBe('C');
    expect(st.stage).not.toBe('showdown');
    // B posted 500 and folded, C posted 1000 -> 500 returned, pot 1000 eligible C
    expect(st.refund).toEqual({ playerId: 'C', amount: 500 });
    expect(st.potTotal).toBe(1000);
    expect(st.pots).toHaveLength(1);
    expect(st.pots[0].eligiblePlayerIds).toEqual(['C']);
  });

  it('a raise forces earlier callers to act again', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 100000 });
    const hand = startHand(players, { dealerId: 'A' });
    apply(hand, players, 'A', 'call');
    apply(hand, players, 'B', 'call');
    let st = apply(hand, players, 'C', 'check');
    expect(st.stage).toBe('flop');
    // On flop B checks, C checks, A bets -> B must act again
    apply(hand, players, 'B', 'check');
    apply(hand, players, 'C', 'check');
    st = apply(hand, players, 'A', 'bet', 1000);
    expect(st.toAct).toBe('B');
    expect(st.legal!.callAmount).toBe(1000);
  });
});

describe('all-in and side pots', () => {
  it('100 / 300 / 500 all-in creates main pot and one side pot, returns uncalled excess', () => {
    const players = mkPlayers({ A: 10000, B: 30000, C: 50000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    let st = apply(hand, players, 'A', 'allin');
    expect(st.toAct).toBe('B');
    st = apply(hand, players, 'B', 'allin');
    expect(st.toAct).toBe('C');
    st = apply(hand, players, 'C', 'allin');
    expect(st.stage).toBe('showdown');
    expect(st.refund).toEqual({ playerId: 'C', amount: 20000 });
    expect(st.pots).toHaveLength(2);
    expect(st.pots[0]).toMatchObject({ label: 'Main Pot', amount: 30000 });
    expect([...st.pots[0].eligiblePlayerIds].sort()).toEqual(['A', 'B', 'C']);
    expect(st.pots[1]).toMatchObject({ label: 'Side Pot 1', amount: 40000 });
    expect([...st.pots[1].eligiblePlayerIds].sort()).toEqual(['B', 'C']);
    expect(st.potTotal).toBe(70000);
  });

  it('multiple side pots with four different stacks', () => {
    const players = mkPlayers({ A: 10000, B: 20000, C: 30000, D: 50000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    // pre-flop order: D (UTG), A, B, C
    apply(hand, players, 'D', 'allin');
    apply(hand, players, 'A', 'allin');
    apply(hand, players, 'B', 'allin');
    const st = apply(hand, players, 'C', 'allin');
    expect(st.stage).toBe('showdown');
    expect(st.refund).toEqual({ playerId: 'D', amount: 20000 });
    expect(st.pots.map(p => p.amount)).toEqual([40000, 30000, 20000]);
    expect(st.pots[0].eligiblePlayerIds.sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(st.pots[1].eligiblePlayerIds.sort()).toEqual(['B', 'C', 'D']);
    expect(st.pots[2].eligiblePlayerIds.sort()).toEqual(['C', 'D']);
    expect(st.potTotal).toBe(90000);
  });

  it('all-in players are skipped and board runs out automatically', () => {
    const players = mkPlayers({ A: 2000, B: 2000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    apply(hand, players, 'A', 'allin');
    const st = apply(hand, players, 'B', 'allin');
    expect(st.stage).toBe('showdown');
    expect(st.toAct).toBeNull();
    expect(st.potTotal).toBe(4000);
    expect(st.refund).toBeNull();
  });

  it('uncalled bet is returned and not part of the pot', () => {
    const players = mkPlayers({ A: 100000, B: 1500 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    // A raises to 10000, B calls with remaining 500 (all-in to 1500)
    apply(hand, players, 'A', 'raise', 10000);
    const st = apply(hand, players, 'B', 'allin');
    expect(st.stage).toBe('showdown');
    expect(st.refund).toEqual({ playerId: 'A', amount: 8500 });
    expect(st.pots).toHaveLength(1);
    expect(st.pots[0].amount).toBe(3000);
    expect(st.potTotal).toBe(3000);
  });

  it('uncalled bet is returned when everyone folds', () => {
    const players = mkPlayers({ A: 100000, B: 100000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    apply(hand, players, 'A', 'raise', 5000);
    const st = apply(hand, players, 'B', 'fold');
    expect(st.handOverByFold).toBe(true);
    expect(st.soleWinnerId).toBe('A');
    expect(st.refund).toEqual({ playerId: 'A', amount: 4000 });
    expect(st.potTotal).toBe(2000);
  });
});

describe('short all-in raise and reopening', () => {
  it('a short all-in raise does not reopen betting for players who already acted', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 2500 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    // A raises to 2000 (full raise, increment 1000)
    apply(hand, players, 'A', 'raise', 2000);
    // B calls 2000
    apply(hand, players, 'B', 'call');
    // C (BB, 1000 posted, 1500 behind) goes all-in to 2500 (+500 = short raise)
    let st = apply(hand, players, 'C', 'allin');
    expect(st.currentBet).toBe(2500);
    expect(st.toAct).toBe('A');
    expect(st.legal!.callAmount).toBe(500);
    expect(st.legal!.canRaise).toBe(false);
    expect(st.legal!.canCall).toBe(true);
    expect(() => validateActionRequest(st, 'A', 'raise', 3500)).toThrow(/raise is not allowed/i);
    st = apply(hand, players, 'A', 'call');
    expect(st.toAct).toBe('B');
    expect(st.legal!.canRaise).toBe(false);
    expect(st.legal!.callAmount).toBe(500);
  });

  it('a full all-in raise reopens betting for players who already acted', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 3000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    apply(hand, players, 'A', 'raise', 2000);
    apply(hand, players, 'B', 'call');
    // C all-in to 3000 (+1000 = full raise)
    const st = apply(hand, players, 'C', 'allin');
    expect(st.currentBet).toBe(3000);
    expect(st.toAct).toBe('A');
    expect(st.legal!.canRaise).toBe(true);
    expect(st.legal!.minRaiseTo).toBe(4000);
    expect(st.legal!.callAmount).toBe(1000);
  });

  it('a short opening all-in does not lower the minimum bet below the big blind', () => {
    const players = mkPlayers({ A: 100000, B: 100000 });
    const hand = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    apply(hand, players, 'A', 'call');
    apply(hand, players, 'B', 'check');
    // flop: B acts first; pretend B has only 500 via a temp stack
    // Use larger stacks until flop instead:
    const p3 = mkPlayers({ A: 100000, B: 1500 });
    const h3 = startHand(p3, { dealerId: 'A', sb: 500, bb: 1000 }); // B posts 1000, has 500 left
    apply(h3, p3, 'A', 'call');
    apply(h3, p3, 'B', 'check');
    let st3 = getHandState(h3, p3);
    expect(st3.stage).toBe('flop');
    // B bets all-in 500 (short opening bet, < big blind 1000)
    st3 = apply(h3, p3, 'B', 'allin');
    expect(st3.currentBet).toBe(500);
    expect(st3.toAct).toBe('A');
    expect(st3.legal!.callAmount).toBe(500);
    // A can raise to at least the big blind (1000), not 1500
    expect(st3.legal!.minRaiseTo).toBe(1000);
    const st4 = apply(h3, p3, 'A', 'raise', 1000);
    expect(st4.stage).toBe('showdown');
    // B invested 1500 total, A invested 2000 total -> 500 uncalled returned to A, pot 3000
    expect(st4.refund).toEqual({ playerId: 'A', amount: 500 });
    expect(st4.potTotal).toBe(3000);
    void hand; void players;
  });
});

describe('dead blinds, split pots and elimination', () => {
  it('splitEqually handles indivisible amounts', () => {
    expect(splitEqually(100, 3)).toEqual([34, 33, 33]);
    expect(splitEqually(2000, 2)).toEqual([1000, 1000]);
  });

  it('player with zero balance is skipped when choosing dealer and blinds', () => {
    const base = mkPlayers({ A: 100000, B: 0, C: 100000, D: 100000 });
    const session: Session = {
      id: 's', name: 's', currency: 'INR', players: base, hands: [], buyIns: [],
      transactions: [], currentHandId: null, status: 'active', settlements: [], createdAt: 0,
    };
    const setup = nextHandSetup(session)!;
    expect(setup.dealerId).toBe('A');
    expect(setup.smallBlindId).toBe('C');
    expect(setup.bigBlindId).toBe('D');
    expect(setup.participantIds).not.toContain('B');
  });

  it('heads-up dealer rotation swaps button/small blind and big blind each hand', () => {
    const base = mkPlayers({ A: 100000, B: 100000 });
    const session: Session = {
      id: 's', name: 's', currency: 'INR', players: base, hands: [], buyIns: [],
      transactions: [], currentHandId: null, status: 'active', settlements: [], createdAt: 0,
    };
    let setup = nextHandSetup(session)!;
    expect(setup.dealerId).toBe('A');
    expect(setup.smallBlindId).toBe('A');
    expect(setup.bigBlindId).toBe('B');
    session.hands.push({
      id: 'h', number: 1, status: 'completed', stage: 'river', actions: [], winners: [],
      dealerId: 'A', smallBlindId: 'A', bigBlindId: 'B',
    });
    setup = nextHandSetup(session)!;
    expect(setup.dealerId).toBe('B');
    expect(setup.smallBlindId).toBe('B');
    expect(setup.bigBlindId).toBe('A');
  });

  it('rotation skips an eliminated dealer', () => {
    const base = mkPlayers({ A: 0, B: 100000, C: 100000 });
    const session: Session = {
      id: 's', name: 's', currency: 'INR', players: base, hands: [
        { id: 'h', number: 1, status: 'completed', stage: 'river', actions: [], winners: [], dealerId: 'C' },
      ], buyIns: [], transactions: [], currentHandId: null, status: 'active', settlements: [], createdAt: 0,
    };
    const setup = nextHandSetup(session)!;
    // after C, next eligible is A(eliminated skip) -> B; heads-up B is SB
    expect(setup.dealerId).toBe('B');
    expect(setup.smallBlindId).toBe('B');
    expect(setup.bigBlindId).toBe('C');
  });

  it('returns null when fewer than two players have chips', () => {
    const base = mkPlayers({ A: 100000, B: 0 });
    const session: Session = {
      id: 's', name: 's', currency: 'INR', players: base, hands: [], buyIns: [],
      transactions: [], currentHandId: null, status: 'active', settlements: [], createdAt: 0,
    };
    expect(nextHandSetup(session)).toBeNull();
  });
});

describe('action history log', () => {
  it('records chronological actions with blinds and structured text', () => {
    const players = mkPlayers({ A: 100000, B: 100000, C: 100000, D: 100000 });
    const h2 = startHand(players, { dealerId: 'A', sb: 500, bb: 1000 });
    apply(h2, players, 'D', 'raise', 3000);
    apply(h2, players, 'A', 'call');
    apply(h2, players, 'B', 'fold');
    const st = apply(h2, players, 'C', 'fold');
    const texts = st.log.map(e => e.text);
    expect(texts[0]).toBe('B: Small Blind ₹5');
    expect(texts[1]).toBe('C: Big Blind ₹10');
    expect(texts[2]).toBe('D: Raise to ₹30');
    expect(texts[3]).toBe('A: Call ₹30');
    expect(texts[4]).toBe('B: Fold');
    expect(texts[5]).toBe('C: Fold');
    // chips left after each betting action (players start with ₹1000)
    expect(st.log[2].balanceLeft).toBe(97000);
    expect(st.log[3].balanceLeft).toBe(97000);
    expect(st.log[0].balanceLeft).toBe(99500);
    expect(st.log[1].balanceLeft).toBe(99000);
    expect(st.log.filter(e => e.street === 'preflop').map(e => e.n)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
