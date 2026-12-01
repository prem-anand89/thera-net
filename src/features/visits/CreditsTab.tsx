import { useCallback, useMemo, useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { attributionAuditService, repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { useDepartment } from '@/app/DepartmentContext';
import { inDepartment } from '@/domain/departments';
import { usePermissions } from '@/app/usePermissions';
import { formatAmount } from '@/domain/money';
import { monthName } from '@/domain/fiscalYear';
import { clinicBillingConfig, type UUID } from '@/domain/types';
import { LoadingRows, Pill, inputCls, pillSmNeutral } from '@/components/ui';
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore';
import { safeRingColor } from '@/components/ShareRing';
import { therapistColor } from '@/components/schedule/scheduleColors';
import { myRows, toAuditCsv } from '@/features/reports/attributionAuditView';
import { MonthStepper } from './MonthStepper';
import {
  clinicTotals,
  colleagueTotals,
  creditAmountText,
  creditRows,
  creditsTotals,
  type CreditRow,
} from './creditsPageModel';

const MONTHS_BACK = 6;

/** The last six calendar months, newest first. */
function recentMonths(now = new Date()) {
  return Array.from({ length: MONTHS_BACK }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
}

const monthLabel = (m: { year: number; month: number }) => `${monthName(m.month).slice(0, 3)} ${m.year}`;
const signed = (paise: number) => `${paise < 0 ? '−' : paise > 0 ? '+' : ''}${formatAmount(Math.abs(paise))}`;
const amountTone = (paise: number) => (paise > 0 ? 'text-[var(--moss-strong)]' : paise < 0 ? 'text-[var(--rust)]' : 'text-[var(--ink)]');
const sectionTitle = 'px-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]';

type CreditsSearch = {
  year?: number;
  month?: number;
  therapist?: string;
  bill?: 1;
};

/**
 * Ledger → Credits (merged Credits + Attribution audit). Built on `creditsPageModel.ts` so every
 * figure matches the Monthly statement. Therapists see their own credits/debits without bill amounts;
 * admins with revenue split also get the View menu and an opt-in "Show bill amounts" switch (off by default).
 */
export function CreditsTab({ myTherapistId, isAdmin }: { myTherapistId?: UUID; isAdmin: boolean }) {
  const rawSearch = useSearch({ strict: false }) as CreditsSearch | undefined;
  const s = rawSearch ?? {};
  // A non-admin with no therapist row would otherwise fall into the whole-clinic branch and see everyone's amounts.
  if (!isAdmin && !myTherapistId) return null;
  // Keyed on the URL's month / therapist / bill so a changed link re-seeds the page's state.
  return (
    <CreditsTabBody
      key={`${s.year ?? ''}-${s.month ?? ''}-${s.therapist ?? ''}-${s.bill ?? ''}`}
      myTherapistId={myTherapistId}
      isAdmin={isAdmin}
    />
  );
}

function CreditsTabBody({ myTherapistId, isAdmin }: { myTherapistId?: UUID; isAdmin: boolean }) {
  const clinic = useClinic();
  const { canViewPayouts } = usePermissions();
  const { therapistSplit } = clinicBillingConfig(clinic);
  const canShowBillToggle = Boolean(isAdmin && canViewPayouts && therapistSplit);

  const rawSearch = useSearch({ strict: false }) as CreditsSearch | undefined;
  const search: CreditsSearch = rawSearch ?? {};

  const months = useMemo(() => {
    const list = recentMonths();
    if (
      typeof search.year === 'number' &&
      typeof search.month === 'number' &&
      search.month >= 1 &&
      search.month <= 12 &&
      !list.some((m) => m.year === search.year && m.month === search.month)
    ) {
      return [...list, { year: search.year, month: search.month }].sort(
        (a, b) => b.year - a.year || b.month - a.month
      );
    }
    return list;
  }, [search.year, search.month]);

  const initialMonthIndex = useMemo(() => {
    if (typeof search.year === 'number' && typeof search.month === 'number') {
      const idx = months.findIndex((m) => m.year === search.year && m.month === search.month);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [months, search.year, search.month]);

  const [monthIndex, setMonthIndex] = useState(initialMonthIndex);
  const selected = months[monthIndex] ?? months[0]!;
  const previous = months[monthIndex + 1];

  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const patients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const therapistById = useMemo(
    () => new Map((therapists ?? []).map((t) => [t.id, t])),
    [therapists]
  );
  const nameOf = useCallback(
    (id: UUID) => therapistById.get(id)?.name ?? 'Colleague',
    [therapistById]
  );
  const colorOf = useCallback(
    (id: UUID) => therapistColor(id, therapistById.get(id)?.color),
    [therapistById]
  );
  const patientName = (id: UUID) => (patients ?? []).find((p) => p.id === id)?.name ?? '—';

  // Who this page shows: a therapist only themselves; an admin picks (URL therapist if present, else Me / Whole clinic).
  const initialChoice = isAdmin && search.therapist
    ? (search.therapist === myTherapistId ? 'me' : search.therapist)
    : null;
  const [choice, setChoice] = useState<string | null>(initialChoice);
  const view = !isAdmin ? 'me' : (choice ?? (myTherapistId ? 'me' : 'clinic'));
  const subjectId = view === 'me' ? myTherapistId : view === 'clinic' ? undefined : (view as UUID);
  const isSelf = subjectId !== undefined && subjectId === myTherapistId;

  // `null` until the user flips the switch, so a `bill=1` deep link still applies once entitlements load.
  const [billChoice, setBillChoice] = useState<boolean | null>(null);
  const showBill = canShowBillToggle && (billChoice ?? search.bill === 1);

  const { department } = useDepartment();
  const entries = useLiveQuery(
    () => attributionAuditService.monthly(clinic.id, selected),
    [clinic.id, selected.year, selected.month]
  );
  const deptEntries = useMemo(
    () => (entries ? entries.filter((e) => inDepartment(department, e)) : undefined),
    [entries, department]
  );

  const modelRows: CreditRow[] = useMemo(
    () =>
      deptEntries
        ? creditRows(deptEntries, { subjectId, isSelf, nameOf, showBill })
        : [],
    [deptEntries, subjectId, isSelf, nameOf, showBill]
  );
  const totals = useMemo(
    () => (deptEntries ? creditsTotals(deptEntries, subjectId) : { received: 0, gave: 0, net: 0 }),
    [deptEntries, subjectId]
  );
  const subjectAuditRows = useMemo(
    () => (deptEntries && subjectId ? myRows(deptEntries, subjectId) : []),
    [deptEntries, subjectId]
  );
  const colleagues = useMemo(() => colleagueTotals(subjectAuditRows), [subjectAuditRows]);
  const clinicView = useMemo(
    () => (deptEntries && !subjectId ? clinicTotals(deptEntries) : undefined),
    [deptEntries, subjectId]
  );
  const isEmpty = deptEntries !== undefined && modelRows.length === 0;

  // An empty month says what the month before had, so it is never a dead end.
  const previousEntries = useLiveQuery(
    () => (isEmpty && previous ? attributionAuditService.monthly(clinic.id, previous) : undefined),
    [isEmpty, clinic.id, previous?.year, previous?.month]
  );
  const deptPreviousEntries = useMemo(
    () => (previousEntries ? previousEntries.filter((e) => inDepartment(department, e)) : undefined),
    [previousEntries, department]
  );
  const previousCount = deptPreviousEntries
    ? (subjectId ? myRows(deptPreviousEntries, subjectId).length : deptPreviousEntries.length)
    : 0;

  const list = useShowMore(modelRows, `${selected.year}-${selected.month}|${view}`, 10);

  const subjectName = subjectId ? nameOf(subjectId) : '';
  const whose = isSelf ? 'you' : subjectName;

  const viewOptions = useMemo(() => {
    if (!isAdmin) return [];
    const others = (therapists ?? []).filter((t) => t.active && t.id !== myTherapistId);
    return [
      ...(myTherapistId ? [{ value: 'me', label: 'Me' }] : []),
      { value: 'clinic', label: 'Whole clinic' },
      ...others.map((t) => ({ value: t.id, label: t.name })),
    ];
  }, [isAdmin, therapists, myTherapistId]);

  function downloadCsv() {
    if (!deptEntries) return;
    const blob = new Blob([toAuditCsv(deptEntries, nameOf, patientName, showBill)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clinic.invoicePrefix}-credits-${selected.year}-${String(selected.month).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const billToggle = canShowBillToggle ? (
    <button
      type="button"
      aria-pressed={showBill}
      onClick={() => setBillChoice(!showBill)}
      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
    >
      <span>Show bill amounts</span>
      <span
        aria-hidden="true"
        className={`inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${showBill ? 'bg-[var(--teal)] justify-end' : 'bg-[var(--border)] justify-start'}`}
      >
        <span className="h-3 w-3 rounded-full bg-white shadow-xs" />
      </span>
    </button>
  ) : null;

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <h2 className="font-display text-base font-semibold text-[var(--ink)]">Credits</h2>
      <div className="flex flex-wrap items-center gap-2">
        {viewOptions.length > 1 && (
          <label className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
            View
            <select aria-label="View" className={`${inputCls} !w-auto !py-1`} value={view} onChange={(e) => setChoice(e.target.value)}>
              {viewOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <MonthStepper
          label={monthLabel(selected)}
          canPrev={monthIndex < months.length - 1}
          canNext={monthIndex > 0}
          onPrev={() => setMonthIndex((i) => Math.min(months.length - 1, i + 1))}
          onNext={() => setMonthIndex((i) => Math.max(0, i - 1))}
        />
      </div>
    </div>
  );

  const emptyNote = isEmpty ? (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-8 text-center">
      <p className="text-sm text-[var(--muted)]">
        {subjectId ? `Nothing moved to or from ${whose}` : 'Nothing moved between therapists'} in {monthName(selected.month)}.
      </p>
      {previousCount > 0 && previous && (
        <button type="button" className={`${pillSmNeutral} mt-3`} onClick={() => setMonthIndex((i) => i + 1)}>
          {monthName(previous.month)} had {previousCount} {previousCount === 1 ? 'entry' : 'entries'} ›
        </button>
      )}
    </div>
  ) : null;

  const renderEntryList = (showSingleTherapistFooter: boolean) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={sectionTitle}>Entries · {modelRows.length}</p>
        {billToggle}
      </div>
      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--paper)] px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          <span>Entry</span>
          <span>Credit</span>
        </div>
        <ul className="divide-y divide-[var(--border)]">
          {list.visible.map((row) => {
            const dotId = row.colleagueId ?? row.toTherapistId;
            const amountClass =
              row.direction === 'from'
                ? 'text-[var(--moss-strong)]'
                : row.direction === 'to'
                  ? 'text-[var(--rust)]'
                  : 'text-[var(--ink)]';
            return (
              <li key={row.key} className="flex items-start justify-between gap-3 px-4 py-3">
                <span className="min-w-0 space-y-1">
                  <Link
                    to="/patients/$patientId"
                    params={{ patientId: row.patientId }}
                    search={{ from: '/ledger' }}
                    className="block break-words font-display text-sm font-medium text-[var(--ink)] hover:underline"
                  >
                    {patientName(row.patientId)}
                  </Link>
                  <span className="flex flex-wrap items-center gap-1.5">
                    {row.direction && row.colleagueId ? (
                      <Pill tone={row.direction === 'from' ? 'green' : 'rust'}>
                        <span
                          aria-hidden="true"
                          className="mr-1 inline-block h-2 w-2 rounded-full align-middle"
                          style={{ background: safeRingColor(colorOf(dotId)) }}
                        />
                        {row.direction === 'from' ? 'From' : 'To'} {nameOf(row.colleagueId)}
                      </Pill>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--ink)]">
                        <span
                          aria-hidden="true"
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ background: safeRingColor(colorOf(row.fromTherapistId)) }}
                        />
                        <span>{nameOf(row.fromTherapistId)}</span>
                        <span aria-hidden="true" className="text-[var(--muted)]">→</span>
                        <span
                          aria-hidden="true"
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ background: safeRingColor(colorOf(row.toTherapistId)) }}
                        />
                        <span>{nameOf(row.toTherapistId)}</span>
                      </span>
                    )}
                    <Pill tone="slate">{row.reason}</Pill>
                    {row.bill?.repaired && <Pill tone="amber">Repaired</Pill>}
                    {row.bill?.manual && <Pill tone="slate">Set by hand</Pill>}
                  </span>
                  <span className="block text-xs text-[var(--muted)]">{row.detail}</span>
                  {row.bill && (
                    <span className="block text-xs text-[var(--muted)]" data-testid="credit-bill-detail">
                      {row.bill.mechanismLabel}
                      {row.bill.basis ? ` · ${row.bill.basis}` : ''}
                      {row.bill.visitBillPaise != null ? ` · Visit bill ${formatAmount(row.bill.visitBillPaise)}` : ''}
                      {row.bill.packageTotalPaise != null ? ` · Package ${formatAmount(row.bill.packageTotalPaise)}` : ''}
                    </span>
                  )}
                </span>
                <span className={`font-num shrink-0 text-sm font-semibold tabular-nums ${amountClass}`}>
                  {creditAmountText(row.direction, row.amountPaise)}
                </span>
              </li>
            );
          })}
        </ul>
        <ShowMoreFooter list={list} noun="entries" />
        {showSingleTherapistFooter && (
          <div
            data-testid="credits-single-footer"
            className="border-t border-[var(--border)] bg-[var(--paper)] px-4 py-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium text-[var(--ink)]">
              <span className="font-num tabular-nums">Gave −{formatAmount(totals.gave)}</span>
              <span aria-hidden="true" className="text-[var(--muted)]">·</span>
              <span className="font-num tabular-nums">Received +{formatAmount(totals.received)}</span>
              <span aria-hidden="true" className="text-[var(--muted)]">·</span>
              <span className={`font-num font-semibold tabular-nums ${amountTone(totals.net)}`}>
                Net credit {signed(totals.net)}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">
              Matches the change in Net in the Monthly statement
            </p>
          </div>
        )}
      </div>
      {!showBill && (
        <p className="px-0.5 text-[11px] text-[var(--muted)]">
          {subjectId
            ? `Only ${isSelf ? 'your' : `${subjectName}'s`} entries. Bill amounts and package prices are not shown.`
            : 'Bill amounts and package prices are hidden while Show bill amounts is off.'}
        </p>
      )}
    </div>
  );

  // The whole-clinic view (admin).
  if (!subjectId) {
    return (
      <div className="space-y-4">
        {header}
        {entries === undefined && <LoadingRows label="Loading credits" />}
        {emptyNote}
        {clinicView && clinicView.rows.length > 0 && (
          <>
            <div className="overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
                    <th className="px-3 py-2 font-semibold">Therapist</th>
                    <th className="px-3 py-2 text-right font-semibold">Gave</th>
                    <th className="px-3 py-2 text-right font-semibold">Received</th>
                    <th className="px-3 py-2 text-right font-semibold">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {clinicView.rows.map((r) => (
                    <tr key={r.therapistId}>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1.5 font-medium text-[var(--teal)] hover:underline"
                          onClick={() => setChoice(r.therapistId === myTherapistId ? 'me' : r.therapistId)}
                        >
                          <span
                            aria-hidden="true"
                            className="inline-block h-2 w-2 rounded-full"
                            style={{ background: safeRingColor(colorOf(r.therapistId)) }}
                          />
                          <span>
                            {nameOf(r.therapistId)}
                            {r.therapistId === myTherapistId ? ' (you)' : ''}
                          </span>
                        </button>
                      </td>
                      <td className="font-num px-3 py-2 text-right tabular-nums">{formatAmount(r.gave)}</td>
                      <td className="font-num px-3 py-2 text-right tabular-nums">{formatAmount(r.received)}</td>
                      <td className={`font-num px-3 py-2 text-right font-semibold tabular-nums ${amountTone(r.net)}`}>{signed(r.net)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--border)] bg-[var(--paper)] font-semibold">
                    <td className="px-3 py-2">Total moved</td>
                    <td className="font-num px-3 py-2 text-right tabular-nums" colSpan={3}>
                      {formatAmount(clinicView.movedPaise)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[var(--muted)]">Tap a therapist to see their statement, or toggle bill amounts below.</span>
              <span className="flex flex-wrap items-center gap-3">
                <button type="button" className="font-medium text-[var(--teal)] hover:underline" onClick={downloadCsv}>
                  Download CSV
                </button>
                {canShowBillToggle && !showBill && (
                  <button
                    type="button"
                    className="font-medium text-[var(--teal)] hover:underline"
                    onClick={() => setBillChoice(true)}
                  >
                    Full audit with bill amounts
                  </button>
                )}
              </span>
            </div>
            {renderEntryList(false)}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {header}
      {entries === undefined && <LoadingRows label="Loading credits" />}
      {emptyNote}
      {modelRows.length > 0 && (
        <div className="grid grid-cols-1 gap-4 desktop:grid-cols-[17rem_minmax(0,1fr)] desktop:items-start">
          <div className="space-y-3 desktop:sticky desktop:top-[calc(var(--app-header-h,3.5rem)+1rem)]">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5">
              <p className="text-xs text-[var(--muted)]">Net this month{isSelf ? '' : ` · ${subjectName}`}</p>
              <p className={`mt-1 font-display text-3xl font-semibold tabular-nums ${totals.net > 0 ? 'text-[var(--moss-strong)]' : 'text-[var(--ink)]'}`}>{signed(totals.net)}</p>
              <p className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-[var(--muted)]">
                <span>
                  Credits <strong className="font-num font-semibold tabular-nums">{formatAmount(totals.received)}</strong>
                </span>
                <span>
                  Debits <strong className="font-num font-semibold tabular-nums">{formatAmount(totals.gave)}</strong>
                </span>
              </p>
            </div>
            <p className={sectionTitle}>Net with each colleague</p>
            <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              {colleagues.map((c) => (
                <li key={c.colleagueId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="inline-flex items-center gap-1.5 font-display font-medium text-[var(--ink)]">
                      <span
                        aria-hidden="true"
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ background: safeRingColor(colorOf(c.colleagueId)) }}
                      />
                      <span>{nameOf(c.colleagueId)}</span>
                    </span>
                    <span className="block text-xs text-[var(--muted)]">
                      {c.count} {c.count === 1 ? 'entry' : 'entries'}
                    </span>
                  </span>
                  <span className={`font-num shrink-0 font-semibold tabular-nums ${amountTone(c.netPaise)}`}>{signed(c.netPaise)}</span>
                </li>
              ))}
            </ul>
          </div>

          {renderEntryList(true)}
        </div>
      )}
    </div>
  );
}
