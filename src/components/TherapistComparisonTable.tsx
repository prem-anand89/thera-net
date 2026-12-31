import { useMemo, useState, type ReactNode } from 'react';
import { formatAmount, type Paise } from '@/domain/money';
import { useMediaQuery } from '@/components/useMediaQuery';

/** Below the `tab:` breakpoint (46.5rem): one short row per therapist. */
const PHONE_QUERY = '(max-width: 46.49rem)';

function formatHrs(minutes: number): string {
  const hrs = Math.round((minutes / 60) * 10) / 10;
  return Number.isInteger(hrs) ? `${hrs}h` : `${hrs.toFixed(1)}h`;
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
  /** People whose first visit in the clinic's records was with this therapist, in the period. */
  newPatients?: number;
  /** Work done / time available, 0-1. Undefined = not computed; null = nothing was available. */
  utilisation?: number | null;
  /** True when personal working hours are unset (never divided against full clinic hours). */
  utilisationClinicHours?: boolean;
  workedMinutes?: number;
  /** Visit time on days off, leave or closed days: named under the table, never part of utilisation. */
  offHoursMinutes?: number;
  availableMinutes?: number;
};

type ColumnKey = 'visits' | 'utilisation' | 'newPatients' | 'repeat' | 'packages' | 'avg' | 'net';

interface Column {
  key: ColumnKey;
  title: string;
  /** One plain sentence, for "About these figures". */
  about: string;
  value: (row: TherapistComparisonRow) => number | null;
  show: (value: number) => string;
}

/** Whole rupees: paise only add noise when figures are read down a column. */
const rupees = (v: number) => formatAmount((Math.round(v / 100) * 100) as Paise);

const COLUMNS: Column[] = [
  { key: 'visits', title: 'Visits', about: 'Visits given in the month, assisted visits included.', value: (r) => r.patientsTreated, show: String },
  { key: 'utilisation', title: 'Utilisation', about: 'Visit time as a share of shift hours, with leave taken out.', value: (r) => (r.utilisationClinicHours || r.utilisation == null ? null : r.utilisation), show: (v) => `${Math.round(v * 100)}%` },
  { key: 'newPatients', title: 'New patients', about: 'Patients seen by this therapist for the first time.', value: (r) => r.newPatients ?? null, show: String },
  { key: 'repeat', title: 'Repeat visits', about: 'Share of visits within 30 days of the patient’s last one.', value: (r) => r.retentionPct, show: (v) => `${v}%` },
  { key: 'packages', title: 'Packages', about: 'Packages started in the month.', value: (r) => r.newPackages, show: String },
  { key: 'avg', title: 'Avg / visit', about: 'Net share divided by visits.', value: (r) => (r.patientsTreated > 0 ? Math.round(r.netPostTaxPaise / r.patientsTreated) : null), show: rupees },
  { key: 'net', title: 'Net share', about: 'Income after package and colleague splits.', value: (r) => r.netPostTaxPaise, show: rupees },
];

const NET = COLUMNS[COLUMNS.length - 1];

const cell = 'px-2 py-3 text-right font-num text-sm tabular-nums whitespace-nowrap first:pl-4 last:pr-4';
const days = (r: TherapistComparisonRow) =>
  r.activeDays ? `${r.activeDays} day${r.activeDays === 1 ? '' : 's'}, ${(r.patientsTreated / r.activeDays).toFixed(1)} a day` : null;

/** A percentage with a small pie in front of it, so a column of them compares at a glance. */
function PiePct({ ratio, children }: { ratio: number; children: ReactNode }) {
  const filled = Math.min(1, Math.max(0, ratio)) * 100;
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <svg viewBox="0 0 20 20" className="h-[18px] w-[18px] shrink-0 -rotate-90" aria-hidden="true">
        <circle cx="10" cy="10" r="9.25" fill="var(--teal-light)" stroke="var(--teal)" strokeWidth="1" />
        <circle cx="10" cy="10" r="4.5" fill="none" stroke="var(--teal)" strokeWidth="9" pathLength={100} strokeDasharray={`${filled} 100`} />
      </svg>
      {children}
    </span>
  );
}

/**
 * Team performance table (Numbers › Trends and the printed review): one figure per cell, all on one line, so a column
 * reads straight down. The explanations sit under "About these figures" instead of in every heading. Selecting a
 * therapist drives the charts below. Accounting columns live in Monthly statement.
 */
