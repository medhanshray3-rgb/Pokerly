import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { CURRENCY_SYMBOL } from '../lib/types';
import { formatMoneyCompact } from '../lib/money';
import { getHandState } from '../lib/engine';

export function Dashboard() {
  const navigate = useNavigate();
  const current = useGameStore(s => s.current);
  const [error, setError] = useState('');
  if (!current) return <div className="text-poker-muted">No active session. <button onClick={() => navigate('/')} className="text-poker-accent underline">Go Home</button></div>;

  const sym = CURRENCY_SYMBOL[current.currency];
  const totalMoney = current.players.reduce((a, p) => a + p.totalBuyIn, 0);
  const activeHand = current.currentHandId ? current.hands.find(h => h.id === current.currentHandId) : null;
  const completedHands = current.hands.filter(h => h.status === 'completed').length;
  const activePot = activeHand
    ? (activeHand.dealerId ? getHandState(activeHand, current.players).potTotal : activeHand.actions.reduce((s, a) => s + a.amount, 0))
    : 0;
  const startNewHand = async () => {
    setError('');
    try {
      await useGameStore.getState().startHand();
      navigate('/game');
    } catch (e: any) {
      setError(e.message || 'Error');
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">{current.name}</h1>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-poker-card rounded-xl p-4">
          <div className="text-xs text-poker-muted">Total Money</div>
          <div className="text-xl font-bold">{formatMoneyCompact(totalMoney, sym)}</div>
        </div>
        <div className="bg-poker-card rounded-xl p-4">
          <div className="text-xs text-poker-muted">Players</div>
          <div className="text-xl font-bold">{current.players.length}</div>
        </div>
        <div className="bg-poker-card rounded-xl p-4">
          <div className="text-xs text-poker-muted">Current Hand</div>
          <div className="text-xl font-bold">#{activeHand ? activeHand.number : completedHands}</div>
        </div>
        <div className="bg-poker-card rounded-xl p-4">
          <div className="text-xs text-poker-muted">Completed Hands</div>
          <div className="text-xl font-bold">{completedHands}</div>
        </div>
      </div>

      {activeHand && (
        <div className="bg-poker-card rounded-xl p-4">
          <div className="text-xs text-poker-muted">Current Pot</div>
          <div className="text-xl font-bold">{formatMoneyCompact(activePot, sym)}</div>
        </div>
      )}

      <div className="bg-poker-card rounded-xl p-4 space-y-2">
        <h2 className="font-semibold">Player Balances</h2>
        {current.players.map(p => (
          <div key={p.id} className="flex justify-between py-1 border-b border-poker-border last:border-0">
            <span>{p.name}</span>
            <span className="font-mono">{formatMoneyCompact(p.currentBalance, sym)}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        {!current.currentHandId && (
          <button onClick={startNewHand} className="flex-1 min-h-[48px] bg-poker-green hover:bg-poker-accent py-3 px-4 rounded-xl font-semibold">
            Start New Hand
          </button>
        )}
        {current.currentHandId && (
          <button onClick={() => navigate('/game')} className="flex-1 min-h-[48px] bg-poker-green hover:bg-poker-accent py-3 px-4 rounded-xl font-semibold">
            Continue Hand
          </button>
        )}
        <button onClick={() => navigate('/settlement')} className="flex-1 min-h-[48px] bg-poker-card border border-poker-border py-3 px-4 rounded-xl font-semibold">
          View Settlement
        </button>
      </div>
      {error && <div className="text-poker-error text-sm">{error}</div>}
    </div>
  );
}