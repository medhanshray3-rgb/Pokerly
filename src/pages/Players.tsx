import { useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { CURRENCY_SYMBOL } from '../lib/types';
import { formatMoneyCompact } from '../lib/money';

export function Players() {
  const current = useGameStore(s => s.current);
  const addBuyIn = useGameStore(s => s.addBuyIn);
  const addPlayer = useGameStore(s => s.addPlayer);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState('');
  const [newInitial, setNewInitial] = useState('100');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState('');

  if (!current) return <div className="text-poker-muted">No active session.</div>;
  const sym = CURRENCY_SYMBOL[current.currency];

  const addNewPlayer = async () => {
    setAddError('');
    const initial = parseFloat(newInitial);
    if (!newName.trim()) { setAddError('Enter a player name'); return; }
    if (!Number.isFinite(initial) || initial < 0) { setAddError('Enter a valid starting amount'); return; }
    setAddBusy(true);
    try {
      await addPlayer(newName, initial);
      setNewName('');
      setNewInitial('100');
    } catch (e: any) {
      setAddError(e?.message || 'Could not add player');
    } finally {
      setAddBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Players ({current.players.length})</h1>

      {current.status !== 'ended' && (
        <div className="bg-poker-card rounded-xl p-4 space-y-3">
          <h2 className="font-semibold">Add Player</h2>
          <div className="text-xs text-poker-muted">New players join from the next hand. There is no player limit.</div>
          <div className="flex gap-2 items-center">
            <input
              value={newName}
              onChange={e => setNewName(e.target.value)}
              placeholder="Player name"
              className="flex-1 min-w-0 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2"
            />
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={newInitial}
              onChange={e => setNewInitial(e.target.value)}
              aria-label="Starting buy-in"
              placeholder="Buy-in"
              className="w-24 shrink-0 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2"
            />
          </div>
          <button
            onClick={addNewPlayer}
            disabled={addBusy}
            className="w-full min-h-[46px] bg-poker-green hover:bg-poker-accent px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50"
          >
            {addBusy ? 'Adding…' : 'Add Player'}
          </button>
          {addError && <div className="text-sm text-poker-error">{addError}</div>}
        </div>
      )}

      {current.players.map(p => (
        <div key={p.id} className="bg-poker-card rounded-xl p-4 space-y-2">
          <div className="flex justify-between items-center gap-2">
            <span className="font-semibold min-w-0 break-words">{p.name}</span>
            <span className="font-mono text-poker-accent shrink-0">{formatMoneyCompact(p.currentBalance, sym)}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs text-poker-muted">
            <div>Initial: {formatMoneyCompact(p.initialBalance, sym)}</div>
            <div>Total Buy-in: {formatMoneyCompact(p.totalBuyIn, sym)}</div>
            <div>Invested: {formatMoneyCompact(p.totalInvested, sym)}</div>
            <div>Won: {formatMoneyCompact(p.totalWon, sym)}</div>
            <div>P/L: {formatMoneyCompact(p.currentBalance - p.totalBuyIn, sym)}</div>
          </div>
          <div className="flex gap-2">
            <input
              type="number"
              inputMode="decimal"
              placeholder="Amount"
              value={amounts[p.id] || ''}
              onChange={e => setAmounts(a => ({ ...a, [p.id]: e.target.value }))}
              className="flex-1 min-w-0 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2"
            />
            <button
              onClick={async () => {
                const v = parseFloat(amounts[p.id] || '0');
                if (v > 0) { await addBuyIn(p.id, v); setAmounts(a => ({ ...a, [p.id]: '' })); }
              }}
              className="shrink-0 min-h-[44px] bg-poker-green px-4 py-2 rounded-lg text-sm whitespace-nowrap"
            >
              Add Buy-in
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
