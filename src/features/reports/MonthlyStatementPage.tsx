import { partnerCutLabel } from '@/domain/split';
import { settlementBalance, type SettlementBalance } from '@/domain/partnerSettlement';
import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { dashboardService, reportService, settlementService } from '@/services';
import { partnerName } from '@/domain/paymentMethods';
import { useClinic } from '@/app/clinicContext';
import { formatAmount } from '@/domain/money';
import type { Paise } from '@/domain/money';
import { fiscalYearOf, monthsOfFiscalYear, monthName, formatDateDM, type FyMonth } from '@/domain/fiscalYear';
import { clinicBillingConfig, clinicShareLabels, type SettlementPayment } from '@/domain/types';
import {
  btnPrimary,
  btnSecondary,
  inputCls,
  chipSelect,
  chipSelectChevron as chevron,
  Field,
  RupeeInput,
  SectionCard,
  ErrorNote,
} from '@/components/ui';
import { MonthlyReportTable } from '@/components/MonthlyReportTable';
import { toFriendlyMessage } from '@/lib/errors';
import { useDepartment } from '@/app/DepartmentContext';
import { usePermissions } from '@/app/usePermissions';
import { TherapistEarningsCard } from './TherapistEarningsCard';
import { clinicDepartments, DEPARTMENT_LABELS } from '@/domain/departments';

