import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/useGameStore';
import { Plus, Play, Trash2 } from 'lucide-react';
import { formatMoneyCompact } from '../lib/money';
import { AppDownloadButton } from '../components/AppDownloadButton';

export function Home() {
  const navigate = useNavigate();
  const sessions = useGameStore(s => s.sessions);
  const loadSession = useGameStore(s => s.loadSession);
  const deleteSession = useGameStore(s => s.deleteSession);

  const openSession = async (id: string) => {
    await loadSession(id);
    navigate('/dashboard');
  };

  return (
    <div className="space-y-6">
      <div className="text-center py-6">
        <h1 className="text-3xl font-bold text-poker-text mb-1">♠ Pokerly</h1>
        <p className="text-poker-muted text-sm">Play the game. Track the money.</p>
      </div>


      <button
        onClick={() => navigate('/new')}
        className="w-full min-h-[56px] bg-poker-green hover:bg-poker-accent text-poker-text font-semibold py-4 px-4 rounded-xl flex items-center justify-center gap-2 text-lg"
      >
        <Plus /> Create New Game
      </button>

      <AppDownloadButton variant="home" />

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Previous Sessions</h2>
        {sessions.length === 0 && <p className="text-poker-muted text-sm">No sessions yet.</p>}
        {sessions.map(s => (
          <div key={s.id} className="bg-poker-card rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold break-words">{s.name}</div>
              <div className="text-xs text-poker-muted">
                {new Date(s.createdAt).toLocaleString()} • {s.players.length} players • {s.status}
              </div>
              <div className="text-sm mt-1">
                Total: {formatMoneyCompact(s.players.reduce((a, p) => a + p.totalBuyIn, 0), s.currency === 'INR' ? '₹' : '$')}
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button onClick={() => openSession(s.id)} className="flex-1 sm:flex-none min-h-[44px] bg-poker-green px-4 py-2 rounded-lg flex items-center justify-center gap-1">
                <Play size={16} /> Open
              </button>
              <button aria-label={`Delete ${s.name}`} onClick={async () => { if (confirm('Delete session?')) await deleteSession(s.id); }} className="min-h-[44px] min-w-[44px] bg-poker-error/40 px-4 py-2 rounded-lg flex items-center justify-center">
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}