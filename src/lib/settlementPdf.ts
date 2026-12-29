import { jsPDF } from 'jspdf';
import type { Session } from './types';
import { CURRENCY_SYMBOL } from './types';

// A4 page size in millimetres.
const PAGE_W = 210;
const PAGE_H = 297;
const M = 14;
const W = PAGE_W - M * 2;
const BOTTOM = PAGE_H - 20;

// Pokerly look: matte black, emerald green and soft mint.
const C = {
  ink: '#0B1512',
  inkSoft: '#12312A',
  emerald: '#10B981',
  emeraldDark: '#047857',
  emeraldDeep: '#065F46',
  emeraldLight: '#6EE7B7',
  mint: '#ECFDF5',
  mintRow: '#F5FDF9',
  line: '#CFEEDF',
  bg: '#F6FBF8',
  white: '#FFFFFF',
  muted: '#64748B',
  red: '#DC2626',
  redDark: '#B91C1C',
  redRow: '#FEF2F2',
  redSoft: '#FEE2E2',
  amber: '#B45309',
  amberSoft: '#FEF3C7',
  headerSub: '#A7C4B8',
  neutral: '#E8F1EC',
  neutralPill: '#E2E8F0',
};

// Squeeze drawings vertically by k so the whole report fits on one page.
// X positions stay the same, so the page keeps its full width.
function squeezed(doc: jsPDF, k: number): jsPDF {
  if (k === 1) return doc;
  return new Proxy(doc, {
    get(target, prop: string) {
      const fn = (target as unknown as Record<string, unknown>)[prop];
      if (typeof fn !== 'function') return fn;
      const call = fn as (...args: unknown[]) => unknown;
      switch (prop) {
        case 'setFontSize':
          return (size: number) => call.call(target, size * k);
        case 'rect':
          return (x: number, y: number, w: number, h: number, style?: string) =>
            call.call(target, x, y * k, w, h * k, style);
        case 'roundedRect':
          return (x: number, y: number, w: number, h: number, rx: number, ry: number, style?: string) =>
            call.call(target, x, y * k, w, h * k, rx * k, ry * k, style);
        case 'circle':
          return (x: number, y: number, r: number, style?: string) =>
            call.call(target, x, y * k, r * k, style);
        case 'line':
          return (x1: number, y1: number, x2: number, y2: number) =>
            call.call(target, x1, y1 * k, x2, y2 * k);
        case 'text':
          return (text: string, x: number, y: number, opts?: unknown) =>
            call.call(target, text, x, y * k, opts);
        default:
          return (...args: unknown[]) => call.apply(target, args);
      }
    },
  }) as jsPDF;
}

