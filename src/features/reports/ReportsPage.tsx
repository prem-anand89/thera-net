import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { useDepartment } from '@/app/DepartmentContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { clinicToday } from '@/domain/clinicRegion';
import { clinicDepartments, DEPARTMENT_LABELS } from '@/domain/departments';
import { fiscalYearOf, monthName, monthsOfFiscalYear, type FyMonth } from '@/domain/fiscalYear';
import { chipSelect, chipSelectChevron as chevron } from '@/components/ui';
import { ReportsOverviewPage } from './ReportsOverviewPage';
import { PayoutsPage } from './PayoutsPage';
import type { PayoutsSection } from './PayoutsOverview';
import { MonthlyStatementPage } from './MonthlyStatementPage';
import { ExpensesPage } from './ExpensesPage';

type InsightsView = 'overview' | 'monthly' | 'payouts' | 'expenses';

function stepFyMonth(m: FyMonth, delta: -1 | 1): FyMonth {
  const total = m.year * 12 + (m.month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/**
 * Numbers nav tab: what you read periodically, as opposed to Ledger (what you act on daily).
 * Four tabs tell one sequential story:
 *   1. Trends — multi-month growth, team performance, chair capacity & retention (active dept)
 *   2. Monthly statement — money in: billed, collected & attributed per therapist (active dept)
 *   3. Payouts — money out (people & partner): pay plans, lock & payslips (all departments)
 *   4. Expenses & P&L — overheads & bottom line (all departments; P&L card Admin-only)
 *
 * A single shared Month / FY bar governs Monthly statement, Payouts, and Expenses & P&L so
 * switching tabs never silently jumps months; on whole-year Payouts views the inert Month
 * picker hides cleanly, leaving only the FY selector.
 */
export function ReportsPage() {
  const clinic = useClinic();
  const { department } = useDepartment();
  const { canViewMonthlyStatement, canViewTeamPay, canManageHr, canViewPnl, role, entitlementsLoading } = usePermissions();
  const { isClinicWideView, isFrontDesk, isManager } = useWorkspaceScope();
  const navigate = useNavigate();
  const search = useSearch({ from: '/insights' });
  const view: InsightsView =
    search.tab === 'monthly'
      ? 'monthly'
      : search.tab === 'payouts'
        ? 'payouts'
        : search.tab === 'expenses'
          ? 'expenses'
          : 'overview';

  const today = clinicToday(clinic);
  const nowMonth: FyMonth = useMemo(
    () => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }),
    [today]
  );
  const currentFy = useMemo(
    () => fiscalYearOf(new Date(nowMonth.year, nowMonth.month - 1, 1), clinic.fyStartMonth),
    [nowMonth.year, nowMonth.month, clinic.fyStartMonth]
  );

  // Shared selected month across Monthly statement, Payouts, and Expenses & P&L.
  // URL (?year=&month=) wins whenever present; otherwise defaults to clinic's current month.
  const activeMonth: FyMonth = useMemo(
    () => (search.year && search.month ? { year: search.year, month: search.month } : nowMonth),
    [search.year, search.month, nowMonth]
  );

  const activeFyStart = fiscalYearOf(
    new Date(activeMonth.year, activeMonth.month - 1, 1),
    clinic.fyStartMonth
  ).startYear;
  const fyMonths = useMemo(
    () => monthsOfFiscalYear(activeFyStart, clinic.fyStartMonth),
    [activeFyStart, clinic.fyStartMonth]
  );
  const fyChoices = useMemo(() => {
    const base = [currentFy.startYear - 2, currentFy.startYear - 1, currentFy.startYear];
    return base.includes(activeFyStart) ? base : [...base, activeFyStart].sort((a, b) => a - b);
  }, [currentFy.startYear, activeFyStart]);

  // Payouts reports whether its active sub-view is a whole-FY table (Summary or Whole year)
  // so the shared bar hides the Month stepper whenever changing Month would have no effect.
  const [payoutPeriodScope, setPayoutPeriodScope] = useState<'month' | 'year'>(
    search.section === 'partner' || search.section === 'therapists' ? 'month' : 'year'
  );

  const setView = useCallback(
    (next: InsightsView, nextSection?: PayoutsSection) => {
      const monthParams =
        next !== 'overview' ? { year: activeMonth.year, month: activeMonth.month } : {};
      void navigate({
        to: '/insights',
        search:
          next === 'overview'
            ? {}
            : {
                tab: next,
                ...monthParams,
                ...(next === 'payouts' && nextSection ? { section: nextSection } : {}),
              },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, activeMonth.year, activeMonth.month]
  );

  const setUrlMonth = useCallback(
    (m: FyMonth) => {
      void navigate({
        to: '/insights',
        search:
          view === 'overview'
            ? { year: m.year, month: m.month }
            : {
                tab: view,
                year: m.year,
                month: m.month,
                ...(view === 'payouts' && search.section ? { section: search.section } : {}),
              },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, view, search.section]
  );

  const changeFy = useCallback(
    (startYear: number) => {
      const inYear = monthsOfFiscalYear(startYear, clinic.fyStartMonth);
      const started = inYear.filter(
        (m) => m.year < nowMonth.year || (m.year === nowMonth.year && m.month <= nowMonth.month)
      );
      const pick = started[started.length - 1] ?? inYear[0];
      setUrlMonth(pick);
    },
    [clinic.fyStartMonth, nowMonth.year, nowMonth.month, setUrlMonth]
  );

  // Flipping entitlements mid-session shouldn't leave someone stranded on a tab that just disappeared.
  useEffect(() => {
    if (entitlementsLoading) return;
    if (view === 'monthly' && role !== 'unknown' && !canViewMonthlyStatement) setView('overview');
    if (view === 'payouts' && role !== 'unknown' && !canViewTeamPay) setView('overview');
    if (view === 'expenses' && role !== 'unknown' && !canManageHr) setView('overview');
  }, [view, canViewMonthlyStatement, canViewTeamPay, canManageHr, role, entitlementsLoading, setView]);

  // Nav already hides the Numbers link for a plain therapist (Shell.tsx);
  // this guard covers a direct URL hit instead of rendering clinic-wide aggregates.
  if (!isClinicWideView) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Numbers</h1>
        <p className="text-sm text-[var(--muted)]">
          Numbers are visible to admins, managers and front desk. Your own numbers are on Workspace.
        </p>
      </div>
    );
  }

  const multiDept = clinicDepartments(clinic).length > 1;
  const treatAsFrontDesk = isFrontDesk || (isManager && !canManageHr);
  const showSharedPeriodBar = view !== 'overview';
  const showMonthStepper =
    view === 'monthly' || view === 'expenses' || (view === 'payouts' && payoutPeriodScope === 'month');

  const scopeBadge =
    !multiDept
      ? null
      : view === 'payouts' || view === 'expenses'
        ? { label: 'All departments', tone: 'amber' as const }
        : { label: `${DEPARTMENT_LABELS[department]} department`, tone: 'teal' as const };

  const tabPurpose =
    view === 'overview'
      ? treatAsFrontDesk
        ? 'Operational volume, repeat visits, single-visit follow-ups and referral sources.'
        : 'Multi-month growth, team performance, chair capacity and patient retention.'
      : view === 'monthly'
        ? 'Money in — billed, collected, hospital split and per-therapist net attribution.'
        : view === 'payouts'
          ? 'Money out (people & partner) — pay plans, bonuses/deductions, month lock and payslips.'
          : canViewPnl
            ? 'Overheads and bottom line — whole-clinic revenue less therapist pay and operating expenses.'
            : 'Overheads ledger — record and review monthly clinic expenses.';

  const minMonth: FyMonth = { year: fyChoices[0], month: clinic.fyStartMonth };
  const canStepBack =
    activeMonth.year > minMonth.year ||
    (activeMonth.year === minMonth.year && activeMonth.month > minMonth.month);
  const lastChoiceMonths = monthsOfFiscalYear(fyChoices[fyChoices.length - 1], clinic.fyStartMonth);
  const maxMonth = lastChoiceMonths[lastChoiceMonths.length - 1];
  const canStepForward =
    activeMonth.year < maxMonth.year ||
    (activeMonth.year === maxMonth.year && activeMonth.month < maxMonth.month);

  return (
    <div className="space-y-5">
      {/* Phones reach Numbers through More, so it keeps a compact title
          there; from sm: the top nav names the page. */}
      <h1 className="font-display text-lg font-semibold text-[var(--ink)] sm:sr-only">Numbers</h1>

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-3.5 space-y-2.5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex w-fit flex-wrap gap-1 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-1">
            {(
              [
                { key: 'overview', label: 'Trends' },
                { key: 'monthly', label: 'Monthly statement' },
                { key: 'payouts', label: 'Payouts' },
                { key: 'expenses', label: 'Expenses & P&L' },
              ] as const
            )
              .filter(
                (v) =>
                  v.key === 'overview' ||
                  (v.key === 'payouts'
                    ? canViewTeamPay
                    : v.key === 'expenses'
                      ? canManageHr
                      : entitlementsLoading || canViewMonthlyStatement)
              )
              .map((v) => (
                <button
                  key={v.key}
                  type="button"
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    view === v.key
                      ? 'bg-[var(--teal)] text-white'
                      : 'text-[var(--muted)] hover:bg-[var(--surface)]'
                  }`}
                  onClick={() => setView(v.key)}
                >
                  {v.label}
                </button>
              ))}
          </div>

          {showSharedPeriodBar && (
            <div className="flex flex-wrap items-center gap-2" data-testid="numbers-shared-period-bar">
              <select
                className={chipSelect}
                style={chevron}
                aria-label="Fiscal year"
                value={activeFyStart}
                onChange={(e) => changeFy(Number(e.target.value))}
              >
                {fyChoices.map((y) => (
                  <option key={y} value={y}>
                    FY {fiscalYearOf(new Date(y, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label}
                  </option>
                ))}
              </select>

              {showMonthStepper ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous month"
                    disabled={!canStepBack}
                    onClick={() => setUrlMonth(stepFyMonth(activeMonth, -1))}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-35"
                  >
                    ‹
                  </button>
                  <select
                    className={chipSelect}
                    style={chevron}
                    aria-label="Month"
                    value={`${activeMonth.year}-${activeMonth.month}`}
                    onChange={(e) => {
                      const [y, m] = e.target.value.split('-').map(Number);
                      setUrlMonth({ year: y, month: m });
                    }}
                  >
                    {fyMonths.map((m) => (
                      <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                        {monthName(m.month)} {m.year}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label="Next month"
                    disabled={!canStepForward}
                    onClick={() => setUrlMonth(stepFyMonth(activeMonth, 1))}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-35"
                  >
                    ›
                  </button>
                </div>
              ) : (
                <span className="text-xs text-[var(--muted)]" data-testid="numbers-whole-year-note">
                  Whole fiscal year
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {scopeBadge && (
              <span
                data-testid="numbers-scope-badge"
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  scopeBadge.tone === 'amber'
                    ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]'
                    : 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
                }`}
              >
                {scopeBadge.label}
              </span>
            )}
            <span className="text-[var(--muted)]">{tabPurpose}</span>
          </div>

          {canViewMonthlyStatement && canViewTeamPay && (
            <div className="hidden items-center gap-1.5 text-[11px] text-[var(--muted)] desktop:flex">
              <span className="font-medium text-[var(--ink)]">Month close:</span>
              <button
                type="button"
                onClick={() => setView('monthly')}
                className={view === 'monthly' ? 'font-semibold text-[var(--teal)] underline' : 'hover:underline'}
              >
                1. Statement
              </button>
              <span aria-hidden="true">→</span>
              <button
                type="button"
                onClick={() => setView('payouts', 'therapists')}
                className={view === 'payouts' ? 'font-semibold text-[var(--teal)] underline' : 'hover:underline'}
              >
                2. Payouts
              </button>
              {canManageHr && (
                <>
                  <span aria-hidden="true">→</span>
                  <button
                    type="button"
                    onClick={() => setView('expenses')}
                    className={view === 'expenses' ? 'font-semibold text-[var(--teal)] underline' : 'hover:underline'}
                  >
                    3. Expenses &amp; P&amp;L
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {view === 'overview' && <ReportsOverviewPage />}
      {view === 'monthly' && canViewMonthlyStatement && (
        <MonthlyStatementPage
          selectedMonth={activeMonth}
          onSelectMonth={setUrlMonth}
          hidePeriodControls
        />
      )}
      {view === 'payouts' && canViewTeamPay && (
        <PayoutsPage
          selectedMonth={activeMonth}
          onSelectMonth={setUrlMonth}
          initialSection={search.section}
          hidePeriodControls
          onPeriodScopeChange={setPayoutPeriodScope}
        />
      )}
      {view === 'expenses' && canManageHr && (
        <ExpensesPage
          selectedMonth={activeMonth}
          onSelectMonth={setUrlMonth}
          hidePeriodControls
        />
      )}
    </div>
  );
}