export function TherapistComparisonTable({
  rows,
  total,
  selectedTherapistName,
  onSelectTherapist,
  colorOf,
  layout = 'auto',
}: {
  rows: TherapistComparisonRow[];
  total?: TherapistComparisonRow;
  /** Kept optional for call-site compatibility. */
  showPostTax?: boolean;
  ownLabel?: string;
  selectedTherapistName?: string | null;
  onSelectTherapist?: (therapistName: string) => void;
  /** The person's colour in the contribution chart, shown as a dot by their name. */
  colorOf?: (therapistName: string) => string;
  /** 'auto' shows one short row per therapist on a phone; 'table' always draws the table (the printed review). */
  layout?: 'auto' | 'table';
}) {
  const dot = (name: string) => colorOf && <span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorOf(name) }} />;
  const phone = useMediaQuery(PHONE_QUERY) && layout === 'auto';
  const [showIdle, setShowIdle] = useState(false);
  const [sortBy, setSortBy] = useState<ColumnKey | null>('net');
  const columns = COLUMNS.filter(
    (c) =>
      (c.key !== 'utilisation' || rows.some((r) => r.utilisation !== undefined)) &&
      (c.key !== 'newPatients' || rows.some((r) => r.newPatients !== undefined))
  );
  const sortedRows = useMemo(() => {
    const column = COLUMNS.find((c) => c.key === sortBy);
    return column ? [...rows].sort((a, b) => (column.value(b) ?? -Infinity) - (column.value(a) ?? -Infinity)) : rows;
  }, [rows, sortBy]);

  // People with nothing in the period fold into one line (unless they are the one being inspected, or nobody has any).
  const isIdle = (r: TherapistComparisonRow) => r.patientsTreated === 0 && r.netPostTaxPaise === 0 && r.newPackages === 0;
  const idleRows = sortedRows.filter((r) => isIdle(r) && r.therapistName !== selectedTherapistName);
  const collapseIdle = idleRows.length > 0 && idleRows.length < sortedRows.length;
  const shownRows = collapseIdle && !showIdle ? sortedRows.filter((r) => !idleRows.includes(r)) : sortedRows;
  const unsetHours = rows.filter((r) => r.utilisationClinicHours).map((r) => r.therapistName);

  const offDays = rows.filter((r) => !r.utilisationClinicHours && r.offHoursMinutes).map((r) => `${r.therapistName} ${formatHrs(r.offHoursMinutes!)}`);

  const view = (c: Column, r: TherapistComparisonRow): ReactNode => {
    const value = c.value(r);
    return c.key === 'utilisation' && value ? <PiePct ratio={value}>{c.show(value)}</PiePct> : text(c, r);
  };
  const text = (c: Column, r: TherapistComparisonRow) => {
    const value = c.value(r);
    return value == null || value === 0 ? '—' : c.show(value);
  };

  const foot = (
    <div className="space-y-1.5 border-t border-[var(--border)] px-4 py-2.5 text-xs text-[var(--muted)]">
      {collapseIdle && (
        <p>
          {idleRows.length} with no visits this period{showIdle ? '' : `: ${idleRows.map((r) => r.therapistName).join(', ')}`}{' '}
          <button type="button" className="font-medium text-[var(--teal)] hover:underline" aria-expanded={showIdle} onClick={() => setShowIdle((v) => !v)}>
            {showIdle ? 'Hide' : 'Show'}
          </button>
        </p>
      )}
      {unsetHours.length > 0 && <p>Utilisation needs shift hours. Set them in Team for {unsetHours.join(', ')}.</p>}
      {offDays.length > 0 && <p>Not in utilisation, worked on days off: {offDays.join(', ')}.</p>}
      <details className="print:hidden">
        <summary className="w-fit cursor-pointer py-1 font-medium text-[var(--teal)]">About these figures</summary>
        <dl className="mt-1 grid gap-x-6 gap-y-1 tab:grid-cols-2">
          {columns.map((c) => (
            <div key={c.key}>
              <dt className="inline font-medium text-[var(--ink)]">{c.title}: </dt>
              <dd className="inline">{c.about}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );

  if (phone) {
    const rest = columns.filter((c) => c.key !== 'visits' && c.key !== 'net');
    return (
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2 text-xs text-[var(--muted)]">
          <label htmlFor="team-sort">Sort by</label>
          <select
            id="team-sort"
            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--ink)]"
            value={sortBy ?? ''}
            onChange={(e) => setSortBy((e.target.value || null) as ColumnKey | null)}
          >
            <option value="">Name</option>
            {columns.map((c) => (
              <option key={c.key} value={c.key}>{c.title}</option>
            ))}
          </select>
        </div>
        <ul className="divide-y divide-[var(--border)]">
          {shownRows.map((row) => {
            const selected = selectedTherapistName === row.therapistName;
            return (
              <li key={row.therapistName} className={selected ? 'bg-[var(--teal-mist)] shadow-[inset_3px_0_0_var(--teal)]' : undefined}>
                <button
                  type="button"
                  disabled={!onSelectTherapist}
                  onClick={() => onSelectTherapist?.(row.therapistName)}
                  aria-expanded={onSelectTherapist ? selected : undefined}
                  className="block w-full px-4 py-3 text-left"
                >
                  <span className="flex items-baseline justify-between gap-3 text-sm font-semibold text-[var(--ink)]">
                    <span className="min-w-0 truncate">{dot(row.therapistName)}{row.therapistName}</span>
                    <span className="font-num shrink-0 tabular-nums">{text(NET, row)}</span>
                  </span>
                  <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-[var(--muted)]">
                    <span>{[`${row.patientsTreated} visits`, days(row)].filter(Boolean).join(' in ')}</span>
                    <span>Net share</span>
                  </span>
                </button>
                {selected && (
                  <dl className="grid grid-cols-3 gap-x-3 gap-y-2.5 px-4 pb-3.5">
                    {rest.map((c) => (
                      <div key={c.key}>
                        <dt className="text-xs text-[var(--muted)]">{c.title}</dt>
                        <dd className="font-num text-sm font-medium tabular-nums text-[var(--ink)]">{view(c, row)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
          {total && (
            <li className="flex items-baseline justify-between gap-3 bg-[var(--paper)] px-4 py-3 text-sm font-semibold text-[var(--ink)]">
              <span>Clinic, {total.patientsTreated} visits</span>
              <span className="font-num tabular-nums">{text(NET, total)}</span>
            </li>
          )}
        </ul>
        {foot}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] text-xs font-medium text-[var(--muted)]">
              <th className="sticky left-0 z-[1] bg-[var(--surface)] py-2.5 pl-4 pr-2 text-left align-bottom font-medium">Therapist</th>
              {columns.map((c) => (
                <th key={c.key} className="px-2 py-2.5 text-right align-bottom font-medium last:pr-4" title={c.about} aria-sort={sortBy === c.key ? 'descending' : undefined}>
                  <button
                    type="button"
                    aria-label={`Sort by ${c.title}`}
                    onClick={() => setSortBy((k) => (k === c.key ? null : c.key))}
                    className={`min-h-6 text-right leading-tight hover:text-[var(--ink)] ${sortBy === c.key ? 'font-semibold text-[var(--teal-strong)]' : ''}`}
                  >
                    {c.title}
                    {sortBy === c.key ? ' ↓' : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {shownRows.map((row) => {
              const selected = selectedTherapistName === row.therapistName;
              const ground = selected ? 'bg-[var(--teal-mist)]' : 'bg-[var(--surface)]';
              const name = (
                <>
                  <span className="block truncate text-sm font-semibold text-[var(--ink)]">{dot(row.therapistName)}{row.therapistName}</span>
                  {days(row) && <span className="block text-xs text-[var(--muted)]">{days(row)}</span>}
                </>
              );
              return (
                <tr key={row.therapistName} className={ground}>
                  <td className={`sticky left-0 z-[1] max-w-44 py-1.5 pl-4 pr-2 ${ground} ${selected ? 'shadow-[inset_3px_0_0_var(--teal)]' : ''}`}>
                    {onSelectTherapist ? (
                      <button type="button" onClick={() => onSelectTherapist(row.therapistName)} aria-pressed={selected} className="block min-h-10 w-full text-left">
                        {name}
                      </button>
                    ) : (
                      name
                    )}
                  </td>
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={`${cell} ${c.key === 'net' ? 'font-semibold text-[var(--ink)]' : text(c, row) === '—' ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}
                      title={c.key === 'utilisation' && row.workedMinutes && row.availableMinutes && !row.utilisationClinicHours ? `${formatHrs(row.workedMinutes)} of ${formatHrs(row.availableMinutes)}` : undefined}
                    >
                      {view(c, row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          {total && (
            <tfoot>
              <tr className="border-t border-[var(--border)] bg-[var(--paper)]">
                <td className="sticky left-0 z-[1] bg-[var(--paper)] py-3 pl-4 pr-2 text-sm font-semibold text-[var(--ink)]">Clinic</td>
                {columns.map((c) => (
                  <td key={c.key} className={`${cell} font-semibold text-[var(--ink)]`}>{view(c, total)}</td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {foot}
    </div>
  );
}
