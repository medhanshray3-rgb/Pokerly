import type { Action, ActionType, Hand, HandPayout, Player, Session, Stage } from './types';
import { STAGES } from './types';

const ACTION_TYPES: ActionType[] = ['check', 'bet', 'call', 'raise', 'fold', 'allin', 'sb', 'bb'];

function isStage(v: unknown): v is Stage {
  return typeof v === 'string' && (STAGES as string[]).includes(v);
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

// Make a saved session safe to render and continue. Old hands (saved before the
// automatic engine) have no dealerId and keep their recorded actions and payouts.
export function normalizeSession(raw: Session): Session {
  const src = raw as Session;
  const players: Player[] = (src.players || []).map((p, i) => ({
    ...p,
    name: p.name || `Player ${i + 1}`,
    initialBalance: isFiniteNumber(p.initialBalance) ? p.initialBalance : 0,
    currentBalance: isFiniteNumber(p.currentBalance)
      ? p.currentBalance
      : (isFiniteNumber(p.initialBalance) ? p.initialBalance : 0),
    totalBuyIn: isFiniteNumber(p.totalBuyIn)
      ? p.totalBuyIn
      : (isFiniteNumber(p.initialBalance) ? p.initialBalance : 0),
    totalInvested: isFiniteNumber(p.totalInvested) ? p.totalInvested : 0,
    totalWon: isFiniteNumber(p.totalWon) ? p.totalWon : 0,
  }));

  const hands: Hand[] = (src.hands || []).map((h, idx) => {
    const status: Hand['status'] = h.status === 'completed' ? 'completed' : 'active';
    const stage: Stage = isStage(h.stage) ? h.stage : (status === 'completed' ? 'river' : 'preflop');
    const actions: Action[] = (h.actions || []).map((a, ai) => {
      const rawType = a.type as string;
      const type: ActionType = rawType === 'all-in'
        ? 'allin'
        : (ACTION_TYPES.includes(a.type) ? a.type : 'check');
      return {
        id: a.id || `legacy-${h.id || idx}-${ai}`,
        playerId: a.playerId,
        stage: isStage(a.stage) ? a.stage : stage,
        type,
        amount: isFiniteNumber(a.amount) ? Math.max(0, Math.round(a.amount)) : 0,
        timestamp: isFiniteNumber(a.timestamp) ? a.timestamp : 0,
        ...(a.blind ? { blind: a.blind } : {}),
      };
    });
    const winners = (h.winners || []).map(w => ({
      potId: w.potId,
      playerIds: Array.isArray(w.playerIds) ? w.playerIds : [],
      splitMode: w.splitMode === 'manual' ? 'manual' as const : 'equal' as const,
      payouts: (w.payouts || []).map((p): HandPayout => ({
        playerId: p.playerId,
        amount: isFiniteNumber(p.amount) ? Math.round(p.amount) : 0,
      })),
    }));
    return {
      ...h,
      number: isFiniteNumber(h.number) ? h.number : idx + 1,
      status,
      stage,
      actions,
      winners,
    };
  });

  let currentHandId = src.currentHandId ?? null;
  if (currentHandId) {
    const active = hands.find(h => h.id === currentHandId);
    if (!active || active.status !== 'active') currentHandId = null;
  }

  return {
    ...src,
    name: src.name || 'Pokerly Session',
    currency: src.currency || 'INR',
    players,
    hands,
    buyIns: src.buyIns || [],
    transactions: src.transactions || [],
    settlements: src.settlements || [],
    currentHandId,
    status: src.status === 'ended' ? 'ended' : 'active',
    createdAt: isFiniteNumber(src.createdAt) ? src.createdAt : Date.now(),
  };
}
