import { askConfirm, notify } from '@/lib/notify';
import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, patientService, feedbackService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { useDepartment } from '@/app/DepartmentContext';
import { therapistsInDepartment } from '@/domain/departments';
import { usePermissions } from '@/app/usePermissions';
import { formatAmount } from '@/domain/money';
import { inpatientVisitBillingMode } from '@/domain/departmentMoney';
import { canGiveBill, computeVisitPaymentState, visitDuePaise } from '@/domain/paymentState';
import { EditPatientModal } from './EditPatientModal';
import { AddPatientSheet } from './AddPatientSheet';
import { BookSlotSheet } from '@/components/BookSlotSheet';
import {
  fiscalYearOf,
  monthsOfFiscalYear,
  monthDateRange,
  fiscalYearDateRange,
  fiscalYearToDateRange,
  monthName,
  formatDateDMY,
  formatDateDM,
} from '@/domain/fiscalYear';
import { REFERRING_SOURCE_LABELS, type Patient, type Visit, type ReferringSourceItem } from '@/domain/types';
import { isStale } from '@/domain/packageTracking';
import { DEPARTMENT_LABELS, departmentOf, type Department } from '@/domain/departments';
import { isInpatientVisit } from '@/domain/departmentMoney';
import { clinicCareLocations } from '@/domain/careLocations';
import {
  th,
  thNum,
  tdNum,
  cellSub,
  td,
  ErrorNote,
  Pill,
  KebabMenu,
  menuItem,
  TherapistPill,
  chipSelectChevron,
  pillSmPrimary,
  pillSmAttention,
  pillSmAccent,
  pillSmNeutral,
  tapBand5,
} from '@/components/ui';
import { Pager, usePagination } from '@/components/Pager';
import { EmptyState } from '@/components/EmptyState';
import { IconCalendar } from '@/components/NavIcons';
import { ToolbarSearchInput } from '@/components/ToolbarControls';
import { patientIdentityLine, CardDetailRow } from '@/components/VisitCard';
import { applySort, byNumber, byString, SortHeader, useSort } from '@/components/sortable';
import { toFriendlyMessage } from '@/lib/errors';
import { patientAge } from '@/domain/athleteProfile';

/** Just the source label ("Doctor referral"), not the "— Dr. Mehta" detail
 *  PatientProfilePage's own `referral` line adds — this is a roster-glance
 *  column, not the full record, and the detail routinely doubled the line's
 *  width. Null when nothing's on file, common for older/walk-in patients
 *  who predate the field. Full detail is still one click away on the
 *  patient's own profile. */
function patientReferralLine(p: Patient, referringSources: ReferringSourceItem[]): string | null {
  const match = p.referringSourceId
    ? referringSources.find((s) => s.id === p.referringSourceId)?.name
    : p.referringSource
      ? REFERRING_SOURCE_LABELS[p.referringSource]
      : null;
  return match ?? null;
}

type PatientSortKey = 'name' | 'mrno' | 'age' | 'condition' | 'lastVisit';
const PATIENT_COMPARATORS = {
  name: byString<Patient>((p) => p.name),
  mrno: byString<Patient>((p) => p.mrno),
  age: byNumber<Patient>((p) => patientAge(p) ?? -1),
  condition: byString<Patient>((p) => p.primaryCondition ?? ''),
};

