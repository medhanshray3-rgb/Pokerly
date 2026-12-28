import type { Action, ActionType, Hand, Player, Pot, Session, Stage } from './types';
import { STAGES } from './types';
import { calculatePotsFromTotals, computeUncalledRefundFromTotals } from './betting';

export type HandStage = Stage | 'showdown';
export type SeatStatus = 'active' | 'folded' | 'allin';

export interface EngineSeatInput {
  id: string;
  name: string;
  balance: number; // current stack in paise
}

export interface HandState {
  stage: HandStage;
  street: Stage; // last betting street (river at showdown)
  seats: SeatState[];
  toAct: string | null;
  currentBet: number; // highest round contribution
  minRaise: number; // minimum raise increment
  potTotal: number; // effective pot (excludes uncalled bet once betting is done)
  rawPotTotal: number;
  pots: Pot[];
  refund: { playerId: string; amount: number } | null;
  legal: LegalActions | null;
  handOverByFold: boolean;
  soleWinnerId: string | null;
  log: ActionLogEntry[];
  // table config
  participantIds: string[];
  dealerId: string;
  smallBlindId: string;
  bigBlindId: string;
  smallBlind: number;
  bigBlind: number;
}

export interface SeatState {
  id: string;
  name: string;
  balance: number;
  status: SeatStatus;
  roundContrib: number;
  totalContrib: number;
  hasActed: boolean;
  isTurn: boolean;
  postedBlind: 'sb' | 'bb' | null;
}

export interface LegalActions {
  canCheck: boolean;
  canCall: boolean;
  callAmount: number; // additional chips needed to call (full amount)
  callIsAllIn: boolean;
  canFold: boolean;
  canBet: boolean;
  canRaise: boolean;
  minRaiseTo: number; // minimum total round contribution for a bet/raise
  minRaiseIncrement: number; // size of the minimum raise increment
  minRaiseAmount: number; // additional chips needed from stack for a minimum raise
  maxRaiseTo: number; // all-in total round contribution
  canAllIn: boolean;
  allInAmount: number; // remaining stack
}

export interface ActionLogEntry {
  actionId: string;
  playerId: string;
  playerName: string;
  street: Stage;
  n: number;
  text: string;
  amount: number;
  actionType: ActionType;
  canUndo: boolean;
  balanceLeft: number; // chips left after this action (paise)
}

export interface HandConfig {
  participantIds: string[];
  dealerId: string;
  smallBlindId: string;
  bigBlindId: string;
  smallBlind: number;
  bigBlind: number;
}

export interface NormalizedAction {
  type: ActionType;
  amount: number; // additional chips in paise
}

interface InternalSeat {
  id: string;
  name: string;
  balance: number;
  status: SeatStatus;
  roundContrib: number;
  totalContrib: number;
  hasActed: boolean;
  actedAt: number; // fullRaiseCount when the player last acted (-1 = not yet)
  postedBlind: 'sb' | 'bb' | null;
}

function balOf(p: Player | EngineSeatInput): number {
  return 'currentBalance' in p ? p.currentBalance : p.balance;
}

function fmtPaise(paise: number): string {
  const r = paise / 100;
  return `₹${Number.isInteger(r) ? r : r.toFixed(2)}`;
}

export function isBlindAction(a: Action): boolean {
  return a.type === 'sb' || a.type === 'bb' || a.blind === 'sb' || a.blind === 'bb';
}

function nextInOrder(ids: string[], afterId: string): string {
  const idx = ids.indexOf(afterId);
  if (idx < 0) return ids[0];
  return ids[(idx + 1) % ids.length];
}

