import { create } from 'zustand';
import { v4 as uuid } from 'uuid';
import { toPaise } from '../lib/money';
import * as db from '../lib/db';
import type {
  Session, Player, Hand, Action, Stage, ActionType, Transaction, HandPayout, Pot,
} from '../lib/types';
import { allHandTotals, handEffectiveTotals, legacyPotsFromHand, splitEqually } from '../lib/betting';
import { getHandState, nextHandSetup, validateActionRequest } from '../lib/engine';
import type { HandStage } from '../lib/engine';
import { computeSettlement } from '../lib/settlement';

interface CreatePlayerInput { name: string; initial: number; } // initial in rupees

export interface WinnerSelection {
  potId: string;
  playerIds: string[];
  splitMode: 'equal' | 'manual';
  payouts: HandPayout[];
}

export interface ActResult {
  handCompleted: boolean;
  soleWinnerId?: string;
  previousStage: HandStage;
  newStage: HandStage;
  stageChanged: boolean;
}

interface Store {
  sessions: Session[];
  current: Session | null;
  loading: boolean;
  init: () => Promise<void>;
  createSession: (name: string, currency: Session['currency'], players: CreatePlayerInput[], smallBlindRupees?: number, bigBlindRupees?: number) => Promise<void>;
  loadSession: (id: string) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  addBuyIn: (playerId: string, amountRupees: number) => Promise<void>;
  addPlayer: (name: string, initialRupees: number) => Promise<void>;
  startHand: () => Promise<void>;
  act: (playerId: string, type: ActionType, raiseToRupees?: number) => Promise<ActResult>;
  undoLast: () => Promise<void>;
  undoToAction: (actionId: string) => Promise<void>;
  endHand: (winnerSelections: WinnerSelection[]) => Promise<void>;
  discardHand: () => Promise<void>;
  deleteHand: (handId: string) => Promise<void>;
  recomputeBalances: () => void;
  endGame: () => Promise<void>;
  markPayment: (paymentId: string, status: 'pending' | 'completed') => Promise<void>;
  persist: () => Promise<void>;
}

function makeTransaction(playerId: string, type: string, amount: number, handNumber?: number, stage?: Stage, note?: string): Transaction {
  return { id: uuid(), playerId, type, amount, handNumber, stage, timestamp: Date.now(), note };
}

function collectPotPayouts(c: Session, pots: Pot[], selections: WinnerSelection[]) {
  const received: Record<string, number> = {};
  const winnersRecords: Hand['winners'] = [];

  for (const pot of pots) {
    const sel = selections.find(s => s.potId === pot.id);
    if (!sel || sel.playerIds.length === 0) throw new Error(`Select a winner for ${pot.label}`);
    const uniqueIds = Array.from(new Set(sel.playerIds));
    for (const pid of uniqueIds) {
      if (!pot.eligiblePlayerIds.includes(pid)) {
        const p = c.players.find(x => x.id === pid);
        throw new Error(`${p ? p.name : 'A selected player'} is not eligible for ${pot.label}`);
      }
    }
    let payouts: HandPayout[];
    if (sel.splitMode === 'manual') {
      if (!sel.payouts || sel.payouts.length === 0) throw new Error(`Enter payouts for ${pot.label}`);
      const seen = new Set<string>();
      for (const pay of sel.payouts) {
        if (seen.has(pay.playerId)) throw new Error(`Duplicate payout for ${pot.label}`);
        seen.add(pay.playerId);
        if (!uniqueIds.includes(pay.playerId)) throw new Error('Payout player is not a selected winner');
        if (!Number.isFinite(pay.amount) || pay.amount < 0) throw new Error('Invalid payout amount');
      }
      for (const id of uniqueIds) {
        if (!seen.has(id)) throw new Error('Each selected winner needs a payout');
      }
      payouts = sel.payouts.map(p => ({ playerId: p.playerId, amount: Math.round(p.amount) }));
      const sum = payouts.reduce((s, p) => s + p.amount, 0);
      if (sum !== pot.amount) throw new Error(`Payouts for ${pot.label} must equal the pot amount`);
    } else {
      const split = splitEqually(pot.amount, uniqueIds.length);
      payouts = uniqueIds.map((pid, i) => ({ playerId: pid, amount: split[i] }));
    }
    for (const pay of payouts) {
      received[pay.playerId] = (received[pay.playerId] || 0) + pay.amount;
    }
    winnersRecords.push({ potId: pot.id, playerIds: uniqueIds, splitMode: sel.splitMode, payouts });
  }
  return { received, winnersRecords };
}