export function PatientsList() {
  const clinic = useClinic();
  const referringSources = useLiveQuery(
    () => repos.referringSourceCatalog.list(clinic.id),
    [clinic.id]
  ) ?? [];
  const { myTherapistId, isFrontDesk, isManager, isClinicWideView } = useWorkspaceScope();
  const { canBill, isAdmin } = usePermissions();
  // create_appointment_staff (the RPC the "Book" action calls) allows
  // admin, front_desk, and manager server-side — same role check
  // Requests → Bookings' own "New booking" card is gated on.
  const canBook = isAdmin || isFrontDesk || isManager;
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<'all' | 'mine'>('all');
  // Admin and front desk: only patients whose latest visit was with this therapist ('' = everyone).
  const [seenBy, setSeenBy] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [adding, setAdding] = useState(false);
  const [booking, setBooking] = useState<Patient | null>(null);
  const sort = useSort<PatientSortKey>('lastVisit', 'desc');

  const now = new Date();
  const currentFy = fiscalYearOf(now, clinic.fyStartMonth);
  const [fyStartYear, setFyStartYear] = useState(currentFy.startYear);
  // '' = Full FY, 'ytd' = year to date (current FY only), 'all' = every visit,
  // 'custom' = customFrom/customTo, otherwise a specific "YYYY-M" month value.
  // Opens on the current month (the working view); "Full year" and "All time" are one tap away.
  const defaultMonth = `${now.getFullYear()}-${now.getMonth() + 1}`;
  const [month, setMonth] = useState(defaultMonth);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const selectedPeriod = useMemo(() => {
    if (!month || month === 'ytd' || month === 'all' || month === 'custom') return null;
    const [y, m] = month.split('-').map(Number);
    return { year: y, month: m };
  }, [month]);

  const selectedRange = useMemo(() => {
    if (selectedPeriod) return monthDateRange(selectedPeriod);
    if (month === 'ytd') return fiscalYearToDateRange(fyStartYear, clinic.fyStartMonth);
    if (month === 'custom') return { from: customFrom, to: customTo };
    return fiscalYearDateRange(fyStartYear, clinic.fyStartMonth);
  }, [selectedPeriod, month, fyStartYear, clinic.fyStartMonth, customFrom, customTo]);
  const periodVisits = useLiveQuery(
    () =>
      month === 'all'
        ? Promise.resolve(undefined)
        : repos.visits.list({ clinicId: clinic.id, from: selectedRange.from, to: selectedRange.to }),
    [clinic.id, month, selectedRange.from, selectedRange.to]
  );
  const periodPatientIds = useMemo(
    () => (periodVisits ? new Set(periodVisits.map((v) => v.patientId)) : null),
    [periodVisits]
  );

  const all = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);
  const allVisits = useLiveQuery(() => repos.visits.list({ clinicId: clinic.id }), [clinic.id]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const { department } = useDepartment();
  const seenByOptions = useMemo(
    () => therapistsInDepartment(department, therapists ?? []).sort((a, b) => a.name.localeCompare(b.name)),
    [therapists, department]
  );
  const appointments = useLiveQuery(
    () => (canBook ? repos.appointments.listByClinic(clinic.id) : undefined),
    [canBook, clinic.id]
  );
  const invoicePayments = useLiveQuery(() => repos.invoicePayments.list(clinic.id), [clinic.id]);
  const directPayments = useLiveQuery(() => repos.payments.list(clinic.id), [clinic.id]);

  const therapistName = useMemo(
    () => new Map((therapists ?? []).map((t) => [t.id, t.name])),
    [therapists]
  );

  const visitStatsByPatient = useMemo(() => {
    const map = new Map<
      string,
      { lastVisitOn: string; visitCount: number; latestVisit: Visit; places: Set<Department> }
    >();
    for (const v of allVisits ?? []) {
      if (v.deleted) continue;
      const place = departmentOf(v);
      const cur = map.get(v.patientId);
      if (!cur) {
        map.set(v.patientId, {
          lastVisitOn: v.visitDate,
          visitCount: 1,
          latestVisit: v,
          places: new Set([place]),
        });
      } else {
        cur.visitCount += 1;
        cur.places.add(place);
        if (v.visitDate > cur.lastVisitOn) {
          cur.lastVisitOn = v.visitDate;
          cur.latestVisit = v;
        }
      }
    }
    return map;
  }, [allVisits]);

  const statusByInvoiceId = useMemo(
    () => new Map((invoicePayments ?? []).map((p) => [p.invoiceId, p.status])),
    [invoicePayments]
  );
  const directPaymentByVisitId = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of directPayments ?? []) {
      map.set(p.visitId, (map.get(p.visitId) ?? 0) + p.amountPaise);
    }
    return map;
  }, [directPayments]);

  function latestState(v: Visit) {
    return computeVisitPaymentState(
      v.actualBillPaise,
      v.invoiceId ?? null,
      directPaymentByVisitId.get(v.id) ?? 0,
      v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
    );
  }

  const comparators = {
    ...PATIENT_COMPARATORS,
    lastVisit: byString<Patient>((p) => visitStatsByPatient.get(p.id)?.lastVisitOn ?? ''),
  };

  /**
   * Patient-level billing summary — lifetime billed + outstanding
   * balance across ALL of this patient's visits, not just the latest
   * one. Owed is `visitDuePaise`, as on PatientProfilePage's
   * billingSummary: a part-paid visit counts only the rest of its bill.
   */
  const billingByPatient = useMemo(() => {
    const map = new Map<string, { totalBilledPaise: number; outstandingBalancePaise: number }>();
    for (const v of allVisits ?? []) {
      if (v.deleted) continue;
      const cur = map.get(v.patientId) ?? { totalBilledPaise: 0, outstandingBalancePaise: 0 };
      cur.totalBilledPaise += v.actualBillPaise;
      map.set(v.patientId, cur);
      // An inpatient visit is paid for by the partner or on the stay's bill, never collected from the patient visit by visit.
      if (inpatientVisitBillingMode(v, clinic)) continue;
      const state = computeVisitPaymentState(
        v.actualBillPaise,
        v.invoiceId ?? null,
        directPaymentByVisitId.get(v.id) ?? 0,
        v.invoiceId ? statusByInvoiceId.get(v.invoiceId) : undefined
      );
      cur.outstandingBalancePaise += visitDuePaise(
        state,
        v.actualBillPaise,
        directPaymentByVisitId.get(v.id) ?? 0
      );
    }
    return map;
  }, [allVisits, clinic, directPaymentByVisitId, statusByInvoiceId]);

  const q = query.trim().toLowerCase();
  const phoneQ = q.replace(/\D/g, '');
  const active = (all ?? []).filter((p) => {
    if (p.deletedAt) return false;
    const matchesQuery =
      !q ||
      p.mrno.toLowerCase().startsWith(q) ||
      p.name.toLowerCase().includes(q) ||
      (phoneQ.length >= 3 && (p.phone ?? '').replace(/\D/g, '').includes(phoneQ));
    if (!matchesQuery) return false;
    // When a search term is typed or "All" period is selected, search across the directory;
    // otherwise scope to the selected month/fiscal year.
    if (!q && month !== 'all' && periodPatientIds !== null && !periodPatientIds.has(p.id)) {
      return false;
    }
    const stats = visitStatsByPatient.get(p.id);
    if (chip === 'mine') {
      return stats?.latestVisit.therapistId === myTherapistId;
    }
    if (seenBy) return stats?.latestVisit.therapistId === seenBy;
    return true;
  });
  const hidden = (all ?? []).filter((p) => p.deletedAt);
  const rows = applySort(active, comparators, sort);
  const pager = usePagination(
    rows,
    `${q}|${chip}|${seenBy}|${fyStartYear}|${month}|${customFrom}|${customTo}|${sort.key}|${sort.dir}`,
    'patients'
  );
  const hasActiveFilters =
    fyStartYear !== currentFy.startYear ||
    month !== defaultMonth;

  async function hide(p: Patient) {
    const ok = await askConfirm({
      title: `Hide ${p.name} (${p.mrno})?`,
      message:
        'They disappear from search and pickers; their visits stay in the records. You can restore them anytime from "Hidden patients" below.',
      confirmLabel: 'Hide patient',
    });
    if (!ok) return;
    setError(null);
    try {
      await patientService.hide(p.id);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  async function restore(p: Patient) {
    setError(null);
    try {
      await patientService.restore(p.id);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  async function hardDelete(p: Patient) {
    setError(null);
    try {
      const visits = await repos.visits.list({ clinicId: clinic.id, patientId: p.id });
      if (visits.length > 0) {
        if (!isAdmin) {
          notify.error(
            `${p.name} has ${visits.length} visit(s) on record, so only an admin can delete them permanently - keep them hidden instead.`
          );
          return;
        }
        const live = visits.filter((v) => v.invoiceId);
        if (live.length > 0) {
          notify.error(
            `${p.name} has ${live.length} visit(s) on an invoice. Void the invoice first (Ledger or the invoice page), then delete the patient - or keep them hidden.`
          );
          return;
        }
        const pays = await Promise.all(visits.map((v) => repos.payments.listByVisit(v.id)));
        const received = pays.flat().reduce((n, x) => n + x.amountPaise, 0);
        const sure = await askConfirm({
          title: `Delete ${p.name} (${p.mrno}) and ${visits.length} visit${visits.length === 1 ? '' : 's'}?`,
          message:
            `This permanently removes the patient and ${visits.length === 1 ? 'the visit' : `all ${visits.length} visits`}` +
            (received > 0 ? `, including ${formatAmount(received)} of recorded payments` : '') +
            `. It cannot be undone. If the visits belong to another patient, move them first (Edit visit → Move). Type the patient's name to confirm.`,
          confirmLabel: 'Delete patient and visits',
          destructive: true,
          typeToConfirm: {
            placeholder: p.name,
            isMatch: (typed) => typed.trim().toLowerCase() === p.name.trim().toLowerCase(),
          },
        });
        if (!sure) return;
        const gone = await patientService.deleteWithVisits(p.id);
        notify.info(`Deleted ${p.name} and ${gone.visits} visit${gone.visits === 1 ? '' : 's'}.`);
        return;
      }
      const confirmed = await askConfirm({
        title: `Permanently delete ${p.name} (${p.mrno})?`,
        message: "This cannot be undone. Type the patient's name to confirm.",
        confirmLabel: 'Delete permanently',
        destructive: true,
        typeToConfirm: {
          placeholder: p.name,
          isMatch: (typed) => typed.trim().toLowerCase() === p.name.trim().toLowerCase(),
        },
      });
      if (!confirmed) return;
      await patientService.hardDelete(p.id);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  const selectCls =
    'h-10 min-h-10 appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] bg-[length:12px] bg-[right_10px_center] bg-no-repeat py-1.5 pl-3 pr-8 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:outline-none focus-visible:border-[var(--teal)] focus-visible:ring-2 focus-visible:ring-[var(--teal)]/20';

  const periodSelectCls = `${selectCls} w-full min-w-0 truncate sm:w-auto`;

  return (
    <div className="space-y-4">
      {/* Redesigned toolbar anchored on FY + Month dropdowns (no duplicating preset strip).
          Desktop collapses onto one row; phones/narrow screens wrap period selectors above Search + Scope + Add. */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Phones: year and month share one row (two equal columns) instead of one row each. */}
        <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <select
            aria-label="Fiscal year"
            className={periodSelectCls}
            style={chipSelectChevron}
            value={month === 'all' ? 'all' : month === 'custom' ? 'custom' : String(fyStartYear)}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'all') {
                setMonth('all');
              } else if (val === 'custom') {
                setMonth('custom');
              } else {
                setFyStartYear(Number(val));
                setMonth('');
              }
            }}
          >
            {[currentFy.startYear, currentFy.startYear - 1, currentFy.startYear - 2].map((y) => {
              const label = fiscalYearOf(new Date(y, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label;
              return (
                <option key={y} value={y}>
                  FY {label}{y === currentFy.startYear ? ' (Current)' : ''}
                </option>
              );
            })}
            <option value="all">All time</option>
            <option value="custom">Custom range…</option>
          </select>

          {month !== 'custom' && month !== 'all' && (
            <select
              aria-label="Period within fiscal year"
              className={periodSelectCls}
              style={chipSelectChevron}
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            >
              <option value="">Full year</option>
              {fyStartYear === currentFy.startYear && <option value="ytd">Year to date</option>}
              {monthsOfFiscalYear(fyStartYear, clinic.fyStartMonth)
                .filter((m) => {
                  if (fyStartYear !== currentFy.startYear) return true;
                  return (
                    m.year < now.getFullYear() ||
                    (m.year === now.getFullYear() && m.month <= now.getMonth() + 1)
                  );
                })
                .map((m) => {
                  const isCurrent =
                    m.year === now.getFullYear() && m.month === now.getMonth() + 1;
                  return (
                    <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                      {monthName(m.month)} {m.year}{isCurrent ? ' (This month)' : ''}
                    </option>
                  );
                })}
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              className="col-span-2 justify-self-start text-xs font-medium text-[var(--teal)] hover:underline sm:col-auto"
              onClick={() => {
                setFyStartYear(currentFy.startYear);
                setMonth(defaultMonth);
              }}
            >
              Reset filters
            </button>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto sm:flex-nowrap">
          <ToolbarSearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search ID, name or phone"
            ariaLabel="Search patients"
            className="min-w-[100px] flex-1 sm:w-52 sm:flex-none"
          />
          <div
            role="group"
            aria-label="Patient filter"
            className="flex h-10 shrink-0 items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-1"
          >
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'mine', label: 'My patients', shortLabel: 'Mine' },
              ] as const
            ).map((c) => (
              <button
                key={c.key}
                type="button"
                aria-pressed={chip === c.key}
                className={`${tapBand5} shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  chip === c.key
                    ? 'bg-[var(--teal)] text-white shadow-sm'
                    : 'text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                }`}
                onClick={() => {
                  setChip(c.key);
                  if (c.key === 'mine') setSeenBy('');
                }}
              >
                {'shortLabel' in c ? (
                  <>
                    <span className="sm:hidden" aria-hidden="true">
                      {c.shortLabel}
                    </span>
                    <span className="sr-only sm:not-sr-only">{c.label}</span>
                  </>
                ) : (
                  c.label
                )}
              </button>
            ))}
          </div>
          {isClinicWideView && seenByOptions.length > 1 && (
            <select
              aria-label="Seen by"
              className={`${selectCls} min-w-0 flex-1 truncate sm:flex-none`}
              style={chipSelectChevron}
              value={seenBy}
              onChange={(e) => {
                setSeenBy(e.target.value);
                if (e.target.value) setChip('all');
              }}
            >
              <option value="">Seen by: anyone</option>
              {seenByOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="h-10 shrink-0 rounded-lg bg-[var(--teal)] px-3 text-xs font-medium text-white hover:bg-[var(--teal-strong)] sm:px-3.5 sm:text-sm"
            onClick={() => setAdding(true)}
          >
            <span className="sm:hidden">+ Add</span>
            <span className="hidden sm:inline">+ Add patient</span>
          </button>
        </div>
      </div>
      {month === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
          <input
            type="date"
            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
            value={customFrom}
            onChange={(e) => setCustomFrom(e.target.value)}
            aria-label="From date"
          />
          <span>–</span>
          <input
            type="date"
            className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
            value={customTo}
            onChange={(e) => setCustomTo(e.target.value)}
            aria-label="To date"
          />
          {!customFrom || !customTo ? (
            <span>Pick a From and To date.</span>
          ) : customFrom > customTo ? (
            <span className="text-[var(--rust)]">From date must be before To date.</span>
          ) : null}
        </div>
      )}

      <ErrorNote message={error} />

      {rows.length === 0 ? (
        <EmptyState
          title={
            q
              ? 'No patients match your search'
              : (all ?? []).filter((p) => !p.deletedAt).length === 0
                ? 'No patients yet'
                : 'No patients were seen in this period'
          }
          hint={
            q
              ? 'Check the spelling, or try the ID or phone number.'
              : (all ?? []).filter((p) => !p.deletedAt).length === 0
                ? 'Add your first patient here, or while you log a visit. A name is enough.'
                : 'Widen the period to see everyone.'
          }
          actions={[
            ...(q ? [{ label: 'Clear search', onClick: () => setQuery('') }] : []),
            ...(!q && all && !all.some((p) => !p.deletedAt) ? [{ label: 'Add patient', onClick: () => setAdding(true) }] : []),
            ...(!q && (all ?? []).some((p) => !p.deletedAt) && month !== ''
              ? [{ label: 'Show full year', onClick: () => setMonth('') }]
              : []),
          ]}
        />
      ) : (
        <>
          {/* Below tab: (744px) — framed card list */}
          <div className="tab:hidden overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {pager.visible.map((p) => (
              <div key={p.id} className="p-4 sm:p-5">
                <PatientCard
                  patient={p}
                  stats={visitStatsByPatient.get(p.id)}
                  billing={billingByPatient.get(p.id)}
                  nextAction={
                    visitStatsByPatient.get(p.id) &&
                      canBill &&
                      !isInpatientVisit(visitStatsByPatient.get(p.id)!.latestVisit) &&
                      canGiveBill(
                        latestState(visitStatsByPatient.get(p.id)!.latestVisit),
                        visitStatsByPatient.get(p.id)!.latestVisit.invoiceId
                      )
                      ? 'invoice'
                      : 'visit'
                  }
                  therapistName={therapistName}
                  onEdit={() => setEditing(p)}
                  onHide={() => void hide(p)}
                  onBook={canBook ? () => setBooking(p) : undefined}
                  onRemind={
                    !p.doNotMessage &&
                      p.phone &&
                      visitStatsByPatient.get(p.id) &&
                      isStale(visitStatsByPatient.get(p.id)!.lastVisitOn)
                      ? () => {
                        void feedbackService
                          .sendReturnReminder(clinic.id, p.name, p.phone, clinic.name)
                          .catch((e) => notify.error(toFriendlyMessage(e)));
                      }
                      : undefined
                  }
                  referringSources={referringSources}
                />
              </div>
            ))}
          </div>

          <div className="hidden tab:block overflow-x-auto rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
            <table className="w-full min-w-[900px] table-fixed divide-y divide-[var(--border)]">
              <colgroup>
                <col className="w-28" />
                <col className="w-56" />
                <col className="w-32" />
                <col className="w-40" />
                <col className="w-32" />
                <col className="w-28" />
                <col className="w-48" />
              </colgroup>
              <thead className="bg-[var(--paper)]">
                <tr>
                  <SortHeader label="Patient ID" k="mrno" sort={sort} />
                  <SortHeader label="Name" k="name" sort={sort} />
                  <th className={th}>Therapist</th>
                  <SortHeader label="Primary condition" k="condition" sort={sort} />
                  <SortHeader label="Last visit" k="lastVisit" sort={sort} firstDir="desc" />
                  <th className={thNum}>Bill</th>
                  <th className={th}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {pager.visible.map((p) => {
                  const stats = visitStatsByPatient.get(p.id);
                  const billing = billingByPatient.get(p.id);
                  const referral = patientReferralLine(p, referringSources);
                  return (
                    <tr key={p.id} className="hover:bg-[var(--paper)]">
                      <td className={td}>
                        {/* No walk-in/auto-MRN pill here — the mobile card
                            never had one (just patientIdentityLine's plain
                            mrno/age/sex), and this table's own referral
                            line right below already says "Walk-in" for the
                            common case where that's also how the patient
                            arrived. Showing both read as the same fact
                            twice, once as a pill and once as text. The
                            auto-vs-hospital MRN distinction is still
                            visible on the patient's own profile — this is
                            a roster-glance row, not the full record. */}
                        <div>{p.mrno}</div>
                        {/* Second line, same pattern as Name's age/sex line
                            below — referral is the one other fact worth a
                            glance at roster level, and pairing it here
                            (rather than a column of its own) keeps every
                            multi-fact cell in this table the same fixed
                            two-line shape. Always shows the actual value
                            (or '—' when nothing's on file). */}
                        <div className="text-xs text-[var(--muted)]">{referral ?? '—'}</div>
                      </td>
                      <td className={`${td} font-display`}>
                        <Link
                          to="/patients/$patientId"
                          params={{ patientId: p.id }}
                          search={{ from: '/patients' }}
                          className="hover:underline"
                        >
                          {p.name}
                        </Link>
                        {(patientAge(p) || p.sex || p.phone) && (
                          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--muted)]">
                            {(patientAge(p) || p.sex) && (
                              <span>
                                {patientAge(p) ?? '-'} / {p.sex ?? '-'}
                              </span>
                            )}
                            {p.phone && (
                              <a href={`tel:${p.phone}`} className="whitespace-nowrap hover:text-[var(--teal)] hover:underline">
                                {p.phone}
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className={td}>
                        {stats?.latestVisit ? (
                          <TherapistPill>
                            {therapistName.get(stats.latestVisit.therapistId) ?? '-'}
                          </TherapistPill>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className={td}>{p.primaryCondition ?? '-'}</td>
                      <td className={`${td} whitespace-nowrap`}>
                        {stats ? (
                          <>
                            <div className="flex items-center gap-1.5">
                              <span className="font-num text-[var(--ink)]">{formatDateDMY(stats.lastVisitOn)}</span>
                              {clinicCareLocations(clinic).length > 1 && (
                                <Pill
                                  tone={
                                    departmentOf(stats.latestVisit) === 'home'
                                      ? 'sky'
                                      : departmentOf(stats.latestVisit) === 'ward'
                                        ? 'plum'
                                        : 'teal'
                                  }
                                >
                                  {DEPARTMENT_LABELS[departmentOf(stats.latestVisit)]}
                                </Pill>
                              )}
                            </div>
                            <div className={cellSub}>
                              {stats.visitCount} visit{stats.visitCount === 1 ? '' : 's'}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-[var(--muted)]">No visits yet</span>
                        )}
                      </td>
                      <td className={`${tdNum} whitespace-nowrap`}>
                        {stats ? (
                          <>
                            <div>{formatAmount(billing?.totalBilledPaise ?? 0)} billed</div>
                            {(billing?.outstandingBalancePaise ?? 0) > 0 && (
                              <div className="mt-0.5 text-xs text-[var(--rust)]">
                                {formatAmount(billing!.outstandingBalancePaise)} due
                              </div>
                            )}
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        {/* Bordered pills, not plain text links — two bare
                            underlined links in the same teal sat flush
                            against each other with nothing marking where
                            one ended and the other began, reading as one
                            run-on "+ Visit Book" phrase. A visible edge
                            per button (same pill shape the phone card
                            already uses for these two) fixes that
                            regardless of color. */}
                        <div className="flex items-center gap-1.5">
                          <Link
                            to="/visits/new"
                            search={{ patientId: p.id, from: '/patients' }}
                            className={pillSmPrimary}
                          >
                            + Visit
                          </Link>
                          {canBook && (
                            <button
                              type="button"
                              className={pillSmAccent}
                              onClick={() => setBooking(p)}
                            >
                              <IconCalendar className="h-3.5 w-3.5" />
                              Book
                            </button>
                          )}
                          {/* Same re-engagement nudge Reports → "Single-visit
                              patients" already offers, surfaced here too so
                              front desk doesn't need a detour through Reports
                              for a patient they're already looking at. Same
                              "stale" threshold as the package follow-up
                              queue (STALE_PACKAGE_DAYS) — no visits yet
                              never qualifies, there's nothing to follow up
                              on. */}
                          {!p.doNotMessage &&
                            p.phone &&
                            stats &&
                            isStale(stats.lastVisitOn) && (
                              <button
                                type="button"
                                className={pillSmNeutral}
                                onClick={() => {
                                  void feedbackService
                                    .sendReturnReminder(clinic.id, p.name, p.phone, clinic.name)
                                    .catch((e) => notify.error(toFriendlyMessage(e)));
                                }}
                              >
                                Remind
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager list={pager} noun="patients" />
        </>
      )}

      {hidden.length > 0 && (
        <div className="mt-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
          <button
            type="button"
            className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
            onClick={() => setShowHidden((s) => !s)}
          >
            <span>Hidden patients ({hidden.length})</span>
            <span className="text-xs text-[var(--muted)]">{showHidden ? 'Collapse' : 'Show'}</span>
          </button>
          {showHidden && (
            // A plain wrapping flex list, not a table — three simple pieces
            // of content per row (name, status pill, two actions) that flow
            // fine at any width, rather than a 3-column table forcing
            // horizontal scroll on a phone. Actions get real padding (not
            // bare text with a small ml-3 gap) so Restore and the
            // destructive Delete permanently aren't easy to mis-tap into
            // each other.
            <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {hidden.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-[var(--paper)]"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm">
                      <span className="font-display">{p.name}</span>{' '}
                      <span className="text-xs text-[var(--muted)]">{p.mrno}</span>
                    </span>
                    <Pill tone="slate">Hidden {p.deletedAt && formatDateDM(p.deletedAt)}</Pill>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button
                      type="button"
                      className="rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--teal)] hover:bg-[var(--teal-light)]"
                      onClick={() => void restore(p)}
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      className="rounded-md px-2.5 py-1.5 text-xs text-[var(--muted)] hover:bg-[var(--rust-light)] hover:text-[var(--rust)]"
                      onClick={() => void hardDelete(p)}
                    >
                      Delete permanently
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <AddPatientSheet
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(created) => {
          setAdding(false);
          setChip('all');
          setQuery(created.name);
          notify.info(`${created.name} added`);
        }}
        onUseExisting={(existing) => {
          setAdding(false);
          setQuery(existing.mrno);
        }}
      />

      {editing && (
        <EditPatientModal
          patient={editing}
          open={true}
          onClose={() => setEditing(null)}
          onSave={() => setEditing(null)}
        />
      )}

      {/* Same sheet as the Schedule page; the therapist who saw them last is
          pre-picked, since front desk usually wants "same as before". */}
      <BookSlotSheet
        isOpen={booking !== null}
        onClose={() => setBooking(null)}
        appointments={appointments ?? []}
        prefilledPatientId={booking?.id}
        prefilledTherapistId={booking ? visitStatsByPatient.get(booking.id)?.latestVisit.therapistId ?? undefined : undefined}
      />
    </div>
  );
}

/** Phone-width row for the patients list — flat inside SectionCard (no nested
 *  box), matching SharedVisitCard: avatar header, full-width wrapped detail
 *  lines, footer with status + primary action. */
function PatientCard({
  patient: p,
  stats,
  billing,
  nextAction,
  therapistName,
  onEdit,
  onHide,
  onBook,
  onRemind,
  referringSources,
}: {
  patient: Patient;
  stats: { lastVisitOn: string; visitCount: number; latestVisit: Visit } | undefined;
  billing: { totalBilledPaise: number; outstandingBalancePaise: number } | undefined;
  nextAction: 'invoice' | 'visit';
  therapistName: Map<string, string>;
  onEdit: () => void;
  onHide: () => void;
  /** Omitted (not just a no-op) when this person can't book, so the button itself doesn't show. */
  onBook?: () => void;
  /** Omitted when the patient isn't stale (no visits, or last one within STALE_PACKAGE_DAYS), has no phone on file,
   *  or asked not to be messaged. */
  onRemind?: () => void;
  referringSources: ReferringSourceItem[];
}) {
  const clinic = useClinic();
  const initials = p.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const therapistLine = stats ? therapistName.get(stats.latestVisit.therapistId) : null;

  return (
    <div className="py-3">
      <div className="flex items-start justify-between gap-2">
        <Link
          to="/patients/$patientId"
          params={{ patientId: p.id }}
          search={{ from: '/patients' }}
          className="flex min-w-0 flex-1 items-start gap-2.5"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-[11px] font-semibold text-[var(--teal)]">
            {initials || '?'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-sm font-medium text-[var(--ink)]">{p.name}</div>
            <div className="text-xs leading-snug text-[var(--muted)]">
              {patientIdentityLine(p.mrno, patientAge(p), p.sex)}
            </div>
          </div>
        </Link>
        <KebabMenu ariaLabel="Patient actions">
          {(close) => (
            <>
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  onEdit();
                }}
              >
                Edit patient
              </button>
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  onHide();
                }}
              >
                Hide patient
              </button>
            </>
          )}
        </KebabMenu>
      </div>

      {(p.phone || p.primaryCondition || therapistLine || patientReferralLine(p, referringSources)) && (
        <div className="mt-1.5 space-y-1">
          {p.phone && (
            <CardDetailRow label="Phone">
              <a href={`tel:${p.phone}`} className="hover:underline">
                {p.phone}
              </a>
            </CardDetailRow>
          )}
          {patientReferralLine(p, referringSources) && (
            <CardDetailRow label="Referral">{patientReferralLine(p, referringSources)}</CardDetailRow>
          )}
          {therapistLine && (
            <CardDetailRow label="Therapist">
              <TherapistPill>{therapistLine}</TherapistPill>
            </CardDetailRow>
          )}
          {p.primaryCondition && (
            <CardDetailRow label="Condition">{p.primaryCondition}</CardDetailRow>
          )}
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--muted)]">
          {stats ? (
            <>
              <span className="font-num text-[var(--ink)]">{formatDateDMY(stats.lastVisitOn)}</span>
              {clinicCareLocations(clinic).length > 1 && (
                <Pill
                  tone={
                    departmentOf(stats.latestVisit) === 'home'
                      ? 'sky'
                      : departmentOf(stats.latestVisit) === 'ward'
                        ? 'plum'
                        : 'teal'
                  }
                >
                  {DEPARTMENT_LABELS[departmentOf(stats.latestVisit)]}
                </Pill>
              )}
              <span>
                {stats.visitCount} visit{stats.visitCount === 1 ? '' : 's'}
              </span>
              <span className="font-num">{formatAmount(billing?.totalBilledPaise ?? 0)} billed</span>
              {(billing?.outstandingBalancePaise ?? 0) > 0 && (
                <span className="font-num text-[var(--rust)]">
                  {formatAmount(billing!.outstandingBalancePaise)} due
                </span>
              )}
            </>
          ) : (
            <span>No visits yet</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {onBook && (
            <button
              type="button"
              className={pillSmAccent}
              onClick={onBook}
            >
              <IconCalendar className="h-3.5 w-3.5" />
              Book
            </button>
          )}
          {onRemind && (
            <button
              type="button"
              className={pillSmNeutral}
              onClick={onRemind}
            >
              Remind
            </button>
          )}
          {nextAction === 'invoice' ? (
            // Opens this patient's visits in the Ledger, where the Invoice action lives.
            <Link to="/ledger" search={{ tab: 'visits', patientId: p.id }} className={pillSmAttention}>
              Needs invoice
            </Link>
          ) : (
            <Link to="/visits/new" search={{ patientId: p.id, from: '/patients' }} className={pillSmPrimary}>
              + Visit
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