export function resolveHandConfig(hand: Hand, players: Array<Player | EngineSeatInput>): HandConfig {
  const allIds = players.map(p => p.id);
  const participantIds =
    hand.playerIds && hand.playerIds.length > 0
      ? hand.playerIds.filter(id => allIds.includes(id))
      : allIds;
  const smallBlind = hand.smallBlind && hand.smallBlind > 0 ? hand.smallBlind : 500;
  const bigBlind = hand.bigBlind && hand.bigBlind >= smallBlind ? hand.bigBlind : smallBlind * 2;
  const dealerId = hand.dealerId && participantIds.includes(hand.dealerId) ? hand.dealerId : participantIds[0];
  let smallBlindId = hand.smallBlindId && participantIds.includes(hand.smallBlindId) ? hand.smallBlindId : '';
  let bigBlindId = hand.bigBlindId && participantIds.includes(hand.bigBlindId) ? hand.bigBlindId : '';
  if (!smallBlindId || !bigBlindId) {
    if (participantIds.length <= 2) {
      smallBlindId = dealerId;
      bigBlindId = participantIds.find(id => id !== dealerId) || dealerId;
    } else {
      smallBlindId = nextInOrder(participantIds, dealerId);
      bigBlindId = nextInOrder(participantIds, smallBlindId);
    }
  }
  return { participantIds, dealerId, smallBlindId, bigBlindId, smallBlind, bigBlind };
}

