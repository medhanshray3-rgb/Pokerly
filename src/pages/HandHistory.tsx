import { useState } from 'react';
import { useGameStore } from '../store/useGameStore';
import { CURRENCY_SYMBOL, STAGE_LABEL, STAGES } from '../lib/types';
import { formatMoneyCompact } from '../lib/money';
import { handEffectiveTotals, legacyPotsFromHand } from '../lib/betting';
import { getHandState } from '../lib/engine';

export function HandHistory() {
  const current = useGameStore(s => s.current);
  const deleteHand = useGameStore(s => s.deleteHand);
  const [openId, setOpenId] = useState<string | null>(null);

  if (!current) return <div className="text-poker-muted">No active session.</div>;
  const sym = CURRENCY_SYMBOL[current.currency];
  const allIds = current.players.map(p => p.id);
  const nameOf = (id: string) => current.players.find(p => p.id === id)?.name ?? '—';

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Hand History</h1>
      {current.hands.length === 0 && <p className="text-poker-muted">No hands yet.</p>}
      {current.hands.map(hand => {
        const { totals, refund } = handEffectiveTotals(hand, allIds);
        const state = hand.dealerId ? getHandState(hand, current.players) : null;
        const pots = state ? state.pots : legacyPotsFromHand(hand, allIds);
        const totalPot = pots.reduce((s, p) => s + p.amount, 0);
        const winners = hand.winners.flatMap(w => w.payouts).reduce<Record<string, number>>((acc, p) => {
          acc[p.playerId] = (acc[p.playerId] || 0) + p.amount; return acc;
        }, {});
        const potLabel = (potId: string) => pots.find(p => p.id === potId)?.label ?? potId;
        return (
          <div key={hand.id} className="bg-poker-card rounded-xl p-4 space-y-2">
            <div className="flex justify-between items-center cursor-pointer" onClick={() => setOpenId(openId === hand.id ? null : hand.id)}>
              <div className="min-w-0">
                <div className="font-semibold">Hand #{hand.number} {hand.status === 'active' ? '(active)' : ''}</div>
                <div className="text-xs text-poker-muted break-words">
                  Pot: {formatMoneyCompact(totalPot, sym)} • {Object.keys(winners).map(id => nameOf(id)).join(', ') || '—'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {hand.status === 'completed' && (
                  <button onClick={async (e) => { e.stopPropagation(); if (confirm('Delete this hand and recalculate balances?')) await deleteHand(hand.id); }} className="text-poker-error text-xs min-h-[36px] px-2">Del</button>
                )}
                <span className="text-poker-muted">{openId === hand.id ? '▲' : '▼'}</span>
              </div>
            </div>
            {openId === hand.id && (
              <div className="space-y-3 text-sm">
                <table className="w-full">
                  <thead>
                    <tr className="text-poker-muted">
                      <th className="text-left">Player</th>
                      <th className="text-right">Invested</th>
                      <th className="text-right">Won</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.players.map(p => (
                      <tr key={p.id} className="border-t border-poker-border">
                        <td>{p.name}</td>
                        <td className="text-right">{formatMoneyCompact(totals[p.id] || 0, sym)}</td>
                        <td className="text-right">{formatMoneyCompact(winners[p.id] || 0, sym)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {refund && refund.amount > 0 && (
                  <div className="text-xs text-poker-muted">
                    Uncalled bet returned to {nameOf(refund.playerId)}: {formatMoneyCompact(refund.amount, sym)}
                  </div>
                )}
                <div>
                  <div className="font-semibold">Pots</div>
                  {pots.map(pot => (
                    <div key={pot.id} className="flex justify-between gap-2">
                      <span>{pot.label} ({pot.eligiblePlayerIds.map(id => nameOf(id)).join(', ')})</span>
                      <span>{formatMoneyCompact(pot.amount, sym)}</span>
                    </div>
                  ))}
                </div>
                {hand.winners.length > 0 && (
                  <div>
                    <div className="font-semibold">Winners</div>
                    {hand.winners.map((w, i) => (
                      <div key={`${w.potId}-${i}`} className="flex justify-between gap-2 text-xs">
                        <span>{potLabel(w.potId)}: {w.playerIds.map(id => nameOf(id)).join(', ')}</span>
                        <span>{formatMoneyCompact(w.payouts.reduce((s, p) => s + p.amount, 0), sym)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div>
                  <div className="font-semibold">Actions</div>
                  {state ? (
                    STAGES.map(stageKey => {
                      const entries = state.log.filter(e => e.street === stageKey);
                      if (entries.length === 0) return null;
                      return (
                        <div key={stageKey} className="mb-1">
                          <div className="text-xs font-semibold text-poker-muted uppercase">{STAGE_LABEL[stageKey]}</div>
                          {entries.map(e => (
                            <div key={e.actionId} className="text-xs">
                              <span className="text-poker-muted mr-1">{e.n}.</span>{e.text}
                            </div>
                          ))}
                        </div>
                      );
                    })
                  ) : (
                    hand.actions.map(a => (
                      <div key={a.id} className="text-xs">
                        {nameOf(a.playerId)} {a.type} {a.amount > 0 ? formatMoneyCompact(a.amount, sym) : ''} — {STAGE_LABEL[a.stage]}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