function finalizeHand(c: Session, hand: Hand, selections: WinnerSelection[], allowFoldWin = false): Record<string, number> {
  const state = getHandState(hand, c.players);
  if (state.stage !== 'showdown' && !(allowFoldWin && state.handOverByFold)) {
    throw new Error('Betting is not complete yet');
  }
  const { received, winnersRecords } = collectPotPayouts(c, state.pots, selections);

  const playerIds = c.players.map(p => p.id);
  const { totals: effTotals, refund } = handEffectiveTotals(hand, playerIds);
  for (const p of c.players) {
    const inv = effTotals[p.id] || 0;
    const won = received[p.id] || 0;
    p.currentBalance = p.currentBalance - inv + won;
    p.totalInvested += inv;
    p.totalWon += won;
  }

  const handNum = hand.number;
  for (const pid of Object.keys(effTotals)) {
    if (effTotals[pid] > 0) {
      c.transactions.push(makeTransaction(
        pid, 'hand_invest', effTotals[pid], handNum, undefined,
        refund && refund.playerId === pid ? 'Invested in hand (uncalled bet returned)' : 'Invested in hand',
      ));
    }
  }
  for (const pid of Object.keys(received)) {
    if (received[pid] > 0) c.transactions.push(makeTransaction(pid, 'hand_win', received[pid], handNum, undefined, 'Won from hand'));
  }

  hand.winners = winnersRecords;
  hand.uncalledRefund = refund ?? undefined;
  hand.status = 'completed';
  hand.stage = state.street;
  hand.completedAt = Date.now();
  c.currentHandId = null;
  return received;
}

// Close a hand saved before the automatic engine. It has no blinds in its action
// list, so every recorded contribution goes into the pot and no refund is made.
function finalizeLegacyHand(c: Session, hand: Hand, selections: WinnerSelection[]): Record<string, number> {
  const playerIds = c.players.map(p => p.id);
  const pots = legacyPotsFromHand(hand, playerIds);
  const { received, winnersRecords } = collectPotPayouts(c, pots, selections);
  const totals = allHandTotals(hand);

  for (const p of c.players) {
    const inv = totals[p.id] || 0;
    const won = received[p.id] || 0;
    p.currentBalance = p.currentBalance - inv + won;
    p.totalInvested += inv;
    p.totalWon += won;
  }

  const handNum = hand.number;
  for (const pid of Object.keys(totals)) {
    if (totals[pid] > 0) {
      c.transactions.push(makeTransaction(pid, 'hand_invest', totals[pid], handNum, undefined, 'Invested in hand (legacy)'));
    }
  }
  for (const pid of Object.keys(received)) {
    if (received[pid] > 0) c.transactions.push(makeTransaction(pid, 'hand_win', received[pid], handNum, undefined, 'Won from hand'));
  }

  hand.winners = winnersRecords;
  hand.status = 'completed';
  hand.completedAt = Date.now();
  c.currentHandId = null;
  return received;
}