export function getHandState(hand: Hand, players: Array<Player | EngineSeatInput>): HandState {
  const cfg = resolveHandConfig(hand, players);
  const pmap = new Map(players.map(p => [p.id, p]));
  const seats: InternalSeat[] = cfg.participantIds.map(id => {
    const p = pmap.get(id);
    return {
      id,
      name: p ? p.name : id,
      balance: p ? balOf(p) : 0,
      status: 'active' as SeatStatus,
      roundContrib: 0,
      totalContrib: 0,
      hasActed: false,
      actedAt: -1,
      postedBlind: null,
    };
  });
  const n = seats.length;
  const seatOf = (id: string) => seats.find(s => s.id === id);

  let stage: HandStage = 'preflop';
  let currentBet = cfg.bigBlind;
  let minRaise = cfg.bigBlind;
  let hasFullBet = cfg.bigBlind > 0;
  let fullRaiseCount = 0;
  let toAct: string | null = null;
  let handOver = false;
  let soleWinnerId: string | null = null;

  const log: ActionLogEntry[] = [];
  const streetCount: Record<Stage, number> = { preflop: 0, flop: 0, turn: 0, river: 0 };
  const curStage = () => stage as HandStage;

  const nonFolded = () => seats.filter(s => s.status !== 'folded');
  const activeCount = () => seats.filter(s => s.status === 'active').length;

  const needsToAct = (s: InternalSeat): boolean => {
    if (s.status !== 'active') return false;
    if (s.roundContrib < currentBet) return true;
    if (!s.hasActed && activeCount() >= 2) return true;
    return false;
  };

  const findNext = (anchorIdx: number): InternalSeat | null => {
    for (let k = 1; k <= n; k++) {
      const s = seats[(anchorIdx + k) % n];
      if (needsToAct(s)) return s;
    }
    return null;
  };

  const resetStreet = () => {
    for (const s of seats) {
      s.roundContrib = 0;
      s.hasActed = false;
      s.actedAt = -1;
    }
    currentBet = 0;
    minRaise = cfg.bigBlind;
    hasFullBet = false;
    fullRaiseCount = 0;
  };

  const settleTurn = (anchorId: string) => {
    while (true) {
      const remaining = nonFolded();
      if (remaining.length <= 1) {
        handOver = true;
        soleWinnerId = remaining.length === 1 ? remaining[0].id : null;
        toAct = null;
        return;
      }
      if (stage === 'showdown') {
        toAct = null;
        return;
      }
      const anchorIdx = Math.max(0, seats.findIndex(s => s.id === anchorId));
      const next = findNext(anchorIdx);
      if (next) {
        toAct = next.id;
        return;
      }
      // current street is complete
      if (stage === 'river') {
        stage = 'showdown';
        toAct = null;
        return;
      }
      const si = STAGES.indexOf(stage as Stage);
      const nextStage = STAGES[si + 1];
      resetStreet();
      stage = nextStage;
      anchorId = cfg.dealerId;
    }
  };

  const registerAggression = (actor: InternalSeat, newBet: number) => {
    const increase = newBet - currentBet;
    const isFull = hasFullBet ? increase >= minRaise : newBet >= cfg.bigBlind;
    if (isFull) {
      minRaise = hasFullBet ? increase : newBet;
      hasFullBet = true;
      fullRaiseCount++;
    }
    currentBet = newBet;
    for (const s of seats) {
      if (s.id !== actor.id && s.status === 'active') s.hasActed = false;
    }
  };

  const pushLog = (a: Action, s: InternalSeat, text: string, street: Stage) => {
    streetCount[street] += 1;
    log.push({
      actionId: a.id,
      playerId: s.id,
      playerName: s.name,
      street,
      n: streetCount[street],
      text: `${s.name}: ${text}`,
      amount: a.amount,
      actionType: a.type,
      canUndo: !isBlindAction(a),
      balanceLeft: Math.max(0, s.balance - s.totalContrib),
    });
  };

  // 1. forced blinds (they are the first actions of the hand)
  let ai = 0;
  for (; ai < hand.actions.length; ai++) {
    const a = hand.actions[ai];
    if (!isBlindAction(a)) break;
    const s = seatOf(a.playerId);
    if (!s) continue;
    s.roundContrib += a.amount;
    s.totalContrib += a.amount;
    const blind = (a.blind || a.type) as 'sb' | 'bb';
    s.postedBlind = blind;
    if (a.type === 'allin') s.status = 'allin';
    const label = blind === 'sb' ? 'Small Blind' : 'Big Blind';
    const text = a.type === 'allin' ? `${label} All-In ${fmtPaise(a.amount)}` : `${label} ${fmtPaise(a.amount)}`;
    pushLog(a, s, text, 'preflop');
  }

  // 2. initial turn (preflop starts left of the big blind)
  settleTurn(cfg.bigBlindId);

  // 3. replay recorded actions
  for (; ai < hand.actions.length; ai++) {
    const a = hand.actions[ai];
    const s = seatOf(a.playerId);
    if (!s) continue;
    const street = curStage() === 'showdown' ? 'river' : (curStage() as Stage);
    const prevBet = currentBet;
    let text = '';
    switch (a.type) {
      case 'fold':
        s.status = 'folded';
        s.hasActed = true;
        text = 'Fold';
        break;
      case 'check':
        s.hasActed = true;
        s.actedAt = fullRaiseCount;
        text = 'Check';
        break;
      case 'call': {
        s.roundContrib += a.amount;
        s.totalContrib += a.amount;
        s.hasActed = true;
        s.actedAt = fullRaiseCount;
        text = `Call ${fmtPaise(a.amount)}`;
        break;
      }
      case 'bet':
      case 'raise': {
        s.roundContrib += a.amount;
        s.totalContrib += a.amount;
        const newBet = s.roundContrib;
        if (newBet > currentBet) registerAggression(s, newBet);
        s.hasActed = true;
        s.actedAt = fullRaiseCount;
        text = a.type === 'bet' ? `Bet ${fmtPaise(newBet)}` : `Raise to ${fmtPaise(newBet)}`;
        break;
      }
      case 'allin': {
        s.roundContrib += a.amount;
        s.totalContrib += a.amount;
        const newBet = s.roundContrib;
        const wasRaise = newBet > currentBet;
        if (wasRaise) registerAggression(s, newBet);
        s.status = 'allin';
        s.hasActed = true;
        s.actedAt = fullRaiseCount;
        text = wasRaise ? `All-In to ${fmtPaise(newBet)}` : `All-In ${fmtPaise(a.amount)}`;
        break;
      }
      default:
        break;
    }
    void prevBet;
    pushLog(a, s, text, street);
    if (handOver || curStage() === 'showdown') break;
    settleTurn(s.id);
  }

  const done = handOver || curStage() === 'showdown';

  // 4. refund uncalled bet & calculate pots
  const totals: Record<string, number> = {};
  for (const s of seats) totals[s.id] = s.totalContrib;
  const folded = new Set(seats.filter(s => s.status === 'folded').map(s => s.id));
  let refund: { playerId: string; amount: number } | null = null;
  if (hand.dealerId && done) {
    refund = computeUncalledRefundFromTotals(totals, cfg.participantIds);
  }
  const effTotals: Record<string, number> = { ...totals };
  if (refund && refund.amount > 0) {
    effTotals[refund.playerId] = Math.max(0, (effTotals[refund.playerId] || 0) - refund.amount);
  } else {
    refund = null;
  }
  const pots = calculatePotsFromTotals(effTotals, folded, cfg.participantIds);
  const potTotal = pots.reduce((sum, p) => sum + p.amount, 0);
  const rawPotTotal = seats.reduce((sum, s) => sum + s.totalContrib, 0);

  // 5. legal actions for the current player
  let legal: LegalActions | null = null;
  if (toAct && !handOver && curStage() !== 'showdown') {
    const s = seatOf(toAct);
    if (s) {
      const toCall = Math.max(0, currentBet - s.roundContrib);
      const available = Math.max(0, s.balance - s.totalContrib);
      const opening = currentBet === 0;
      const canReopen = s.actedAt !== fullRaiseCount;
      let minRaiseTo: number;
      if (opening) minRaiseTo = cfg.bigBlind;
      else if (hasFullBet) minRaiseTo = currentBet + minRaise;
      else minRaiseTo = Math.max(cfg.bigBlind, currentBet);
      const minRaiseAmount = Math.max(0, minRaiseTo - s.roundContrib);
      const maxRaiseTo = s.roundContrib + available;
      const minRaiseIncrement = Math.max(0, minRaiseTo - currentBet);
      const canCheck = toCall === 0;
      const canCall = toCall > 0 && available >= toCall;
      const callIsAllIn = toCall > 0 && available <= toCall;
      const canBet = opening && canReopen && available >= minRaiseAmount && minRaiseAmount > 0;
      const canRaise =
        !opening && canReopen && available >= minRaiseAmount && minRaiseAmount > toCall;
      const canAllIn = available > 0;
      legal = {
        canCheck,
        canCall,
        callAmount: toCall,
        callIsAllIn,
        canFold: true,
        canBet,
        canRaise,
        minRaiseTo,
        minRaiseIncrement,
        minRaiseAmount,
        maxRaiseTo,
        canAllIn,
        allInAmount: available,
      };
    }
  }

  return {
    stage,
    street: curStage() === 'showdown' ? 'river' : (curStage() as Stage),
    seats: seats.map(s => ({
      id: s.id,
      name: s.name,
      balance: s.balance,
      status: s.status,
      roundContrib: s.roundContrib,
      totalContrib: s.totalContrib,
      hasActed: s.hasActed,
      isTurn: toAct === s.id,
      postedBlind: s.postedBlind,
    })),
    toAct,
    currentBet,
    minRaise,
    potTotal,
    rawPotTotal,
    pots,
    refund,
    legal,
    handOverByFold: handOver,
    soleWinnerId,
    log,
    participantIds: cfg.participantIds,
    dealerId: cfg.dealerId,
    smallBlindId: cfg.smallBlindId,
    bigBlindId: cfg.bigBlindId,
    smallBlind: cfg.smallBlind,
    bigBlind: cfg.bigBlind,
  };
}

