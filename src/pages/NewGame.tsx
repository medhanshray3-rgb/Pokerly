import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { Plus, Trash2 } from 'lucide-react';
import { CURRENCY_SYMBOL } from '../lib/types';
import type { Currency } from '../lib/types';

export function NewGame() {
  const navigate = useNavigate();
  const createSession = useGameStore(s => s.createSession);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<Currency>('INR');
  const [smallBlind, setSmallBlind] = useState('5');
  const [bigBlind, setBigBlind] = useState('10');
  const [players, setPlayers] = useState<{ name: string; initial: string }[]>([
    { name: '', initial: '100' },
  ]);

  const addPlayer = () => setPlayers(p => [...p, { name: '', initial: '100' }]);
  const removePlayer = (i: number) => setPlayers(p => p.filter((_, idx) => idx !== i));
  const update = (i: number, key: 'name' | 'initial', val: string) =>
    setPlayers(p => p.map((x, idx) => (idx === i ? { ...x, [key]: val } : x)));

  const total = players.reduce((s, p) => s + (parseFloat(p.initial) || 0), 0);
  const sym = CURRENCY_SYMBOL[currency];

  const sbVal = parseFloat(smallBlind);
  const bbVal = parseFloat(bigBlind);

  const submit = async () => {
    const valid = players.filter(p => p.name.trim());
    if (valid.length < 2) { alert('Add at least 2 players to start a hand'); return; }
    if (!Number.isFinite(sbVal) || sbVal <= 0) { alert('Enter a valid small blind'); return; }
    if (!Number.isFinite(bbVal) || bbVal < sbVal) { alert('Big blind must be at least the small blind'); return; }
    await createSession(
      name,
      currency,
      valid.map(p => ({ name: p.name, initial: parseFloat(p.initial) || 0 })),
      sbVal,
      bbVal,
    );
    navigate('/dashboard');
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Create New Game</h1>

      <div className="bg-poker-card rounded-xl p-4 space-y-3">
        <label className="block">
          <span className="text-sm text-poker-muted">Game Name (optional)</span>
          <input value={name} onChange={e => setName(e.target.value)} className="w-full mt-1 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2" placeholder="Friday Poker Night" />
        </label>
        <label className="block">
          <span className="text-sm text-poker-muted">Currency</span>
          <select value={currency} onChange={e => setCurrency(e.target.value as Currency)} className="w-full mt-1 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2">
            <option value="INR">INR ₹</option>
            <option value="USD">USD $</option>
            <option value="EUR">EUR €</option>
            <option value="GBP">GBP £</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-sm text-poker-muted">Small Blind</span>
            <input type="number" inputMode="decimal" min="0" step="0.01" value={smallBlind} onChange={e => setSmallBlind(e.target.value)} className="w-full mt-1 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2" />
          </label>
          <label className="block">
            <span className="text-sm text-poker-muted">Big Blind</span>
            <input type="number" inputMode="decimal" min="0" step="0.01" value={bigBlind} onChange={e => setBigBlind(e.target.value)} className="w-full mt-1 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2" />
          </label>
        </div>
        <div className="text-xs text-poker-muted">The minimum opening bet is the big blind. Raises must match the previous full bet or raise.</div>
      </div>

      <div className="bg-poker-card rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Players ({players.length})</h2>
          <button onClick={addPlayer} className="text-poker-accent flex items-center gap-1 text-sm min-h-[40px] px-2"><Plus size={16} /> Add Player</button>
        </div>
        <div className="text-xs text-poker-muted">Add as many players as you need. A hand needs at least 2 players. You can also add players later from the Players tab.</div>
        {players.map((p, i) => (
          <div key={i} className="flex gap-2 items-center">
            <input value={p.name} onChange={e => update(i, 'name', e.target.value)} placeholder={`Player ${i + 1}`} className="flex-1 min-w-0 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2" />
            <input value={p.initial} onChange={e => update(i, 'initial', e.target.value)} type="number" inputMode="decimal" min="0" className="w-24 shrink-0 min-h-[44px] bg-poker-bg/50 rounded-lg px-3 py-2" />
            <button aria-label={`Remove player ${i + 1}`} onClick={() => removePlayer(i)} disabled={players.length === 1} className="shrink-0 text-poker-error p-2 min-h-[44px] min-w-[44px] flex items-center justify-center disabled:opacity-30"><Trash2 size={16} /></button>
          </div>
        ))}
        <div className="text-sm text-poker-muted">Total starting money: {sym}{total.toFixed(2)}</div>
      </div>

      <button onClick={submit} className="w-full min-h-[52px] bg-poker-green hover:bg-poker-accent text-poker-text font-semibold py-4 px-4 rounded-xl">
        Start Game
      </button>
    </div>
  );
}