export const useGameStore = create<Store>((set, get) => ({
  sessions: [],
  current: null,
  loading: false,

  init: async () => {
    set({ loading: true });
    const list = await db.listSessions();
    const active = list.find(s => s.status === 'active') || list[0] || null;
    set({ sessions: list, current: active, loading: false });
  },

  createSession: async (name, currency, players, smallBlindRupees, bigBlindRupees) => {
    const sessionPlayers: Player[] = players.map(p => ({
      id: uuid(),
      name: p.name.trim(),
      initialBalance: toPaise(p.initial),
      currentBalance: toPaise(p.initial),
      totalBuyIn: toPaise(p.initial),
      totalInvested: 0,
      totalWon: 0,
    }));
    const sb = toPaise(smallBlindRupees && smallBlindRupees > 0 ? smallBlindRupees : 5);
    const bbRaw = toPaise(bigBlindRupees && bigBlindRupees > 0 ? bigBlindRupees : 10);
    const bb = bbRaw >= sb ? bbRaw : sb * 2;
    const session: Session = {
      id: uuid(),
      name: name.trim() || 'Pokerly Session',
      currency,
      players: sessionPlayers,
      hands: [],
      buyIns: sessionPlayers.map(p => ({ id: uuid(), playerId: p.id, amount: p.initialBalance, timestamp: Date.now() })),
      transactions: sessionPlayers.map(p => makeTransaction(p.id, 'buyin', p.initialBalance, undefined, undefined, 'Initial buy-in')),
      currentHandId: null,
      status: 'active',
      settlements: [],
      smallBlind: sb,
      bigBlind: bb,
      createdAt: Date.now(),
    };
    await db.saveSession(session);
    const list = await db.listSessions();
    set({ sessions: list, current: session });
  },

  loadSession: async (id) => {
    const s = await db.loadSession(id);
    if (s) set({ current: s });
  },

  deleteSession: async (id) => {
    await db.deleteSession(id);
    const list = await db.listSessions();
    set({ sessions: list, current: get().current?.id === id ? null : get().current });
  },

  persist: async () => {
    const c = get().current;
    if (c) {
      await db.saveSession(c);
      const list = await db.listSessions();
      set({ sessions: list });
    }
  },

  addBuyIn: async (playerId, amountRupees) => {
    const c = get().current;
    if (!c) return;
    const amt = toPaise(amountRupees);
    if (amt <= 0) return;
    const p = c.players.find(x => x.id === playerId);
    if (!p) return;
    p.totalBuyIn += amt;
    p.currentBalance += amt;
    c.buyIns.push({ id: uuid(), playerId, amount: amt, timestamp: Date.now() });
    c.transactions.push(makeTransaction(playerId, 'buyin', amt, c.currentHandId ? (c.hands.find(h => h.id === c.currentHandId)?.number) : undefined, undefined, 'Additional buy-in'));
    set({ current: { ...c } });
    await get().persist();
  },

  addPlayer: async (name, initialRupees) => {
    const c = get().current;
    if (!c) throw new Error('No active session');
    if (c.status === 'ended') throw new Error('This session has ended');
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Enter a player name');
    const amount = toPaise(initialRupees);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Enter a valid starting amount');
    const player: Player = {
      id: uuid(),
      name: trimmed,
      initialBalance: amount,
      currentBalance: amount,
      totalBuyIn: amount,
      totalInvested: 0,
      totalWon: 0,
    };
    c.players.push(player);
    if (amount > 0) {
      c.buyIns.push({ id: uuid(), playerId: player.id, amount, timestamp: Date.now() });
      c.transactions.push(makeTransaction(player.id, 'buyin', amount, undefined, undefined, 'Initial buy-in'));
    }
    set({ current: { ...c } });
    await get().persist();
  },

  startHand: async () => {
    const c = get().current;
    if (!c) throw new Error('No active session');
    if (c.currentHandId) return;
    if (c.status === 'ended') throw new Error('This session has ended');
    const setup = nextHandSetup(c);
    if (!setup) throw new Error('At least 2 players with chips are needed to start a hand');
    const sb = c.smallBlind && c.smallBlind > 0 ? c.smallBlind : 500;
    const bb = c.bigBlind && c.bigBlind >= sb ? c.bigBlind : sb * 2;
    const number = c.hands.length + 1;
    const hand: Hand = {
      id: uuid(),
      number,
      status: 'active',
      stage: 'preflop',
      actions: [],
      winners: [],
      playerIds: setup.participantIds,
      dealerId: setup.dealerId,
      smallBlindId: setup.smallBlindId,
      bigBlindId: setup.bigBlindId,
      smallBlind: sb,
      bigBlind: bb,
    };

    const postBlind = (playerId: string, blindAmount: number, kind: 'sb' | 'bb') => {
      const p = c.players.find(x => x.id === playerId);
      if (!p) return;
      const amt = Math.min(blindAmount, p.currentBalance);
      if (amt <= 0) return;
      const allIn = amt >= p.currentBalance;
      hand.actions.push({
        id: uuid(),
        playerId,
        stage: 'preflop',
        type: allIn ? 'allin' : kind,
        amount: amt,
        timestamp: Date.now(),
        ...(allIn ? { blind: kind } : {}),
      });
      c.transactions.push(makeTransaction(playerId, kind, amt, hand.number, 'preflop', kind === 'sb' ? 'Small blind' : 'Big blind'));
    };
    postBlind(setup.smallBlindId, sb, 'sb');
    postBlind(setup.bigBlindId, bb, 'bb');

    const st = getHandState(hand, c.players);
    hand.stage = st.stage === 'showdown' ? 'river' : st.stage;
    c.hands.push(hand);
    c.currentHandId = hand.id;
    set({ current: { ...c } });
    await get().persist();
  },

  act: async (playerId, type, raiseToRupees) => {
    const c = get().current;
    if (!c || !c.currentHandId) throw new Error('No active hand');
    const hand = c.hands.find(h => h.id === c.currentHandId);
    if (!hand) throw new Error('No active hand');
    if (hand.status !== 'active') throw new Error('This hand is already complete');
    if (!hand.dealerId) throw new Error('This saved hand uses the old format. Finish or discard it on the Current Game screen.');
    const before = getHandState(hand, c.players);
    const raiseToPaise = raiseToRupees !== undefined && Number.isFinite(raiseToRupees) ? toPaise(raiseToRupees) : undefined;
    const req = validateActionRequest(before, playerId, type, raiseToPaise);
    const action: Action = {
      id: uuid(),
      playerId,
      stage: before.stage === 'showdown' ? 'river' : before.stage,
      type: req.type,
      amount: req.amount,
      timestamp: Date.now(),
    };
    hand.actions.push(action);
    c.transactions.push(makeTransaction(playerId, req.type, req.amount, hand.number, action.stage));

    let after = getHandState(hand, c.players);
    hand.stage = after.stage === 'showdown' ? 'river' : after.stage;

    let handCompleted = false;
    let soleWinnerId: string | undefined;
    if (after.handOverByFold && after.soleWinnerId) {
      soleWinnerId = after.soleWinnerId;
      const selections: WinnerSelection[] = after.pots.map(pot => ({
        potId: pot.id,
        playerIds: [soleWinnerId!],
        splitMode: 'equal' as const,
        payouts: [{ playerId: soleWinnerId!, amount: pot.amount }],
      }));
      finalizeHand(c, hand, selections, true);
      handCompleted = true;
      after = getHandState(hand, c.players);
    }

    set({ current: { ...c } });
    await get().persist();
    return {
      handCompleted,
      soleWinnerId,
      previousStage: before.stage,
      newStage: after.stage,
      stageChanged: after.stage !== before.stage,
    };
  },

  undoLast: async () => {
    const c = get().current;
    if (!c || !c.currentHandId) throw new Error('No active hand to undo');
    const hand = c.hands.find(h => h.id === c.currentHandId);
    if (!hand) throw new Error('No active hand to undo');
    if (hand.status !== 'active') throw new Error('This hand is already complete');
    if (!hand.dealerId) throw new Error('This saved hand uses the old format. Finish or discard it on the Current Game screen.');
    let idx = -1;
    for (let i = hand.actions.length - 1; i >= 0; i--) {
      const a = hand.actions[i];
      if (!(a.type === 'sb' || a.type === 'bb' || a.blind)) {
        idx = i;
        break;
      }
    }
    if (idx < 0) throw new Error('Nothing to undo');
    hand.actions.splice(idx);
    const st = getHandState(hand, c.players);
    hand.stage = st.stage === 'showdown' ? 'river' : st.stage;
    set({ current: { ...c } });
    await get().persist();
  },

  undoToAction: async (actionId) => {
    const c = get().current;
    if (!c || !c.currentHandId) throw new Error('No active hand to undo');
    const hand = c.hands.find(h => h.id === c.currentHandId);
    if (!hand) throw new Error('No active hand to undo');
    if (hand.status !== 'active') throw new Error('This hand is already complete');
    if (!hand.dealerId) throw new Error('This saved hand uses the old format. Finish or discard it on the Current Game screen.');
    const idx = hand.actions.findIndex(a => a.id === actionId);
    if (idx < 0) throw new Error('Action not found');
    const a = hand.actions[idx];
    if (a.type === 'sb' || a.type === 'bb' || a.blind) throw new Error('Blinds cannot be undone');
    hand.actions.splice(idx);
    const st = getHandState(hand, c.players);
    hand.stage = st.stage === 'showdown' ? 'river' : st.stage;
    set({ current: { ...c } });
    await get().persist();
  },

  endHand: async (winnerSelections) => {
    const c = get().current;
    if (!c || !c.currentHandId) throw new Error('No active hand');
    const hand = c.hands.find(h => h.id === c.currentHandId);
    if (!hand) throw new Error('No active hand');
    if (hand.status !== 'active') throw new Error('This hand is already complete');
    if (!hand.dealerId) {
      finalizeLegacyHand(c, hand, winnerSelections);
    } else {
      finalizeHand(c, hand, winnerSelections);
    }
    set({ current: { ...c } });
    await get().persist();
  },

  discardHand: async () => {
    const c = get().current;
    if (!c || !c.currentHandId) return;
    c.hands = c.hands.filter(h => h.id !== c.currentHandId);
    c.currentHandId = null;
    set({ current: { ...c } });
    get().recomputeBalances();
    await get().persist();
  },

  recomputeBalances: () => {
    const c = get().current;
    if (!c) return;
    for (const p of c.players) {
      const buyins = c.buyIns.filter(b => b.playerId === p.id).reduce((s, b) => s + b.amount, 0);
      p.totalBuyIn = buyins;
      p.totalInvested = 0;
      p.totalWon = 0;
      p.currentBalance = buyins;
    }
    const ids = c.players.map(p => p.id);
    const completed = c.hands.filter(h => h.status === 'completed').sort((a, b) => a.number - b.number);
    for (const hand of completed) {
      const { totals } = handEffectiveTotals(hand, ids);
      const received: Record<string, number> = {};
      for (const w of hand.winners) for (const pay of w.payouts) received[pay.playerId] = (received[pay.playerId] || 0) + pay.amount;
      for (const p of c.players) {
        const inv = totals[p.id] || 0;
        const won = received[p.id] || 0;
        p.currentBalance = p.currentBalance - inv + won;
        p.totalInvested += inv;
        p.totalWon += won;
      }
    }
    set({ current: { ...c } });
  },

  deleteHand: async (handId) => {
    const c = get().current;
    if (!c) return;
    c.hands = c.hands.filter(h => h.id !== handId);
    if (c.currentHandId === handId) c.currentHandId = null;
    set({ current: { ...c } });
    get().recomputeBalances();
    await get().persist();
  },

  endGame: async () => {
    const c = get().current;
    if (!c) return;
    c.status = 'ended';
    c.endedAt = Date.now();
    const results = c.players.map(p => ({ playerId: p.id, net: p.currentBalance - p.totalBuyIn }));
    const payments = computeSettlement(results.map(r => ({ playerId: r.playerId, net: r.net })));
    c.settlements = payments.map(p => ({ id: uuid(), fromPlayerId: p.fromPlayerId, toPlayerId: p.toPlayerId, amount: p.amount, status: 'pending' }));
    set({ current: { ...c } });
    await get().persist();
  },

  markPayment: async (paymentId, status) => {
    const c = get().current;
    if (!c) return;
    const pay = c.settlements.find(s => s.id === paymentId);
    if (pay) pay.status = status;
    set({ current: { ...c } });
    await get().persist();
  },
}));

// keep referenced helpers used by other modules
void allHandTotals;
