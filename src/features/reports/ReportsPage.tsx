import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { clinicToday } from '@/domain/clinicRegion';
import { clinicDepartments } from '@/domain/departments';
import { fiscalYearOf, monthName, monthsOfFiscalYear, type FyMonth } from '@/domain/fiscalYear';
import { chipSelect, chipSelectChevron as chevron, segOption, segTrack } from '@/components/ui';
import { ReportsOverviewPage } from './ReportsOverviewPage';
import { PayoutsPage } from './PayoutsPage';
import type { PayoutsSection } from './PayoutsOverview';
import { MonthlyStatementPage } from './MonthlyStatementPage';
import { ExpensesPage } from './ExpensesPage';
import {
  buildTrendMonthsInRange,
  parseFocusMonth,
  parseInsightsTrendPeriodMode,
  type InsightsTrendPeriodMode,
} from './insightsTrendPeriod';

type InsightsView = 'overview' | 'monthly' | 'payouts' | 'expenses';

const TREND_WINDOWS: { key: Exclude<InsightsTrendPeriodMode, 'mom'>; label: string }[] = [
  { key: '6m', label: '6m' },
  { key: 'ytd', label: 'YTD' },
  { key: 'fy', label: 'FY' },
];

function stepFyMonth(m: FyMonth, delta: -1 | 1): FyMonth {
  const total = m.year * 12 + (m.month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/**
 * Numbers nav tab: single slim toolbar row — tabs on the left, and the active period control
 * on the right (`6m | YTD | FY` on Trends; `[All departments] + FY + ‹ Month ›` on the monthly tabs).
 */
export function ReportsPage() {
  const clinic = useClinic();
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

  const activeMonth: FyMonth = useMemo(
    () => (search.year && search.month ? { year: search.year, month: search.month } : nowMonth),
    [search.year, search.month, nowMonth]
  );

  const trendPeriodMode = parseInsightsTrendPeriodMode(search.period ?? '6m');
  const trendFocusMonth = parseFocusMonth(search as Record<string, unknown>);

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

  const effectivePayoutSection: PayoutsSection = search.section ?? 'therapists';
  const [payoutPeriodScope, setPayoutPeriodScope] = useState<'month' | 'year'>(
    effectivePayoutSection === 'overview' ? 'year' : 'month'
  );

  const setView = useCallback(
    (next: InsightsView, nextSection?: PayoutsSection) => {
      void navigate({
        to: '/insights',
        search:
          next === 'overview'
            ? { ...(search.period ? { period: search.period } : {}) }
            : {
                tab: next,
                year: activeMonth.year,
                month: activeMonth.month,
                ...(next === 'payouts' ? { section: nextSection ?? 'therapists' } : {}),
              },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, activeMonth.year, activeMonth.month, search.period]
  );

  const setTrendWindow = useCallback(
    (mode: Exclude<InsightsTrendPeriodMode, 'mom'>) => {
      const range = buildTrendMonthsInRange(mode, {
        fyStartMonth: clinic.fyStartMonth,
        momFocus: trendFocusMonth,
      });
      const last = range[range.length - 1];
      void navigate({
        to: '/insights',
        search: { period: mode, year: last.year, month: last.month },
        replace: true,
        resetScroll: false,
      });
    },
    [clinic.fyStartMonth, navigate, trendFocusMonth]
  );

  const setUrlMonth = useCallback(
    (m: FyMonth) => {
      void navigate({
        to: '/insights',
        search:
          view === 'overview'
            ? { ...(search.period ? { period: search.period } : {}), year: m.year, month: m.month }
            : {
                tab: view,
                year: m.year,
                month: m.month,
                ...(view === 'payouts' ? { section: search.section ?? 'therapists' } : {}),
              },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, view, search.period, search.section]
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

  useEffect(() => {
    if (entitlementsLoading) return;
    if (view === 'monthly' && role !== 'unknown' && !canViewMonthlyStatement) setView('overview');
    if (view === 'payouts' && role !== 'unknown' && !canViewTeamPay) setView('overview');
    if (view === 'expenses' && role !== 'unknown' && !canManageHr) setView('overview');
  }, [view, canViewMonthlyStatement, canViewTeamPay, canManageHr, role, entitlementsLoading, setView]);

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
  const showAllDeptsBadge = multiDept && (view === 'payouts' || view === 'expenses');
  const showMonthStepper =
    view === 'monthly' || view === 'expenses' || (view === 'payouts' && payoutPeriodScope === 'month');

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
    <div className="space-y-3 sm:space-y-4">
      <h1 className="sr-only">Numbers</h1>

      {/* Single slim toolbar row: non-wrapping horizontal tab strip on the left, active period control on the right */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex max-w-full flex-nowrap gap-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--paper)] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(
            [
              { key: 'overview', label: 'Trends' },
              { key: 'monthly', label: 'Monthly statement' },
              { key: 'payouts', label: 'Payouts' },
              { key: 'expenses', label: canViewPnl ? 'Expenses & P&L' : 'Expenses' },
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
                className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium sm:px-3 ${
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

        {view === 'overview' ? (
          !treatAsFrontDesk && (
            <div className="flex items-center gap-2" data-testid="trends-window-bar">
              <span className="hidden text-xs text-[var(--muted)] sm:inline">Window</span>
              <div className={segTrack} role="group" aria-label="Trend period">
                {TREND_WINDOWS.map((opt) => {
                  const active = (trendPeriodMode === 'mom' ? '6m' : trendPeriodMode) === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTrendWindow(opt.key)}
                      className={segOption(active)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" data-testid="numbers-shared-period-bar">
            <div className="flex flex-nowrap items-center gap-1.5">
              <select
                className={`${chipSelect} min-h-8 sm:min-h-9`}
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
                    className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-35 sm:min-h-9 sm:min-w-9"
                  >
                    ‹
                  </button>
                  <select
                    className={`${chipSelect} min-h-8 sm:min-h-9`}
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
                    className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-35 sm:min-h-9 sm:min-w-9"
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
            {showAllDeptsBadge && (
              <span
                data-testid="numbers-scope-badge"
                className="whitespace-nowrap rounded-full bg-[var(--amber-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber-strong)]"
                title="Salaries, settlements and overheads apply across the whole clinic"
              >
                All departments
              </span>
            )}
          </div>
        )}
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
          initialSection={effectivePayoutSection}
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