// Validate an action request from the UI and return the normalized action (type + additional paise).
export function validateActionRequest(
  state: HandState,
  playerId: string,
  type: ActionType,
  raiseToPaise?: number,
): NormalizedAction {
  if (state.handOverByFold) throw new Error('The hand is already complete');
  if (state.stage === 'showdown') throw new Error('Betting is complete — go to showdown');
  if (!state.toAct) throw new Error('No action is pending');
  if (state.toAct !== playerId) throw new Error('It is not this player’s turn');
  const seat = state.seats.find(s => s.id === playerId);
  const legal = state.legal;
  if (!seat || !legal) throw new Error('Player cannot act');
  if (seat.status === 'folded') throw new Error('A folded player cannot act');
  if (seat.status === 'allin') throw new Error('An all-in player cannot act');

  const available = legal.allInAmount;

  switch (type) {
    case 'check':
      if (!legal.canCheck) throw new Error('You cannot check — call or fold');
      return { type: 'check', amount: 0 };
    case 'fold':
      return { type: 'fold', amount: 0 };
    case 'call': {
      if (legal.callAmount <= 0) throw new Error('There is nothing to call');
      if (!legal.canCall) throw new Error('Not enough chips to call — go all-in or fold');
      if (legal.callAmount >= available) return { type: 'allin', amount: available };
      return { type: 'call', amount: legal.callAmount };
    }
    case 'allin': {
      if (!legal.canAllIn || available <= 0) throw new Error('No chips available to go all-in');
      return { type: 'allin', amount: available };
    }
    case 'bet':
    case 'raise': {
      const allowed = type === 'bet' ? legal.canBet : legal.canRaise;
      if (!allowed) {
        if (type === 'raise' && !legal.canRaise && legal.minRaiseAmount > available) {
          throw new Error('Not enough chips for a full raise — go all-in instead');
        }
        throw new Error(type === 'bet' ? 'A bet is not allowed now' : 'A raise is not allowed now');
      }
      if (raiseToPaise === undefined || !Number.isFinite(raiseToPaise) || raiseToPaise <= 0) {
        throw new Error('Enter a valid amount');
      }
      const target = Math.round(raiseToPaise);
      if (target < legal.minRaiseTo) {
        throw new Error(`Minimum ${type} is ${fmtPaise(legal.minRaiseTo)}`);
      }
      if (target > legal.maxRaiseTo) {
        throw new Error('Amount exceeds the available balance');
      }
      const additional = target - seat.roundContrib;
      if (additional <= 0) throw new Error('Enter a valid amount');
      if (additional >= available) return { type: 'allin', amount: available };
      return { type, amount: additional };
    }
    default:
      throw new Error('Invalid action');
  }
}

