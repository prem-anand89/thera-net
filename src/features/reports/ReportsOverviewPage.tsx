import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { dashboardService, reportService, repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { formatAmount } from '@/domain/money';
import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import {
  monthName,
  pacingMonthDateRange,
  projectMonthly,
  type FyMonth,
  monthDateRange,
} from '@/domain/fiscalYear';
import { clinicBillingConfig, clinicShareLabels, type NoReturnReasonItem } from '@/domain/types';
import type { MonthlyReport, TherapistMonthRow } from '@/services/reportService';
import { EnquiriesStatsCard } from './EnquiriesStatsCard';
import { InfoTip, SectionCard, th, td, tdNum, thNum, segOption, segTrack, filterChip } from '@/components/ui';
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore';
import { BarChart } from '@/components/BarChart';
import { RevenueTrendPanel } from '@/components/RevenueTrendPanel';
import { trendsRevenueLabel, trendsRevenuePaise } from '@/domain/trendsRevenue';
import { PieChart } from '@/components/PieChart';
import { TherapistComparisonCard } from '@/components/TherapistComparisonCard';
import { useShowTherapistComparison } from '@/components/useShowTherapistComparison';
import { ClinicUtilisationCard } from '@/components/ClinicUtilisationCard';
import { SingleVisitPatientsCard } from '@/components/SingleVisitPatientsCard';
import { SERIES_COLORS } from '@/components/chartColors';
import { clinicDepartments } from '@/domain/departments';
import { useDepartment } from '@/app/DepartmentContext';
import {
  buildTrendMonthsInRange,
  clampFocusMonth,
  focusMonthIndex,
  parseFocusMonth,
  parseInsightsTrendPeriodMode,
  prevFyMonth,
  trendPeriodLabel,
  type InsightsTrendPeriodMode,
} from './insightsTrendPeriod';
import { formatMonthPickerLabel, useCompactMonth } from './useCompactMonth';

type KpiComparisonMode = 'standard' | 'pacing' | 'projected';

const TREND_WINDOWS: { key: Exclude<InsightsTrendPeriodMode, 'mom'>; label: string }[] = [
  { key: '6m', label: '6m' },
  { key: 'ytd', label: 'YTD' },
  { key: 'fy', label: 'FY' },
];

/** Jump-nav sections, in the order they appear on the page — the "Full page
 *  restructure" this became: a long undifferentiated scroll of 6 cards had
 *  no way to jump to a specific one, same complaint the note editor had
 *  before its own jump-nav. "Therapist comparison" is conditional (only
 *  when TherapistComparisonCard itself would render something), so it's
 *  filtered per-render rather than being a fixed list. */
const DASHBOARD_SECTIONS: { key: string; label: string }[] = [
  { key: 'revenue', label: 'Revenue trend' },
  { key: 'therapistComparison', label: 'Team performance' },
  { key: 'utilisation', label: 'Clinic capacity' },
  { key: 'singleVisit', label: 'Single-visit patients' },
  { key: 'enquiries', label: 'Enquiries' },
  { key: 'referralSources', label: 'Referral sources' },
  { key: 'modalityUsage', label: 'Treatment modalities' },
];

/** Small helper for the KPI strip's up/down badge — null (not 0%) when the
 *  previous period was zero, since "up from nothing" isn't a meaningful
 *  percentage and showing one (often a huge or infinite number) would be
 *  actively misleading rather than just uninformative. */
function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** One "at a glance" KPI — value plus an optional trend badge versus the
 *  prior period. A plain StatTile has no room for the trend half of "more/
 *  better charts"; this is that shape without becoming a full chart component. */
function KpiCard({
  label,
  value,
  trendPct,
  trendLabel,
  lastMonthValue,
  priorLabel = 'Last month',
  projected = false,
}: {
  label: string;
  value: ReactNode;
  trendPct?: number | null;
  trendLabel?: string;
  /** The prior month's raw value, e.g. "₹38,200" — the ▲/▼ badge alone
   *  never showed what it was a percentage OF. */
  lastMonthValue?: ReactNode;
  /** Label prefix for `lastMonthValue` when `trendLabel` doesn't already start with `vs …`. */
  priorLabel?: string;
  /** Projected-mode visual safety cue — a dotted underline + tooltip, so
   *  an extrapolated figure is never mistaken for a settled one. */
  projected?: boolean;
}) {
  const valStr = typeof value === 'string' ? value : '';
  const isVeryLongValue = valStr.length >= 10;
  const isLongValue = valStr.length >= 8;

  return (
    <div className="min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2.5 sm:px-4 sm:py-3.5 shadow-2xs overflow-hidden">
      <div className="text-[11px] sm:text-xs font-medium uppercase tracking-wide text-[var(--muted)] truncate" title={label}>
        {label}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        <span
          className={`font-num font-semibold text-[var(--ink)] tracking-tight whitespace-nowrap ${isVeryLongValue
              ? 'text-base sm:text-lg tab:text-2xl'
              : isLongValue
                ? 'text-lg sm:text-xl tab:text-2xl'
                : 'text-xl sm:text-2xl'
            } ${projected ? 'border-b border-dotted border-[var(--muted)]' : ''}`}
          title={projected ? 'Projected — not a settled figure' : undefined}
        >
          {value}
        </span>
        {trendPct != null && (
          <span
            className="font-num whitespace-nowrap text-xs font-semibold shrink-0"
            style={{ color: trendPct >= 0 ? 'var(--moss)' : 'var(--rust)' }}
          >
            {trendPct >= 0 ? '▲' : '▼'} {Math.abs(trendPct)}%
          </span>
        )}
      </div>
      {(trendLabel || lastMonthValue != null) && (
        <div className="mt-0.5 text-[11px] text-[var(--muted)] break-words leading-tight">
          {/* A "vs …" label and the figure it compares against read as one phrase
              ("vs last month: ₹26,932"), not "vs last month · Last month: ₹26,932". */}
          {trendLabel && lastMonthValue != null && /(^|· )vs /.test(trendLabel) ? (
            <>
              {trendLabel}: {lastMonthValue}
            </>
          ) : (
            <>
              {trendLabel}
              {trendLabel && lastMonthValue != null && ' · '}
              {lastMonthValue != null && <>{priorLabel}: {lastMonthValue}</>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const ZERO_MONTH_ROW: Omit<TherapistMonthRow, 'therapistId' | 'therapistName'> = {
  billPaise: 0,
  clinicSharePaise: 0,
  tdsPaise: 0,
  postTaxPaise: 0,
  partnerSharePaise: 0,
  adjustmentPaise: 0,
  sharedPaise: 0,
  netClinicSharePaise: 0,
  netPostTaxPaise: 0,
  visitCount: 0,
  patientsTreated: 0,
  assistedVisitCount: 0,
  billedSessionCount: 0,
  uniquePatients: 0,
};

export function ReportsOverviewPage() {
  const clinic = useClinic();
  const compactMonth = useCompactMonth();
  const scope = useWorkspaceScope();
  const { canManageHr } = usePermissions();
  const { department } = useDepartment();
  const hasDepartmentFilter = clinicDepartments(clinic).length > 1;
  const labels = clinicShareLabels(clinic);
  const { partnerSplit } = clinicBillingConfig(clinic);
  const revenueLabel = trendsRevenueLabel({ clinicWide: scope.isClinicWideView, partnerSplit, ownLabel: labels.own });

  // Clinic-timezone current calendar month — anchors the trend window and
  // determines whether the focused KPI month is still in progress (allowing
  // pacing / month-end projection) or a completed past month.
  const todayIso = clinicToday(clinic);
  // Enquiries and referrals follow the page: the selected month, or the whole trend period.
  const [sourcesSpan, setSourcesSpan] = useState<'month' | 'window'>('window');
  const currentYear = Number(todayIso.slice(0, 4));
  const currentMonthNum = Number(todayIso.slice(5, 7));
  const currentDay = Number(todayIso.slice(8, 10));
  const currentMonth: FyMonth = useMemo(
    () => ({ year: currentYear, month: currentMonthNum }),
    [currentYear, currentMonthNum]
  );
  const todayDate = useMemo(
    () => new Date(currentYear, currentMonthNum - 1, currentDay),
    [currentYear, currentMonthNum, currentDay]
  );

  const navigate = useNavigate({ from: '/insights' });
  const insightsSearch = useSearch({ from: '/insights' });
  const trendPeriodMode = parseInsightsTrendPeriodMode(insightsSearch.period ?? '6m');
  const focusMonthRaw = parseFocusMonth(insightsSearch as Record<string, unknown>, todayDate);
  const monthsInRange = useMemo(
    () =>
      buildTrendMonthsInRange(trendPeriodMode, {
        fyStartMonth: clinic.fyStartMonth,
        momFocus: focusMonthRaw,
        asOf: todayDate,
      }),
    [trendPeriodMode, clinic.fyStartMonth, focusMonthRaw, todayDate]
  );
  const focusMonth = useMemo(
    () => clampFocusMonth(focusMonthRaw, monthsInRange),
    [focusMonthRaw, monthsInRange]
  );
  const trendFocusIndex = focusMonthIndex(monthsInRange, focusMonth);
  const trendPeriodCaption = trendPeriodLabel(trendPeriodMode, {
    fyStartMonth: clinic.fyStartMonth,
    momFocus: focusMonth,
    asOf: todayDate,
  });

  const isCurrentMonth =
    focusMonth.year === currentMonth.year && focusMonth.month === currentMonth.month;
  const prevFocusMonth = useMemo(() => prevFyMonth(focusMonth), [focusMonth]);

  useEffect(() => {
    if (insightsSearch.period != null) return;
    void navigate({
      search: (prev) => ({
        ...prev,
        period: 'ytd',
        year: currentYear,
        month: currentMonthNum,
      }),
      replace: true,
      resetScroll: false,
    });
  }, [insightsSearch.period, navigate, currentYear, currentMonthNum]);

  function updateTrendPeriod(
    next: Partial<{ period: InsightsTrendPeriodMode; year: number; month: number }>
  ) {
    const mode = next.period ?? trendPeriodMode;
    const momFocus =
      next.year != null && next.month != null
        ? { year: next.year, month: next.month }
        : focusMonth;
    const range = buildTrendMonthsInRange(mode, {
      fyStartMonth: clinic.fyStartMonth,
      momFocus,
      asOf: todayDate,
    });
    const focus = clampFocusMonth(momFocus, range);
    void navigate({
      search: (prev) => ({
        ...prev,
        period: mode,
        year: focus.year,
        month: focus.month,
      }),
      replace: true,
      resetScroll: false,
    });
  }

  function stepKpiMonth(delta: -1 | 1) {
    const total = focusMonth.year * 12 + (focusMonth.month - 1) + delta;
    const target: FyMonth = { year: Math.floor(total / 12), month: (total % 12) + 1 };
    if (target.year * 12 + target.month > currentMonth.year * 12 + currentMonth.month) return;

    const hasMonth = (range: FyMonth[]) =>
      range.some((m) => m.year === target.year && m.month === target.month);

    if (trendPeriodMode !== 'mom' && hasMonth(monthsInRange)) {
      updateTrendPeriod({ year: target.year, month: target.month });
      return;
    }
    const opts = { fyStartMonth: clinic.fyStartMonth, momFocus: target, asOf: todayDate };
    if (hasMonth(buildTrendMonthsInRange('6m', opts))) {
      updateTrendPeriod({ period: '6m', year: target.year, month: target.month });
      return;
    }
    if (hasMonth(buildTrendMonthsInRange('fy', opts))) {
      updateTrendPeriod({ period: 'fy', year: target.year, month: target.month });
      return;
    }
    updateTrendPeriod({ period: 'mom', year: target.year, month: target.month });
  }

  const trend = useLiveQuery(
    () => dashboardService.revenueTrend(clinic.id, monthsInRange, department),
    [clinic.id, monthsInRange, department]
  );
  const singleVisitPatients = useLiveQuery(
    () => dashboardService.singleVisitPatients(clinic.id, undefined, department),
    [clinic.id, department]
  );
  const referralSources = useLiveQuery(
    () => dashboardService.referralSourceStats(clinic.id, hasDepartmentFilter ? department : undefined),
    [clinic.id, hasDepartmentFilter, department]
  );
  const modalityUsage = useLiveQuery(
    () => (clinic.clinicalDocsEnabled ? dashboardService.modalityUsage(clinic.id) : undefined),
    [clinic.id, clinic.clinicalDocsEnabled]
  );
  // KPI strip data — follows `focusMonth` (defaulting to the current clinic
  // calendar month, and steerable to any prior month via the KPI stepper or
  // by clicking a month in the trend chart/table below).
  const focusDate = useMemo(
    () => new Date(focusMonth.year, focusMonth.month - 1, 15),
    [focusMonth.year, focusMonth.month]
  );
  const prevFocusDate = useMemo(
    () => new Date(prevFocusMonth.year, prevFocusMonth.month - 1, 15),
    [prevFocusMonth.year, prevFocusMonth.month]
  );

  // KPI comparison mode — Standard compares to the full prior month; Pacing
  // compares to the same elapsed days last month (a fairer "apples to apples"
  // trend early in the month); Projected extrapolates the current daily
  // average across the rest of the month. Pacing and Projected only apply
  // when viewing the current in-progress month; completed past months always
  // compare full-month vs full prior month.
  const [kpiMode, setKpiMode] = useState<KpiComparisonMode>('standard');
  const effectiveKpiMode: KpiComparisonMode = isCurrentMonth ? kpiMode : 'standard';
  const pacingRange = pacingMonthDateRange(currentMonth, todayDate);
  const pacingReport = useLiveQuery(
    () =>
      effectiveKpiMode === 'pacing'
        ? reportService.totalsForRange(clinic.id, pacingRange.from, pacingRange.to, department)
        : undefined,
    [clinic.id, pacingRange.from, pacingRange.to, effectiveKpiMode, department]
  );
  const repeatVisitsFocus = useLiveQuery(
    () =>
      dashboardService.repeatVisits(
        clinic.id,
        focusMonth,
        scope.scopeTherapistId,
        department
      ),
    [clinic.id, focusMonth.year, focusMonth.month, scope.scopeTherapistId, department]
  );
  const newPatientsFocus = useLiveQuery(
    () => dashboardService.monthlyNewCounts(clinic.id, focusDate, scope.scopeTherapistId, department),
    [clinic.id, focusMonth.year, focusMonth.month, scope.scopeTherapistId, department]
  );
  const newPatientsPrev = useLiveQuery(
    () => dashboardService.monthlyNewCounts(clinic.id, prevFocusDate, scope.scopeTherapistId, department),
    [clinic.id, prevFocusMonth.year, prevFocusMonth.month, scope.scopeTherapistId, department]
  );
  const repeatVisitsPrev = useLiveQuery(
    () =>
      dashboardService.repeatVisits(
        clinic.id,
        prevFocusMonth,
        scope.scopeTherapistId,
        department
      ),
    [clinic.id, prevFocusMonth.year, prevFocusMonth.month, scope.scopeTherapistId, department]
  );

  // When focusing the earliest month in the trend window (e.g. January in YTD),
  // its prior month isn't inside `trend`, so fetch it on demand for the delta badges.
  const prevInTrend = useMemo(
    () =>
      trend?.find(
        (r) => r.month.year === prevFocusMonth.year && r.month.month === prevFocusMonth.month
      ),
    [trend, prevFocusMonth.year, prevFocusMonth.month]
  );
  const prevMonthFallback = useLiveQuery(
    () => (prevInTrend ? undefined : reportService.monthly(clinic.id, prevFocusMonth, department)),
    [clinic.id, prevFocusMonth.year, prevFocusMonth.month, department, Boolean(prevInTrend)]
  );

  const categories = useMemo(
    () =>
      (trend ?? []).map(
        (r) => `${monthName(r.month.month).slice(0, 3)} '${String(r.month.year).slice(2)}`
      ),
    [trend]
  );

  // A trend line built mostly from months with zero activity (a clinic only
  // a few weeks old, or a therapist who just joined) reads as a dramatic
  // spike rather than what it actually is — not enough history yet.
  const monthsWithActivity = useMemo(
    () => (trend ?? []).filter((r) => r.total.visitCount > 0).length,
    [trend]
  );
  const hasEnoughTrendHistory = monthsWithActivity >= 2;

  // For a therapist, "the trend" is their own row each month — falling back
  // to an explicit zero row for a month they had no visits in, rather than
  // the whole clinic's total.
  const myMonthRow = (rows: TherapistMonthRow[]): TherapistMonthRow =>
    rows.find((row) => row.therapistId === scope.myTherapistId) ?? {
      ...ZERO_MONTH_ROW,
      therapistId: scope.myTherapistId ?? 'none',
      therapistName: '',
    };

  const trendRevenuePaise = useMemo(
    () =>
      (trend ?? []).map((r) =>
        trendsRevenuePaise(r, { clinicWide: scope.isClinicWideView, therapistId: scope.myTherapistId })
      ),
    [trend, scope.isClinicWideView, scope.myTherapistId]
  );

  const trendVisitCounts = useMemo(
    () =>
      (trend ?? []).map((r) => {
        if (scope.isClinicWideView) return r.total.visitCount;
        const row = r.rows.find((t) => t.therapistId === scope.myTherapistId);
        return row?.visitCount ?? 0;
      }),
    [trend, scope.isClinicWideView, scope.myTherapistId]
  );

  const trendInProgressIndices = useMemo(() => {
    return (trend ?? [])
      .map((r, i) => (r.month.year === currentYear && r.month.month === currentMonthNum ? i : -1))
      .filter((i) => i >= 0);
  }, [trend, currentYear, currentMonthNum]);

  // KPI strip reads the focused month from `trend` (falling back safely if a
  // mock returns a single-entry array), and compares against `prevFocusMonth`
  // from `trend` or the on-demand `prevMonthFallback`.
  const focusReport = useMemo(() => {
    if (!trend || trend.length === 0) return undefined;
    const byMonth = trend.find(
      (r) => r.month.year === focusMonth.year && r.month.month === focusMonth.month
    );
    return byMonth ?? trend[trendFocusIndex] ?? trend[trend.length - 1];
  }, [trend, focusMonth.year, focusMonth.month, trendFocusIndex]);
  const prevFocusReport = prevInTrend ?? prevMonthFallback;

  const focusMonthShort = monthName(focusMonth.month).slice(0, 3);
  const prevMonthShort = monthName(prevFocusMonth.month).slice(0, 3);
  const priorLabel = isCurrentMonth ? 'Last month' : prevMonthShort;
  const standardVsLabel = isCurrentMonth ? 'vs last month' : `vs ${prevMonthShort}`;

  const revenueRow = (report: Pick<MonthlyReport, 'rows' | 'total'> | undefined) =>
    report
      ? trendsRevenuePaise(report, { clinicWide: scope.isClinicWideView, therapistId: scope.myTherapistId })
      : null;
  const revenueFocus = revenueRow(focusReport);
  const revenuePrev = revenueRow(prevFocusReport);
  const revenuePacing = revenueRow(pacingReport);

  const visitsRow = (report: Pick<MonthlyReport, 'rows' | 'total'> | undefined) => {
    if (!report) return null;
    if (scope.isClinicWideView) return report.total.visitCount;
    return myMonthRow(report.rows).visitCount;
  };
  const visitsFocus = visitsRow(focusReport);
  const visitsPrev = visitsRow(prevFocusReport);
  const visitsPacing = visitsRow(pacingReport);

  // Projected mode — linear extrapolation of the current daily average
  // across the rest of the month (current in-progress month only).
  const daysInCurrentMonth = new Date(currentYear, currentMonthNum, 0).getDate();
  const revenueProjected =
    revenueFocus != null ? Math.round(projectMonthly(revenueFocus, currentDay, daysInCurrentMonth)) : null;
  const visitsProjected =
    visitsFocus != null ? Math.round(projectMonthly(visitsFocus, currentDay, daysInCurrentMonth)) : null;

  const revenueDisplay =
    effectiveKpiMode === 'projected' ? revenueProjected : revenueFocus;
  const revenueCompareValue = effectiveKpiMode === 'pacing' ? revenuePacing : revenuePrev;
  const revenueCompareLabel =
    effectiveKpiMode === 'pacing'
      ? 'vs same days last month'
      : effectiveKpiMode === 'projected'
        ? 'projected · vs last month'
        : standardVsLabel;

  const visitsDisplay = effectiveKpiMode === 'projected' ? visitsProjected : visitsFocus;
  const visitsCompareValue = effectiveKpiMode === 'pacing' ? visitsPacing : visitsPrev;
  const visitsCompareLabel =
    effectiveKpiMode === 'pacing'
      ? 'vs same days last month'
      : effectiveKpiMode === 'projected'
        ? 'projected · vs last month'
        : standardVsLabel;

  const notProjectable = effectiveKpiMode !== 'standard' ? ' (calendar month)' : '';

  // Average charge/session — always the clinic-wide figure for the focused month.
  const avgChargePerSession =
    focusReport && focusReport.total.billedSessionCount > 0
      ? Math.round(focusReport.total.billPaise / focusReport.total.billedSessionCount)
      : null;

  // Jump-nav: mobile chips + desktop rail, same sticky/IntersectionObserver
  // pattern as the note editor's — a flat list here (no SOAP-style
  // grouping) since six items reads fine as one row/column without it.
  const [activeSection, setActiveSection] = useState(DASHBOARD_SECTIONS[0].key);
  const [singleVisitExpanded, setSingleVisitExpanded] = useState(false);
  const sectionRefs = useRef(new Map<string, HTMLDivElement>());
  const suppressSpyRef = useRef(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (suppressSpyRef.current) return;
        const visible = entries.filter((e) => e.isIntersecting);
        if (visible.length === 0) return;
        const topMost = visible.reduce((a, b) =>
          a.boundingClientRect.top <= b.boundingClientRect.top ? a : b
        );
        const key = [...sectionRefs.current.entries()].find(([, el]) => el === topMost.target)?.[0];
        if (key) setActiveSection(key);
      },
      { rootMargin: '-15% 0px -70% 0px', threshold: 0 }
    );
    for (const el of sectionRefs.current.values()) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function jumpToSection(key: string) {
    if (key === 'singleVisit') {
      setSingleVisitExpanded(true);
    }
    setActiveSection(key);
    suppressSpyRef.current = true;
    sectionRefs.current.get(key)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      suppressSpyRef.current = false;
    }, 600);
  }

  const showTherapistComparison = useShowTherapistComparison();
  // When HR is off (or plan lacks Practice Pro HR), treat Manager like Front Desk: operational trends only.
  const treatAsFrontDesk = scope.isFrontDesk || (scope.isManager && !canManageHr);
  const showRevenue = !treatAsFrontDesk;
  const showUtilisation = scope.isAdmin || (scope.isManager && canManageHr);
  const showModalities = Boolean(clinic.clinicalDocsEnabled) && (scope.isAdmin || Boolean(scope.myTherapistId));
  // Same people who can read the requests table.
  const showEnquiries = scope.isAdmin || scope.isFrontDesk || scope.isManager;
  const shortMonth = (m: FyMonth) => `${monthName(m.month).slice(0, 3)} ${m.year}`;
  const monthLabel = shortMonth(focusMonth);
  const firstMonth = monthsInRange[0] ?? focusMonth;
  const lastMonth = monthsInRange[monthsInRange.length - 1] ?? focusMonth;
  const windowRange = { from: monthDateRange(firstMonth).from, to: monthDateRange(lastMonth).to };
  const windowLabel = `${shortMonth(firstMonth)} – ${shortMonth(lastMonth)}`;
  const jumpTargets = DASHBOARD_SECTIONS.filter(
    (s) =>
      (s.key !== 'revenue' || showRevenue) &&
      (s.key !== 'therapistComparison' || (showRevenue && showTherapistComparison)) &&
      (s.key !== 'utilisation' || showUtilisation) &&
      (s.key !== 'modalityUsage' || showModalities) &&
      (s.key !== 'enquiries' || showEnquiries)
  );

  // Referral sources — a slice is always "active" (defaults to the top
  // source) so the detail panel never goes blank; clicking re-picks which
  // one, but never toggles off to nothing (that's what PieChart's own
  // deselect-to-null would otherwise do on a second click of the same slice).
  const [referralSelectedSource, setReferralSelectedSource] = useState<string | null>(null);
  const referralActive =
    (referralSelectedSource
      ? referralSources?.find((r) => r.source === referralSelectedSource)
      : undefined) ?? referralSources?.[0];
  const referralPieSources = useMemo(
    () => (referralSources ?? []).filter((r) => r.count > 0),
    [referralSources]
  );
  const referralPieSelectedIdx = referralActive
    ? referralPieSources.findIndex((r) => r.source === referralActive.source)
    : -1;
  const referralUnvisitedSources = useMemo(
    () => (referralSources ?? []).filter((r) => r.count === 0 && r.registered > 0),
    [referralSources]
  );
  const referralNeedsDetail = referralActive?.detailLabel != null;
  // Doctor / hospital / referring-patient names already merged by the service (spellings that normalise alike are one).
  const referralDetailGroups = useMemo(
    () =>
      !referralActive || !referralNeedsDetail
        ? []
        : referralActive.groups.map(
            (g) =>
              [g.name, { patients: g.patients, visits: g.visits, revenuePaise: g.revenuePaise }] as [
                string,
                { patients: number; visits: number; revenuePaise: number },
              ]
          ),
    [referralActive, referralNeedsDetail]
  );
  // Long lists (every patient under one source) collapse to a first page.
  const referralResetKey = referralActive?.source ?? '';
  const referralPatientsList = useShowMore(referralActive?.patients ?? [], referralResetKey, 5);
  const referralGroupsList = useShowMore(referralDetailGroups, referralResetKey, 5);

  // The clinic's own "why didn't they come back" list
  const noReturnReasons = useLiveQuery(
    () => repos.noReturnReasonCatalog.list(clinic.id, true),
    [clinic.id]
  );

  async function toggleReasonActive(item: NoReturnReasonItem) {
    await repos.noReturnReasonCatalog.put({
      ...item,
      active: !item.active,
      updatedAt: new Date().toISOString(),
    });
  }

  async function setPatientReason(patientId: string, reasonId: string) {
    const patient = await repos.patients.get(patientId);
    if (!patient) return;
    await repos.patients.put({
      ...patient,
      noReturnReasonId: reasonId || null,
      updatedAt: new Date().toISOString(),
    });
  }

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* "At a glance" KPI strip — the top-of-page hierarchy this page
          otherwise lacked entirely; a long scroll of section cards gave no
          sense of "how's this month going" without reading the revenue
          chart. Trend badges compare to the prior calendar month; null
          (not a literal "0%") when there's nothing to compare against yet. */}
      {/* xl (1280px), not lg (1024px), for the 6-across row — six cards at
          lg's narrower column width squeezed the Revenue card's "▲ 12%"
          trend badge past its own card edge (the longest value + widest
          label of the six). sm:grid-cols-3 already gives every width from
          640px up two comfortable rows of 3 in the meantime. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start">
          <div className="inline-flex items-center gap-1" data-testid="kpi-month-stepper">
            <button
              type="button"
              aria-label="Previous KPI month"
              onClick={() => stepKpiMonth(-1)}
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-35"
            >
              ‹
            </button>
            <span
              data-testid="kpi-month-label"
              className="min-w-[4.75rem] px-1 text-center text-xs font-semibold text-[var(--ink)] sm:min-w-[6.75rem] sm:px-1.5"
            >
              {formatMonthPickerLabel(focusMonth, compactMonth)}
            </span>
            <button
              type="button"
              aria-label="Next KPI month"
              disabled={isCurrentMonth}
              onClick={() => stepKpiMonth(1)}
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--teal)] hover:bg-[var(--paper)] disabled:opacity-35"
            >
              ›
            </button>
            {!isCurrentMonth && (
              <button
                type="button"
                onClick={() =>
                  updateTrendPeriod({
                    period: trendPeriodMode === 'mom' ? 'ytd' : trendPeriodMode,
                    year: currentMonth.year,
                    month: currentMonth.month,
                  })
                }
                className="ml-0.5 rounded-full border border-[var(--teal)]/40 bg-[var(--teal-mist)] px-2 py-0.5 text-[11px] font-medium text-[var(--teal-strong)] hover:bg-[var(--teal-light)] sm:ml-1 sm:px-2.5 sm:text-xs"
              >
                This month
              </button>
            )}
          </div>

          {!treatAsFrontDesk && (
            <div className="flex items-center gap-1.5" data-testid="trends-window-bar">
              <div className={segTrack} role="group" aria-label="Trend period">
                {TREND_WINDOWS.map((opt) => {
                  const active = (trendPeriodMode === 'mom' ? '6m' : trendPeriodMode) === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateTrendPeriod({ period: opt.key })}
                      className={`${segOption(active)} px-2.5`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {isCurrentMonth ? (
          <div className="flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="hidden text-xs font-medium uppercase tracking-wide text-[var(--muted)] sm:inline">
              Compare
            </span>
            <div className={segTrack} role="group" aria-label="Compare">
              {([
                { key: 'standard', label: 'vs last month', shortLabel: 'vs last mo.' },
                { key: 'pacing', label: 'Same day last month', shortLabel: 'Same day' },
                { key: 'projected', label: 'Month-end projection', shortLabel: 'Projected' },
              ] as { key: KpiComparisonMode; label: string; shortLabel: string }[]).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  aria-label={opt.label}
                  aria-pressed={kpiMode === opt.key}
                  onClick={() => setKpiMode(opt.key)}
                  className={`${segOption(kpiMode === opt.key)} whitespace-nowrap px-2.5 sm:px-3`}
                >
                  <span className="sm:hidden" aria-hidden="true">{opt.shortLabel}</span>
                  <span className="hidden sm:inline" aria-hidden="true">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <span className="text-xs text-[var(--muted)]" data-testid="kpi-past-month-compare">
            Comparing {monthName(focusMonth.month)} vs {monthName(prevFocusMonth.month)}
          </span>
        )}
      </div>
      <div
        data-testid="kpi-strip"
        className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${showRevenue ? 'xl:grid-cols-6' : 'xl:grid-cols-4'}`}
      >
        {showRevenue && (
          <KpiCard
            label={scope.isClinicWideView ? revenueLabel : `My ${revenueLabel}`}
            value={revenueDisplay != null ? formatAmount(revenueDisplay) : '—'}
            projected={effectiveKpiMode === 'projected'}
            trendPct={
              revenueDisplay != null && revenueCompareValue != null
                ? pctChange(revenueDisplay, revenueCompareValue)
                : null
            }
            trendLabel={revenueCompareLabel}
            lastMonthValue={revenueCompareValue != null ? formatAmount(revenueCompareValue) : undefined}
            priorLabel={priorLabel}
          />
        )}
        <KpiCard
          label={scope.isClinicWideView ? 'Visits' : 'My visits'}
          value={visitsDisplay ?? '—'}
          projected={effectiveKpiMode === 'projected'}
          trendPct={
            visitsDisplay != null && visitsCompareValue != null
              ? pctChange(visitsDisplay, visitsCompareValue)
              : null
          }
          trendLabel={visitsCompareLabel}
          lastMonthValue={visitsCompareValue ?? undefined}
          priorLabel={priorLabel}
        />
        {showRevenue && (
          <KpiCard
            label="Avg. charge / session"
            value={avgChargePerSession != null ? formatAmount(avgChargePerSession) : '—'}
            trendLabel={isCurrentMonth ? 'clinic-wide this month' : `clinic-wide in ${focusMonthShort}`}
          />
        )}
        <KpiCard
          label={scope.isClinicWideView ? 'Repeat visits (30d)' : 'My repeat visits (30d)'}
          value={repeatVisitsFocus?.ratePct != null ? `${repeatVisitsFocus.ratePct}%` : '—'}
          trendPct={
            effectiveKpiMode === 'standard' && repeatVisitsFocus?.ratePct != null && repeatVisitsPrev?.ratePct != null
              ? pctChange(repeatVisitsFocus.ratePct, repeatVisitsPrev.ratePct)
              : null
          }
          trendLabel={
            repeatVisitsFocus
              ? `${repeatVisitsFocus.repeatCount} of ${repeatVisitsFocus.totalVisits} visits${notProjectable}`
              : undefined
          }
          lastMonthValue={
            effectiveKpiMode === 'standard' && repeatVisitsPrev?.ratePct != null ? `${repeatVisitsPrev.ratePct}%` : undefined
          }
          priorLabel={priorLabel}
        />
        <KpiCard
          label={scope.isClinicWideView ? 'New patients' : 'My new patients'}
          value={newPatientsFocus?.newPatients ?? '—'}
          trendPct={
            effectiveKpiMode === 'standard' && newPatientsFocus && newPatientsPrev
              ? pctChange(newPatientsFocus.newPatients, newPatientsPrev.newPatients)
              : null
          }
          trendLabel={`${standardVsLabel}${notProjectable}`}
          lastMonthValue={effectiveKpiMode === 'standard' && newPatientsPrev ? newPatientsPrev.newPatients : undefined}
          priorLabel={priorLabel}
        />
        <KpiCard
          label={
            isCurrentMonth
              ? scope.isClinicWideView
                ? 'Packages this month'
                : 'My packages this month'
              : scope.isClinicWideView
                ? 'Packages'
                : 'My packages'
          }
          value={newPatientsFocus?.newPackages ?? '—'}
          trendLabel={notProjectable ? notProjectable.trim() : undefined}
          lastMonthValue={effectiveKpiMode === 'standard' && newPatientsPrev ? newPatientsPrev.newPackages : undefined}
          priorLabel={priorLabel}
        />
      </div>

      {/* Jump-nav — sticky under Shell's own header, same pattern the note
          editor uses. A horizontal chip row at every width now (used to be
          mobile-only, with a persistent left-side rail taking sidebar
          space on desktop) — the rail cost more room than a page of
          reference cards, glanced at rather than edited, actually needed. */}
      {/* Jump-nav row with fixed Print button */}
      <div className="sticky top-[var(--app-header-h,3.5rem)] z-20 -mx-4 flex items-center border-b border-[var(--border)] bg-[var(--paper)]">
        {/* Scrollable Jump Targets */}
        <nav className="flex flex-1 gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {jumpTargets.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-current={activeSection === key ? 'true' : undefined}
              onClick={() => jumpToSection(key)}
              className={`shrink-0 ${filterChip(activeSection === key)}`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Fixed Action Button */}
        <div className="shrink-0 border-l border-[var(--border)] bg-[var(--paper)] px-3 py-2 z-10 shadow-[-4px_0_8px_var(--paper)]">
          <Link
            to="/insights/trends-print"
            search={{ year: focusMonth.year, month: focusMonth.month, period: trendPeriodMode }}
            className="flex items-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] shadow-sm hover:bg-[var(--paper)] transition-colors"
          >
            <span className="hidden sm:inline">Print / PDF</span>
            <span className="sm:hidden">Print</span>
          </Link>
        </div>
      </div>

      <div className="space-y-6">
        {showRevenue && (
          <div
            ref={(el) => {
              if (el) sectionRefs.current.set('revenue', el);
              else sectionRefs.current.delete('revenue');
            }}
            className="scroll-mt-[calc(var(--app-header-h,3.5rem)+3.5rem)]"
          >
            <SectionCard
              title={
                scope.isClinicWideView
                  ? 'Revenue trend'
                  : `My revenue trend (${revenueLabel})`
              }
              action={<span className="text-xs font-medium text-[var(--muted)]">{trendPeriodCaption}</span>}
            >
              {trend && !hasEnoughTrendHistory && (
                <p className="py-8 text-center text-sm text-[var(--muted)]">
                  Not enough data yet — a trend needs at least two months of visits to be meaningful.
                </p>
              )}
              {trend && hasEnoughTrendHistory && (
                <RevenueTrendPanel
                  categories={categories}
                  months={monthsInRange}
                  revenuePaise={trendRevenuePaise}
                  visitCounts={trendVisitCounts}
                  revenueColumnLabel={revenueLabel}
                  currentMonthIndices={trendInProgressIndices}
                  selectedIndex={trendFocusIndex}
                  onSelectIndex={(i) => {
                    if (i == null) return;
                    const m = monthsInRange[i];
                    if (m) updateTrendPeriod({ year: m.year, month: m.month });
                  }}
                />
              )}
            </SectionCard>
          </div>
        )}

        {showRevenue && showTherapistComparison && (
          <div
            ref={(el) => {
              if (el) sectionRefs.current.set('therapistComparison', el);
              else sectionRefs.current.delete('therapistComparison');
            }}
            className="scroll-mt-[calc(var(--app-header-h,3.5rem)+3.5rem)]"
          >
            <TherapistComparisonCard
              controlledTrend
              trendData={trend}
              chartMonthIndex={trendFocusIndex}
              onChartMonthIndexChange={(i) => {
                const m = monthsInRange[i];
                if (m) updateTrendPeriod({ year: m.year, month: m.month });
              }}
            />
          </div>
        )}

        {showUtilisation && (
          <div
            ref={(el) => {
              if (el) sectionRefs.current.set('utilisation', el);
              else sectionRefs.current.delete('utilisation');
            }}
            className="scroll-mt-[calc(var(--app-header-h,3.5rem)+3.5rem)]"
          >
            <ClinicUtilisationCard
              controlledGranularity={trendPeriodMode === 'mom' ? '6m' : trendPeriodMode}
              focusMonth={focusMonth}
              onSelectMonth={(m) => updateTrendPeriod({ year: m.year, month: m.month })}
            />
          </div>
        )}

        <SingleVisitPatientsCard
          patients={singleVisitPatients}
          noReturnReasons={noReturnReasons}
          onSetPatientReason={setPatientReason}
          onToggleReasonActive={toggleReasonActive}
          onAddReason={async (name, isClosed) => {
            await repos.noReturnReasonCatalog.put({
              id: crypto.randomUUID(),
              clinicId: clinic.id,
              name,
              isClosed,
              active: true,
              updatedAt: new Date().toISOString(),
            });
          }}
          clinicId={clinic.id}
          clinicName={clinic.name}
          expanded={singleVisitExpanded}
          onExpandedChange={setSingleVisitExpanded}
          defaultExpanded={false}
          sectionRefCallback={(el) => {
            if (el) sectionRefs.current.set('singleVisit', el);
            else sectionRefs.current.delete('singleVisit');
          }}
        />

        {showModalities && (
          <div
            ref={(el) => {
              if (el) sectionRefs.current.set('modalityUsage', el);
              else sectionRefs.current.delete('modalityUsage');
            }}
            className="scroll-mt-[calc(var(--app-header-h,3.5rem)+3.5rem)]"
          >
            <SectionCard title="Treatment modalities" subtitle="From clinical notes">
              {modalityUsage === undefined ? null : modalityUsage.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--muted)]">
                  No modalities recorded in any clinical note yet.
                </p>
              ) : (
                <BarChart
                  categories={modalityUsage.map((m) => m.modality)}
                  series={[
                    {
                      label: 'Times used',
                      color: SERIES_COLORS[2],
                      values: modalityUsage.map((m) => m.count),
                    },
                  ]}
                />
              )}
            </SectionCard>
          </div>
        )}

        {showEnquiries && (
          <div
            ref={(el) => {
              if (el) sectionRefs.current.set('enquiries', el);
              else sectionRefs.current.delete('enquiries');
            }}
            className="scroll-mt-[calc(var(--app-header-h,3.5rem)+3.5rem)]"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--ink)]">Where patients come from</h2>
              <div className={segTrack} role="group" aria-label="Period for enquiries">
                <button type="button" className={segOption(sourcesSpan === 'month')} aria-pressed={sourcesSpan === 'month'} onClick={() => setSourcesSpan('month')}>
                  {monthLabel}
                </button>
                <button type="button" className={segOption(sourcesSpan === 'window')} aria-pressed={sourcesSpan === 'window'} onClick={() => setSourcesSpan('window')}>
                  {windowLabel}
                </button>
              </div>
            </div>
            <EnquiriesStatsCard
              clinicId={clinic.id}
              today={todayIso}
              timeZone={clinicTimezone(clinic)}
              range={sourcesSpan === 'month' ? monthDateRange(focusMonth) : windowRange}
              previous={sourcesSpan === 'month' ? monthDateRange(prevFocusMonth) : null}
              periodLabel={sourcesSpan === 'month' ? monthLabel : windowLabel}
              showBilled={showRevenue}
              allDepartments={hasDepartmentFilter}
            />
          </div>
        )}

        <div
          ref={(el) => {
            if (el) sectionRefs.current.set('referralSources', el);
            else sectionRefs.current.delete('referralSources');
          }}
          className="scroll-mt-[calc(var(--app-header-h,3.5rem)+3.5rem)]"
        >
          <SectionCard
            title="Referral sources"
            badge={
              <InfoTip
                align="left"
                text="Tap a slice to inspect its patients. Doctor and hospital referrals break down by partner name."
              />
            }
          >
            {referralSources && referralSources.length > 0 && referralActive ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-3">
                  {referralPieSources.length > 0 && (
                    <PieChart
                      data={referralPieSources.map((r) => ({ label: r.source, value: r.count }))}
                      showPercent
                      selectedIndex={referralPieSelectedIdx >= 0 ? referralPieSelectedIdx : null}
                      onSelect={(i) => {
                        if (i != null && referralPieSources[i]) {
                          setReferralSelectedSource(referralPieSources[i].source);
                        }
                      }}
                    />
                  )}
                  {referralUnvisitedSources.length > 0 && (
                    <div className="space-y-1.5" data-testid="referral-unvisited-sources">
                      <p className="text-xs font-medium text-[var(--muted)]">
                        Registered, no visits yet
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {referralUnvisitedSources.map((r) => {
                          const selected = referralActive.source === r.source;
                          return (
                            <button
                              key={r.source}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setReferralSelectedSource(r.source)}
                              className={`min-h-8 rounded-full border px-2.5 text-xs font-medium transition-colors ${
                                selected
                                  ? 'border-[var(--teal)] bg-[var(--teal-mist)] text-[var(--teal-strong)]'
                                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                              }`}
                            >
                              {r.source} · {r.registered} registered
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium text-[var(--ink)]">
                      {referralActive.source}
                    </h3>
                    <span data-testid="referral-active-count" className="text-xs text-[var(--muted)]">
                      {referralActive.patients.length === 0 && referralActive.registered > 0
                        ? `${referralActive.registered} registered`
                        : `${referralActive.patients.length} patient${referralActive.patients.length === 1 ? '' : 's'}`}
                    </span>
                  </div>
                  {!hasDepartmentFilter && referralActive.registered > 0 && (
                    <p data-testid="referral-conversion" className="mb-2 text-xs text-[var(--muted)]">
                      {referralActive.registered} registered · {referralActive.visited} visited (
                      {Math.round((referralActive.visited / referralActive.registered) * 100)}%) ·{' '}
                      {referralActive.returned} returned
                    </p>
                  )}
                  {referralActive.patients.length === 0 && referralActive.registered > 0 ? (
                    <p className="rounded-lg border border-[var(--border)] bg-[var(--paper)]/50 px-3 py-2.5 text-xs text-[var(--muted)]">
                      No visits recorded yet.
                    </p>
                  ) : (
                    <>
                  {/* Below tab: — boxed rows instead of a 3-4 column
                        table too tight on a phone. */}
                  <div className="tab:hidden space-y-1.5">
                    {referralNeedsDetail
                      ? referralGroupsList.visible.map(([name, g]) => (
                        <div
                          key={name}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                        >
                          <span className="min-w-0 truncate">{name}</span>
                          <span className="font-num shrink-0 text-xs text-[var(--muted)]">
                            {g.patients} patient{g.patients === 1 ? '' : 's'} · {g.visits} visit
                            {g.visits === 1 ? '' : 's'} · {formatAmount(g.revenuePaise)}
                          </span>
                        </div>
                      ))
                      : referralPatientsList.visible.map((p) => (
                        <div
                          key={p.patientId}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="block truncate">{p.patientName}</span>
                            <span className="block text-xs text-[var(--muted)]">{p.mrno}</span>
                          </span>
                          <span className="font-num shrink-0 text-xs text-[var(--muted)]">
                            {p.visitCount} visit{p.visitCount === 1 ? '' : 's'} ·{' '}
                            {formatAmount(p.revenuePaise)}
                          </span>
                        </div>
                      ))}
                  </div>

                  <div className="hidden tab:block overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
                    <div className="overflow-x-auto overscroll-x-contain">
                      <table className="min-w-full divide-y divide-[var(--border)]">
                        {referralNeedsDetail ? (
                          <>
                            <thead className="bg-[var(--paper)]">
                              <tr>
                                <th className={th}>{referralActive.detailLabel ?? 'Name'}</th>
                                <th className={thNum}>Patients</th>
                                <th className={thNum}>Visits</th>
                                <th className={thNum}>Revenue</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                              {referralGroupsList.visible.map(([name, g]) => (
                                <tr key={name} className="hover:bg-[var(--paper)]/50 transition-colors">
                                  <td className={`${td} font-medium`}>{name}</td>
                                  <td className={tdNum}>{g.patients}</td>
                                  <td className={tdNum}>{g.visits}</td>
                                  <td className={tdNum}>{formatAmount(g.revenuePaise)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot className="border-t-2 border-[var(--border)] bg-[var(--paper)] font-semibold text-sm">
                              <tr>
                                <td className={`${td} font-bold text-[var(--ink)]`}>
                                  {referralGroupsList.hasMore ? `Total (all ${referralGroupsList.total})` : 'Total'}
                                </td>
                                <td className={`${tdNum} font-bold text-[var(--ink)]`}>
                                  {referralDetailGroups.reduce((s, [, g]) => s + g.patients, 0)}
                                </td>
                                <td className={`${tdNum} font-bold text-[var(--ink)]`}>
                                  {referralDetailGroups.reduce((s, [, g]) => s + g.visits, 0)}
                                </td>
                                <td className={`${tdNum} font-bold text-[var(--ink)]`}>
                                  {formatAmount(referralDetailGroups.reduce((s, [, g]) => s + g.revenuePaise, 0))}
                                </td>
                              </tr>
                            </tfoot>
                          </>
                        ) : (
                          <>
                            <thead className="bg-[var(--paper)]">
                              <tr>
                                <th className={th}>Patient</th>
                                <th className={thNum}>Visits</th>
                                <th className={thNum}>Revenue</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                              {referralPatientsList.visible.map((p) => (
                                <tr key={p.patientId} className="hover:bg-[var(--paper)]/50 transition-colors">
                                  <td className={td}>
                                    <span className="font-medium">{p.patientName}</span>{' '}
                                    <span className="text-[var(--muted)]">{p.mrno}</span>
                                  </td>
                                  <td className={tdNum}>{p.visitCount}</td>
                                  <td className={tdNum}>{formatAmount(p.revenuePaise)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot className="border-t-2 border-[var(--border)] bg-[var(--paper)] font-semibold text-sm">
                              <tr>
                                <td className={`${td} font-bold text-[var(--ink)]`}>
                                  {referralPatientsList.hasMore ? `Total (all ${referralPatientsList.total})` : 'Total'}
                                </td>
                                <td className={`${tdNum} font-bold text-[var(--ink)]`}>
                                  {referralActive.patients.reduce((s, p) => s + p.visitCount, 0)}
                                </td>
                                <td className={`${tdNum} font-bold text-[var(--ink)]`}>
                                  {formatAmount(referralActive.patients.reduce((s, p) => s + p.revenuePaise, 0))}
                                </td>
                              </tr>
                            </tfoot>
                          </>
                        )}
                      </table>
                    </div>
                  </div>
                  <ShowMoreFooter
                    list={referralNeedsDetail ? referralGroupsList : referralPatientsList}
                    noun={referralNeedsDetail ? 'entries' : 'patients'}
                  />
                    </>
                  )}
                </div>
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-[var(--muted)]">No referral data yet.</p>
            )}
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
