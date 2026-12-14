import { useMemo, useState, type ReactNode } from 'react';
import { formatAmount, type Paise } from '@/domain/money';
import { th, thNum, td, tdNum } from '@/components/ui';
import { useMediaQuery } from '@/components/useMediaQuery';

/** Below the `tab:` breakpoint (46.5rem): the phone card layout. */
const PHONE_QUERY = '(max-width: 46.49rem)';
import {
  columnLeaders,
  metricValue,
  MIN_VISITS_FOR_RANKING,
  type RankMetric,
} from '@/domain/therapistRanking';

const tdT = `${td} max-tab:px-2`;
const tdN = `${tdNum} max-tab:px-2`;
const thT = `${th} max-tab:px-2`;
const thN = `${thNum} max-tab:px-2`;

function formatHrs(minutes: number): string {
  const hrs = Math.round((minutes / 60) * 10) / 10;
  return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
}

export function TableColumnHead({
  title,
  detail,
  onSort,
  sorted,
}: {
  title: string;
  detail: string;
  onSort?: () => void;
  sorted?: boolean;
}) {
  return (
    <th className={`${thN} whitespace-nowrap`} title={detail} aria-sort={sorted ? 'descending' : undefined}>
      <div>
        {onSort ? (
          <button
            type="button"
            onClick={onSort}
            className="min-h-6 font-semibold uppercase tracking-wide hover:text-[var(--ink)]"
            aria-label={`Sort by ${title}`}
          >
            {title}
            {sorted ? ' ↓' : ''}
          </button>
        ) : (
          title
        )}
      </div>
      <div className="mt-0.5 hidden text-[10px] font-normal normal-case tracking-normal text-[var(--muted)] tab:block">
        {detail}
      </div>
    </th>
  );
}

export type TherapistComparisonRow = {
  therapistName: string;
  /** Kept optional for backwards-compatible callers; accounting columns live in Monthly statement. */
  billPaise?: number;
  postTaxPaise?: number;
  netPostTaxPaise: number;
  visitCount: number;
  /** Visits the therapist delivered a service on, assisted ones included. */
  patientsTreated: number;
  /** Visits delivered on without being the primary (already inside `patientsTreated`). */
  assistedVisitCount?: number;
  /** Distinct days in the period where this therapist delivered clinical work. */
  activeDays?: number;
  retentionPct: number | null;
  newPackages: number;
  /** Work done / time available, 0-1. Undefined = not computed; null = nothing was available. */
  utilisation?: number | null;
  /** True when personal working hours are unset (never divided against full clinic hours). */
  utilisationClinicHours?: boolean;
  workedMinutes?: number;
  availableMinutes?: number;
};

/**
 * Non-redundant Team performance scorecard (Numbers › Trends & printable Trends review).
 * Accounting breakdown columns (Bill Amount, Clinic Share, TDS, Partner Share, Shared) live in
 * Monthly statement; this table focuses on fair productivity, clinical quality & yield metrics
 * across full-time and visiting clinicians.
 */
