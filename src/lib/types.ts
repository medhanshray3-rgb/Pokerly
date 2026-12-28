export type Currency = 'INR' | 'USD' | 'EUR' | 'GBP';

export type ActionType = 'check' | 'bet' | 'call' | 'raise' | 'fold' | 'allin' | 'sb' | 'bb';

export type Stage = 'preflop' | 'flop' | 'turn' | 'river';

export const STAGES: Stage[] = ['preflop', 'flop', 'turn', 'river'];
export const STAGE_LABEL: Record<Stage, string> = {
  preflop: 'Pre-Flop',
  flop: 'Flop',
  turn: 'Turn',
  river: 'River',
};

export interface Player {
  id: string;
  name: string;
  initialBalance: number; // paise
  currentBalance: number; // paise
  totalBuyIn: number; // paise (initial + additional)
  totalInvested: number; // across all hands
  totalWon: number;
}

export interface Action {
  id: string;
  playerId: string;
  stage: Stage;
  type: ActionType;
  amount: number; // additional amount in paise
  timestamp: number;
  blind?: 'sb' | 'bb'; // set when a forced blind posts all-in
}

export interface Pot {
  id: string;
  label: string; // 'Main Pot' or 'Side Pot 1'
  amount: number; // paise
  eligiblePlayerIds: string[]; // players who can win this pot (not folded, contributed enough)
}

export interface HandPayout {
  playerId: string;
  amount: number; // paise received
}

export interface Hand {
  id: string;
  number: number;
  status: 'active' | 'completed';
  stage: Stage;
  actions: Action[];
  winners: { potId: string; playerIds: string[]; splitMode: 'equal' | 'manual'; payouts: HandPayout[] }[];
  completedAt?: number;
  // automatic betting engine configuration (paise)
  playerIds?: string[];
  dealerId?: string;
  smallBlindId?: string;
  bigBlindId?: string;
  smallBlind?: number;
  bigBlind?: number;
  uncalledRefund?: { playerId: string; amount: number };
}

export interface BuyIn {
  id: string;
  playerId: string;
  amount: number;
  timestamp: number;
  handNumber?: number;
}

export interface Transaction {
  id: string;
  playerId: string;
  type: string;
  amount: number;
  handNumber?: number;
  stage?: Stage;
  timestamp: number;
  note?: string;
}

export interface SettlementPayment {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  amount: number;
  status: 'pending' | 'completed';
}

export interface Session {
  id: string;
  name: string;
  currency: Currency;
  players: Player[];
  hands: Hand[];
  buyIns: BuyIn[];
  transactions: Transaction[];
  currentHandId: string | null;
  status: 'active' | 'ended';
  settlements: SettlementPayment[];
  smallBlind?: number; // paise
  bigBlind?: number; // paise
  createdAt: number;
  endedAt?: number;
}

export const CURRENCY_SYMBOL: Record<Currency, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};