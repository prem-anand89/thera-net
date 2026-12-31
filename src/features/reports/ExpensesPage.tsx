import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { clinicCurrencyCode, clinicToday, isGstIndia } from '@/domain/clinicRegion';
import { clashesWithActiveTherapist, staffRoleLabel, type ClinicStaff } from '@/domain/clinicStaff';
import {
  EXPENSE_MODE_LABELS,
  expenseCategoriesFor,
  expenseCategoryLabel,
  expenseModesFor,
  expensesLedgerCsv,
  isEquipmentExpense,
  monthlyPnl,
  pnlCsv,
  unpostedRecurringForMonth,
  withheldTaxPaise,
  type ClinicExpense,
  type ExpenseCategory,
  type ExpenseMode,
  type OpenPnlPayMode,
  type RecurringExpense,
  type RecurringExpenseCategory,
} from '@/domain/expenses';
import { fiscalYearOf, formatDateDMY, monthName, monthsOfFiscalYear, type FyMonth } from '@/domain/fiscalYear';
import { formatAmount, type Paise } from '@/domain/money';
import { clinicBillingConfig, type Therapist } from '@/domain/types';
import { toFriendlyMessage } from '@/lib/errors';
import { askConfirm } from '@/lib/notify';
import { downloadFile } from '@/lib/pdfShare';
import {
  clinicStaffService,
  dashboardService,
  expenseService,
  reportService,
  repos,
  therapistPayService,
} from '@/services';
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
import { planAndAbove } from '@/domain/plans';

const signed = (p: number) => (p < 0 ? `−${formatAmount(-p as Paise)}` : formatAmount(p as Paise));

