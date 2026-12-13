import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { clinicCurrencyCode, clinicToday, isGstIndia } from '@/domain/clinicRegion';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_MODE_LABELS,
  expenseModesFor,
  isEquipmentExpense,
  monthlyPnl,
  pnlCsv,
  withheldTaxPaise,
  type ClinicExpense,
  type ExpenseCategory,
  type ExpenseMode,
  type OpenPnlPayMode,
} from '@/domain/expenses';
import { fiscalYearOf, formatDateDMY, monthName, monthsOfFiscalYear, type FyMonth } from '@/domain/fiscalYear';
import { formatAmount, type Paise } from '@/domain/money';
import { clinicBillingConfig } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { downloadFile } from '@/lib/pdfShare';
import { dashboardService, expenseService, reportService, therapistPayService } from '@/services';
import {
  btnPrimary,
  btnSecondary,
  chipSelect,
  chipSelectChevron as chevron,
  ErrorNote,
  Field,
  inputCls,
  pillSmDanger,
  pillSmNeutral,
  RupeeInput,
  SectionCard,
  segOption,
  segTrack,
} from '@/components/ui';
import { useInFlight } from './useInFlight';
import { formatMonthPickerLabel, useCompactMonth } from './useCompactMonth';

const signed = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/**
 * Numbers › Expenses & P&L (HR Phase 1, Clinic+ with `clinics.hr_enabled`).
 * Server-only: expenses are never cached in Dexie or backup exports.
 * Admin sees the Monthly P&L card (with Provisional vs Paid-so-far toggle on open months) and CSV export;
 * Operations Manager records and lists expenses only (bottom-line Operating net stays Admin-only).
 */