export interface NextHandSetup {
  participantIds: string[];
  dealerId: string;
  smallBlindId: string;
  bigBlindId: string;
}

// Dealer rotates to the next eligible player; blinds follow; eliminated players are skipped.
export function nextHandSetup(session: Session): NextHandSetup | null {
  const eligible = session.players.filter(p => p.currentBalance > 0);
  if (eligible.length < 2) return null;
  const participantIds = session.players.filter(p => p.currentBalance > 0).map(p => p.id);
  const seatOrder = session.players.map(p => p.id);
  const lastHand = [...session.hands].reverse().find(h => h.dealerId);
  let dealerId = participantIds[0];
  if (lastHand && lastHand.dealerId) {
    const prevIdx = seatOrder.indexOf(lastHand.dealerId);
    if (prevIdx >= 0) {
      for (let k = 1; k <= seatOrder.length; k++) {
        const cand = seatOrder[(prevIdx + k) % seatOrder.length];
        if (participantIds.includes(cand)) {
          dealerId = cand;
          break;
        }
      }
    }
  }
  if (participantIds.length === 2) {
    const other = participantIds.find(id => id !== dealerId)!;
    return { participantIds, dealerId, smallBlindId: dealerId, bigBlindId: other };
  }
  const idx = participantIds.indexOf(dealerId);
  const smallBlindId = participantIds[(idx + 1) % participantIds.length];
  const bigBlindId = participantIds[(idx + 2) % participantIds.length];
  return { participantIds, dealerId, smallBlindId, bigBlindId };
}