export function MonthlyStatementPage() {
  const clinic = useClinic();
  const { isAdmin } = usePermissions();
  const { department } = useDepartment();
  const labels = clinicShareLabels(clinic);
  const { partnerSplit, therapistSplit } = clinicBillingConfig(clinic);
  const currentFy = fiscalYearOf(new Date(), clinic.fyStartMonth);
  const [fyStartYear, setFyStartYear] = useState(currentFy.startYear);
  const { currentYear, currentMonth } = useMemo(() => {
    const d = new Date();
    return { currentYear: d.getFullYear(), currentMonth: d.getMonth() + 1 };
  }, []);
  const [month, setMonth] = useState(`${currentYear}-${currentMonth}`);

  const months = useMemo(
    () => monthsOfFiscalYear(fyStartYear, clinic.fyStartMonth),
    [fyStartYear, clinic.fyStartMonth]
  );

  const selected = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    return { year: y, month: m };
  }, [month]);

  const report = useLiveQuery(
    () => reportService.monthly(clinic.id, selected, department),
    [clinic.id, selected.year, selected.month, department]
  );

  const collection = useLiveQuery(
    () => dashboardService.monthlyCollection(clinic.id, selected, undefined, department),
    [clinic.id, selected.year, selected.month, department]
  );

  // A 0% TDS rate leaves the split itself in place, but with nothing
  // actually withheld "Post-Tax" no longer describes the figure.
  const showPostTax = useMemo(
    () => partnerSplit && (report?.total.tdsPaise ?? 0) > 0,
    [partnerSplit, report]
  );

  const clinicDepts = useMemo(() => clinicDepartments(clinic), [clinic]);

  // The partner is settled for the whole month (payments are recorded per month, not per place), so the settlement
  // card reads every place's visits even while the page shows one department, and lists each place's share.
  const multiPlace = clinicDepts.length > 1;
  const allPlacesReport = useLiveQuery(
    () => (partnerSplit && multiPlace ? reportService.monthly(clinic.id, selected) : Promise.resolve(null)),
    [clinic.id, selected.year, selected.month, partnerSplit, multiPlace]
  );
  const allPlacesCollection = useLiveQuery(
    () => (partnerSplit && multiPlace ? dashboardService.monthlyCollection(clinic.id, selected) : Promise.resolve(null)),
    [clinic.id, selected.year, selected.month, partnerSplit, multiPlace]
  );
  const partnerByPlace = useLiveQuery(
    async () =>
      partnerSplit && multiPlace
        ? Promise.all(
            clinicDepts.map(async (d) => ({
              place: d,
              partnerSharePaise: (await reportService.monthly(clinic.id, selected, d)).total.partnerSharePaise,
            }))
          )
        : null,
    [clinic.id, selected.year, selected.month, partnerSplit, multiPlace, clinicDepts.join()]
  );
  const settlementReport = multiPlace ? allPlacesReport : report;
  const settlementCollection = multiPlace ? allPlacesCollection : collection;

  async function downloadCsv() {
    if (!report) return;
    let csv: string;
    if (clinicDepts.length > 1) {
      const departmentSections = await Promise.all(
        clinicDepts.map(async (d) => ({
          label: DEPARTMENT_LABELS[d],
          report: await reportService.monthly(clinic.id, selected, d),
        }))
      );
      const combined = await reportService.monthly(clinic.id, selected);
      csv = reportService.toCsv(report, {
        labels,
        partnerSplit,
        showPostTax: partnerSplit && combined.total.tdsPaise > 0,
        therapistSplit,
        departmentSections,
        allDepartmentsTotal: combined.total,
      });
    } else {
      csv = reportService.toCsv(report, { labels, partnerSplit, showPostTax, therapistSplit });
    }
    const blob = new Blob([csv], {
      type: 'text/csv',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${clinic.invoicePrefix}-report-${selected.year}-${String(selected.month).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[var(--ink)]">
            Monthly statement
          </h2>
          <p className="text-xs text-[var(--muted)]">
            Audited financial breakdown for {monthName(selected.month)} {selected.year}
          </p>
        </div>
        {/* `w-full` on mobile (its own line below the title) vs `sm:w-auto` to sit
            beside the title once there's room. Wraps instead of scrolling
            sideways so the Export buttons are never cut off the edge. */}
        <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <select
            className={chipSelect}
            style={chevron}
            aria-label="Fiscal year"
            value={fyStartYear}
            onChange={(e) => setFyStartYear(Number(e.target.value))}
          >
            {[currentFy.startYear - 2, currentFy.startYear - 1, currentFy.startYear].map((y) => (
              <option key={y} value={y}>
                FY{' '}
                {fiscalYearOf(new Date(y, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label}
              </option>
            ))}
          </select>
          <select
            className={chipSelect}
            style={chevron}
            aria-label="Month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          >
            {months.map((m) => (
              <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                {monthName(m.month)} {m.year}
              </option>
            ))}
          </select>
          <span className="hidden h-5 w-px shrink-0 bg-[var(--border)] sm:block" aria-hidden />
          <button
            type="button"
            className={`${btnSecondary} shrink-0 whitespace-nowrap`}
            onClick={() => void downloadCsv()}
          >
            Export CSV
          </button>
          <Link
            to="/insights/print"
            search={{ year: selected.year, month: selected.month }}
            className={`${btnSecondary} shrink-0 whitespace-nowrap`}
          >
            Export as PDF
          </Link>
        </div>
      </div>

      {/* Executive Monthly KPI Summary Ribbon */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--teal-light)] text-xs font-semibold text-[var(--teal-strong)]">
              📊
            </span>
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              {monthName(selected.month)} {selected.year} Summary
            </span>
          </div>
          <Link
            to="/insights"
            className="text-xs font-medium text-[var(--teal)] hover:underline inline-flex items-center gap-1"
          >
            <span>View historical trends in Trends</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className={`grid grid-cols-2 gap-2.5 sm:gap-3 ${partnerSplit ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
          {/* Card 1: Total Billed */}
          <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
              Total Billed
            </div>
            <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--ink)] truncate">
              {report ? formatAmount(report.total.billPaise) : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
              {report?.total.billedSessionCount ?? 0} billed sessions
            </div>
          </div>

          {/* Card 2, no partner: what was actually received. (With a partner the clinic's share is the figure that matters.) */}
          {!partnerSplit && (
            <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
                Collected
              </div>
              <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--teal-strong)] truncate">
                {collection ? formatAmount(collection.collectedPaise) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
                {collection
                  ? collection.billedPaise > collection.collectedPaise
                    ? `${formatAmount(collection.billedPaise - collection.collectedPaise)} still due`
                    : 'Nothing due'
                  : '—'}
              </div>
            </div>
          )}

          {/* Card 2: Clinic Share (Net) */}
          {partnerSplit && (
            <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
                {showPostTax ? `Post-Tax ${labels.own}` : `${labels.own} Share`}
              </div>
              <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--teal-strong)] truncate">
                {report ? formatAmount(report.total.netPostTaxPaise) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
                {report && (report.total.tdsPaise ?? 0) > 0 ? (
                  <span>TDS: {formatAmount(report.total.tdsPaise)} withheld</span>
                ) : (
                  <span>Net clinic earnings</span>
                )}
              </div>
            </div>
          )}

          {/* Card 3: Partner Share (if applicable) */}
          {partnerSplit && (
            <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
                {labels.partner} Share
              </div>
              <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--ink)] truncate">
                {report ? formatAmount(report.total.partnerSharePaise) : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
                {partnerCutLabel(clinic, department)}
              </div>
            </div>
          )}

          {/* Card 4: Visits & Patients */}
          <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--paper)]/50 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted)] truncate">
              Visits & Patients
            </div>
            <div className="mt-1 font-num text-lg sm:text-xl font-semibold text-[var(--ink)] truncate">
              {report ? `${report.total.visitCount} visits` : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--muted)] truncate">
              {report ? `${report.total.uniquePatients} unique patients` : '—'}
            </div>
          </div>
        </div>
      </div>

      <p className="mb-2 text-xs text-[var(--muted)] sm:hidden">
        Swipe sideways to see more columns.
      </p>
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
        <div className="overflow-x-auto overscroll-x-contain">
          <MonthlyReportTable
            report={report}
            partnerSplit={partnerSplit}
            showPostTax={showPostTax}
            showShared={therapistSplit}
            own={labels.own}
            partner={labels.partner}
            auditLinkMonth={therapistSplit ? selected : undefined}
          />
        </div>
      </div>
      {therapistSplit && (
        <p className="text-xs text-[var(--muted)]">
          Wondering where a Shared or Net figure came from?{' '}
          <Link
            to="/ledger"
            search={{ tab: 'credits', year: selected.year, month: selected.month, bill: 1 }}
            className="font-medium text-[var(--teal)] hover:underline"
          >
            See Credits
          </Link>{' '}
          for this month's per-visit detail.
        </p>
      )}

      <p className="text-xs text-[var(--muted)]">
        Patients = unique patients in the month, not visit count.
        {partnerSplit && (
          <>
            {' '}
            TDS basis for new visits:{' '}
            {clinic.tdsBasis === 'gross_bill'
              ? `${clinic.taxPct}%-of-gross-bill (matches the ${labels.partner} sheet)`
              : `on ${labels.own} share`}
            ; each visit keeps the basis and rates that were active when it was billed.
          </>
        )}
      </p>

      {partnerSplit && (
        <SettlementCard
          clinicId={clinic.id}
          month={selected}
          balance={
            settlementReport && settlementCollection
              ? settlementBalance({
                partnerCollects: Boolean(clinic.partnerCollects),
                totalPartnerSharePaise: settlementReport.total.partnerSharePaise,
                totalPostTaxPaise: settlementReport.total.postTaxPaise,
                visits: settlementCollection.settlementVisits,
              })
              : null
          }
          partnerCollects={Boolean(clinic.partnerCollects)}
          partnerCollectedPaise={settlementCollection?.partnerCollectedPaise ?? 0}
          partnerCollectedVisits={settlementCollection?.partnerCollectedVisitCount ?? 0}
          byPlace={
            partnerByPlace?.map((p) => ({
              label: DEPARTMENT_LABELS[p.place],
              partnerSharePaise: p.partnerSharePaise,
              cut: partnerCutLabel(clinic, p.place),
            })) ?? null
          }
          labels={labels}
          showPostTax={showPostTax}
        />
      )}

      {isAdmin && <TherapistEarningsCard month={selected} />}
    </div>
  );
}

/**
 * A partner hospital rarely pays a month's settlement as one lump sum — an
 * advance plus a final tranche is typical, sometimes with an unrelated
 * deduction explained only in a note on that specific payment. Recording
 * one editable amount/date/notes per month (the old model) forced every
 * later tranche to overwrite the one before it, so a clinic reconciling a
 * month with two real payments had nowhere to keep the first one's own
 * date/note once the second was entered. Each tranche is now its own row;
 * "received" for the month is their sum (settlementService.totalReceived).
 */
function SettlementCard({
  clinicId,
  month,
  balance,
  partnerCollects,
  partnerCollectedPaise,
  partnerCollectedVisits,
  labels,
  showPostTax,
  byPlace,
}: {
  clinicId: string;
  month: FyMonth;
  /** Who owes whom this month, from who actually holds each visit's money. Null while it loads. */
  balance: SettlementBalance | null;
  /** The partner collects patients' payments and owes the clinic its share; otherwise the clinic collects and owes the partner theirs. */
  partnerCollects: boolean;
  partnerCollectedPaise: Paise;
  partnerCollectedVisits: number;
  labels: { own: string; partner: string };
  /** At 0% TDS the expected figure is still the clinic's computed share,
   *  just nothing was actually withheld from it — "Post Tax" would overstate
   *  that. */
  showPostTax: boolean;
  /** Each place's partner share this month, when the clinic sees patients in more than one place. */
  byPlace?: { label: string; partnerSharePaise: Paise; cut: string }[] | null;
}) {
  const payments = useLiveQuery(
    () => settlementService.listPayments(clinicId, month.year, month.month),
    [clinicId, month.year, month.month]
  );
  const [editing, setEditing] = useState<SettlementPayment | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalReceivedPaise = (payments ?? []).reduce((sum, p) => sum + p.amountReceivedPaise, 0);
  // Normally partnerCollects decides the direction; visits settled the other way can flip it.
  const clinicPays = balance ? balance.clinicPays : !partnerCollects;
  const crossing = (balance?.crossVisitCount ?? 0) > 0;
  // Receiving: positive variance = they paid more than expected. Paying: what is still to pay.
  const variancePaise =
    payments && balance ? (clinicPays ? balance.duePaise - totalReceivedPaise : totalReceivedPaise - balance.duePaise) : null;
  const partner = partnerName(useClinic());

  async function remove(id: string) {
    setError(null);
    try {
      await settlementService.deletePayment(id);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }

  return (
    <SectionCard title={`${labels.partner} settlement — ${monthName(month.month)} ${month.year}`}>
      <p className="text-sm text-[var(--muted)]">
        {partnerCollects
          ? `Expected from ${partner} (computed ${showPostTax ? `Post Tax ${labels.own}` : `${labels.own} Share`}):`
          : `${labels.partner} share to pay (computed):`}{' '}
        <span className="font-medium text-[var(--ink)]">
          {balance ? formatAmount(balance.usualPaise) : '—'}
        </span>
      </p>
      {byPlace && byPlace.length > 1 && (
        <p data-testid="settlement-by-place" className="text-xs text-[var(--muted)]">
          All places this month:{' '}
          {byPlace.map((p, i) => (
            <span key={p.label}>
              {i > 0 && ' · '}
              {p.label} <span className="font-num text-[var(--ink)]">{formatAmount(p.partnerSharePaise)}</span> ({p.cut})
            </span>
          ))}
        </p>
      )}
      {partnerCollectedPaise > 0 && (
        <p className="text-sm text-[var(--muted)]">
          Collected by {partner} this month:{' '}
          <span className="font-medium text-[var(--ink)]">{formatAmount(partnerCollectedPaise)}</span> (
          {partnerCollectedVisits} visit{partnerCollectedVisits === 1 ? '' : 's'})
        </p>
      )}
      {balance && crossing && (
        <div data-testid="settlement-net">
          {partnerCollects && (
            <p className="text-sm text-[var(--muted)]">
              Collected at your desk this month:{' '}
              <span className="font-medium text-[var(--ink)]">{formatAmount(balance.crossCollectedPaise)}</span> ({balance.crossVisitCount} visit
              {balance.crossVisitCount === 1 ? '' : 's'})
            </p>
          )}
          <p className="text-sm text-[var(--muted)]">
            Adjustment for {balance.crossVisitCount} visit{balance.crossVisitCount === 1 ? '' : 's'}{' '}
            {partnerCollects ? 'you collected' : `${partner} collected`}:{' '}
            <span className="font-medium text-[var(--ink)]">−{formatAmount(balance.adjustmentPaise)}</span>
          </p>
          <p className="mt-1 text-sm font-medium text-[var(--ink)]">
            {clinicPays ? `Net to pay ${partner}` : `Net due from ${partner}`}: {formatAmount(balance.duePaise)}
          </p>
        </div>
      )}

      {payments && payments.length > 0 && (
        <div className="mt-3 divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
          {payments.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
              <div className="min-w-0">
                <span className="font-medium text-[var(--ink)]">
                  {formatAmount(p.amountReceivedPaise)}
                </span>
                {p.receivedDate && (
                  <span className="ml-2 text-[var(--muted)]">{formatDateDM(p.receivedDate)}</span>
                )}
                {p.notes && <span className="ml-2 truncate text-[var(--muted)]">— {p.notes}</span>}
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--teal)] hover:underline"
                  onClick={() => setEditing(p)}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--rust)] hover:underline"
                  onClick={() => void remove(p.id)}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="mt-3 text-sm font-medium text-[var(--ink)]">
        {clinicPays ? `Total paid to ${partner}` : 'Total received'}: {formatAmount(totalReceivedPaise as Paise)}
      </p>
      {variancePaise != null && (
        <p
          className={`text-sm font-medium ${variancePaise === 0 ? 'text-[var(--moss)]' : 'text-[var(--rust)]'}`}
        >
          {clinicPays ? 'Still to pay' : 'Variance'}:{' '}
          {!clinicPays && variancePaise >= 0 ? '+' : ''}
          {formatAmount(variancePaise as Paise)}
        </p>
      )}

      <div className="mt-3">
        {adding || editing ? (
          <SettlementPaymentForm
            clinicId={clinicId}
            month={month}
            existing={editing}
            paying={clinicPays}
            onDone={() => {
              setAdding(false);
              setEditing(null);
            }}
          />
        ) : (
          <button type="button" className={btnSecondary} onClick={() => setAdding(true)}>
            + Record a payment
          </button>
        )}
      </div>
      <ErrorNote message={error} />
    </SectionCard>
  );
}

/** Add-or-edit form for one settlement tranche — a separate small component
 *  so its own draft state (amount/date/notes being typed) doesn't leak into
 *  SettlementCard's list-rendering state. */
function SettlementPaymentForm({
  clinicId,
  month,
  existing,
  paying,
  onDone,
}: {
  clinicId: string;
  month: FyMonth;
  existing: SettlementPayment | null;
  /** The clinic pays the partner (it collected the patients' money); otherwise the partner pays the clinic. */
  paying: boolean;
  onDone: () => void;
}) {
  const [amountPaise, setAmountPaise] = useState<Paise | null>(existing?.amountReceivedPaise ?? null);
  const [receivedDate, setReceivedDate] = useState(existing?.receivedDate ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const input = {
        amountReceivedPaise: amountPaise ?? 0,
        receivedDate: receivedDate || null,
        notes: notes || null,
      };
      if (existing) {
        await settlementService.editPayment(existing, input);
      } else {
        await settlementService.addPayment(clinicId, month.year, month.month, input);
      }
      onDone();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-md border border-[var(--border)] bg-[var(--paper)] p-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label={paying ? 'Amount paid' : 'Amount received'}>
          <RupeeInput valuePaise={amountPaise} onChange={setAmountPaise} />
        </Field>
        <Field label={paying ? 'Paid on' : 'Received date'}>
          <input
            type="date"
            className={inputCls}
            value={receivedDate}
            onChange={(e) => setReceivedDate(e.target.value)}
          />
        </Field>
        <Field label="Notes">
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" disabled={busy} className={btnPrimary} onClick={() => void submit()}>
          {existing ? 'Save changes' : 'Add payment'}
        </button>
        <button type="button" className={btnSecondary} onClick={onDone}>
          Cancel
        </button>
      </div>
      <ErrorNote message={error} />
    </div>
  );
}