function buildSettlementPdf(session: Session): jsPDF {
  const sym = CURRENCY_SYMBOL[session.currency];

  // jsPDF core fonts cannot draw the rupee sign, so use "Rs" for INR.
  const money = (paise: number, signed = false): string => {
    const abs = Math.abs(paise) / 100;
    const num = Number.isInteger(abs)
      ? abs.toLocaleString(session.currency === 'INR' ? 'en-IN' : 'en-US')
      : abs.toFixed(2);
    const body = session.currency === 'INR' ? `Rs ${num}` : `${sym}${num}`;
    if (!signed) return body;
    if (paise > 0) return `+${body}`;
    if (paise < 0) return `-${body}`;
    return body;
  };

  // Trim text with an ellipsis so it always fits in its column.
  const fit = (doc: jsPDF, text: string, maxWidth: number): string => {
    if (doc.getTextWidth(text) <= maxWidth) return text;
    let t = text;
    while (t.length > 1 && doc.getTextWidth(`${t}...`) > maxWidth) t = t.slice(0, -1);
    return `${t.trimEnd()}...`;
  };

  const dateText = new Date(session.endedAt ?? Date.now())
    .toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  const results = session.players
    .map(p => {
      const net = p.currentBalance - p.totalBuyIn;
      return { id: p.id, name: p.name, buyIn: p.totalBuyIn, stack: p.currentBalance, net };
    })
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));

  const payments = [...session.settlements].sort((a, b) => b.amount - a.amount);
  const nameOf = new Map(session.players.map(p => [p.id, p.name]));
  const handsPlayed = session.hands.filter(h => h.status === 'completed').length;
  const totalBuyIn = session.players.reduce((s, p) => s + p.totalBuyIn, 0);
  const pendingAmount = payments
    .filter(p => p.status !== 'completed')
    .reduce((s, p) => s + p.amount, 0);

  // Draw the whole report on one page. Returns the y position of the content end.
  const paint = (doc: jsPDF): number => {
    doc.setFillColor(C.bg);
    doc.rect(0, 0, PAGE_W, PAGE_H, 'F');

    // Full header banner.
    doc.setFillColor(C.ink);
    doc.rect(0, 0, PAGE_W, 42, 'F');
    doc.setFillColor(C.inkSoft);
    doc.circle(PAGE_W - 22, 8, 26, 'F');
    doc.setFillColor(C.emeraldDeep);
    doc.circle(PAGE_W - 4, 26, 14, 'F');
    doc.setFillColor(C.emerald);
    doc.rect(0, 42, PAGE_W, 2, 'F');

    // Logo mark.
    doc.setFillColor(C.emerald);
    doc.roundedRect(M, 12, 13, 13, 3.5, 3.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(C.ink);
    doc.text('P', M + 6.5, 21.4, { align: 'center' });

    // Small brand line.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(C.emeraldLight);
    doc.setCharSpace(0.7);
    doc.text('POKERLY', M + 18, 12.6);
    doc.setCharSpace(0);

    // Title and subtitle.
    doc.setFontSize(22);
    doc.setTextColor(C.white);
    doc.text('Settlement Report', M + 18, 21.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(C.headerSub);
    doc.text(fit(doc, `${session.name}  ·  Played on ${dateText}`, 120), M + 18, 29.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(C.emeraldLight);
    doc.setCharSpace(0.6);
    doc.text('FINAL SETTLEMENT', PAGE_W - M, 29.5, { align: 'right' });
    doc.setCharSpace(0);

    let y = 52;

    const sectionTitle = (text: string, sub: string | undefined, top: number): number => {
      doc.setFillColor(C.emerald);
      doc.roundedRect(M, top - 4.2, 2.2, 5.4, 1.1, 1.1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(C.ink);
      doc.text(text, M + 6, top);
      if (sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(C.muted);
        doc.text(sub, M + 6, top + 4.4);
        return top + 9;
      }
      return top + 6;
    };

    const statCard = (x: number, top: number, w: number, label: string, value: string, accent: string, valueColor: string) => {
      const h = 23;
      doc.setFillColor(C.white);
      doc.setDrawColor(C.line);
      doc.setLineWidth(0.3);
      doc.roundedRect(x, top, w, h, 3, 3, 'FD');
      doc.setFillColor(accent);
      doc.roundedRect(x + 4, top + 4.5, 2, h - 9, 1, 1, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(C.muted);
      doc.setCharSpace(0.4);
      doc.text(label, x + 9, top + 8.6);
      doc.setCharSpace(0);

      doc.setFontSize(13.5);
      doc.setTextColor(valueColor);
      doc.text(fit(doc, value, w - 13), x + 9, top + 17.4);
    };

    // Summary cards.
    const gap = 4;
    const cardW = (W - gap * 2) / 3;
    const thirdValue = payments.length === 0
      ? 'None'
      : pendingAmount > 0
        ? money(pendingAmount)
        : 'All paid';
    statCard(M, y, cardW, 'HANDS PLAYED', String(handsPlayed), C.emerald, C.ink);
    statCard(M + cardW + gap, y, cardW, 'TOTAL BUY-IN', money(totalBuyIn), C.emerald, C.ink);
    statCard(
      M + (cardW + gap) * 2, y, cardW, 'STILL TO PAY', thirdValue,
      pendingAmount > 0 ? C.amber : C.emerald,
      pendingAmount > 0 ? C.amber : C.emeraldDark,
    );
    y += 23 + 6;

    // Player results table.
    const col = { rank: 5, name: 13, buyIn: 112, stack: 145, net: W - 5 };
    const drawTableHeader = (top: number): number => {
      const h = 9;
      doc.setFillColor(C.ink);
      doc.roundedRect(M, top, W, h, 2.5, 2.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(C.headerSub);
      doc.text('#', M + col.rank, top + 5.9, { align: 'center' });
      doc.text('PLAYER', M + col.name, top + 5.9);
      doc.text('BUY-IN', M + col.buyIn, top + 5.9, { align: 'right' });
      doc.text('FINAL STACK', M + col.stack, top + 5.9, { align: 'right' });
      doc.text('NET GAIN / LOSS', M + col.net, top + 5.9, { align: 'right' });
      return top + h;
    };

    y = sectionTitle('Player Results', 'Total gain or loss for each player at the end of the game.', y + 2);
    y = drawTableHeader(y);

    results.forEach((r, i) => {
      const rowH = 11;
      const cy = y + rowH / 2;
      if (i % 2 === 1) {
        doc.setFillColor(C.mintRow);
        doc.rect(M, y, W, rowH, 'F');
      }

      const positive = r.net > 0;
      const negative = r.net < 0;

      // Rank badge.
      doc.setFillColor(positive ? C.emerald : C.neutral);
      doc.circle(M + col.rank, cy, 3, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(positive ? C.white : C.muted);
      doc.text(String(i + 1), M + col.rank, cy + 1.05, { align: 'center' });

      // Player name.
      doc.setFontSize(10);
      doc.setTextColor(C.ink);
      doc.text(fit(doc, r.name, 66), M + col.name, cy + 1.25);

      // Buy-in and final stack.
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(C.muted);
      doc.text(money(r.buyIn), M + col.buyIn, cy + 1.15, { align: 'right' });
      doc.text(money(r.stack), M + col.stack, cy + 1.15, { align: 'right' });

      // Net gain or loss pill.
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.6);
      const netText = fit(doc, money(r.net, true), 34);
      const pillW = Math.max(24, doc.getTextWidth(netText) + 8);
      const pillH = 7;
      const pillX = M + col.net - pillW;
      doc.setFillColor(positive ? '#D1FAE5' : negative ? C.redSoft : C.neutralPill);
      doc.roundedRect(pillX, cy - pillH / 2, pillW, pillH, 3.5, 3.5, 'F');
      doc.setTextColor(positive ? C.emeraldDark : negative ? C.redDark : C.muted);
      doc.text(netText, pillX + pillW / 2, cy + 1.25, { align: 'center' });

      // Row divider.
      doc.setDrawColor(C.line);
      doc.setLineWidth(0.2);
      doc.line(M, y + rowH, M + W, y + rowH);
      y += rowH;
    });

    // Bottom line of the table.
    doc.setDrawColor(C.line);
    doc.setLineWidth(0.4);
    doc.line(M, y, M + W, y);
    y += 8;

    // Winner and loss highlights.
    const winner = results.find(r => r.net > 0);
    const loser = [...results].reverse().find(r => r.net < 0);
    const hlW = (W - gap) / 2;
    const hlH = 16;

    const highlight = (x: number, label: string, name: string, net: number, tone: 'good' | 'bad') => {
      doc.setFillColor(tone === 'good' ? C.mint : C.redRow);
      doc.setDrawColor(tone === 'good' ? C.line : '#FECACA');
      doc.setLineWidth(0.3);
      doc.roundedRect(x, y, hlW, hlH, 3, 3, 'FD');
      doc.setFillColor(tone === 'good' ? C.emerald : C.red);
      doc.roundedRect(x + 4, y + 4, 2, hlH - 8, 1, 1, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(tone === 'good' ? C.emeraldDark : C.redDark);
      doc.setCharSpace(0.4);
      doc.text(label, x + 9, y + 6.2);
      doc.setCharSpace(0);

      doc.setFontSize(10.5);
      doc.setTextColor(C.ink);
      const value = money(net, true);
      const valueW = doc.getTextWidth(value);
      doc.setTextColor(tone === 'good' ? C.emeraldDark : C.redDark);
      doc.text(value, x + hlW - 5, y + 11.6, { align: 'right' });
      doc.setTextColor(C.ink);
      doc.text(fit(doc, name, hlW - 17 - valueW), x + 9, y + 11.6);
    };

    if (winner && loser) {
      highlight(M, 'TOP WINNER', winner.name, winner.net, 'good');
      highlight(M + hlW + gap, 'BIGGEST LOSS', loser.name, loser.net, 'bad');
      y += hlH + 8;
    } else if (results.length > 0) {
      doc.setFillColor(C.mint);
      doc.roundedRect(M, y, W, hlH, 3, 3, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(C.emeraldDark);
      doc.text('All players are even. No payments are needed.', M + 9, y + 9.6);
      y += hlH + 8;
    }

    // Payments card list.
    y = sectionTitle('Who Pays Whom', 'Each row shows one payment from one player to another. Mark it paid in the app after the transfer.', y + 2);

    if (payments.length === 0) {
      doc.setFillColor(C.white);
      doc.setDrawColor(C.line);
      doc.setLineWidth(0.3);
      doc.roundedRect(M, y, W, 15, 3, 3, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(C.muted);
      doc.text(
        session.status === 'ended'
          ? 'No payments are needed. All players are even.'
          : 'End the game to calculate the payments.',
        M + 8, y + 9.2,
      );
      y += 15;
    }

    payments.forEach(p => {
      const rowH = 15;
      const from = nameOf.get(p.fromPlayerId) || 'Unknown';
      const to = nameOf.get(p.toPlayerId) || 'Unknown';
      const done = p.status === 'completed';

      doc.setFillColor(C.white);
      doc.setDrawColor(C.line);
      doc.setLineWidth(0.3);
      doc.roundedRect(M, y, W, rowH, 3, 3, 'FD');

      doc.setFillColor(done ? C.emerald : C.amber);
      doc.roundedRect(M + 4, y + 4, 2, rowH - 8, 1, 1, 'F');

      const cy = y + rowH / 2;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(C.ink);
      doc.text(fit(doc, from, 42), M + 10, cy + 1.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(C.muted);
      doc.text('pays', M + 58, cy + 1.1, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(C.emeraldDark);
      doc.text(fit(doc, to, 46), M + 66, cy + 1.2);

      doc.setFontSize(9.6);
      doc.setTextColor(C.ink);
      doc.text(money(p.amount), M + 150, cy + 1.2, { align: 'right' });

      // Status pill.
      const pillW = 19;
      const pillH = 6.6;
      const pillX = M + W - 5 - pillW;
      doc.setFillColor(done ? '#D1FAE5' : C.amberSoft);
      doc.roundedRect(pillX, cy - pillH / 2, pillW, pillH, 3.3, 3.3, 'F');
      doc.setFontSize(6.6);
      doc.setTextColor(done ? C.emeraldDark : C.amber);
      doc.setCharSpace(0.3);
      doc.text(done ? 'PAID' : 'PENDING', pillX + pillW / 2, cy + 0.95, { align: 'center' });
      doc.setCharSpace(0);

      y += rowH + 2.5;
    });

    return y;
  };

  // First pass measures the full content height. If it is too tall for one
  // page, the second pass squeezes everything vertically to fit.
  const draft = new jsPDF({ unit: 'mm', format: 'a4' });
  const endY = paint(draft);
  const k = Math.min(1, (BOTTOM - 2) / endY);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  paint(squeezed(doc, k));

  // Single page footer.
  doc.setDrawColor(C.line);
  doc.setLineWidth(0.3);
  doc.line(M, PAGE_H - 14, PAGE_W - M, PAGE_H - 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(C.muted);
  doc.text('Generated by Pokerly', M, PAGE_H - 9.5);
  doc.text('Page 1 of 1', PAGE_W - M, PAGE_H - 9.5, { align: 'right' });

  return doc;
}

export { buildSettlementPdf };
