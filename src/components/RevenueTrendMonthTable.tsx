import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import type { FyMonth } from '@/domain/fiscalYear';
import { currencySymbol, formatAmount } from '@/domain/money';
import { monthOverMonthDelta, monthOverMonthPctSeries } from '@/components/chartTrendMath';

const signed = (n: number, show: string) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${show}`;

/** The change from the month before, small under the figure: "+₹30,900 (+45%)", or only the percentage for visits. */
function Change({ pct, paise }: { pct: number | null; paise?: number | null }) {
  if (pct == null && !paise) return null;
  const way = paise ?? pct ?? 0;
  const tone = way > 0 ? 'text-[var(--moss)]' : way < 0 ? 'text-[var(--rust)]' : 'text-[var(--muted)]';
  const percent = pct == null ? null : signed(pct, `${Math.abs(pct)}%`);
  return (
    <span className={`block text-xs font-normal ${tone}`}>
      {paise ? `${signed(paise, formatAmount(Math.abs(paise)))}${percent ? ` (${percent})` : ''}` : percent}
    </span>
  );
}

const head = 'px-2 py-2.5 text-xs font-medium text-[var(--muted)] first:pl-4 last:pr-4';
const cell = 'px-2 py-2.5 align-top text-right font-num text-sm tabular-nums whitespace-nowrap first:pl-4 last:pr-4';

/**
 * Month by month: what was billed, the visits and the average, newest first, with the change from the month before under
 * each figure. A month still running says "so far", since part of a month is set against a whole one. Empty
 * months from before the clinic started fold away.
 * Hover previews transiently (`onHoverIndex`) and resets on mouse leave; clicking pins a month.
 */
export function RevenueTrendMonthTable({
  monthLabels,
  months,
  revenuePaise,
  visitCounts,
  revenueColumnLabel,
  selectedIndex = null,
  onSelectIndex,
  onHoverIndex,
  inProgressIndices = [],
}: {
  monthLabels: string[];
  months?: FyMonth[];
  revenuePaise: number[];
  visitCounts: number[];
  revenueColumnLabel: string;
  selectedIndex?: number | null;
  onSelectIndex?: (index: number) => void;
  onHoverIndex?: (index: number | null) => void;
  inProgressIndices?: number[];
}) {
  const [copyOk, setCopyOk] = useState(false);
  const [showLeadingEmpty, setShowLeadingEmpty] = useState(false);
  const revDelta = monthOverMonthDelta(revenuePaise);
  const revPct = monthOverMonthPctSeries(revenuePaise);
  const visitPct = monthOverMonthPctSeries(visitCounts);

  const totalRevenue = useMemo(() => revenuePaise.reduce((s, v) => s + v, 0), [revenuePaise]);
  const totalVisits = useMemo(() => visitCounts.reduce((s, v) => s + v, 0), [visitCounts]);
  const avgRpv = useMemo(
    () => (totalRevenue > 0 && totalVisits > 0 ? Math.round(totalRevenue / 100 / totalVisits) : null),
    [totalRevenue, totalVisits]
  );

  // Earliest month in the window with any logged visits or revenue; earlier empty months collapse by default.
  const firstActiveIdx = useMemo(
    () => monthLabels.findIndex((_l, i) => (revenuePaise[i] ?? 0) > 0 || (visitCounts[i] ?? 0) > 0),
    [monthLabels, revenuePaise, visitCounts]
  );
  const hiddenEmptyCount = firstActiveIdx > 0 ? firstActiveIdx : 0;

  const visibleIndices = useMemo(() => {
    const all = monthLabels.map((_l, i) => i);
    const filtered = !showLeadingEmpty && hiddenEmptyCount > 0 ? all.slice(firstActiveIdx) : all;
    // Newest month at the top so recent performance is visible without scrolling past older months.
    return [...filtered].reverse();
  }, [monthLabels, showLeadingEmpty, hiddenEmptyCount, firstActiveIdx]);

  async function copyTable() {
    const header = [
      'Month',
      revenueColumnLabel,
      `Change ${currencySymbol()}`,
      `${revenueColumnLabel} change %`,
      'Visits',
      'Visits change %',
      'Avg / visit',
    ].join('\t');
    const rows = monthLabels.map((lab, i) => {
      const hasAct =
        (revenuePaise[i] ?? 0) > 0 ||
        (visitCounts[i] ?? 0) > 0 ||
        (i > 0 && ((revenuePaise[i - 1] ?? 0) > 0 || (visitCounts[i - 1] ?? 0) > 0));
      const rpv =
        revenuePaise[i] > 0 && visitCounts[i] > 0 ? Math.round(revenuePaise[i] / 100 / visitCounts[i]) : '';
      return [
        lab,
        revenuePaise[i] > 0 ? formatAmount(revenuePaise[i]) : '',
        hasAct && revDelta[i] != null ? formatAmount(revDelta[i]) : '',
        revPct[i] ?? '',
        visitCounts[i] || '',
        visitPct[i] ?? '',
        rpv ? `${currencySymbol()}${rpv}` : '',
      ].join('\t');
    });
    const totalRow = [
      'Period Total',
      totalRevenue > 0 ? formatAmount(totalRevenue) : '',
      '',
      '',
      totalVisits > 0 ? totalVisits : '',
      '',
      avgRpv != null ? `${currencySymbol()}${avgRpv}` : '',
    ].join('\t');
    try {
      await navigator.clipboard.writeText([header, ...rows, totalRow].join('\n'));
      setCopyOk(true);
      setTimeout(() => setCopyOk(false), 2000);
    } catch {
      setCopyOk(false);
    }
  }

  return (
    <div>
      <div className="isolate overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
        <div
          className="overflow-x-auto overscroll-x-contain"
          onMouseLeave={() => onHoverIndex?.(null)}
        >
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className={`${head} text-left`}>Month</th>
                <th className={`${head} text-right`}>{revenueColumnLabel}</th>
                <th className={`${head} text-right`}>Visits</th>
                <th className={`${head} text-right`}>Avg / visit</th>
                {months && <th className={`${head} hidden tab:table-cell`}><span className="sr-only">Statement</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visibleIndices.map((i) => {
                const fyM = months?.[i];
                const selected = selectedIndex === i;
                const inProgress = inProgressIndices.includes(i);
                const rpv = revenuePaise[i] > 0 && visitCounts[i] > 0 ? Math.round(revenuePaise[i] / 100 / visitCounts[i]) : null;
                return (
                  <tr
                    key={monthLabels[i]}
                    className={`cursor-pointer transition-colors ${selected ? 'bg-[var(--teal-mist)]' : 'hover:bg-[var(--paper)]/60'}`}
                    onMouseEnter={() => onHoverIndex?.(i)}
                    onClick={() => onSelectIndex?.(i)}
                  >
                    <td className={`px-2 py-2.5 pl-4 align-top text-sm text-[var(--ink)] ${selected ? 'font-semibold shadow-[inset_3px_0_0_var(--teal)]' : ''}`}>
                      {monthLabels[i]}
                      {inProgress && <span className="block text-xs font-normal text-[var(--muted)]">so far</span>}
                    </td>
                    <td className={`${cell} text-[var(--ink)]`}>
                      {revenuePaise[i] > 0 ? formatAmount(revenuePaise[i]) : '—'}
                      {i > firstActiveIdx && <Change pct={revPct[i]} paise={revDelta[i]} />}
                    </td>
                    <td className={`${cell} text-[var(--ink)]`}>
                      {visitCounts[i] > 0 ? visitCounts[i] : '—'}
                      {i > firstActiveIdx && <Change pct={visitPct[i]} />}
                    </td>
                    <td className={`${cell} text-[var(--ink)]`}>{rpv != null ? formatAmount(rpv * 100) : '—'}</td>
                    {months && (
                      <td className="hidden px-2 py-2.5 pr-4 text-right align-top tab:table-cell">
                        {fyM && (visitCounts[i] > 0 || revenuePaise[i] > 0) && (
                          <Link
                            to="/insights"
                            search={{ tab: 'monthly', year: fyM.year, month: fyM.month }}
                            onClick={(e) => e.stopPropagation()}
                            className="text-sm font-medium text-[var(--teal)] hover:underline"
                          >
                            Statement
                          </Link>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-[var(--border)] bg-[var(--paper)] font-semibold text-[var(--ink)]">
                <td className="px-2 py-2.5 pl-4 text-sm">Total</td>
                <td className={cell}>{totalRevenue > 0 ? formatAmount(totalRevenue) : '—'}</td>
                <td className={cell}>{totalVisits > 0 ? totalVisits : '—'}</td>
                <td className={cell}>{avgRpv != null ? formatAmount(avgRpv * 100) : '—'}</td>
                {months && <td className="hidden tab:table-cell" />}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] shadow-xs transition-colors hover:bg-[var(--paper)]"
            onClick={() => void copyTable()}
          >
            {copyOk ? 'Copied' : 'Copy table'}
          </button>
          {hiddenEmptyCount > 0 && (
            <button
              type="button"
              onClick={() => setShowLeadingEmpty((v) => !v)}
              className="text-xs font-medium text-[var(--teal)] hover:underline"
            >
              {showLeadingEmpty ? 'Hide' : 'Show'} {hiddenEmptyCount} empty month{hiddenEmptyCount === 1 ? '' : 's'}
            </button>
          )}
        </div>
        <p className="text-xs text-[var(--muted)]">Small figures: change from the month before.<span className="print:hidden"> Tap a month to see it on the whole page.</span></p>
      </div>
    </div>
  );
}
