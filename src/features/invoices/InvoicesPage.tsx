import { useCallback, useMemo, useState } from 'react';
import { canMarkOutstanding, invoiceBalance, invoiceDisplayStatus, invoiceRowStatus } from '@/domain/invoiceStatus';
import { toLocalDateStr } from '@/domain/schedule';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, paymentService, dashboardService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { useDepartment } from '@/app/DepartmentContext';
import { inDepartment, invoiceDepartment } from '@/domain/departments';
import { formatAmount } from '@/domain/money';
import { formatDateDM, currentWeekRange } from '@/domain/fiscalYear';
import { clinicDateOf } from '@/domain/clinicRegion';
import { invoiceModeLabel } from '@/domain/invoicePaymentLedger';
import { type Invoice, type Payment, type PaymentStatus } from '@/domain/types';

const toIsoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

import { DatePresetBar, type DatePreset } from '@/components/DatePresetBar';
import { ToolbarSearchInput } from '@/components/ToolbarControls';
import { remindToPay } from './remindToPay';
import { th, thNum, td, tdNum, btnPrimary, ErrorNote, Pill, SectionCard, KebabMenu, menuItem, filterChip, pillSmPrimary, pillSmAccent, pillSmNeutral } from '@/components/ui';
import { Pager, usePagination } from '@/components/Pager';
import { EmptyState } from '@/components/EmptyState';
import { applySort, byNumber, byString, SortHeader, useSort } from '@/components/sortable';
import { toFriendlyMessage } from '@/lib/errors';
import { TakePaymentDialog } from '@/components/TakePaymentDialog';
import { IssueInvoiceDialog, type IssueInvoiceTarget } from '@/components/IssueInvoiceDialog';

type InvoiceSortKey = 'no' | 'date' | 'patient' | 'total' | 'status';
const INVOICE_COMPARATORS = {
  no: byString<Invoice>((inv) => inv.invoiceNo),
  date: byString<Invoice>((inv) => inv.issuedAt),
  patient: byString<Invoice>((inv) => inv.patientSnapshot.name),
  total: byNumber<Invoice>((inv) => inv.totalPaise),
  status: byString<Invoice>(() => ''),
};

