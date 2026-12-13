import { useCallback, useEffect, useMemo } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import type { FyMonth } from '@/domain/fiscalYear';
import { ReportsOverviewPage } from './ReportsOverviewPage';
import { PayoutsPage } from './PayoutsPage';
import { MonthlyStatementPage } from './MonthlyStatementPage';
import { ExpensesPage } from './ExpensesPage';
type InsightsView = 'overview' | 'monthly' | 'payouts' | 'expenses';

/**
 * Numbers nav tab: what you read periodically, as opposed to Ledger (what
 * you act on daily). Trends is the Dashboard (patient retention, packages,
 * revenue trend, referral sources); Monthly statement is the
 * full per-therapist Bill/Clinic Share/TDS/Post-Tax/Partner Share breakdown;
 * Payouts holds partner settlement and therapist pay. Selected year/month is
 * preserved in URL search across Monthly statement and Payouts.
 */
export function ReportsPage() {
  const { canViewMonthlyStatement, canViewTeamPay, canManageHr, role, entitlementsLoading } = usePermissions();
  const { isClinicWideView } = useWorkspaceScope();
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

  const urlMonth: FyMonth | undefined = useMemo(
    () => (search.year && search.month ? { year: search.year, month: search.month } : undefined),
    [search.year, search.month]
  );

  const setView = useCallback(
    (next: InsightsView) => {
      const monthParams =
        next !== 'overview' && search.year && search.month ? { year: search.year, month: search.month } : {};
      void navigate({
        to: '/insights',
        search: next === 'overview' ? {} : { tab: next, ...monthParams },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, search.year, search.month]
  );

  const setUrlMonth = useCallback(
    (m: FyMonth) => {
      void navigate({
        to: '/insights',
        search: view === 'overview' ? { year: m.year, month: m.month } : { tab: view, year: m.year, month: m.month },
        replace: true,
        resetScroll: false,
      });
    },
    [navigate, view]
  );

  // Flipping entitlements mid-session shouldn't leave someone stranded on a tab that just disappeared.
  useEffect(() => {
    if (entitlementsLoading) return;
    if (view === 'monthly' && role !== 'unknown' && !canViewMonthlyStatement) setView('overview');
    if (view === 'payouts' && role !== 'unknown' && !canViewTeamPay) setView('overview');
    if (view === 'expenses' && role !== 'unknown' && !canManageHr) setView('overview');
  }, [view, canViewMonthlyStatement, canViewTeamPay, canManageHr, role, entitlementsLoading, setView]);

  // Nav already hides the Reports link for a plain therapist (Shell.tsx);
  // this guard covers a direct URL hit (old bookmark, typed link) instead
  // of silently rendering clinic-wide aggregates. The therapist comparison
  // chart is the one exception (decision 4) — it lives on Workspace instead,
  // reachable without this tab.
  if (!isClinicWideView) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Numbers</h1>
        <p className="text-sm text-[var(--muted)]">
          Numbers are visible to admins and front desk. Your own numbers are on Workspace.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Phones reach Reports through More, so it keeps a compact title
          there; from sm: the top nav names the page. */}
      <h1 className="font-display text-lg font-semibold text-[var(--ink)] sm:sr-only">Numbers</h1>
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

      {view === 'overview' && <ReportsOverviewPage />}
      {view === 'monthly' && canViewMonthlyStatement && (
        <MonthlyStatementPage selectedMonth={urlMonth} onSelectMonth={setUrlMonth} />
      )}
      {view === 'payouts' && canViewTeamPay && (
        <PayoutsPage selectedMonth={urlMonth} onSelectMonth={setUrlMonth} />
      )}
      {view === 'expenses' && canManageHr && (
        <ExpensesPage selectedMonth={urlMonth} onSelectMonth={setUrlMonth} />
      )}
    </div>
  );
}