export function ExpensesPage({
  selectedMonth,
  onSelectMonth,
  hidePeriodControls = false,
}: {
  selectedMonth?: FyMonth;
  onSelectMonth?: (m: FyMonth) => void;
  hidePeriodControls?: boolean;
} = {}) {
  const clinic = useClinic();
  const compactMonth = useCompactMonth();
  const { canManageHr, canViewPnl } = usePermissions();
  const india = isGstIndia(clinic);
  const { partnerSplit } = clinicBillingConfig(clinic);

  const today = clinicToday(clinic);
  const now = useMemo(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }), [today]);
  const currentFy = fiscalYearOf(new Date(now.year, now.month - 1, 1), clinic.fyStartMonth);
  const initial = selectedMonth ?? now;

  const [fyStartYear, setFyStartYear] = useState(
    fiscalYearOf(new Date(initial.year, initial.month - 1, 1), clinic.fyStartMonth).startYear
  );
  const [month, setMonth] = useState(`${initial.year}-${initial.month}`);

  useEffect(() => {
    if (!selectedMonth) return;
    setFyStartYear(fiscalYearOf(new Date(selectedMonth.year, selectedMonth.month - 1, 1), clinic.fyStartMonth).startYear);
    setMonth(`${selectedMonth.year}-${selectedMonth.month}`);
  }, [selectedMonth?.year, selectedMonth?.month, clinic.fyStartMonth]); // eslint-disable-line react-hooks/exhaustive-deps
  const [openPayMode, setOpenPayMode] = useState<OpenPnlPayMode>('provisional');
  const [includeWithheldTax, setIncludeWithheldTax] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | 'all'>('all');
  const [rev, setRev] = useState(0);
  const refresh = () => setRev((n) => n + 1);

  // Add / Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expenseDate, setExpenseDate] = useState(today);
  const [category, setCategory] = useState<ExpenseCategory>('supplies');
  const [amountPaise, setAmountPaise] = useState<Paise | null>(null);
  const [vendor, setVendor] = useState('');
  const [paymentMode, setPaymentMode] = useState<ExpenseMode | ''>('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const { busy, run } = useInFlight();

  const months = useMemo(
    () => monthsOfFiscalYear(fyStartYear, clinic.fyStartMonth),
    [fyStartYear, clinic.fyStartMonth]
  );
  const selected: FyMonth = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    return { year: y, month: m };
  }, [month]);

  const prevMonth: FyMonth = useMemo(
    () => (selected.month === 1 ? { year: selected.year - 1, month: 12 } : { year: selected.year, month: selected.month - 1 }),
    [selected.year, selected.month]
  );

  function selectMonth(next: FyMonth) {
    setFyStartYear(fiscalYearOf(new Date(next.year, next.month - 1, 1), clinic.fyStartMonth).startYear);
    setMonth(`${next.year}-${next.month}`);
    onSelectMonth?.(next);
  }

  function changeFy(startYear: number) {
    setFyStartYear(startYear);
    const inYear = monthsOfFiscalYear(startYear, clinic.fyStartMonth);
    const started = inYear.filter((m) => m.year < now.year || (m.year === now.year && m.month <= now.month));
    const pick = started[started.length - 1] ?? inYear[0];
    setMonth(`${pick.year}-${pick.month}`);
    onSelectMonth?.(pick);
  }

  const loaded = useLiveQuery(
    () => {
      if (!canManageHr) return Promise.resolve(null);
      return Promise.all([
        expenseService.listMonth(clinic.id, selected.year, selected.month),
        expenseService.listMonth(clinic.id, prevMonth.year, prevMonth.month),
        canViewPnl ? reportService.monthly(clinic.id, selected) : Promise.resolve(null),
        canViewPnl ? dashboardService.monthlyCollection(clinic.id, selected) : Promise.resolve(null),
        canViewPnl ? therapistPayService.earnings(clinic.id, selected.year, selected.month) : Promise.resolve(null),
        canViewPnl ? therapistPayService.monthStatus(clinic.id, selected.year, selected.month) : Promise.resolve(null),
      ]).then(
        async ([expenses, prevExpenses, monthly, collection, earnings, status]) => {
          const locked = status?.status === 'locked';
          const drift =
            canViewPnl && locked && therapistPayService.diffAgainstSnapshot
              ? await therapistPayService.diffAgainstSnapshot(clinic.id, selected.year, selected.month)
              : [];
          return {
            expenses,
            prevRecurring: prevExpenses.filter((e) => !e.deleted && !isEquipmentExpense(e)),
            monthly,
            collection,
            earnings,
            locked,
            drift,
            error: null as string | null,
          };
        },
        (e: unknown) => ({
          expenses: [] as ClinicExpense[],
          prevRecurring: [] as ClinicExpense[],
          monthly: null,
          collection: null,
          earnings: null,
          locked: false,
          drift: [],
          error: toFriendlyMessage(e),
        })
      );
    },
    [clinic.id, selected.year, selected.month, prevMonth.year, prevMonth.month, canManageHr, canViewPnl, rev]
  );

  const pnl = useMemo(() => {
    if (!canViewPnl || !loaded || !loaded.monthly || !loaded.earnings) return null;
    const accrued = loaded.earnings.reduce((s, r) => s + r.totalPaise, 0) as Paise;
    const paid = loaded.earnings.reduce((s, r) => s + r.paidPaise, 0) as Paise;
    const withheld = withheldTaxPaise(loaded.earnings);
    return monthlyPnl({
      revenuePaise: loaded.monthly.total.clinicSharePaise,
      grossBilledPaise: loaded.monthly.total.billPaise,
      tdsPaise: loaded.monthly.total.tdsPaise,
      hasPartner: partnerSplit,
      locked: loaded.locked,
      therapistPayAccruedPaise: accrued,
      therapistPayPaidPaise: paid,
      therapistWithheldTaxPaise: withheld,
      includeWithheldTax,
      openPayMode,
      expenses: loaded.expenses,
    });
  }, [canViewPnl, loaded, partnerSplit, openPayMode, includeWithheldTax]);

  if (!canManageHr) {
    return (
      <p className="text-sm text-[var(--muted)]">
        Expenses &amp; P&amp;L is available on Clinic+ when HR &amp; Expenses is enabled in Settings.
      </p>
    );
  }

  const expenses = loaded?.expenses ?? [];
  const filtered = categoryFilter === 'all' ? expenses : expenses.filter((e) => e.category === categoryFilter);

  function resetForm() {
    setEditingId(null);
    setExpenseDate(today);
    setCategory('supplies');
    setAmountPaise(null);
    setVendor('');
    setPaymentMode('');
    setNote('');
    setFormError(null);
  }

  function startEdit(e: ClinicExpense) {
    setEditingId(e.id);
    setExpenseDate(e.expenseDate);
    setCategory(e.category);
    setAmountPaise(e.amountPaise);
    setVendor(e.vendor ?? '');
    setPaymentMode(e.paymentMode ?? '');
    setNote(e.note ?? '');
    setFormError(null);
  }

  const submitExpense = () =>
    run(async () => {
      setFormError(null);
      try {
        await expenseService.save(clinic.id, {
          id: editingId ?? undefined,
          expenseDate,
          category,
          amountPaise: (amountPaise ?? 0) as Paise,
          vendor,
          paymentMode: paymentMode || null,
          note,
        });
        resetForm();
        refresh();
      } catch (e) {
        setFormError(toFriendlyMessage(e));
      }
    });

  async function removeExpense(e: ClinicExpense) {
    const ok = await askConfirm({
      title: 'Remove this expense?',
      message: `${EXPENSE_CATEGORY_LABELS[e.category]} (${formatAmount(e.amountPaise)}) will be removed from ${monthName(selected.month)} ${selected.year}.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    setFormError(null);
    try {
      await expenseService.remove(e.id);
      if (editingId === e.id) resetForm();
      refresh();
    } catch (err) {
      setFormError(toFriendlyMessage(err));
    }
  }

  const copyFromPrevMonth = () =>
    run(async () => {
      const items = loaded?.prevRecurring ?? [];
      if (items.length === 0) return;
      const ok = await askConfirm({
        title: `Copy ${items.length} operating expense${items.length === 1 ? '' : 's'} from ${monthName(prevMonth.month)}?`,
        message: `Copies non-equipment expenses (such as rent, utilities and supplies) into ${monthName(selected.month)} ${selected.year}. You can edit or remove any item afterwards.`,
        confirmLabel: 'Copy expenses',
      });
      if (!ok) return;
      setFormError(null);
      const daysInTarget = new Date(selected.year, selected.month, 0).getDate();
      const ym = `${selected.year}-${String(selected.month).padStart(2, '0')}`;
      try {
        for (const item of items) {
          const origDay = Number(item.expenseDate.slice(8, 10)) || 1;
          const clampedDay = String(Math.min(origDay, daysInTarget)).padStart(2, '0');
          await expenseService.save(clinic.id, {
            expenseDate: `${ym}-${clampedDay}`,
            category: item.category,
            amountPaise: item.amountPaise,
            vendor: item.vendor,
            paymentMode: item.paymentMode,
            note: item.note,
          });
        }
        refresh();
      } catch (e) {
        setFormError(toFriendlyMessage(e));
      }
    });

  function exportPnlCsv() {
    if (!pnl) return;
    const csv = pnlCsv({
      year: selected.year,
      month: selected.month,
      currency: clinicCurrencyCode(clinic),
      pnl,
      expenses,
    });
    downloadFile(
      new File([csv], `pnl-${selected.year}-${String(selected.month).padStart(2, '0')}.csv`, { type: 'text/csv' })
    );
  }

  return (
    <div className="space-y-4">
      {!hidePeriodControls && (
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="sr-only">Expenses &amp; P&amp;L</h2>
            <p className="text-sm font-medium text-[var(--ink)]">
              {monthName(selected.month)} {selected.year}
            </p>
            <p className="text-xs text-[var(--muted)]">Online-only · Never stored offline</p>
          </div>
          <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select
              className={chipSelect}
              style={chevron}
              aria-label="Fiscal year"
              value={fyStartYear}
              onChange={(e) => changeFy(Number(e.target.value))}
            >
              {[currentFy.startYear - 2, currentFy.startYear - 1, currentFy.startYear].map((y) => (
                <option key={y} value={y}>
                  FY {fiscalYearOf(new Date(y, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label}
                </option>
              ))}
            </select>
            <select
              className={chipSelect}
              style={chevron}
              aria-label="Month"
              value={month}
              onChange={(e) => {
                const [y, m] = e.target.value.split('-').map(Number);
                selectMonth({ year: y, month: m });
              }}
            >
              {months.map((m) => (
                <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                  {formatMonthPickerLabel(m, compactMonth)}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {loaded?.error && <ErrorNote message={loaded.error} />}

      {/* Admin-only Monthly P&L summary card */}
      {canViewPnl && pnl && (
        <SectionCard
          title={`Monthly P&L — ${monthName(selected.month)} ${selected.year}`}
          action={
            <button type="button" className={btnSecondary} onClick={exportPnlCsv}>
              Export P&amp;L (CSV)
            </button>
          }
        >
          <div data-testid="monthly-pnl-card" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-[var(--muted)]">
                Indicative figures only — not statutory accounting (no depreciation or tax).
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {(loaded?.locked || openPayMode === 'provisional') && (
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={includeWithheldTax}
                      onChange={(e) => setIncludeWithheldTax(e.target.checked)}
                      className="h-4 w-4 rounded accent-[var(--teal)]"
                    />
                    <span>
                      Include withheld TDS &amp; PT
                      {pnl.withheldTaxPaise > 0 ? ` (+${formatAmount(pnl.withheldTaxPaise)})` : ''}
                    </span>
                  </label>
                )}
                {!loaded?.locked && (
                  <div className={segTrack} role="group" aria-label="Open month therapist pay mode">
                    <button
                      type="button"
                      aria-pressed={openPayMode === 'provisional'}
                      onClick={() => setOpenPayMode('provisional')}
                      className={segOption(openPayMode === 'provisional')}
                    >
                      Provisional pay
                    </button>
                    <button
                      type="button"
                      aria-pressed={openPayMode === 'paid'}
                      onClick={() => setOpenPayMode('paid')}
                      className={segOption(openPayMode === 'paid')}
                    >
                      Paid so far
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <Link
                to="/insights"
                search={{ tab: 'monthly', year: selected.year, month: selected.month }}
                className="block rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3 transition-colors hover:border-[var(--teal)]"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <span>{pnl.revenueLabel}</span>
                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--teal)]">Statement</span>
                </div>
                <div className="mt-1 font-num text-base font-semibold text-[var(--ink)]">
                  {formatAmount(pnl.revenuePaise)}
                </div>
                <div className="mt-0.5 text-xs text-[var(--muted)]">
                  {partnerSplit
                    ? `After partner share · Gross ${formatAmount(pnl.grossBilledPaise)}${pnl.tdsPaise > 0 ? ` · TDS ${formatAmount(pnl.tdsPaise)}` : ''}`
                    : 'Total billed after discounts'}
                </div>
                {!clinic.partnerCollects && loaded?.collection && (
                  <div className="mt-1 text-[11px] text-[var(--muted)]" data-testid="pnl-collection-cue">
                    Collected {formatAmount(loaded.collection.collectedPaise)}
                    {loaded.collection.billedPaise > loaded.collection.collectedPaise
                      ? ` · ${formatAmount(loaded.collection.billedPaise - loaded.collection.collectedPaise)} uncollected`
                      : ' · All collected'}
                  </div>
                )}
              </Link>

              <Link
                to="/insights"
                search={{ tab: 'payouts', section: 'therapists', year: selected.year, month: selected.month }}
                className="block rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3 transition-colors hover:border-[var(--teal)]"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <span>− Therapist pay</span>
                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--teal)]">{loaded?.locked ? 'Payouts' : 'Lock pay'}</span>
                </div>
                <div className="mt-1 font-num text-base font-semibold text-[var(--ink)]">
                  {formatAmount(pnl.therapistPayPaise)}
                </div>
                <div className="mt-0.5 text-xs text-[var(--muted)]">
                  {pnl.statusLabel}
                  {pnl.withheldTaxIncluded ? ` · incl. ${formatAmount(pnl.withheldTaxAppliedPaise)} TDS/PT` : ''}
                </div>
              </Link>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
                <div className="text-xs text-[var(--muted)]">− Operating expenses</div>
                <div className="mt-1 font-num text-base font-semibold text-[var(--ink)]">
                  {formatAmount(pnl.operatingExpensesPaise)}
                </div>
                <div className="mt-0.5 text-xs text-[var(--muted)]">
                  {pnl.operatingCount} item{pnl.operatingCount === 1 ? '' : 's'} (excl. equipment)
                </div>
              </div>

              <div className="rounded-xl border border-[var(--teal)]/30 bg-[var(--teal-soft,var(--paper))] p-3">
                <div className="text-xs font-medium text-[var(--teal-strong)]">= Operating net</div>
                <div className="mt-1 font-num text-base font-semibold text-[var(--teal-strong)]" data-testid="pnl-operating-net">
                  {signed(pnl.operatingNetPaise)}
                </div>
                <div className="mt-0.5 text-xs text-[var(--muted)]">
                  {pnl.revenuePaise > 0
                    ? `${Math.round((pnl.operatingNetPaise / pnl.revenuePaise) * 1000) / 10}% of ${pnl.revenueLabel.toLowerCase()}`
                    : 'No revenue logged'}
                </div>
              </div>
            </div>

            {pnl.equipmentExpensesPaise > 0 && (
              <div
                data-testid="pnl-equipment-row"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3 py-2 text-xs"
              >
                <span className="text-[var(--ink)]">
                  Equipment purchases (separate):{' '}
                  <strong className="font-num">{formatAmount(pnl.equipmentExpensesPaise)}</strong>
                </span>
                <span className="text-[var(--muted)]">
                  Indicative net after equipment:{' '}
                  <strong className="font-num text-[var(--ink)]">{signed(pnl.netAfterEquipmentPaise)}</strong>
                </span>
              </div>
            )}
            {loaded?.locked && loaded.drift.length > 0 && (
              <p className="text-xs text-[var(--rust)]" data-testid="pnl-lock-drift">
                Visits changed since pay was locked ({loaded.drift.map((d) => d.name).join(', ')}) — Revenue is live while Therapist pay uses the locked snapshot.
              </p>
            )}
          </div>
        </SectionCard>
      )}

      {/* Record expense + Expenses list (visible to both Admin and Operations Manager) */}
      <div className="grid grid-cols-1 gap-4 desktop:grid-cols-3">
        <SectionCard title={editingId ? 'Edit expense' : 'Record expense'}>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Date">
                <input
                  type="date"
                  className={inputCls}
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field label="Amount">
                <RupeeInput valuePaise={amountPaise} onChange={setAmountPaise} disabled={busy} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Category">
                  <select
                    className={inputCls}
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    disabled={busy}
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {EXPENSE_CATEGORY_LABELS[c]}
                        {c === 'equipment' ? ' (shown separately on P&L)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Vendor (optional)">
                  <input
                    type="text"
                    className={inputCls}
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder="e.g. Landlord, PhysioMart"
                    disabled={busy}
                  />
                </Field>
              </div>
              <Field label="Mode (optional)">
                <select
                  className={inputCls}
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as ExpenseMode | '')}
                  disabled={busy}
                >
                  <option value="">—</option>
                  {expenseModesFor(india).map((m) => (
                    <option key={m} value={m}>
                      {EXPENSE_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Note (optional)">
                <input
                  type="text"
                  className={inputCls}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note"
                  disabled={busy}
                />
              </Field>
            </div>
            <ErrorNote message={formError} />
            <div className="flex gap-2">
              <button type="button" className={btnPrimary} onClick={() => void submitExpense()} disabled={busy}>
                {busy ? 'Saving…' : editingId ? 'Save expense' : 'Add expense'}
              </button>
              {editingId && (
                <button type="button" className={btnSecondary} onClick={resetForm} disabled={busy}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        </SectionCard>

        <div className="desktop:col-span-2">
          <SectionCard
            title={`Expenses — ${monthName(selected.month)} ${selected.year}`}
            action={
              <select
                className={chipSelect}
                style={chevron}
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as ExpenseCategory | 'all')}
              >
                <option value="all">All categories</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {EXPENSE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            }
          >
            {loaded === undefined ? (
              <p className="py-4 text-sm text-[var(--muted)]">Loading…</p>
            ) : filtered.length === 0 ? (
              <div className="space-y-2 py-4">
                <p className="text-sm text-[var(--muted)]">No expenses recorded for this month.</p>
                {expenses.length === 0 && (loaded?.prevRecurring.length ?? 0) > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void copyFromPrevMonth()}
                    className={btnSecondary}
                  >
                    Copy {loaded!.prevRecurring.length} operating expense{loaded!.prevRecurring.length === 1 ? '' : 's'} from {monthName(prevMonth.month)}
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)] text-sm" data-testid="expenses-list">
                {filtered.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[var(--ink)]">{EXPENSE_CATEGORY_LABELS[e.category]}</span>
                        {isEquipmentExpense(e) && (
                          <span className="rounded-full border border-[var(--border)] bg-[var(--paper)] px-2 py-0.5 text-xs text-[var(--muted)]">
                            Equipment
                          </span>
                        )}
                        {e.vendor && <span className="text-xs text-[var(--muted)]">· {e.vendor}</span>}
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        {formatDateDMY(e.expenseDate)}
                        {e.paymentMode ? ` · ${EXPENSE_MODE_LABELS[e.paymentMode]}` : ''}
                        {e.note ? ` · ${e.note}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-num font-semibold text-[var(--ink)]">{formatAmount(e.amountPaise)}</span>
                      <button
                        type="button"
                        className={pillSmNeutral}
                        onClick={() => startEdit(e)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={pillSmDanger}
                        onClick={() => void removeExpense(e)}
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
