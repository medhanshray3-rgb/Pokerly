import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { CURRENCY_SYMBOL, STAGE_LABEL, STAGES } from '../lib/types';
import type { Stage, ActionType, HandPayout, Pot } from '../lib/types';
import { formatMoneyCompact } from '../lib/money';
import { getHandState, nextHandSetup } from '../lib/engine';
import { splitEqually, handEffectiveTotals, legacyPotsFromHand } from '../lib/betting';

const PROGRESS: { key: Stage | 'showdown'; label: string }[] = [
  { key: 'preflop', label: 'PRE-FLOP' },
  { key: 'flop', label: 'FLOP' },
  { key: 'turn', label: 'TURN' },
  { key: 'river', label: 'RIVER' },
  { key: 'showdown', label: 'SHOWDOWN' },
];

function toPaiseNum(rupees: string): number {
  return Math.round((parseFloat(rupees || '0') || 0) * 100);
}

export function CurrentGame() {
  const current = useGameStore(s => s.current);
  const startHand = useGameStore(s => s.startHand);
  const act = useGameStore(s => s.act);
  const undoLast = useGameStore(s => s.undoLast);
  const undoToAction = useGameStore(s => s.undoToAction);
  const endHand = useGameStore(s => s.endHand);
  const discardHand = useGameStore(s => s.discardHand);

  const [error, setError] = useState('');
  const [raiseToInput, setRaiseToInput] = useState('');
  const [banner, setBanner] = useState<{ title: string; sub?: string } | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [winnerSel, setWinnerSel] = useState<Record<string, string[]>>({});
  const [splitMode, setSplitMode] = useState<Record<string, 'equal' | 'manual'>>({});
  const [manualPayouts, setManualPayouts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const runBusy = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const hand = current?.currentHandId ? current.hands.find(h => h.id === current.currentHandId) ?? null : null;
  const state = useMemo(
    () => (current && hand && hand.dealerId ? getHandState(hand, current.players) : null),
    [current, hand],
  );

  const showBanner = (title: string, sub?: string) => {
    setBanner({ title, sub });
    if (bannerTimer.current) clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => setBanner(null), 1600);
  };

  useEffect(() => {
    return () => {
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
    };
  }, []);

  useEffect(() => {
    setWinnerSel({});
    setSplitMode({});
    setManualPayouts({});
    setError('');
  }, [hand?.id]);

  const turnKey = state
    ? `${state.toAct || ''}|${state.street}|${state.currentBet}|${state.stage}`
    : '';
  useEffect(() => {
    if (state?.legal && (state.legal.canBet || state.legal.canRaise)) {
      setRaiseToInput(String(state.legal.minRaiseTo / 100));
    } else {
      setRaiseToInput('');
    }
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  if (!current) return <div className="text-poker-muted">No active session.</div>;
  const sym = CURRENCY_SYMBOL[current.currency];
  const nameOf = (id?: string) => current.players.find(p => p.id === id)?.name ?? '—';

  const bannerOverlay = banner && (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-poker-bg/70 pointer-events-none p-4">
      <div className="bg-poker-card border border-poker-accent rounded-2xl px-6 py-5 text-center shadow-xl">
        <div className="text-lg font-bold text-poker-accent">{banner.title}</div>
        {banner.sub && <div className="text-sm text-poker-text mt-1">{banner.sub}</div>}
      </div>
    </div>
  );

  const onStartHand = async () => {
    setError('');
    try {
      await startHand();
    } catch (e: any) {
      setError(e.message || 'Error');
    }
  };

  const toggleWinner = (potId: string, pid: string) => {
    setWinnerSel(ws => {
      const cur = ws[potId] || [];
      return { ...ws, [potId]: cur.includes(pid) ? cur.filter(x => x !== pid) : [...cur, pid] };
    });
    setError('');
  };

  const buildSelections = (pots: Pot[]) => pots.map(pot => {
    const ids = winnerSel[pot.id] || [];
    if (ids.length === 0) throw new Error(`Select a winner for ${pot.label}`);
    const mode = splitMode[pot.id] || 'equal';
    let payouts: HandPayout[];
    if (mode === 'manual') {
      payouts = ids.map(pid => ({ playerId: pid, amount: toPaiseNum(manualPayouts[`${pot.id}-${pid}`] || '0') }));
    } else {
      const split = splitEqually(pot.amount, ids.length);
      payouts = ids.map((pid, i) => ({ playerId: pid, amount: split[i] }));
    }
    return { potId: pot.id, playerIds: ids, splitMode: mode, payouts };
  });

  const handleConfirmPots = (pots: Pot[], doneText: string) => runBusy(async () => {
    setError('');
    try {
      await endHand(buildSelections(pots));
      showBanner('Hand Complete', doneText);
    } catch (e: any) {
      setError(e.message || 'Error');
    }
  });

  const handleDiscardHand = () => {
    if (!window.confirm('Discard this saved hand? No money moves.')) return;
    return runBusy(async () => {
      setError('');
      try {
        await discardHand();
      } catch (e: any) {
        setError(e.message || 'Error');
      }
    });
  };

  // ------- Legacy active hand saved before the automatic engine -------
  if (hand && !hand.dealerId) {
    const legacyPots = legacyPotsFromHand(hand, current.players.map(p => p.id));
    const actionLabel: Record<string, string> = {
      check: 'Check', bet: 'Bet', call: 'Call', raise: 'Raise', fold: 'Fold', allin: 'All-In', sb: 'Small Blind', bb: 'Big Blind',
    };
    return (
      <div className="space-y-4">
        {bannerOverlay}
        <div>
          <h1 className="text-2xl font-bold">Hand #{hand.number}</h1>
          <div className="text-xs text-poker-muted">Saved hand from the earlier version · Automatic betting not applied</div>
        </div>
        <div className="bg-poker-card rounded-xl p-4 space-y-4 border border-poker-accent/60">
          <div>
            <div className="text-xs text-poker-muted uppercase">Legacy Hand</div>
            <h2 className="text-xl font-bold">Finish This Hand</h2>
          </div>
          {legacyPots.length === 0 && (
            <div className="text-sm text-poker-muted">No bets are recorded in this hand. Confirm to close it, or discard it.</div>
          )}
          {legacyPots.map(pot => {
            const selected = winnerSel[pot.id] || [];
            const mode = splitMode[pot.id] || 'equal';
            const split = selected.length > 0 ? splitEqually(pot.amount, selected.length) : [];
            return (
              <div key={pot.id} className="space-y-2 border border-poker-border rounded-lg p-3">
                <div className="flex justify-between">
                  <span className="font-semibold">{pot.label}</span>
                  <span className="font-mono">{formatMoneyCompact(pot.amount, sym)}</span>
                </div>
                <div className="text-xs text-poker-muted">Eligible players</div>
                <div className="flex flex-wrap gap-2">
                  {pot.eligiblePlayerIds.map(pid => {
                    const isSel = selected.includes(pid);
                    return (
                      <button
                        key={pid}
                        onClick={() => toggleWinner(pot.id, pid)}
                        disabled={busy}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-sm ${isSel ? 'bg-poker-green text-poker-text' : 'bg-poker-bg/50 text-poker-text'}`}
                      >
                        {nameOf(pid)}
                      </button>
                    );
                  })}
                </div>
                {selected.length > 0 && mode === 'equal' && (
                  <div className="text-xs text-poker-accent">
                    {selected.map((pid, i) => `${nameOf(pid)}: ${formatMoneyCompact(split[i], sym)}`).join(' • ')}
                    {pot.amount % selected.length !== 0 && (
                      <span className="text-poker-muted"> (odd paise to first winners)</span>
                    )}
                  </div>
                )}
                <div className="flex gap-3 text-xs">
                  <label className="flex items-center gap-1">
                    <input type="radio" checked={mode === 'equal'} onChange={() => setSplitMode(s => ({ ...s, [pot.id]: 'equal' }))} /> Equal split
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" checked={mode === 'manual'} onChange={() => setSplitMode(s => ({ ...s, [pot.id]: 'manual' }))} /> Manual amounts
                  </label>
                </div>
                {mode === 'manual' && selected.length > 0 && (
                  <div className="space-y-1">
                    {selected.map(pid => {
                      const key = `${pot.id}-${pid}`;
                      return (
                        <div key={pid} className="flex gap-2 items-center">
                          <span className="text-sm flex-1">{nameOf(pid)}</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Amount"
                            value={manualPayouts[key] || ''}
                            onChange={e => setManualPayouts(m => ({ ...m, [key]: e.target.value }))}
                            className="w-28 bg-poker-bg/50 rounded-lg px-2 py-1"
                          />
                        </div>
                      );
                    })}
                    <div className="text-xs text-poker-muted">Must total {formatMoneyCompact(pot.amount, sym)}</div>
                  </div>
                )}
              </div>
            );
          })}
          {error && <div className="text-poker-error text-sm">{error}</div>}
          <button
            onClick={() => handleConfirmPots(legacyPots, 'Balances updated. Ready for the next hand.')}
            disabled={busy}
            className="w-full min-h-[48px] bg-poker-green hover:bg-poker-accent py-3 rounded-xl font-semibold disabled:opacity-50"
          >
            Confirm Winners & Pay Out
          </button>
          <button
            onClick={handleDiscardHand}
            disabled={busy}
            className="w-full min-h-[48px] bg-poker-card border border-poker-border py-3 rounded-xl font-semibold text-sm disabled:opacity-50"
          >
            Discard Hand (No Money Moves)
          </button>
        </div>
        <div className="bg-poker-card rounded-xl p-4 space-y-2">
          <h2 className="font-semibold">Recorded Actions</h2>
          {hand.actions.length === 0 && <div className="text-sm text-poker-muted">No actions recorded.</div>}
          {hand.actions.map(a => (
            <div key={a.id} className="flex justify-between text-sm border-b border-poker-border py-1 gap-2">
              <span>
                {nameOf(a.playerId)}: {actionLabel[a.type] ?? a.type}
                {a.amount > 0 ? ` ${formatMoneyCompact(a.amount, sym)}` : ''}
              </span>
              <span className="text-poker-muted">{STAGE_LABEL[a.stage]}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ------- No active hand: show next-hand preview + last result -------
  if (!hand) {
    const lastCompleted = [...current.hands].reverse().find(h => h.status === 'completed') || null;
    const nextSetup = nextHandSetup(current);
    const sb = current.smallBlind ?? 500;
    const bb = current.bigBlind ?? 1000;
    const lastIds = current.players.map(p => p.id);
    const lastEff = lastCompleted ? handEffectiveTotals(lastCompleted, lastIds) : null;
    const lastReceived: Record<string, number> = {};
    if (lastCompleted) {
      for (const w of lastCompleted.winners) for (const pay of w.payouts) lastReceived[pay.playerId] = (lastReceived[pay.playerId] || 0) + pay.amount;
    }
    const lastPaid = Object.values(lastReceived).reduce((s, v) => s + v, 0);
    const lastState = lastCompleted && lastCompleted.dealerId ? getHandState(lastCompleted, current.players) : null;

    return (
      <div className="space-y-4">
        {bannerOverlay}
        <h1 className="text-2xl font-bold">Current Game</h1>
        <div className="bg-poker-card rounded-xl p-4 space-y-2">
          <div className="text-xs text-poker-muted uppercase">Next Hand · Blinds</div>
          <div className="text-lg font-bold">{formatMoneyCompact(sb, sym)} / {formatMoneyCompact(bb, sym)}</div>
          {nextSetup ? (
            <div className="text-sm text-poker-muted">
              Dealer: <span className="text-poker-text">{nameOf(nextSetup.dealerId)}</span> · Small Blind: <span className="text-poker-text">{nameOf(nextSetup.smallBlindId)}</span> · Big Blind: <span className="text-poker-text">{nameOf(nextSetup.bigBlindId)}</span>
            </div>
          ) : (
            <div className="text-sm text-poker-error">At least 2 players with chips are needed to start a hand.</div>
          )}
          <button
            onClick={onStartHand}
            disabled={!nextSetup}
            className="w-full mt-2 bg-poker-green hover:bg-poker-accent py-3 rounded-xl font-semibold disabled:opacity-50"
          >
            {lastCompleted ? 'Start Next Hand' : 'Start New Hand'}
          </button>
          {error && <div className="text-poker-error text-sm">{error}</div>}
        </div>

        {lastCompleted && lastEff && (
          <div className="bg-poker-card rounded-xl p-4 space-y-2">
            <div className="flex justify-between items-center">
              <h2 className="font-semibold">Hand #{lastCompleted.number} Complete</h2>
              <span className="font-mono text-poker-accent">{formatMoneyCompact(lastPaid, sym)}</span>
            </div>
            {lastCompleted.winners.map(w => {
              const potLabel = lastState?.pots.find(p => p.id === w.potId)?.label
                ?? (w.potId.startsWith('pot-') ? (w.potId === 'pot-0' ? 'Main Pot' : `Side Pot ${w.potId.slice(4)}`) : w.potId);
              const names = w.playerIds.map(id => nameOf(id)).join(', ');
              const total = w.payouts.reduce((s, p) => s + p.amount, 0);
              return (
                <div key={w.potId} className="flex justify-between text-sm gap-2">
                  <span>{potLabel}: {names}</span>
                  <span className="font-mono">{formatMoneyCompact(total, sym)}</span>
                </div>
              );
            })}
            {lastEff.refund && lastEff.refund.amount > 0 && (
              <div className="text-xs text-poker-muted">
                Uncalled bet returned to {nameOf(lastEff.refund.playerId)}: {formatMoneyCompact(lastEff.refund.amount, sym)}
              </div>
            )}
            <div className="border-t border-poker-border pt-2 space-y-1">
              {current.players.map(p => {
                const inv = lastEff.totals[p.id] || 0;
                const won = lastReceived[p.id] || 0;
                if (inv === 0 && won === 0) return null;
                const net = won - inv;
                return (
                  <div key={p.id} className="flex justify-between text-sm">
                    <span>{p.name}</span>
                    <span className={`font-mono ${net >= 0 ? 'text-poker-accent' : 'text-poker-error'}`}>{formatMoneyCompact(net, sym)}</span>
                  </div>
                );
              })}
            </div>
            <div className="text-xs text-poker-muted">Balances updated. Dealer and blinds rotate automatically.</div>
          </div>
        )}
      </div>
    );
  }

  if (!state) return null;

  // ------- Active hand -------
  const activeIndex = state.stage === 'showdown' ? 4 : STAGES.indexOf(state.stage as Stage);
  const activeSeat = state.toAct ? state.seats.find(s => s.id === state.toAct) ?? null : null;
  const legal = state.legal;
  const canUndo = hand.status === 'active' && hand.actions.some(a => !(a.type === 'sb' || a.type === 'bb' || a.blind));

  const handleAction = (type: ActionType) => runBusy(async () => {
    setError('');
    if (!state.toAct) return;
    try {
      let raiseToRupees: number | undefined;
      if (type === 'bet' || type === 'raise') {
        raiseToRupees = parseFloat(raiseToInput);
        if (!Number.isFinite(raiseToRupees) || raiseToRupees <= 0) {
          setError('Enter a valid amount');
          return;
        }
      }
      const res = await act(state.toAct, type, raiseToRupees);
      if (res.handCompleted) {
        showBanner('Hand Complete', `${nameOf(res.soleWinnerId)} wins the pot`);
      } else if (res.stageChanged) {
        if (res.newStage === 'showdown') {
          const sub = res.previousStage === 'river' ? 'Showdown' : 'All players all-in — dealing the remaining cards';
          showBanner('Betting Round Complete', sub);
        } else {
          showBanner('Betting Round Complete', STAGE_LABEL[res.newStage as Stage]);
        }
      }
    } catch (e: any) {
      setError(e.message || 'Error');
    }
  });

  const handleUndoLast = () => runBusy(async () => {
    setError('');
    try {
      await undoLast();
    } catch (e: any) {
      setError(e.message || 'Error');
    }
  });

  const handleUndoTo = (actionId: string) => runBusy(async () => {
    setError('');
    try {
      await undoToAction(actionId);
    } catch (e: any) {
      setError(e.message || 'Error');
    }
  });

  const handleConfirmWinners = () => {
    void handleConfirmPots(state.pots, 'Balances updated. Ready for the next hand.');
  };

  const statusFor = (seat: typeof state.seats[number]) => {
    if (seat.status === 'folded') return { label: 'Folded', cls: 'text-poker-error' };
    if (seat.status === 'allin') return { label: 'All-In', cls: 'text-poker-accent' };
    if (state.toAct === seat.id) return { label: 'Current Turn', cls: 'text-poker-text font-semibold' };
    if (seat.hasActed) {
      const entries = state.log.filter(e => e.street === state.street && e.playerId === seat.id);
      const last = entries[entries.length - 1];
      if (last) {
        switch (last.actionType) {
          case 'check': return { label: 'Checked', cls: 'text-poker-accent' };
          case 'call': return { label: 'Called', cls: 'text-poker-accent' };
          case 'bet': return { label: 'Bet', cls: 'text-poker-accent' };
          case 'raise': return { label: 'Raised', cls: 'text-poker-accent' };
          case 'allin': return { label: 'All-In', cls: 'text-poker-accent' };
          default: break;
        }
      }
      if (seat.roundContrib === 0 && state.currentBet === 0) return { label: 'Checked', cls: 'text-poker-accent' };
      if (seat.roundContrib >= state.currentBet) return { label: 'Called', cls: 'text-poker-accent' };
    }
    return { label: 'Waiting', cls: 'text-poker-muted' };
  };

  return (
    <div className="space-y-4">
      {bannerOverlay}

      {/* header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">Hand #{hand.number}</h1>
          <div className="text-xs text-poker-muted">
            Blinds {formatMoneyCompact(state.smallBlind, sym)} / {formatMoneyCompact(state.bigBlind, sym)} · Dealer: {nameOf(state.dealerId)}
          </div>
        </div>
        <button
          onClick={handleUndoLast}
          disabled={!canUndo || busy}
          className="shrink-0 min-h-[44px] bg-poker-card border border-poker-border px-3 py-2 rounded-lg text-sm disabled:opacity-40"
        >
          Undo Last
        </button>
      </div>

      {/* stage progress */}
      <div className="flex items-center gap-1">
        {PROGRESS.map((s, i) => (
          <Fragment key={s.key}>
            <div
              style={{ flexGrow: s.key === 'preflop' ? 1.15 : s.key === 'showdown' ? 1.5 : 1 }}
              className={`flex-1 min-w-0 text-center text-[10px] sm:text-xs tracking-tighter sm:tracking-normal py-2 px-0.5 sm:px-2 rounded-lg font-semibold whitespace-nowrap ${i === activeIndex ? 'bg-poker-green text-poker-text' : i < activeIndex ? 'bg-poker-accent/20 text-poker-accent' : 'bg-poker-card text-poker-muted'}`}
            >
              {s.label}
            </div>
            {i < PROGRESS.length - 1 && <span aria-hidden="true" className="hidden sm:inline text-poker-muted text-xs">→</span>}
          </Fragment>
        ))}
      </div>

      {/* pot summary */}
      <div className="bg-poker-card rounded-xl p-4 flex items-center justify-between">
        <div>
          <div className="text-xs text-poker-muted uppercase">Total Pot</div>
          <div className="text-2xl font-bold text-poker-accent">{formatMoneyCompact(state.potTotal, sym)}</div>
        </div>
        <div className="text-right text-xs text-poker-muted">
          <div>Small Blind: {nameOf(state.smallBlindId)}</div>
          <div>Big Blind: {nameOf(state.bigBlindId)}</div>
        </div>
      </div>

      {/* turn panel or showdown */}
      {state.stage === 'showdown' && hand.status === 'active' ? (
        <div className="bg-poker-card rounded-xl p-4 space-y-4 border border-poker-accent/60">
          <div>
            <div className="text-xs text-poker-muted uppercase">Betting Round Complete</div>
            <h2 className="text-xl font-bold">Showdown — Select Winners</h2>
          </div>
          {state.refund && state.refund.amount > 0 && (
            <div className="text-xs text-poker-muted">
              Uncalled bet returned to {nameOf(state.refund.playerId)}: {formatMoneyCompact(state.refund.amount, sym)}
            </div>
          )}
          {state.pots.map(pot => {
            const selected = winnerSel[pot.id] || [];
            const mode = splitMode[pot.id] || 'equal';
            const split = selected.length > 0 ? splitEqually(pot.amount, selected.length) : [];
            return (
              <div key={pot.id} className="space-y-2 border border-poker-border rounded-lg p-3">
                <div className="flex justify-between">
                  <span className="font-semibold">{pot.label}</span>
                  <span className="font-mono">{formatMoneyCompact(pot.amount, sym)}</span>
                </div>
                <div className="text-xs text-poker-muted">Eligible players</div>
                <div className="flex flex-wrap gap-2">
                  {pot.eligiblePlayerIds.map(pid => {
                    const isSel = selected.includes(pid);
                    return (
                      <button
                        key={pid}
                        onClick={() => toggleWinner(pot.id, pid)}
                        disabled={busy}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-sm ${isSel ? 'bg-poker-green text-poker-text' : 'bg-poker-bg/50 text-poker-text'}`}
                      >
                        {nameOf(pid)}
                      </button>
                    );
                  })}
                </div>
                {selected.length > 0 && mode === 'equal' && (
                  <div className="text-xs text-poker-accent">
                    {selected.map((pid, i) => `${nameOf(pid)}: ${formatMoneyCompact(split[i], sym)}`).join(' • ')}
                    {pot.amount % selected.length !== 0 && (
                      <span className="text-poker-muted"> (odd paise to first winners)</span>
                    )}
                  </div>
                )}
                <div className="flex gap-3 text-xs">
                  <label className="flex items-center gap-1">
                    <input type="radio" checked={mode === 'equal'} onChange={() => setSplitMode(s => ({ ...s, [pot.id]: 'equal' }))} /> Equal split
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="radio" checked={mode === 'manual'} onChange={() => setSplitMode(s => ({ ...s, [pot.id]: 'manual' }))} /> Manual amounts
                  </label>
                </div>
                {mode === 'manual' && selected.length > 0 && (
                  <div className="space-y-1">
                    {selected.map(pid => {
                      const key = `${pot.id}-${pid}`;
                      return (
                        <div key={pid} className="flex gap-2 items-center">
                          <span className="text-sm flex-1">{nameOf(pid)}</span>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Amount"
                            value={manualPayouts[key] || ''}
                            onChange={e => setManualPayouts(m => ({ ...m, [key]: e.target.value }))}
                            className="w-28 bg-poker-bg/50 rounded-lg px-2 py-1"
                          />
                        </div>
                      );
                    })}
                    <div className="text-xs text-poker-muted">Must total {formatMoneyCompact(pot.amount, sym)}</div>
                  </div>
                )}
              </div>
            );
          })}
          {error && <div className="text-poker-error text-sm">{error}</div>}
          <button onClick={handleConfirmWinners} disabled={busy} className="w-full min-h-[48px] bg-poker-green hover:bg-poker-accent py-3 rounded-xl font-semibold disabled:opacity-50">
            {busy ? 'Paying out…' : 'Confirm Winners & Pay Out'}
          </button>
        </div>
      ) : activeSeat && legal ? (
        <div className="bg-poker-card rounded-xl p-4 space-y-3 border border-poker-accent/60">
          <div className="flex justify-between items-start">
            <div>
              <div className="text-xs text-poker-muted uppercase">Current Turn</div>
              <div className="text-xl font-bold">{activeSeat.name}&apos;s Turn</div>
            </div>
            <div className="text-right">
              <div className="text-xs text-poker-muted">Balance Left</div>
              <div className="font-mono">{formatMoneyCompact(legal.allInAmount, sym)}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="bg-poker-bg/40 rounded-lg p-2">
              <div className="text-xs text-poker-muted">Current Bet</div>
              <div className="font-mono">{formatMoneyCompact(state.currentBet, sym)}</div>
            </div>
            <div className="bg-poker-bg/40 rounded-lg p-2">
              <div className="text-xs text-poker-muted">Your Contribution</div>
              <div className="font-mono">{formatMoneyCompact(activeSeat.roundContrib, sym)}</div>
            </div>
            <div className="bg-poker-bg/40 rounded-lg p-2">
              <div className="text-xs text-poker-muted">Amount to Call</div>
              <div className="font-mono">{formatMoneyCompact(legal.callAmount, sym)}</div>
            </div>
            <div className="bg-poker-bg/40 rounded-lg p-2">
              <div className="text-xs text-poker-muted">{legal.canBet ? 'Minimum Bet' : 'Minimum Raise'}</div>
              <div className="font-mono">
                {legal.canBet || legal.canRaise ? (
                  <>
                    {formatMoneyCompact(legal.minRaiseTo, sym)}
                    <span className="text-xs text-poker-muted"> (+{formatMoneyCompact(legal.minRaiseIncrement, sym)})</span>
                  </>
                ) : (
                  <span className="text-xs text-poker-muted">Not allowed</span>
                )}
              </div>
            </div>
          </div>

          {!legal.canCheck && !legal.canCall && legal.canAllIn && (
            <div className="text-xs text-poker-muted">Your stack is less than the amount to call. Go all-in or fold.</div>
          )}
          {!legal.canBet && !legal.canRaise && legal.canCall && (
            <div className="text-xs text-poker-muted">
              {legal.minRaiseAmount > legal.allInAmount
                ? 'Not enough chips for a full raise. All-In is allowed.'
                : 'A short all-in did not reopen the betting. You can call or fold.'}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => handleAction('fold')}
              disabled={busy}
              className="min-h-[48px] px-4 py-3 rounded-xl bg-poker-error/20 text-poker-error border border-poker-error/40 font-semibold disabled:opacity-50"
            >
              Fold
            </button>
            {legal.canCheck && (
              <button
                onClick={() => handleAction('check')}
                disabled={busy}
                className="min-h-[48px] px-4 py-3 rounded-xl bg-poker-green font-semibold disabled:opacity-50"
              >
                Check
              </button>
            )}
            {legal.canCall && (
              <button
                onClick={() => handleAction('call')}
                disabled={busy}
                className="min-h-[48px] px-4 py-3 rounded-xl bg-poker-green font-semibold disabled:opacity-50"
              >
                Call {formatMoneyCompact(legal.callAmount, sym)}
              </button>
            )}
            {legal.canAllIn && (
              <button
                onClick={() => handleAction('allin')}
                disabled={busy}
                className="col-span-2 min-h-[52px] px-4 py-3 rounded-xl bg-poker-accent font-semibold disabled:opacity-50"
              >
                All-In {formatMoneyCompact(legal.allInAmount, sym)}
              </button>
            )}
          </div>

          {(legal.canBet || legal.canRaise) && (
            <div className="flex gap-2 items-end">
              <label className="flex-1 min-w-0 text-xs text-poker-muted">
                {legal.canBet ? 'Bet to' : 'Raise to'} (min {formatMoneyCompact(legal.minRaiseTo, sym)}, max {formatMoneyCompact(legal.maxRaiseTo, sym)})
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min={legal.minRaiseTo / 100}
                  max={legal.maxRaiseTo / 100}
                  value={raiseToInput}
                  onChange={e => setRaiseToInput(e.target.value)}
                  className="w-full mt-1 min-h-[48px] bg-poker-bg/50 rounded-xl px-3 py-3 text-poker-text"
                />
              </label>
              <button
                onClick={() => handleAction(legal.canBet ? 'bet' : 'raise')}
                disabled={busy}
                className="shrink-0 min-h-[48px] px-5 py-3 rounded-xl bg-poker-accent font-semibold disabled:opacity-50"
              >
                {legal.canBet ? 'Bet' : 'Raise'}
              </button>
            </div>
          )}

          {error && <div className="text-poker-error text-sm">{error}</div>}
        </div>
      ) : (
        <div className="bg-poker-card rounded-xl p-4 text-sm text-poker-muted">
          Waiting for the hand to finish…
        </div>
      )}

      {/* betting table */}
      <div className="bg-poker-card rounded-xl p-4">
        <h2 className="font-semibold mb-2">Betting Table</h2>
        <div className="space-y-2 sm:hidden">
          {state.seats.map(seat => {
            const st = statusFor(seat);
            const isTurn = state.toAct === seat.id;
            const tags: string[] = [];
            if (seat.id === state.dealerId) tags.push('D');
            if (seat.id === state.smallBlindId) tags.push('SB');
            if (seat.id === state.bigBlindId) tags.push('BB');
            return (
              <div
                key={seat.id}
                className={`rounded-xl border border-poker-border p-3 ${isTurn ? 'bg-poker-green/25 border-poker-accent/60' : ''} ${seat.status === 'folded' ? 'opacity-60' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-medium truncate">{seat.name}</span>
                    {tags.map(t => (
                      <span key={t} className="shrink-0 text-[10px] text-poker-muted px-1 py-0.5 rounded bg-poker-bg/60">{t}</span>
                    ))}
                  </div>
                  <span className={`shrink-0 text-xs ${st.cls}`}>{st.label}</span>
                </div>
                <div className="flex justify-between gap-3 mt-2 text-xs text-poker-muted">
                  <span>Balance Left <span className="font-mono text-poker-text ml-1">{formatMoneyCompact(Math.max(0, seat.balance - seat.totalContrib), sym)}</span></span>
                  <span>This Round <span className="font-mono text-poker-text ml-1">{formatMoneyCompact(seat.roundContrib, sym)}</span></span>
                </div>
              </div>
            );
          })}
        </div>
        <table className="hidden sm:table w-full text-sm">
          <thead>
            <tr className="text-poker-muted">
              <th className="text-left py-1">Player</th>
              <th className="text-right py-1">Balance Left</th>
              <th className="text-right py-1">This Round</th>
              <th className="text-right py-1">Status</th>
            </tr>
          </thead>
          <tbody>
            {state.seats.map(seat => {
              const st = statusFor(seat);
              const isTurn = state.toAct === seat.id;
              const tags: string[] = [];
              if (seat.id === state.dealerId) tags.push('D');
              if (seat.id === state.smallBlindId) tags.push('SB');
              if (seat.id === state.bigBlindId) tags.push('BB');
              return (
                <tr
                  key={seat.id}
                  className={`border-t border-poker-border ${isTurn ? 'bg-poker-green/25' : ''} ${seat.status === 'folded' ? 'opacity-60' : ''}`}
                >
                  <td className="py-2">
                    <span className="font-medium">{seat.name}</span>
                    {tags.length > 0 && (
                      <span className="ml-2 text-[10px] text-poker-muted">
                        {tags.map(t => <span key={t} className="mr-1 px-1 py-0.5 rounded bg-poker-bg/60">{t}</span>)}
                      </span>
                    )}
                  </td>
                  <td className="text-right py-2 font-mono">{formatMoneyCompact(Math.max(0, seat.balance - seat.totalContrib), sym)}</td>
                  <td className="text-right py-2 font-mono">{formatMoneyCompact(seat.roundContrib, sym)}</td>
                  <td className={`text-right py-2 ${st.cls}`}>{st.label}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* pots detail */}
      <div className="bg-poker-card rounded-xl p-4 space-y-1">
        <h2 className="font-semibold mb-2">Pots</h2>
        {state.stage === 'showdown' || state.handOverByFold ? (
          state.pots.map(pot => (
            <div key={pot.id} className="flex justify-between text-sm gap-2">
              <span>{pot.label} ({pot.eligiblePlayerIds.map(id => nameOf(id)).join(', ') || 'none'})</span>
              <span className="font-mono">{formatMoneyCompact(pot.amount, sym)}</span>
            </div>
          ))
        ) : (
          <div className="flex justify-between text-sm gap-2">
            <span>Pot ({state.seats.filter(s => s.status !== 'folded').map(s => s.name).join(', ')})</span>
            <span className="font-mono">{formatMoneyCompact(state.rawPotTotal, sym)}</span>
          </div>
        )}
        <div className="flex justify-between text-sm font-semibold border-t border-poker-border pt-1">
          <span>Total Pot</span>
          <span>{formatMoneyCompact(state.potTotal, sym)}</span>
        </div>
      </div>

      {/* action history */}
      <div className="bg-poker-card rounded-xl p-4 space-y-2">
        <h2 className="font-semibold">Action History</h2>
        <div className="max-h-64 overflow-y-auto space-y-1">
          {STAGES.map(stageKey => {
            const entries = state.log.filter(e => e.street === stageKey);
            if (entries.length === 0) return null;
            return (
              <div key={stageKey} className="space-y-1">
                <div className="text-xs font-semibold text-poker-muted uppercase pt-1">
                  Hand #{hand.number} — {STAGE_LABEL[stageKey]}
                </div>
                {entries.map(e => (
                  <div key={e.actionId} className="flex items-start justify-between text-sm border-b border-poker-border py-1.5 gap-2">
                    <span className="min-w-0 break-words">
                      <span className="text-poker-muted mr-1">{e.n}.</span>{e.text}
                      {['sb', 'bb', 'call', 'bet', 'raise', 'allin'].includes(e.actionType) && (
                        <span className="block text-xs text-poker-muted">Balance left: {formatMoneyCompact(e.balanceLeft, sym)}</span>
                      )}
                    </span>
                    {hand.status === 'active' && e.canUndo && (
                      <button
                        onClick={() => handleUndoTo(e.actionId)}
                        disabled={busy}
                        className="shrink-0 text-poker-muted hover:text-poker-error text-xs whitespace-nowrap min-h-[32px] px-1 disabled:opacity-40"
                        title="Undo this action and all actions after it"
                      >
                        ↺ Undo
                      </button>
                    )}
                  </div>
                ))}
              </div>
            );
          })}
          {state.log.length === 0 && <div className="text-sm text-poker-muted">No actions yet.</div>}
        </div>
      </div>
    </div>
  );
}