/**
 * Numbers › Expenses & P&L (HR Phase 1 + 1.5, Practice Pro with `clinics.hr_enabled`).
 * Server-only: expenses and recurring templates are never cached in Dexie or backup exports.
 * Admin sees the Monthly P&L card (with unified Team & salaries vs Clinic overheads, Provisional vs
 * Paid-so-far toggle on open months, and CSV export) plus Admin-only `Staff salaries`;
 * Operations Manager records, posts non-salary recurring templates, lists, and exports operational expenses.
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
  const { isAdmin, canManageHr, canViewPnl } = usePermissions();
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
  const [mobileFormOpen, setMobileFormOpen] = useState(false);
  const [rev, setRev] = useState(0);
  const refresh = () => setRev((n) => n + 1);

  // Add / Edit form state
  /** Ids kept for one new expense until it is saved, so trying again after a half-failed save never makes a second one. */
  const newIds = useRef<{ expense: string; recurring: string } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingRecurringMeta, setEditingRecurringMeta] = useState<{
    recurringId: string | null;
    recurringMonth: string | null;
  }>({ recurringId: null, recurringMonth: null });
  const [expenseDate, setExpenseDate] = useState(today);
  const [category, setCategory] = useState<ExpenseCategory>('supplies');
  const [amountPaise, setAmountPaise] = useState<Paise | null>(null);
  const [staffId, setStaffId] = useState('');
  const [vendor, setVendor] = useState('');
  const [paymentMode, setPaymentMode] = useState<ExpenseMode | ''>('');
  const [note, setNote] = useState('');
  const [repeatMonthly, setRepeatMonthly] = useState(false);
  const [repeatDay, setRepeatDay] = useState<number>(Number(today.slice(8, 10)) || 1);
  const [formError, setFormError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  // Pick & edit state for recurring banner
  const [pickMode, setPickMode] = useState(false);
  const [pickSelected, setPickSelected] = useState<Record<string, boolean>>({});
  const [pickAmounts, setPickAmounts] = useState<Record<string, Paise | null>>({});

  // Collapsible Monthly recurring drawer & inline template editor
  const [recurringDrawerOpen, setRecurringDrawerOpen] = useState(false);
  const [editingRecurringId, setEditingRecurringId] = useState<string | null>(null);
  const [editRecAmount, setEditRecAmount] = useState<Paise | null>(null);
  const [editRecDay, setEditRecDay] = useState<number>(1);
  const [editRecVendor, setEditRecVendor] = useState('');
  const [editRecNote, setEditRecNote] = useState('');

  const { busy, run } = useInFlight();

  const visibleCategories = useMemo(() => expenseCategoriesFor(isAdmin), [isAdmin]);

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
    setPickMode(false);
    onSelectMonth?.(next);
  }

  function changeFy(startYear: number) {
    setFyStartYear(startYear);
    const inYear = monthsOfFiscalYear(startYear, clinic.fyStartMonth);
    const started = inYear.filter((m) => m.year < now.year || (m.year === now.year && m.month <= now.month));
    const pick = started[started.length - 1] ?? inYear[0];
    setMonth(`${pick.year}-${pick.month}`);
    setPickMode(false);
    onSelectMonth?.(pick);
  }

  const loaded = useLiveQuery(
    () => {
      if (!canManageHr) return Promise.resolve(null);
      return Promise.all([
        expenseService.listMonth(clinic.id, selected.year, selected.month),
        expenseService.listMonth(clinic.id, prevMonth.year, prevMonth.month),
        expenseService.listRecurring ? expenseService.listRecurring(clinic.id).catch(() => [] as RecurringExpense[]) : Promise.resolve([] as RecurringExpense[]),
        isAdmin && clinicStaffService?.list ? clinicStaffService.list(clinic.id).catch(() => [] as ClinicStaff[]) : Promise.resolve([] as ClinicStaff[]),
        isAdmin && repos?.therapists?.list ? repos.therapists.list(clinic.id).catch(() => [] as Therapist[]) : Promise.resolve([] as Therapist[]),
        canViewPnl ? reportService.monthly(clinic.id, selected) : Promise.resolve(null),
        canViewPnl ? dashboardService.monthlyCollection(clinic.id, selected) : Promise.resolve(null),
        canViewPnl ? therapistPayService.earnings(clinic.id, selected.year, selected.month) : Promise.resolve(null),
        canViewPnl ? therapistPayService.monthStatus(clinic.id, selected.year, selected.month) : Promise.resolve(null),
      ]).then(
        async ([expenses, prevExpenses, recurringTemplates, supportStaff, therapists, monthly, collection, earnings, status]) => {
          const locked = status?.status === 'locked';
          const drift =
            canViewPnl && locked && therapistPayService.diffAgainstSnapshot
              ? await therapistPayService.diffAgainstSnapshot(clinic.id, selected.year, selected.month)
              : [];
          return {
            expenses,
            prevExpenses,
            prevRecurring: prevExpenses.filter((e) => !e.deleted && !isEquipmentExpense(e)),
            recurringTemplates,
            supportStaff,
            therapists,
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
          prevExpenses: [] as ClinicExpense[],
          prevRecurring: [] as ClinicExpense[],
          recurringTemplates: [] as RecurringExpense[],
          supportStaff: [] as ClinicStaff[],
          therapists: [] as Therapist[],
          monthly: null,
          collection: null,
          earnings: null,
          locked: false,
          drift: [],
          error: toFriendlyMessage(e),
        })
      );
    },
    [clinic.id, selected.year, selected.month, prevMonth.year, prevMonth.month, canManageHr, canViewPnl, isAdmin, rev]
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

  const expenses = useMemo(() => {
    const raw = loaded?.expenses ?? [];
    return isAdmin ? raw : raw.filter((e) => e.category !== 'staff_salaries');
  }, [loaded?.expenses, isAdmin]);

  const recurringTemplates = useMemo(() => {
    const raw = loaded?.recurringTemplates ?? [];
    return isAdmin ? raw : raw.filter((t) => t.category !== 'staff_salaries');
  }, [loaded?.recurringTemplates, isAdmin]);

  const activeSupportStaff = useMemo(
    () => (loaded?.supportStaff ?? []).filter((s) => s.active && !s.deleted),
    [loaded?.supportStaff]
  );

  const targetMonthStart = `${selected.year}-${String(selected.month).padStart(2, '0')}-01`;
  const currentMonthStart = `${now.year}-${String(now.month).padStart(2, '0')}-01`;
  const isFutureMonth = targetMonthStart > currentMonthStart;

  const unpostedRecurring = useMemo(
    () => (isFutureMonth ? [] : unpostedRecurringForMonth(recurringTemplates, expenses, targetMonthStart)),
    [isFutureMonth, recurringTemplates, expenses, targetMonthStart]
  );

  const vendorSuggestions = useMemo(() => {
    const set = new Set<string>();
    const add = (v: string | null | undefined) => {
      const t = v?.trim();
      if (t) set.add(t);
    };
    for (const e of expenses) add(e.vendor);
    for (const e of loaded?.prevExpenses ?? []) {
      if (isAdmin || e.category !== 'staff_salaries') add(e.vendor);
    }
    for (const r of recurringTemplates) add(r.vendor);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [expenses, loaded?.prevExpenses, recurringTemplates, isAdmin]);

  const categorySummary = useMemo(() => {
    const map = new Map<ExpenseCategory, { paise: number; count: number }>();
    let totalPaise = 0;
    for (const e of expenses) {
      if (e.deleted) continue;
      totalPaise += e.amountPaise;
      const cur = map.get(e.category) ?? { paise: 0, count: 0 };
      cur.paise += e.amountPaise;
      cur.count += 1;
      map.set(e.category, cur);
    }
    const items = Array.from(map.entries())
      .map(([cat, stats]) => ({ category: cat, paise: stats.paise as Paise, count: stats.count }))
      .sort((a, b) => b.paise - a.paise);
    return { totalPaise: totalPaise as Paise, items };
  }, [expenses]);

  const activeRecurringMonthlyPaise = useMemo(
    () =>
      recurringTemplates.reduce(
        (sum, t) => sum + (t.active && !t.deleted ? t.amountPaise : 0),
        0
      ) as Paise,
    [recurringTemplates]
  );

  const therapistClash = useMemo(
    () =>
      isAdmin && category === 'staff_salaries' && vendor.trim()
        ? clashesWithActiveTherapist(vendor, loaded?.therapists ?? [])
        : null,
    [isAdmin, category, vendor, loaded?.therapists]
  );

  if (!canManageHr) {
    return (
      <p className="text-sm text-[var(--muted)]">
        Expenses &amp; P&amp;L is available on {planAndAbove('hr')} when HR &amp; Expenses is enabled in Settings.
      </p>
    );
  }

  const filtered = categoryFilter === 'all' ? expenses : expenses.filter((e) => e.category === categoryFilter);
  const dueSumPaise = unpostedRecurring.reduce((sum, t) => sum + t.amountPaise, 0) as Paise;

  function resetForm() {
    newIds.current = null;
    setEditingId(null);
    setEditingRecurringMeta({ recurringId: null, recurringMonth: null });
    setExpenseDate(today);
    setCategory('supplies');
    setAmountPaise(null);
    setStaffId('');
    setVendor('');
    setPaymentMode('');
    setNote('');
    setRepeatMonthly(false);
    setRepeatDay(Number(today.slice(8, 10)) || 1);
    setFormError(null);
  }

  function startEdit(e: ClinicExpense) {
    setEditingId(e.id);
    setEditingRecurringMeta({
      recurringId: e.recurringId ?? null,
      recurringMonth: e.recurringMonth ?? null,
    });
    setExpenseDate(e.expenseDate);
    setCategory(e.category);
    setAmountPaise(e.amountPaise);
    setStaffId(e.staffId ?? '');
    setVendor(e.vendor ?? '');
    setPaymentMode(e.paymentMode ?? '');
    setNote(e.note ?? '');
    setRepeatMonthly(false);
    setFormError(null);
    setMobileFormOpen(true);
  }

  function openPickAndEdit() {
    const sel: Record<string, boolean> = {};
    const amts: Record<string, Paise | null> = {};
    for (const t of unpostedRecurring) {
      sel[t.id] = true;
      amts[t.id] = t.amountPaise;
    }
    setPickSelected(sel);
    setPickAmounts(amts);
    setBannerError(null);
    setPickMode(true);
  }

  const submitExpense = () =>
    run(async () => {
      setFormError(null);
      try {
        let recurringId: string | null = editingId ? editingRecurringMeta.recurringId : null;
        let recurringMonth: string | null = editingId ? editingRecurringMeta.recurringMonth : null;
        const linkedStaffId = isAdmin && category === 'staff_salaries' && staffId ? staffId : null;
        const ids = (newIds.current ??= { expense: crypto.randomUUID(), recurring: crypto.randomUUID() });

        if (!editingId && repeatMonthly && category !== 'equipment') {
          const ym = expenseDate.slice(0, 7);
          const createdTpl = await expenseService.saveRecurring(clinic.id, {
            id: ids.recurring,
            category: category as RecurringExpenseCategory,
            amountPaise: (amountPaise ?? 0) as Paise,
            vendor,
            paymentMode: paymentMode || null,
            note,
            staffId: linkedStaffId,
            dayOfMonth: repeatDay,
            startsFrom: `${ym}-01`,
            active: true,
          });
          recurringId = createdTpl.id;
          recurringMonth = ym;
        }

        await expenseService.save(clinic.id, {
          id: editingId ?? ids.expense,
          expenseDate,
          category,
          amountPaise: (amountPaise ?? 0) as Paise,
          vendor,
          paymentMode: paymentMode || null,
          note,
          staffId: linkedStaffId,
          recurringId,
          recurringMonth,
        });
        resetForm();
        setMobileFormOpen(false);
        refresh();
      } catch (e) {
        setFormError(toFriendlyMessage(e));
      }
    });

  async function removeExpense(e: ClinicExpense) {
    const ok = await askConfirm({
      title: 'Remove this expense?',
      message: `${expenseCategoryLabel(e.category)} (${formatAmount(e.amountPaise)}) will be removed from ${monthName(selected.month)} ${selected.year}.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    setListError(null);
    try {
      await expenseService.remove(e.id);
      if (editingId === e.id) resetForm();
      refresh();
    } catch (err) {
      setListError(toFriendlyMessage(err));
    }
  }

  const postAllRecurring = () =>
    run(async () => {
      setBannerError(null);
      try {
        await expenseService.postRecurring(clinic.id, selected.year, selected.month);
        setPickMode(false);
        refresh();
      } catch (err) {
        setBannerError(toFriendlyMessage(err));
      }
    });

  const postSelectedRecurring = () =>
    run(async () => {
      setBannerError(null);
      const chosen = unpostedRecurring.filter((t) => pickSelected[t.id]);
      if (chosen.length === 0) {
        setBannerError('Select at least one recurring expense to post.');
        return;
      }
      const overrides: Record<string, Paise> = {};
      for (const t of chosen) {
        const amt = t.id in pickAmounts ? pickAmounts[t.id] : t.amountPaise;
        if (!amt || amt <= 0) {
          setBannerError(`Enter a valid amount for ${expenseCategoryLabel(t.category)}.`);
          return;
        }
        if (amt !== t.amountPaise) overrides[t.id] = amt;
      }
      try {
        await expenseService.postRecurring(clinic.id, selected.year, selected.month, {
          templateIds: chosen.map((t) => t.id),
          overrides,
        });
        setPickMode(false);
        refresh();
      } catch (err) {
        setBannerError(toFriendlyMessage(err));
      }
    });

  const toggleRecurringActive = (t: RecurringExpense) =>
    run(async () => {
      setListError(null);
      try {
        await expenseService.saveRecurring(clinic.id, {
          id: t.id,
          staffId: t.staffId,
          category: t.category,
          amountPaise: t.amountPaise,
          vendor: t.vendor,
          paymentMode: t.paymentMode,
          note: t.note,
          dayOfMonth: t.dayOfMonth,
          startsFrom: t.startsFrom,
          active: !t.active,
        });
        refresh();
      } catch (err) {
        setListError(toFriendlyMessage(err));
      }
    });

  function startEditRecurring(t: RecurringExpense) {
    setListError(null);
    setEditingRecurringId(t.id);
    setEditRecAmount(t.amountPaise);
    setEditRecDay(t.dayOfMonth);
    setEditRecVendor(t.vendor ?? '');
    setEditRecNote(t.note ?? '');
  }

  const saveEditRecurring = (t: RecurringExpense) =>
    run(async () => {
      setListError(null);
      try {
        await expenseService.saveRecurring(clinic.id, {
          id: t.id,
          staffId: t.staffId,
          category: t.category,
          amountPaise: (editRecAmount ?? 0) as Paise,
          vendor: editRecVendor,
          paymentMode: t.paymentMode,
          note: editRecNote,
          dayOfMonth: editRecDay,
          startsFrom: t.startsFrom,
          active: t.active,
        });
        setEditingRecurringId(null);
        refresh();
      } catch (err) {
        setListError(toFriendlyMessage(err));
      }
    });

  async function removeRecurringTemplate(t: RecurringExpense) {
    const ok = await askConfirm({
      title: 'Remove recurring template?',
      message: `${expenseCategoryLabel(t.category)}${t.vendor ? ` (${t.vendor})` : ''} will stop repeating in future months. Already-posted expenses stay intact.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    setListError(null);
    try {
      await expenseService.removeRecurring(t.id);
      if (editingRecurringId === t.id) setEditingRecurringId(null);
      refresh();
    } catch (err) {
      setListError(toFriendlyMessage(err));
    }
  }

  const copyFromPrevMonth = () =>
    run(async () => {
      const items = (loaded?.prevRecurring ?? []).filter((e) => isAdmin || e.category !== 'staff_salaries');
      if (items.length === 0) return;
      const ok = await askConfirm({
        title: `Copy ${items.length} operating expense${items.length === 1 ? '' : 's'} from ${monthName(prevMonth.month)}?`,
        message: `Copies non-equipment expenses (such as rent, utilities and supplies) into ${monthName(selected.month)} ${selected.year}. You can edit or remove any item afterwards.`,
        confirmLabel: 'Copy expenses',
      });
      if (!ok) return;
      setListError(null);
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
            staffId: item.staffId ?? null,
          });
        }
        refresh();
      } catch (e) {
        setListError(toFriendlyMessage(e));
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

  function exportExpensesCsv() {
    const periodLabel = `${selected.year}-${String(selected.month).padStart(2, '0')}`;
    const csv = expensesLedgerCsv({
      clinicName: clinic.name ?? 'Clinic',
      periodLabel,
      currencyCode: clinicCurrencyCode(clinic),
      expenses,
    });
    downloadFile(new File([csv], `expenses-${periodLabel}.csv`, { type: 'text/csv' }));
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
            <div className="space-y-2">
              <p className="text-xs text-[var(--muted)]">
                Indicative figures only — not statutory accounting (no depreciation or tax).
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--teal)]">
                    Statement
                  </span>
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
                  <span>− Team &amp; salaries</span>
                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--teal)]">
                    {loaded?.locked ? 'Payouts' : 'Lock pay'}
                  </span>
                </div>
                <div className="mt-1 font-num text-base font-semibold text-[var(--ink)]">
                  {formatAmount(pnl.teamAndSalariesPaise)}
                </div>
                <div className="mt-0.5 text-xs text-[var(--muted)]">
                  Therapists {formatAmount(pnl.therapistPayPaise)}
                  {pnl.staffSalariesPaise > 0 ? ` · Support staff ${formatAmount(pnl.staffSalariesPaise)}` : ''}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                  {pnl.statusLabel}
                  {pnl.withheldTaxIncluded ? ` · incl. ${formatAmount(pnl.withheldTaxAppliedPaise)} TDS/PT` : ''}
                </div>
              </Link>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
                <div className="text-xs text-[var(--muted)]">− Clinic overheads</div>
                <div className="mt-1 font-num text-base font-semibold text-[var(--ink)]">
                  {formatAmount(pnl.clinicOverheadsPaise)}
                </div>
                <div className="mt-0.5 text-xs text-[var(--muted)]">
                  {pnl.clinicOverheadCount} item{pnl.clinicOverheadCount === 1 ? '' : 's'} (excl. salaries &amp; equipment)
                </div>
              </div>

              <div className="rounded-xl border border-[var(--teal)]/30 bg-[var(--teal-light)] p-3">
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

      {/* Mobile list-first toggle bar (only visible below desktop breakpoint) */}
      <div className="flex items-center justify-between gap-2 desktop:hidden">
        <button
          type="button"
          className={mobileFormOpen || editingId ? btnSecondary : btnPrimary}
          onClick={() => {
            if (editingId) {
              resetForm();
              setMobileFormOpen(false);
            } else {
              setMobileFormOpen((v) => !v);
            }
          }}
        >
          {mobileFormOpen || editingId ? 'Hide form' : '+ Record expense'}
        </button>
      </div>

      {/* Record expense + Expenses list (visible to both Admin and Operations Manager) */}
      <div className="grid grid-cols-1 gap-4 desktop:grid-cols-3">
        <div
          data-testid="expense-form-panel"
          className={mobileFormOpen || editingId ? 'block' : 'hidden desktop:block'}
        >
          <SectionCard title={editingId ? 'Edit expense' : 'Record expense'}>
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Date">
                  <input
                    type="date"
                    className={inputCls}
                    value={expenseDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setExpenseDate(nextDate);
                      const d = Number(nextDate.slice(8, 10));
                      if (d >= 1 && d <= 31) setRepeatDay(d);
                    }}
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
                      onChange={(e) => {
                        const next = e.target.value as ExpenseCategory;
                        setCategory(next);
                        if (next !== 'staff_salaries') setStaffId('');
                        if (next === 'equipment') setRepeatMonthly(false);
                      }}
                      disabled={busy}
                    >
                      {visibleCategories.map((c) => (
                        <option key={c} value={c}>
                          {expenseCategoryLabel(c)}
                          {c === 'equipment' ? ' (shown separately on P&L)' : ''}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                {isAdmin && category === 'staff_salaries' && (
                  <div className="sm:col-span-2">
                    <Field label="Support staff member (optional)">
                      <select
                        className={inputCls}
                        value={staffId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setStaffId(nextId);
                          const member = activeSupportStaff.find((s) => s.id === nextId);
                          if (member) setVendor(member.name);
                        }}
                        disabled={busy}
                      >
                        <option value="">Other / custom payee</option>
                        {activeSupportStaff.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} · {staffRoleLabel(s.roleKind)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                )}

                <div className="sm:col-span-2">
                  <Field label={category === 'staff_salaries' ? 'Vendor / Payee (optional)' : 'Vendor (optional)'}>
                    <input
                      type="text"
                      list="expense-vendor-suggestions"
                      className={inputCls}
                      value={vendor}
                      onChange={(e) => setVendor(e.target.value)}
                      placeholder={category === 'staff_salaries' ? 'e.g. Receptionist name' : 'e.g. Landlord, PhysioMart'}
                      disabled={busy}
                    />
                  </Field>
                  {therapistClash && (
                    <p className="mt-1 rounded-lg border border-[var(--rust)]/30 bg-[var(--paper)] px-2.5 py-1.5 text-xs text-[var(--rust)]">
                      {therapistClash.name} is an active therapist — their pay is already tracked in Payouts. Logging it here would double-count their salary.
                    </p>
                  )}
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

              {!editingId && category !== 'equipment' && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
                  <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={repeatMonthly}
                      onChange={(e) => setRepeatMonthly(e.target.checked)}
                      disabled={busy}
                      className="h-4 w-4 rounded accent-[var(--teal)]"
                    />
                    <span>Repeat every month</span>
                  </label>
                  {repeatMonthly && (
                    <div className="mt-1 flex items-center gap-2 pl-6">
                      <label htmlFor="expense-repeat-day" className="text-xs text-[var(--muted)]">
                        Day of month
                      </label>
                      <input
                        id="expense-repeat-day"
                        type="number"
                        min={1}
                        max={31}
                        value={repeatDay}
                        onChange={(e) => setRepeatDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))}
                        disabled={busy}
                        className="w-20 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 font-num text-xs text-[var(--ink)]"
                      />
                    </div>
                  )}
                </div>
              )}

              <ErrorNote message={formError} />
              <div className="flex gap-2">
                <button type="button" className={btnPrimary} onClick={() => void submitExpense()} disabled={busy}>
                  {busy ? 'Saving…' : editingId ? 'Save expense' : 'Add expense'}
                </button>
                {editingId && (
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() => {
                      resetForm();
                      setMobileFormOpen(false);
                    }}
                    disabled={busy}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
            <datalist id="expense-vendor-suggestions">
              {vendorSuggestions.map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </SectionCard>
        </div>

        <div className="space-y-4 desktop:col-span-2">
          {/* Ready-to-post recurring banner (appears whenever active started templates aren't posted yet) */}
          {unpostedRecurring.length > 0 && (
            <div
              data-testid="recurring-due-banner"
              className="rounded-2xl border border-[var(--teal)]/35 bg-[var(--teal-light)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[var(--ink)]">
                    {unpostedRecurring.length} recurring expense{unpostedRecurring.length === 1 ? '' : 's'} ready for{' '}
                    {monthName(selected.month)}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    Total {formatAmount(dueSumPaise)} · Post as-is or edit variable bills first
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={busy}
                    onClick={() => void postAllRecurring()}
                  >
                    {busy ? 'Posting…' : 'Post all'}
                  </button>
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={busy}
                    onClick={() => (pickMode ? setPickMode(false) : openPickAndEdit())}
                  >
                    {pickMode ? 'Close' : 'Pick & edit'}
                  </button>
                </div>
              </div>

              {pickMode && (
                <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3">
                  {unpostedRecurring.map((t) => {
                    const label = `${expenseCategoryLabel(t.category)}${t.vendor ? ` — ${t.vendor}` : ''}`;
                    const checked = Boolean(pickSelected[t.id]);
                    return (
                      <div
                        key={t.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
                      >
                        <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm text-[var(--ink)]">
                          <input
                            type="checkbox"
                            aria-label={`Include ${label}`}
                            checked={checked}
                            onChange={(e) => setPickSelected((prev) => ({ ...prev, [t.id]: e.target.checked }))}
                            disabled={busy}
                            className="h-4 w-4 rounded accent-[var(--teal)]"
                          />
                          <span>
                            <span className="font-medium">{expenseCategoryLabel(t.category)}</span>
                            {t.vendor ? <span className="text-xs text-[var(--muted)]"> · {t.vendor}</span> : null}
                            <span className="text-xs text-[var(--muted)]"> · Day {t.dayOfMonth}</span>
                          </span>
                        </label>
                        <div className="w-32">
                          <RupeeInput
                            ariaLabel={`Amount for ${label}`}
                            valuePaise={t.id in pickAmounts ? pickAmounts[t.id] : t.amountPaise}
                            onChange={(v) => setPickAmounts((prev) => ({ ...prev, [t.id]: v }))}
                            disabled={busy || !checked}
                          />
                        </div>
                      </div>
                    );
                  })}
                  <ErrorNote message={bannerError} />
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      className={btnSecondary}
                      disabled={busy}
                      onClick={() => setPickMode(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={busy}
                      onClick={() => void postSelectedRecurring()}
                    >
                      {busy ? 'Posting…' : 'Post selected'}
                    </button>
                  </div>
                </div>
              )}
              {!pickMode && <ErrorNote message={bannerError} />}
            </div>
          )}

          <SectionCard
            title={`Expenses — ${monthName(selected.month)} ${selected.year}`}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={chipSelect}
                  style={chevron}
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as ExpenseCategory | 'all')}
                >
                  <option value="all">All categories</option>
                  {visibleCategories.map((c) => (
                    <option key={c} value={c}>
                      {expenseCategoryLabel(c)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={pillSmNeutral}
                  onClick={exportExpensesCsv}
                  disabled={expenses.length === 0}
                >
                  Export expenses (CSV)
                </button>
              </div>
            }
          >
            {/* Month total + category breakdown pills strip (visible to Admin and Operations Manager) */}
            <ErrorNote message={listError} />
            {expenses.length > 0 && (
              <div
                data-testid="expenses-month-summary"
                className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3 py-2 text-xs"
              >
                <span className="mr-1 font-medium text-[var(--ink)]">
                  Month total:{' '}
                  <strong className="font-num">{formatAmount(categorySummary.totalPaise)}</strong>
                  <span className="ml-1 font-normal text-[var(--muted)]">
                    ({expenses.length} item{expenses.length === 1 ? '' : 's'})
                  </span>
                </span>
                {categorySummary.items.map((item) => {
                  const active = categoryFilter === item.category;
                  return (
                    <button
                      key={item.category}
                      type="button"
                      onClick={() => setCategoryFilter(active ? 'all' : item.category)}
                      className={
                        active
                          ? 'rounded-full border border-[var(--teal)] bg-[var(--teal)] px-2.5 py-0.5 text-xs font-medium text-white'
                          : 'rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs text-[var(--ink)] hover:border-[var(--teal)]'
                      }
                    >
                      {expenseCategoryLabel(item.category)} <span className="font-num">{formatAmount(item.paise)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {loaded === undefined ? (
              <p className="py-4 text-sm text-[var(--muted)]">Loading…</p>
            ) : filtered.length === 0 ? (
              <div className="space-y-2 py-4">
                <p className="text-sm text-[var(--muted)]">No expenses recorded for this month.</p>
                {expenses.length === 0 &&
                  recurringTemplates.length === 0 &&
                  (loaded?.prevRecurring.filter((e) => isAdmin || e.category !== 'staff_salaries').length ?? 0) > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void copyFromPrevMonth()}
                      className={btnSecondary}
                    >
                      Copy{' '}
                      {loaded!.prevRecurring.filter((e) => isAdmin || e.category !== 'staff_salaries').length} operating
                      expense
                      {loaded!.prevRecurring.filter((e) => isAdmin || e.category !== 'staff_salaries').length === 1
                        ? ''
                        : 's'}{' '}
                      from {monthName(prevMonth.month)}
                    </button>
                  )}
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)] text-sm" data-testid="expenses-list">
                {filtered.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[var(--ink)]">{expenseCategoryLabel(e.category)}</span>
                        {isEquipmentExpense(e) && (
                          <span className="rounded-full border border-[var(--border)] bg-[var(--paper)] px-2 py-0.5 text-xs text-[var(--muted)]">
                            Equipment
                          </span>
                        )}
                        {e.recurringId && (
                          <span className="rounded-full border border-[var(--border)] bg-[var(--paper)] px-2 py-0.5 text-xs text-[var(--teal)]">
                            Recurring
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
                      <button type="button" className={pillSmNeutral} onClick={() => startEdit(e)}>
                        Edit
                      </button>
                      <button type="button" className={pillSmDanger} onClick={() => void removeExpense(e)}>
                        Remove
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {/* Collapsible Monthly recurring templates drawer */}
            {recurringTemplates.length > 0 && (
              <div className="mt-4 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  onClick={() => setRecurringDrawerOpen((v) => !v)}
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3 py-2 text-left text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                >
                  <span>
                    Monthly recurring ({recurringTemplates.length} ·{' '}
                    <span className="font-num">{formatAmount(activeRecurringMonthlyPaise)}/mo</span>)
                  </span>
                  <span className="text-[var(--muted)]">{recurringDrawerOpen ? 'Hide' : 'Manage'}</span>
                </button>
                {recurringDrawerOpen && (
                  <ul className="mt-2 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm">
                    {recurringTemplates.map((t) => (
                      <li key={t.id} className="py-2.5">
                        {editingRecurringId === t.id ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              <Field label="Amount">
                                <RupeeInput
                                  valuePaise={editRecAmount}
                                  onChange={setEditRecAmount}
                                  disabled={busy}
                                />
                              </Field>
                              <Field label="Day of month">
                                <input
                                  type="number"
                                  min={1}
                                  max={31}
                                  className={inputCls}
                                  value={editRecDay}
                                  onChange={(e) =>
                                    setEditRecDay(Math.max(1, Math.min(31, Number(e.target.value) || 1)))
                                  }
                                  disabled={busy}
                                />
                              </Field>
                              <Field label="Vendor / Payee">
                                <input
                                  type="text"
                                  className={inputCls}
                                  value={editRecVendor}
                                  onChange={(e) => setEditRecVendor(e.target.value)}
                                  disabled={busy}
                                />
                              </Field>
                            </div>
                            <Field label="Note (optional)">
                              <input
                                type="text"
                                className={inputCls}
                                value={editRecNote}
                                onChange={(e) => setEditRecNote(e.target.value)}
                                disabled={busy}
                              />
                            </Field>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                className={btnPrimary}
                                disabled={busy}
                                onClick={() => void saveEditRecurring(t)}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className={btnSecondary}
                                disabled={busy}
                                onClick={() => setEditingRecurringId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-[var(--ink)]">{expenseCategoryLabel(t.category)}</span>
                                {!t.active && (
                                  <span className="rounded-full border border-[var(--border)] bg-[var(--paper)] px-2 py-0.5 text-xs text-[var(--muted)]">
                                    Paused
                                  </span>
                                )}
                                {t.vendor && <span className="text-xs text-[var(--muted)]">· {t.vendor}</span>}
                              </div>
                              <div className="text-xs text-[var(--muted)]">
                                Day {t.dayOfMonth} · From {t.startsFrom.slice(0, 7)}
                                {t.note ? ` · ${t.note}` : ''}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-num font-semibold text-[var(--ink)]">
                                {formatAmount(t.amountPaise)}
                              </span>
                              <button
                                type="button"
                                className={pillSmNeutral}
                                disabled={busy}
                                onClick={() => void toggleRecurringActive(t)}
                              >
                                {t.active ? 'Pause' : 'Resume'}
                              </button>
                              <button
                                type="button"
                                className={pillSmNeutral}
                                disabled={busy}
                                onClick={() => startEditRecurring(t)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className={pillSmDanger}
                                disabled={busy}
                                onClick={() => void removeRecurringTemplate(t)}
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
