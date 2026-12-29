import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useGameStore } from '../store/useGameStore';
import { CURRENCY_SYMBOL } from '../lib/types';
import { formatMoneyCompact } from '../lib/money';
import { savePdf } from '../lib/exportPdf';
import { buildSettlementPdf } from '../lib/settlementPdf';

export function Settlement() {
  const current = useGameStore(s => s.current);
  const endGame = useGameStore(s => s.endGame);
  const markPayment = useGameStore(s => s.markPayment);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [pdfNote, setPdfNote] = useState('');

  if (!current) return <div className="text-poker-muted">No active session.</div>;
  const sym = CURRENCY_SYMBOL[current.currency];
  const native = Capacitor.isNativePlatform();

  const netResults = current.players.map(p => ({ id: p.id, name: p.name, net: p.currentBalance - p.totalBuyIn }));

  const downloadPdf = async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    setPdfError('');
    setPdfNote('');
    try {
      const doc = buildSettlementPdf(current);
      const result = await savePdf(doc, 'pokerly-settlement.pdf');
      if (result === 'shared') setPdfNote('Choose where to save or send the PDF.');
    } catch (e: any) {
      setPdfError(e?.message || 'Could not export the PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Settlement</h1>

      {current.status !== 'ended' && (
        <button
          onClick={async () => { if (confirm('End game and calculate settlements?')) await endGame(); }}
          className="w-full min-h-[48px] bg-poker-error py-3 px-4 rounded-xl font-semibold"
        >
          End Game & Settle Payments
        </button>
      )}

      <div className="bg-poker-card rounded-xl p-4 space-y-2">
        <h2 className="font-semibold">Final Results</h2>
        {netResults.map(r => (
          <div key={r.id} className="flex justify-between gap-3 py-0.5">
            <span className="min-w-0 break-words">{r.name}</span>
            <span className={`font-mono whitespace-nowrap ${r.net >= 0 ? 'text-poker-accent' : 'text-poker-error'}`}>{formatMoneyCompact(r.net, sym)}</span>
          </div>
        ))}
      </div>

      {current.settlements.length > 0 && (
        <div className="bg-poker-card rounded-xl p-4 space-y-2">
          <h2 className="font-semibold">Payments</h2>
          {current.settlements.map(p => {
            const from = current.players.find(x => x.id === p.fromPlayerId)?.name;
            const to = current.players.find(x => x.id === p.toPlayerId)?.name;
            return (
              <div key={p.id} className="flex items-center justify-between gap-3 py-2 border-b border-poker-border last:border-0">
                <span className="min-w-0 text-sm break-words">{from} → {to}: {formatMoneyCompact(p.amount, sym)}</span>
                <button
                  onClick={() => markPayment(p.id, p.status === 'completed' ? 'pending' : 'completed')}
                  className={`shrink-0 min-h-[40px] px-3 py-2 rounded-lg text-xs ${p.status === 'completed' ? 'bg-poker-green' : 'bg-poker-bg/50'}`}
                >
                  {p.status === 'completed' ? 'Paid' : 'Mark Paid'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <button
        onClick={downloadPdf}
        disabled={pdfBusy}
        className="w-full min-h-[48px] bg-poker-card border border-poker-border py-3 px-4 rounded-xl font-semibold disabled:opacity-50"
      >
        {pdfBusy ? 'Preparing PDF…' : native ? 'Save / Share PDF' : 'Download PDF'}
      </button>
      {pdfNote && <div className="text-xs text-poker-accent text-center">{pdfNote}</div>}
      {pdfError && <div className="text-sm text-poker-error text-center">{pdfError}</div>}
    </div>
  );
}
