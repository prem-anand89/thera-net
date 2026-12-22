import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import type { FyMonth } from '@/domain/fiscalYear';
import { currencySymbol, formatAmount } from '@/domain/money';
import { td, tdNum, th, thNum } from '@/components/ui';
import { monthOverMonthDelta, monthOverMonthPctSeries } from '@/components/chartTrendMath';

function PctCell({ value }: { value: number | null }) {
  if (value == null) return <span className="text-[var(--muted)]">—</span>;
  if (value === 0) return <span className="font-num text-[var(--muted)]">0%</span>;
  const cls = value > 0 ? 'text-[var(--moss)]' : 'text-[var(--rust)]';
  return (
    <span className={`font-num font-medium ${cls}`}>
      {value > 0 ? '+' : ''}
      {value}%
    </span>
  );
}

function DeltaInrCell({ deltaPaise, hasActivity }: { deltaPaise: number | null; hasActivity: boolean }) {
  if (deltaPaise == null || !hasActivity) return <span className="text-[var(--muted)]">—</span>;
  if (deltaPaise === 0) return <span className="font-num text-[var(--muted)]">{formatAmount(0)}</span>;
  const cls = deltaPaise > 0 ? 'text-[var(--moss)]' : 'text-[var(--rust)]';
  return (
    <span className={`font-num ${cls}`}>
      {deltaPaise > 0 ? '+' : '−'}
      {formatAmount(Math.abs(deltaPaise))}
    </span>
  );
}

const SECONDARY = 'hidden tab:table-cell';
const PHONE_PAD = 'max-tab:px-2';

function ColumnHead({
  title,
  detail,
  sticky,
  secondary,
}: {
  title: string;
  detail: string;
  sticky?: boolean;
  secondary?: boolean;
}) {
  const base = sticky ? `${th} sticky left-0 z-[1] bg-[var(--paper)] shadow-[2px_0_4px_rgba(0,0,0,0.04)]` : thNum;
  return (
    <th className={`${base} ${PHONE_PAD} ${secondary ? SECONDARY : ''}`}>
      <div>{title}</div>
      <div className="mt-0.5 hidden text-[9px] font-normal normal-case tracking-normal text-[var(--muted)] tab:block">
        {detail}
      </div>
    </th>
  );
}