/** `canIssue` false: a plan that no longer issues invoices. Past invoices stay (view, print, collect); nothing new is issued. */
export function InvoicesPage({ canIssue = true }: { canIssue?: boolean } = {}) {
  const clinic = useClinic();
  const { department } = useDepartment();
  const invoices = useLiveQuery(() => repos.invoices.list(clinic.id), [clinic.id]);
  const deptInvoices = useMemo(
    () => (invoices ?? []).filter((inv) => invoiceDepartment(inv) === department),
    [invoices, department]
  );
  const payments = useLiveQuery(() => repos.invoicePayments.list(clinic.id), [clinic.id]);
  // 1.7's needs-receipt queue — same live-query mechanism every other
  // count in the app uses, so it re-runs on any local write or sync pull.
  const needsReceipt = useLiveQuery(
    () => dashboardService.needsReceipt(clinic.id, department),
    [clinic.id, department]
  );
  const [invoicingNeedsReceipt, setInvoicingNeedsReceipt] = useState<IssueInvoiceTarget | null>(
    null
  );
  // Needed to compute each invoice's actual collected-so-far amount — there's
  // no amount column on invoice_payments (see paymentService.invoiceBalance);
  // it's derived by summing the visit-scoped `payments` rows for whichever
  // visit(s) this invoice covers.
  const visits = useLiveQuery(() => repos.visits.list({ clinicId: clinic.id }), [clinic.id]);
  const directPayments = useLiveQuery(() => repos.payments.list(clinic.id), [clinic.id]);
  const patients = useLiveQuery(() => repos.patients.list(clinic.id), [clinic.id]);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [takingPayment, setTakingPayment] = useState<Invoice | null>(null);
  const [from, setFrom] = useState(toIsoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [to, setTo] = useState(toIsoDate(new Date()));
  const [datePreset, setDatePreset] = useState<DatePreset>('month');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'outstanding'>('all');

  function applyDatePreset(preset: DatePreset) {
    setDatePreset(preset);
    const now = new Date();
    if (preset === 'week') {
      const { from: weekFrom, to: weekTo } = currentWeekRange(now);
      setFrom(weekFrom);
      setTo(weekTo);
    } else if (preset === 'month') {
      setFrom(toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
      setTo(toIsoDate(now));
    } else if (preset === 'lastMonth') {
      setFrom(toIsoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setTo(toIsoDate(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else if (preset === 'all') {
      setFrom('');
      setTo('');
    }
  }

  const sort = useSort<InvoiceSortKey>('date', 'desc');

  const statusByInvoiceId = useMemo(
    () => new Map((payments ?? []).map((p) => [p.invoiceId, p.status])),
    [payments]
  );
  // No status row reads as paid, as everywhere else (see invoiceRowStatus).
  // Treating it as outstanding here alone showed "Outstanding" with Take
  // payment, and paying would record the cash twice.
  const invoiceStatus = useCallback(
    (invoiceId: string) => invoiceRowStatus(statusByInvoiceId.get(invoiceId)),
    [statusByInvoiceId]
  );

  /** Every payment behind each invoice, so the list says how it was really paid, not the mode picked at issue. */
  const paymentsByInvoiceId = useMemo(() => {
    const invoiceOf = new Map((visits ?? []).filter((v) => !v.deleted && v.invoiceId).map((v) => [v.id, v.invoiceId!]));
    const map = new Map<string, Payment[]>();
    for (const p of directPayments ?? []) {
      const id = invoiceOf.get(p.visitId);
      if (id) map.set(id, [...(map.get(id) ?? []), p]);
    }
    return map;
  }, [visits, directPayments]);
  const modeOf = (inv: Invoice) =>
    visits === undefined || directPayments === undefined
      ? ''
      : invoiceModeLabel(paymentsByInvoiceId.get(inv.id) ?? [], inv, invoiceStatus(inv.id), clinic);

  const directPaymentByVisitId = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of directPayments ?? []) {
      map.set(p.visitId, (map.get(p.visitId) ?? 0) + p.amountPaise);
    }
    return map;
  }, [directPayments]);

  // Sum of collected `payments` rows across every visit each invoice covers,
  // plus a lookup of one representative visit per invoice (any one will do —
  // TakePaymentDialog's invoice-aware path allocates across all of them, the
  // passed visitId only anchors the dialog to a concrete row).
  const { paidByInvoiceId, sampleVisitIdByInvoiceId, patientIdByInvoiceId } = useMemo(() => {
    const paid = new Map<string, number>();
    const sampleVisit = new Map<string, string>();
    const patientId = new Map<string, string>();
    for (const v of visits ?? []) {
      if (v.deleted || !v.invoiceId) continue;
      paid.set(v.invoiceId, (paid.get(v.invoiceId) ?? 0) + (directPaymentByVisitId.get(v.id) ?? 0));
      if (!sampleVisit.has(v.invoiceId)) sampleVisit.set(v.invoiceId, v.id);
      if (!patientId.has(v.invoiceId)) patientId.set(v.invoiceId, v.patientId);
    }
    return { paidByInvoiceId: paid, sampleVisitIdByInvoiceId: sampleVisit, patientIdByInvoiceId: patientId };
  }, [visits, directPaymentByVisitId]);

  const phoneByPatientId = useMemo(
    () => new Map((patients ?? []).map((p) => [p.id, p.phone])),
    [patients]
  );

  function sendReminder(inv: Invoice, remainingPaise: number) {
    const patientId = patientIdByInvoiceId.get(inv.id);
    const phone = (patientId ? (phoneByPatientId.get(patientId) ?? null) : null) || inv.patientSnapshot?.phone || null;
    
    if (!remindToPay({ clinic, invoice: inv, remainingPaise, phone })) {
      setError('Patient has no phone number on file');
    }
  }

  /**
   * A bill's actions, the same on the phone card and in the table: Take payment (the main one), Send reminder and
   * Print as compact pills, and the rare "Mark outstanding" in the row's ⋮ menu instead of a fourth pill.
   */
  function invoiceActions(inv: Invoice, status: PaymentStatus, isSuperseded: boolean, remainingPaise: number) {
    const open = !isSuperseded && status === 'outstanding';
    const canUndoPaid = canMarkOutstanding(status, paidByInvoiceId.get(inv.id) ?? 0);
    return (
      <>
        {open && sampleVisitIdByInvoiceId.has(inv.id) && (
          <button type="button" className={pillSmPrimary} disabled={busy} onClick={() => setTakingPayment(inv)}>
            Take payment
          </button>
        )}
        {open && !sampleVisitIdByInvoiceId.has(inv.id) && (
          <span className="text-xs text-[var(--muted)]" title="Open the bill and use Change bill, Cancel this bill to clear it">
            Visit removed — void to clear
          </span>
        )}
        {open && (
          <button type="button" className={pillSmAccent} onClick={() => sendReminder(inv, remainingPaise)}>
            Send reminder
          </button>
        )}
        <Link
          to="/invoices/$invoiceId/print"
          params={{ invoiceId: inv.id }}
          search={{ from: '/ledger', tab: 'invoices' }}
          className={pillSmNeutral}
        >
          Print
        </Link>
        {/* Paying goes through Take payment (amount + method, so the cash reaches the Daybook). Only an invoice
            flagged paid with no payment behind it can be flipped back. */}
        {canUndoPaid && (
          <KebabMenu ariaLabel={`More for ${inv.invoiceNo}`}>
            {(close) => (
              <button
                type="button"
                className={menuItem}
                disabled={busy}
                onClick={() => {
                  close();
                  void markOutstanding(inv.id);
                }}
              >
                Mark outstanding
              </button>
            )}
          </KebabMenu>
        )}
      </>
    );
  }

  function balanceFor(inv: Invoice): { paidPaise: number; remainingPaise: number } {
    return invoiceBalance({
      status: invoiceStatus(inv.id),
      totalPaise: inv.totalPaise,
      recordedPaise: paidByInvoiceId.get(inv.id) ?? 0,
    });
  }

  const filteredInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    let filtered = deptInvoices;
    if (from) filtered = filtered.filter((i) => clinicDateOf(i.issuedAt, clinic) >= from);
    if (to) filtered = filtered.filter((i) => clinicDateOf(i.issuedAt, clinic) <= to);
    if (q) {
      filtered = filtered.filter(
        (i) =>
          i.invoiceNo.toLowerCase().includes(q) ||
          i.patientSnapshot.name.toLowerCase().includes(q) ||
          (i.patientSnapshot.mrno ?? '').toLowerCase().includes(q)
      );
    }
    if (statusFilter !== 'all') {
      filtered = filtered.filter((i) => invoiceStatus(i.id) === statusFilter);
    }
    return filtered;
  }, [deptInvoices, from, to, query, statusFilter, invoiceStatus, clinic]);

  const sortedInvoices = useMemo(
    () => applySort(filteredInvoices, INVOICE_COMPARATORS, sort),
    [filteredInvoices, sort]
  );

  const invPager = usePagination(sortedInvoices, `${from}|${to}|${query}|${statusFilter}|${sort.key}|${sort.dir}`, 'invoices');
  const needsReceiptPager = usePagination(needsReceipt ?? [], 'needs-receipt', 'invoices-needs-receipt', 10);

  const supersededInvoiceIds = useMemo(
    () =>
      new Set(
        deptInvoices
          .map((i) => i.supersedesInvoiceId)
          .filter((id): id is string => Boolean(id))
      ),
    [deptInvoices]
  );

  const { totalOutstanding, totalCollected, totalInvoiced, unbilledTotal } = useMemo(() => {
    let outstanding = 0;
    let collected = 0;
    let invoiced = 0;
    for (const inv of filteredInvoices) {
      const status = invoiceStatus(inv.id);
      // A voided or superseded invoice keeps its number but doesn't contribute to active totals.
      if (status === 'void' || supersededInvoiceIds.has(inv.id)) continue;
      invoiced += inv.totalPaise;
      if (status === 'paid') {
        collected += inv.totalPaise;
      } else {
        const paidPaise = paidByInvoiceId.get(inv.id) ?? 0;
        collected += paidPaise;
        outstanding += Math.max(0, inv.totalPaise - paidPaise);
      }
    }

    let unbilled = 0;
    for (const v of visits ?? []) {
      if (v.deleted || v.invoiceId || !inDepartment(department, v)) continue;
      if (from && v.visitDate < from) continue;
      if (to && v.visitDate > to) continue;
      
      const paid = directPaymentByVisitId.get(v.id) ?? 0;
      if (v.actualBillPaise > paid) {
        unbilled += (v.actualBillPaise - paid);
      }
    }

    return { totalOutstanding: outstanding, totalCollected: collected, totalInvoiced: invoiced, unbilledTotal: unbilled };
  }, [filteredInvoices, invoiceStatus, paidByInvoiceId, visits, from, to, directPaymentByVisitId, supersededInvoiceIds, department]);

  // Undo for an invoice flagged paid with no payment behind it. Paying is
  // Take payment, which logs the cash.
  async function markOutstanding(invoiceId: string) {
    setError(null);
    setBusy(true);
    try {
      await paymentService.setStatus(invoiceId, clinic.id, 'outstanding');
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const noneIssued = (invoices?.length ?? 0) === 0;
  const invoicesEmpty = noneIssued ? (
    <EmptyState title="No invoices issued yet" hint={canIssue ? "Issue one from a visit in the Visits tab." : undefined} />
  ) : (
    <EmptyState
      title="No invoices in this date range"
      hint="Invoices exist outside the dates selected."
      actions={[
        ...(datePreset !== 'lastMonth' ? [{ label: 'Show last month', onClick: () => applyDatePreset('lastMonth') }] : []),
        { label: 'Show all time', onClick: () => applyDatePreset('all') },
      ]}
    />
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <DatePresetBar value={datePreset} onChange={applyDatePreset} />
        <div role="group" aria-label="Invoice status" className="hide-scrollbar flex items-center gap-1.5 overflow-x-auto pointer-coarse:pb-1">
          {(
            [
              ['all', 'All'],
              ['outstanding', 'Outstanding'],
              ['paid', 'Paid'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={statusFilter === value}
              onClick={() => setStatusFilter(value)}
              className={filterChip(statusFilter === value)}
            >
              {label}
            </button>
          ))}
        </div>
        {(statusFilter !== 'all' || query) && (
          <button
            type="button"
            className="text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={() => {
              setQuery('');
              setStatusFilter('all');
            }}
          >
            Reset filters
          </button>
        )}
        {datePreset === 'custom' && (
          <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <input
              type="date"
              aria-label="From date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
            />
            <span className="font-medium text-[var(--muted)]">–</span>
            <input
              type="date"
              aria-label="To date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink)] transition-colors hover:border-[var(--muted)] focus:border-[var(--teal)] focus:outline-none focus:ring-2 focus:ring-[var(--teal)]/20"
            />
          </div>
        )}
        <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
          <ToolbarSearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search invoice or patient"
            ariaLabel="Search invoices"
            className="min-w-0 flex-1 sm:w-56 sm:flex-none"
          />
        </div>
      </div>


      <div className="grid grid-cols-2 tab:grid-cols-4 gap-2">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <div className="text-xs text-[var(--muted)]">Invoice Collections</div>
          <div className="text-xl font-display font-semibold text-[var(--ink)]">
            {formatAmount(totalCollected)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <div className="text-xs text-[var(--muted)]">Outstanding Invoices</div>
          <div className="text-xl font-display font-semibold text-[var(--rust)]">
            {formatAmount(totalOutstanding)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <div className="text-xs text-[var(--muted)]">Total Invoiced</div>
          <div className="text-xl font-display font-semibold text-[var(--ink)]">
            {formatAmount(totalInvoiced)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--teal-light)] bg-[var(--teal-light)] px-3 py-2">
          <div className="text-xs text-[var(--teal-strong)]">Unbilled Visits</div>
          <div className="text-xl font-display font-semibold text-[var(--teal-strong)]">
            {formatAmount(unbilledTotal)}
          </div>
        </div>
      </div>

      {canIssue && needsReceipt && needsReceipt.length > 0 && (
        <SectionCard title={`Needs receipt (${needsReceipt.length})`}>
          <div className="space-y-2">
            <p className="text-xs text-[var(--muted)]">
              Collected but never invoiced — these visits are settled with the patient but have no
              receipt on file.
            </p>
            {/* Below tab: — same boxed-card treatment the Invoices table below
                uses, instead of forcing this 5-column table (including the
                primary "Issue invoice" button) to scroll sideways on a
                phone. */}
            <div className="tab:hidden space-y-2">
              {needsReceiptPager.visible.map((row) => (
                <div
                  key={row.visitId}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display text-sm font-medium text-[var(--ink)]">
                        {row.patientName}{' '}
                        <span className="text-xs font-normal text-[var(--muted)]">{row.mrno}</span>
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        {row.serviceName} · {formatDateDM(row.visitDate)}
                      </div>
                    </div>
                    <span className="font-num shrink-0 text-sm font-medium text-[var(--ink)]">
                      {formatAmount(row.collectedPaise)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`${btnPrimary} mt-3 w-full`}
                    onClick={() =>
                      setInvoicingNeedsReceipt({
                        visitId: row.visitId,
                        patientId: row.patientId,
                        patientLabel: row.patientName,
                        serviceLabel: row.serviceName,
                        isPackage: false,
                        alreadyCollected: true,
                      })
                    }
                  >
                    Give bill
                  </button>
                </div>
              ))}
            </div>

            <div className="hidden tab:block overflow-x-auto">
              <table className="w-full min-w-[700px] table-fixed text-sm">
                <colgroup>
                  <col className="w-24" />
                  <col className="w-56" />
                  <col className="w-48" />
                  <col className="w-32" />
                  <col className="w-28" />
                </colgroup>
                <thead>
                  <tr className="border-b border-[var(--border)]">
                    <th className={th}>Date</th>
                    <th className={th}>Patient</th>
                    <th className={th}>Service</th>
                    <th className={thNum}>Collected</th>
                    <th className={`${th} text-right`}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {needsReceiptPager.visible.map((row) => (
                    <tr key={row.visitId} className="hover:bg-[var(--paper)]">
                      <td className={td}>{formatDateDM(row.visitDate)}</td>
                      <td className={`${td} font-display`}>
                        {row.patientName}{' '}
                        <span className="text-xs text-[var(--muted)]">{row.mrno}</span>
                      </td>
                      <td className={td}>{row.serviceName}</td>
                      <td className={tdNum}>{formatAmount(row.collectedPaise)}</td>
                      <td className={`${td} text-right`}>
                        <button
                          type="button"
                          className={`${btnPrimary} py-1.5 min-h-0 text-xs`}
                          onClick={() =>
                            setInvoicingNeedsReceipt({
                              visitId: row.visitId,
                              patientId: row.patientId,
                              patientLabel: row.patientName,
                              serviceLabel: row.serviceName,
                              isPackage: false,
                              alreadyCollected: true,
                            })
                          }
                        >
                          Give bill
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager list={needsReceiptPager} noun="visits" />
          </div>
        </SectionCard>
      )}

      <SectionCard title="Invoices">
        <div className="space-y-4">
          {/* Below tab: — same boxed-card treatment Today's visits, Patients,
              and Packages use, instead of forcing this 8-column table to
              scroll sideways on a phone. */}
          <div className="tab:hidden space-y-2">
            {invPager.visible.map((inv) => {
              const isSuperseded = supersededInvoiceIds.has(inv.id);
              const status = invoiceStatus(inv.id);
              const { paidPaise, remainingPaise } = balanceFor(inv);
              const display = invoiceDisplayStatus({ isSuperseded, status, paidPaise });
              const isPartial = display.isPartial;
              const initials = inv.patientSnapshot.name
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() ?? '')
                .join('');
              return (
                <div
                  key={inv.id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] font-display text-xs font-semibold text-[var(--teal)]">
                      {initials || '?'}
                    </div>
                    <div className="min-w-0">
                      <div className="font-display text-sm font-medium text-[var(--ink)]">
                        {inv.patientSnapshot.name}
                      </div>
                      <div className="text-xs text-[var(--muted)]">{inv.patientSnapshot.mrno}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Pill tone="slate">{inv.invoiceNo}</Pill>
                    <Pill tone="slate">{formatDateDM(clinicDateOf(inv.issuedAt, clinic))}</Pill>
                    {!['', '—'].includes(modeOf(inv)) && <Pill tone="slate">{modeOf(inv)}</Pill>}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-num text-sm font-medium text-[var(--ink)]">
                        {formatAmount(inv.totalPaise)}
                      </span>
                      <Pill tone={display.tone}>{display.label}</Pill>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {invoiceActions(inv, status, isSuperseded, remainingPaise)}
                    </div>
                  </div>
                  {isPartial && (
                    <p className="mt-1.5 text-xs text-[var(--muted)]">
                      {formatAmount(paidPaise)} collected · {formatAmount(remainingPaise)} due
                    </p>
                  )}
                </div>
              );
            })}
            {sortedInvoices.length === 0 && invoicesEmpty}
          </div>

          <div className="hidden tab:block overflow-x-auto">
            <table className="w-full min-w-[892px] table-fixed text-sm">
              <colgroup>
                <col className="w-32" />
                <col className="w-24" />
                <col className="w-48" />
                <col className="w-28" />
                <col className="w-32" />
                <col className="w-36" />
                <col className="w-52" />
              </colgroup>
              <thead>
                <tr className="border-b border-[var(--border)]">
                  <SortHeader label="Invoice No" k="no" sort={sort} firstDir="desc" />
                  <SortHeader label="Date" k="date" sort={sort} firstDir="desc" />
                  <SortHeader label="Patient" k="patient" sort={sort} />
                  <SortHeader label="Total" k="total" sort={sort} numeric firstDir="desc" />
                  <th className={th}>Paid by</th>
                  <SortHeader label="Status" k="status" sort={sort} />
                  <th className={`${th} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {invPager.visible.map((inv) => {
                  const isSuperseded = supersededInvoiceIds.has(inv.id);
                  const status = invoiceStatus(inv.id);
                  const { paidPaise, remainingPaise } = balanceFor(inv);
                  const display = invoiceDisplayStatus({ isSuperseded, status, paidPaise });
                  const isPartial = display.isPartial;
                  return (
                    <tr key={inv.id} className="hover:bg-[var(--paper)]">
                      <td className={`${td} font-medium`}>{inv.invoiceNo}</td>
                      <td className={td}>{formatDateDM(clinicDateOf(inv.issuedAt, clinic))}</td>
                      <td className={td}>
                        <div className="font-display truncate" title={inv.patientSnapshot.name}>
                          {inv.patientSnapshot.name}
                        </div>
                        <div className="text-xs text-[var(--muted)]">{inv.patientSnapshot.mrno}</div>
                      </td>
                      <td className={tdNum}>{formatAmount(inv.totalPaise)}</td>
                      <td className={`${td} whitespace-normal break-words`}>{modeOf(inv)}</td>
                      <td className={td}>
                        <Pill tone={display.tone}>{display.label}</Pill>
                        {isPartial && (
                          <div className="mt-1 text-xs text-[var(--muted)]">
                            {formatAmount(paidPaise)} of {formatAmount(inv.totalPaise)} ·{' '}
                            {formatAmount(remainingPaise)} due
                          </div>
                        )}
                      </td>
                      <td className={td}>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {invoiceActions(inv, status, isSuperseded, remainingPaise)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {invoices !== undefined && sortedInvoices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-3">
                      {invoicesEmpty}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pager list={invPager} noun="invoices" />
          {error && <ErrorNote message={error} />}
          <p className="text-xs text-[var(--muted)]">
            Issued invoices are immutable; numbering is sequential per fiscal year and gap-free.
            Payment status is tracked separately and doesn't affect the invoice itself.
          </p>
        </div>
      </SectionCard>
      {takingPayment && (
        <TakePaymentDialog
          clinicId={clinic.id}
          visitId={sampleVisitIdByInvoiceId.get(takingPayment.id) ?? ''}
          invoiceId={takingPayment.id}
          amountPaise={takingPayment.totalPaise}
          visitDate={toLocalDateStr(new Date())}
          patientLabel={takingPayment.patientSnapshot.name}
          mrno={takingPayment.patientSnapshot.mrno}
          patientId={patientIdByInvoiceId.get(takingPayment.id)}
          onClose={() => setTakingPayment(null)}
        />
      )}
      {invoicingNeedsReceipt && (
        <IssueInvoiceDialog
          clinicId={clinic.id}
          target={invoicingNeedsReceipt}
          onClose={() => setInvoicingNeedsReceipt(null)}
          returnTo="/ledger"
        />
      )}
    </div>
  );
}