export function TherapistComparisonTable({
  rows,
  total,
  selectedTherapistName,
  onSelectTherapist,
  layout = 'auto',
}: {
  rows: TherapistComparisonRow[];
  total?: TherapistComparisonRow;
  /** Kept optional for call-site compatibility (no longer repeats Post-Tax accounting column). */
  showPostTax?: boolean;
  ownLabel?: string;
  selectedTherapistName?: string | null;
  onSelectTherapist?: (therapistName: string) => void;
  /** 'auto' shows one card per therapist on a phone; 'table' always draws the table (the printed review). */
  layout?: 'auto' | 'table';
}) {
  const phone = useMediaQuery(PHONE_QUERY) && layout === 'auto';
  const [showIdle, setShowIdle] = useState(false);
  const showUtilisation = rows.some((r) => r.utilisation !== undefined);
  const hasAnyActiveDays = rows.some((r) => (r.activeDays ?? 0) > 0);
  const [sortBy, setSortBy] = useState<RankMetric | null>(null);
  const toggleSort = (metric: RankMetric) => setSortBy((c) => (c === metric ? null : metric));

  const totalNet = useMemo(
    () => total?.netPostTaxPaise ?? rows.reduce((s, r) => s + Math.max(0, r.netPostTaxPaise), 0),
    [rows, total?.netPostTaxPaise]
  );

  const leaders = useMemo(
    () =>
      columnLeaders(rows, [
        'visitsPerDay',
        'avgPerVisit',
        'net',
        'retention',
        ...(showUtilisation ? (['utilisation'] as const) : []),
      ]),
    [rows, showUtilisation]
  );

  const sortedRows = useMemo(() => {
    if (!sortBy) return rows;
    return [...rows].sort(
      (a, b) => (metricValue(b, sortBy) ?? -Infinity) - (metricValue(a, sortBy) ?? -Infinity)
    );
  }, [rows, sortBy]);

  // People with no visits, no net share and no packages in the period fold into one line (unless they are the one
  // being inspected, or nobody has any activity at all).
  const isIdle = (r: TherapistComparisonRow) => r.patientsTreated === 0 && r.netPostTaxPaise === 0 && r.newPackages === 0;
  const idleRows = sortedRows.filter((r) => isIdle(r) && r.therapistName !== selectedTherapistName);
  const collapseIdle = idleRows.length > 0 && idleRows.length < sortedRows.length;
  const shownRows = collapseIdle && !showIdle ? sortedRows.filter((r) => !idleRows.includes(r)) : sortedRows;
  const idleLine = collapseIdle && (
    <div className="flex flex-wrap items-center gap-x-2 border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--muted)]">
      <span>
        {idleRows.length} with no visits this period{showIdle ? '' : `: ${idleRows.map((r) => r.therapistName).join(', ')}`}
      </span>
      <button type="button" className="font-medium text-[var(--teal)] hover:underline" aria-expanded={showIdle} onClick={() => setShowIdle((v) => !v)}>
        {showIdle ? 'Hide' : 'Show'}
      </button>
    </div>
  );
  const unsetHoursNames = rows.filter((r) => r.utilisationClinicHours).map((r) => r.therapistName);

  const anyLeader = Object.values(leaders).some((set) => set.size > 0);
  const anyUnsetHours = showUtilisation && rows.some((r) => r.utilisationClinicHours);
  const lead = (metric: RankMetric, name: string) =>
    leaders[metric].has(name) ? (
      <span className="mr-1.5 rounded bg-[var(--teal-light)] px-1 text-[9px] font-semibold uppercase text-[var(--teal-strong)]">
        Top
      </span>
    ) : null;

  const avgPerVisit = (r: TherapistComparisonRow): number | null =>
    r.patientsTreated > 0 ? Math.round(r.netPostTaxPaise / r.patientsTreated) : null;

  const visitsPerDay = (r: TherapistComparisonRow): string | null =>
    r.activeDays && r.activeDays > 0 ? (r.patientsTreated / r.activeDays).toFixed(1) : null;

  const barTone = (ratio: number) =>
    ratio >= 0.7 ? 'bg-[var(--teal)]' : ratio >= 0.5 ? 'bg-[var(--amber)]' : 'bg-[var(--rust)]';

  if (phone) {
    const metric = (label: string, value: ReactNode) => (
      <div>
        <dt className="text-xs text-[var(--muted)]">{label}</dt>
        <dd className="font-num text-sm font-semibold text-[var(--ink)]">{value}</dd>
      </div>
    );
    const sortOptions: { key: RankMetric; label: string }[] = [
      { key: 'visitsPerDay', label: hasAnyActiveDays ? 'Visits / day' : 'Visits' },
      ...(showUtilisation ? [{ key: 'utilisation' as RankMetric, label: 'Utilisation' }] : []),
      { key: 'retention', label: '30d Retention' },
      { key: 'avgPerVisit', label: 'Avg / visit' },
      { key: 'net', label: 'Net share' },
    ];
    return (
      <div className="isolate overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]">
          <label htmlFor="team-sort">Sort by</label>
          <select
            id="team-sort"
            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--ink)]"
            value={sortBy ?? ''}
            onChange={(e) => setSortBy((e.target.value || null) as RankMetric | null)}
          >
            <option value="">Default order</option>
            {sortOptions.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
        </div>
        <ul className="divide-y divide-[var(--border)]">
          {shownRows.map((row) => {
            const vpd = visitsPerDay(row);
            const avg = avgPerVisit(row);
            const isSelected = selectedTherapistName === row.therapistName;
            const tops = (['visitsPerDay', 'utilisation', 'retention', 'avgPerVisit', 'net'] as RankMetric[]).filter((m) => leaders[m]?.has(row.therapistName));
            return (
              <li key={row.therapistName} className={isSelected ? 'bg-[var(--teal-mist)]' : undefined}>
                <button
                  type="button"
                  disabled={!onSelectTherapist}
                  onClick={() => onSelectTherapist?.(row.therapistName)}
                  aria-expanded={onSelectTherapist ? isSelected : undefined}
                  className="block w-full px-3 py-3 text-left"
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-base font-semibold text-[var(--ink)]">
                      {onSelectTherapist && <span aria-hidden="true" className="mr-1 text-xs text-[var(--muted)]">{isSelected ? '▾' : '▸'}</span>}
                      {row.therapistName}
                    </span>
                    <span className="font-num shrink-0 text-base font-bold text-[var(--ink)]">
                      {row.netPostTaxPaise > 0 ? formatAmount(row.netPostTaxPaise as Paise) : '—'}
                    </span>
                  </span>
                  <span className="flex items-baseline justify-between gap-3 text-xs text-[var(--muted)]">
                    <span>
                      {row.activeDays != null && row.activeDays > 0 ? `${row.activeDays} active day${row.activeDays === 1 ? '' : 's'}` : `${row.patientsTreated} session${row.patientsTreated === 1 ? '' : 's'}`}
                      {tops.length > 0 && <span className="ml-2 rounded bg-[var(--teal-light)] px-1 text-[10px] font-semibold uppercase text-[var(--teal-strong)]">Top</span>}
                    </span>
                    <span>Net share{totalNet > 0 && row.netPostTaxPaise > 0 ? ` · ${Math.round((row.netPostTaxPaise / totalNet) * 100)}%` : ''}</span>
                  </span>
                  <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2">
                    {metric(hasAnyActiveDays ? 'Visits / day' : 'Visits', vpd ? `${vpd} / day · ${row.patientsTreated}` : row.patientsTreated || '—')}
                    {metric('30d Retention', row.retentionPct != null ? `${row.retentionPct}%` : '—')}
                    {metric('Avg / visit', avg != null ? formatAmount(avg as Paise) : '—')}
                    {metric('Packages', row.newPackages > 0 ? row.newPackages : '—')}
                    {showUtilisation && (
                      <div className="col-span-2">
                        <dt className="text-xs text-[var(--muted)]">Utilisation</dt>
                        <dd>
                          {row.utilisationClinicHours ? (
                            <span className="text-xs text-[var(--muted)]">
                              Set shift hours{row.workedMinutes != null && row.workedMinutes > 0 ? ` · ${formatHrs(row.workedMinutes)} worked` : ''}
                            </span>
                          ) : row.utilisation != null ? (
                            <span className="flex items-center gap-2">
                              <span
                                role="progressbar"
                                aria-valuenow={Math.round(row.utilisation * 100)}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                className="h-2 w-full max-w-40 overflow-hidden rounded-full border border-[var(--border)]/50 bg-[var(--paper)]"
                              >
                                <span className={`block h-full rounded-full ${barTone(row.utilisation)}`} style={{ width: `${Math.min(100, Math.max(3, Math.round(row.utilisation * 100)))}%` }} />
                              </span>
                              <span className="font-num text-sm font-semibold text-[var(--ink)]">{Math.round(row.utilisation * 100)}%</span>
                              {row.workedMinutes != null && row.availableMinutes != null && row.availableMinutes > 0 && (
                                <span className="text-xs text-[var(--muted)]">{formatHrs(row.workedMinutes)} / {formatHrs(row.availableMinutes)}</span>
                              )}
                            </span>
                          ) : (
                            <span className="text-sm text-[var(--muted)]">—</span>
                          )}
                        </dd>
                      </div>
                    )}
                  </dl>
                </button>
              </li>
            );
          })}
          {total && (
            <li className="flex items-baseline justify-between gap-3 bg-[var(--paper)] px-3 py-3 text-sm font-semibold text-[var(--ink)]">
              <span>Total · {total.patientsTreated} sessions{total.newPackages > 0 ? ` · ${total.newPackages} packages` : ''}</span>
              <span className="font-num">{formatAmount(total.netPostTaxPaise as Paise)}</span>
            </li>
          )}
        </ul>
        {idleLine}
        {anyUnsetHours && (
          <p className="border-t border-[var(--border)] px-3 py-1.5 text-xs text-[var(--muted)]">
            Set their hours in Settings › Team to show utilisation % for {unsetHoursNames.join(', ')}.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="isolate overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="min-w-full divide-y divide-[var(--border)]">
          <thead className="bg-[var(--paper)]">
            <tr>
              <th
                className={`${thT} sticky left-0 z-[1] bg-[var(--paper)] shadow-[2px_0_4px_rgba(0,0,0,0.04)]`}
              >
                <div>Therapist</div>
                <div className="mt-0.5 hidden text-[10px] font-normal normal-case tracking-normal text-[var(--muted)] tab:block">
                  {onSelectTherapist ? 'Click for 6m trend' : 'Team member'}
                </div>
              </th>
              <TableColumnHead
                title={hasAnyActiveDays ? 'Visits / day' : 'Visits'}
                detail={hasAnyActiveDays ? 'Sessions ÷ active days' : 'Sessions in period'}
                onSort={() => toggleSort('visitsPerDay')}
                sorted={sortBy === 'visitsPerDay'}
              />
              {showUtilisation && (
                <TableColumnHead
                  title="Utilisation"
                  detail="Worked ÷ shift hrs"
                  onSort={() => toggleSort('utilisation')}
                  sorted={sortBy === 'utilisation'}
                />
              )}
              <TableColumnHead
                title="30d Retention"
                detail="Repeat visit rate"
                onSort={() => toggleSort('retention')}
                sorted={sortBy === 'retention'}
              />
              <TableColumnHead title="Packages" detail="Started in period" />
              <TableColumnHead
                title="Avg / visit"
                detail="Net yield / session"
                onSort={() => toggleSort('avgPerVisit')}
                sorted={sortBy === 'avgPerVisit'}
              />
              <TableColumnHead
                title="Net share"
                detail="After splits & packages"
                onSort={() => toggleSort('net')}
                sorted={sortBy === 'net'}
              />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
            {shownRows.map((row) => {
              const vpd = visitsPerDay(row);
              const avg = avgPerVisit(row);
              const sharePct =
                totalNet > 0 && row.netPostTaxPaise > 0
                  ? Math.round((row.netPostTaxPaise / totalNet) * 100)
                  : 0;
              const isSelected = selectedTherapistName === row.therapistName;

              return (
                <tr
                  key={row.therapistName}
                  className={`transition-colors ${
                    isSelected ? 'bg-[var(--teal-mist)]' : 'hover:bg-[var(--paper)]/50'
                  }`}
                >
                  <td
                    className={`${tdT} sticky left-0 z-[1] ${
                      isSelected ? 'bg-[var(--teal-mist)]' : 'bg-[var(--surface)]'
                    } shadow-[2px_0_4px_rgba(0,0,0,0.04)] font-medium text-[var(--ink)]`}
                  >
                    {onSelectTherapist ? (
                      <button
                        type="button"
                        onClick={() => onSelectTherapist(row.therapistName)}
                        aria-expanded={isSelected}
                        className="min-h-9 text-left font-medium text-[var(--ink)] hover:text-[var(--teal)]"
                      >
                        <span className="block">
                          <span aria-hidden="true" className="mr-1 text-xs text-[var(--muted)]">
                            {isSelected ? '▾' : '▸'}
                          </span>
                          {row.therapistName}
                        </span>
                        {row.activeDays != null && row.activeDays > 0 && (
                          <span className="block text-xs font-normal text-[var(--muted)]">
                            {row.activeDays} active day{row.activeDays === 1 ? '' : 's'}
                          </span>
                        )}
                      </button>
                    ) : (
                      <>
                        <span className="block">{row.therapistName}</span>
                        {row.activeDays != null && row.activeDays > 0 && (
                          <span className="block text-xs font-normal text-[var(--muted)]">
                            {row.activeDays} active day{row.activeDays === 1 ? '' : 's'}
                          </span>
                        )}
                      </>
                    )}
                  </td>

                  <td className={tdN}>
                    {lead('visitsPerDay', row.therapistName)}
                    <span className="whitespace-nowrap">{vpd ? `${vpd} / day` : row.patientsTreated}</span>
                    {vpd && (
                      <span className="block whitespace-nowrap text-xs font-normal text-[var(--muted)]">
                        {row.patientsTreated} session{row.patientsTreated === 1 ? '' : 's'}
                      </span>
                    )}
                  </td>

                  {showUtilisation && (
                    <td className={tdN}>
                      {row.utilisationClinicHours ? (
                        <div className="flex flex-col items-end gap-0.5">
                          {row.therapistName === unsetHoursNames[0] ? (
                            <span className="whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--paper)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                              Set shift hours
                            </span>
                          ) : (
                            <span className="font-num text-xs text-[var(--muted)]" title="Shift hours not set">—</span>
                          )}
                          {row.workedMinutes != null && row.workedMinutes > 0 && (
                            <span className="whitespace-nowrap text-xs font-normal text-[var(--muted)]">
                              {formatHrs(row.workedMinutes)} worked
                            </span>
                          )}
                        </div>
                      ) : row.utilisation != null ? (
                        <div className="flex flex-col items-end gap-0.5">
                          <div className="flex items-center justify-end gap-2">
                            {lead('utilisation', row.therapistName)}
                            <div
                              role="progressbar"
                              aria-valuenow={Math.round(row.utilisation * 100)}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              className="h-2 w-14 sm:w-20 shrink-0 overflow-hidden rounded-full border border-[var(--border)]/50 bg-[var(--paper)]"
                            >
                              <div
                                className={`h-full rounded-full transition-all ${barTone(row.utilisation)}`}
                                style={{ width: `${Math.min(100, Math.max(3, Math.round(row.utilisation * 100)))}%` }}
                              />
                            </div>
                            <span className="min-w-[34px] text-right font-num text-xs font-semibold text-[var(--ink)]">
                              {Math.round(row.utilisation * 100)}%
                            </span>
                          </div>
                          {row.workedMinutes != null && row.availableMinutes != null && row.availableMinutes > 0 && (
                            <span className="text-xs font-normal text-[var(--muted)]">
                              {formatHrs(row.workedMinutes)} / {formatHrs(row.availableMinutes)}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="font-num text-xs text-[var(--muted)]">—</span>
                      )}
                    </td>
                  )}

                  <td className={tdN}>
                    {lead('retention', row.therapistName)}
                    <span>{row.retentionPct != null ? `${row.retentionPct}%` : '—'}</span>
                  </td>

                  <td className={tdN}>{row.newPackages > 0 ? row.newPackages : <span className="text-[var(--muted)]">—</span>}</td>

                  <td className={tdN}>
                    {lead('avgPerVisit', row.therapistName)}
                    <span>{avg != null ? formatAmount(avg as Paise) : '—'}</span>
                  </td>

                  <td className={tdN}>
                    {lead('net', row.therapistName)}
                    {row.netPostTaxPaise > 0 ? (
                      <span className="font-semibold text-[var(--ink)]">{formatAmount(row.netPostTaxPaise as Paise)}</span>
                    ) : (
                      <span className="text-[var(--muted)]">—</span>
                    )}
                    {totalNet > 0 && (
                      <div className="mt-1 flex items-center justify-end gap-1.5">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[var(--paper)]">
                          <div
                            className="h-full rounded-full bg-[var(--teal)]"
                            style={{ width: `${Math.min(100, Math.max(sharePct > 0 ? 4 : 0, sharePct))}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-normal text-[var(--muted)]">{sharePct}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {total && (
            <tfoot className="border-t-2 border-[var(--border)] bg-[var(--paper)] text-sm font-semibold">
              <tr>
                <td
                  className={`${tdT} sticky left-0 z-[1] bg-[var(--paper)] shadow-[2px_0_4px_rgba(0,0,0,0.04)] font-bold text-[var(--ink)]`}
                >
                  Total
                </td>
                <td className={`${tdN} font-bold text-[var(--ink)]`}>{total.patientsTreated}</td>
                {showUtilisation && (
                  <td className={tdN}>
                    {total.utilisation != null ? (
                      <div className="flex items-center justify-end gap-2">
                        <div
                          role="progressbar"
                          aria-valuenow={Math.round(total.utilisation * 100)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="h-2 w-14 sm:w-20 shrink-0 overflow-hidden rounded-full border border-[var(--border)]/60 bg-[var(--surface)]"
                        >
                          <div
                            className={`h-full rounded-full ${barTone(total.utilisation)}`}
                            style={{ width: `${Math.min(100, Math.max(3, Math.round(total.utilisation * 100)))}%` }}
                          />
                        </div>
                        <span className="min-w-[34px] text-right font-num text-xs font-bold text-[var(--ink)]">
                          {Math.round(total.utilisation * 100)}%
                        </span>
                      </div>
                    ) : (
                      '—'
                    )}
                  </td>
                )}
                <td className={tdN}>—</td>
                <td className={`${tdN} font-bold text-[var(--ink)]`}>{total.newPackages}</td>
                <td className={`${tdN} font-bold text-[var(--ink)]`}>
                  {avgPerVisit(total) != null ? formatAmount(avgPerVisit(total)! as Paise) : '—'}
                </td>
                <td className={`${tdN} font-bold text-[var(--ink)]`}>
                  {formatAmount(total.netPostTaxPaise as Paise)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {idleLine}
      {anyLeader && (
        <p className="border-t border-[var(--border)] px-3 py-1.5 text-xs text-[var(--muted)]">
          Top marks the best in each column among therapists with at least {MIN_VISITS_FOR_RANKING} patients treated in the period.
        </p>
      )}
      {anyUnsetHours && (
        <p className="border-t border-[var(--border)] px-3 py-1.5 text-xs text-[var(--muted)]">
          Set their hours in Settings › Team to show utilisation %{unsetHoursNames.length > 0 ? ` for ${unsetHoursNames.join(', ')}` : ''}.
        </p>
      )}
    </div>
  );
}