/**
 * Month-by-month trend table — ordered newest-first so current & recent months sit
 * at the top, collapsing leading pre-activity empty months behind a disclosure toggle.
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
      'Revenue MoM %',
      'Visits',
      'Visit MoM %',
      `${currencySymbol()}/visit`,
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
          <table className="min-w-full divide-y divide-[var(--border)]">
            <thead className="bg-[var(--paper)]">
              <tr>
                <ColumnHead title="Month" detail="Newest first" sticky />
                <ColumnHead title={revenueColumnLabel} detail="Total for the month" />
                <ColumnHead title={`Change ${currencySymbol()}`} detail="Net change vs prior month" secondary />
                <ColumnHead title="Rev. MoM" detail="% change vs prior month" />
                <ColumnHead title="Visits" detail="Completed sessions" />
                <ColumnHead title="Visit MoM" detail="% change vs prior month" secondary />
                <ColumnHead title={`${currencySymbol()}/visit`} detail="Average revenue per visit" secondary />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {visibleIndices.map((i) => {
                const lab = monthLabels[i];
                const fyM = months?.[i];
                const selected = selectedIndex === i;
                const inProgress = inProgressIndices.includes(i);
                const hasActivity =
                  (revenuePaise[i] ?? 0) > 0 ||
                  (visitCounts[i] ?? 0) > 0 ||
                  (i > 0 && ((revenuePaise[i - 1] ?? 0) > 0 || (visitCounts[i - 1] ?? 0) > 0));
                const rpv =
                  revenuePaise[i] > 0 && visitCounts[i] > 0
                    ? Math.round(revenuePaise[i] / 100 / visitCounts[i])
                    : null;
                return (
                  <tr
                    key={lab}
                    className={`cursor-pointer transition-colors ${
                      selected ? 'bg-[var(--teal-light)]/40 font-medium' : 'hover:bg-[var(--paper)]/60'
                    }`}
                    onMouseEnter={() => onHoverIndex?.(i)}
                    onClick={() => onSelectIndex?.(i)}
                  >
                    <td
                      className={`${td} ${PHONE_PAD} sticky left-0 z-[1] whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.04)] ${
                        selected ? 'bg-[var(--teal-light)]/40' : 'bg-[var(--surface)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          {lab}
                          {inProgress && (
                            <span className="block text-[10px] font-normal text-[var(--muted)] tab:ml-1 tab:inline">
                              <span className="hidden tab:inline">· </span>in progress
                            </span>
                          )}
                        </span>
                        {fyM && (visitCounts[i] > 0 || revenuePaise[i] > 0) && (
                          <Link
                            to="/insights"
                            search={{ tab: 'monthly', year: fyM.year, month: fyM.month }}
                            onClick={(e) => e.stopPropagation()}
                            className="hidden text-[11px] font-medium text-[var(--teal)] hover:underline sm:inline"
                          >
                            Statement ›
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className={`${tdNum} ${PHONE_PAD}`}>{revenuePaise[i] > 0 ? formatAmount(revenuePaise[i]) : '—'}</td>
                    <td className={`${tdNum} ${PHONE_PAD} ${SECONDARY}`}>
                      <DeltaInrCell deltaPaise={revDelta[i]} hasActivity={hasActivity} />
                    </td>
                    <td className={`${tdNum} ${PHONE_PAD}`}>
                      <PctCell value={revPct[i]} />
                    </td>
                    <td className={`${tdNum} ${PHONE_PAD}`}>{visitCounts[i] > 0 ? visitCounts[i] : '—'}</td>
                    <td className={`${tdNum} ${PHONE_PAD} ${SECONDARY}`}>
                      <PctCell value={visitPct[i]} />
                    </td>
                    <td className={`${tdNum} ${PHONE_PAD} ${SECONDARY}`}>{rpv != null ? formatAmount(rpv * 100) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-[var(--border)] bg-[var(--paper)] font-semibold">
              <tr>
                <td
                  className={`${td} ${PHONE_PAD} sticky left-0 z-[1] bg-[var(--paper)] shadow-[2px_0_4px_rgba(0,0,0,0.04)] font-semibold text-[var(--ink)]`}
                >
                  Total
                </td>
                <td className={`${tdNum} ${PHONE_PAD} font-bold text-[var(--ink)]`}>
                  {totalRevenue > 0 ? formatAmount(totalRevenue) : '—'}
                </td>
                <td className={`${tdNum} ${PHONE_PAD} ${SECONDARY}`}>—</td>
                <td className={`${tdNum} ${PHONE_PAD}`}>—</td>
                <td className={`${tdNum} ${PHONE_PAD} font-bold text-[var(--ink)]`}>
                  {totalVisits > 0 ? totalVisits : '—'}
                </td>
                <td className={`${tdNum} ${PHONE_PAD} ${SECONDARY}`}>—</td>
                <td className={`${tdNum} ${PHONE_PAD} ${SECONDARY} font-bold text-[var(--ink)]`}>
                  {avgRpv != null ? formatAmount(avgRpv * 100) : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] shadow-xs transition-colors hover:bg-[var(--paper)]"
            onClick={() => void copyTable()}
          >
            {copyOk ? '✓ Copied table' : 'Copy month table'}
          </button>
          {hiddenEmptyCount > 0 && (
            <button
              type="button"
              onClick={() => setShowLeadingEmpty((v) => !v)}
              className="text-xs font-medium text-[var(--teal)] hover:underline"
            >
              {showLeadingEmpty
                ? `Hide ${hiddenEmptyCount} earlier empty month${hiddenEmptyCount === 1 ? '' : 's'}`
                : `Show ${hiddenEmptyCount} earlier month${hiddenEmptyCount === 1 ? '' : 's'} with no visits`}
            </button>
          )}
        </div>
        <p className="text-[11px] text-[var(--muted)]">
          Click a month to focus it across the charts above.
        </p>
      </div>
    </div>
  );
}
