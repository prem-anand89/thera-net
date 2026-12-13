import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { dashboardService, reportService, repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { useWorkspaceScope } from '@/app/useWorkspaceScope';
import { formatAmount } from '@/domain/money';
import {
  monthName,
  pacingMonthDateRange,
  projectMonthly,
} from '@/domain/fiscalYear';
import { clinicBillingConfig, clinicShareLabels, type NoReturnReasonItem } from '@/domain/types';
import type { MonthlyReport, TherapistMonthRow } from '@/services/reportService';
import { SectionCard, th, td, tdNum, thNum, segOption, segTrack, filterChip } from '@/components/ui';
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore';
import { BarChart } from '@/components/BarChart';
import { RevenueTrendPanel } from '@/components/RevenueTrendPanel';
import { PieChart } from '@/components/PieChart';
import { TherapistComparisonCard } from '@/components/TherapistComparisonCard';
import { useShowTherapistComparison } from '@/components/useShowTherapistComparison';
import { ClinicUtilisationCard } from '@/components/ClinicUtilisationCard';
import { SingleVisitPatientsCard } from '@/components/SingleVisitPatientsCard';
import { SERIES_COLORS } from '@/components/chartColors';
import { clinicDepartments } from '@/domain/departments';
import { useDepartment } from '@/app/DepartmentContext';
import { InsightsTrendPeriodBar } from './InsightsTrendPeriodBar';
import {
  buildTrendMonthsInRange,
  clampFocusMonth,
  focusMonthIndex,
  parseFocusMonth,
  parseInsightsTrendPeriodMode,
  trendPeriodLabel,
  type InsightsTrendPeriodMode,
} from './insightsTrendPeriod';

type KpiComparisonMode = 'standard' | 'pacing' | 'projected';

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
  projected = false,
}: {
  label: string;
  value: ReactNode;
  trendPct?: number | null;
  trendLabel?: string;
  /** The prior month's raw value, e.g. "₹38,200" — the ▲/▼ badge alone
   *  never showed what it was a percentage OF. */
  lastMonthValue?: ReactNode;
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
              {lastMonthValue != null && <>Last month: {lastMonthValue}</>}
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
  const scope = useWorkspaceScope();
  const { canManageHr } = usePermissions();
  const { department } = useDepartment();
  const hasDepartmentFilter = clinicDepartments(clinic).length > 1;
  const labels = clinicShareLabels(clinic);
  const { partnerSplit } = clinicBillingConfig(clinic);
  // A 0% TDS rate leaves the revenue split itself in place, but with
  // nothing actually withheld "Post-Tax" no longer describes the figure —
  // it's just the clinic's share, same wording as a non-split clinic.
  // For trend views spanning multiple months, check actual TDS in the data
  // when available; for consistency with single-month report pages.
  const revenueLabel = partnerSplit ? `Post-Tax ${labels.own}` : 'Revenue';

  // Revenue trend period — the KPI strip's "this/last month" figures only
  // ever read the final two entries, which stay the same regardless of how
  // far back the window extends, so one query serves both the KPI strip and
  // the trend chart below.
  const navigate = useNavigate({ from: '/insights' });
  const insightsSearch = useSearch({ from: '/insights' });
  const trendPeriodMode = parseInsightsTrendPeriodMode(insightsSearch.period ?? '6m');
  const focusMonthRaw = parseFocusMonth(insightsSearch as Record<string, unknown>);
  const monthsInRange = useMemo(
    () =>
      buildTrendMonthsInRange(trendPeriodMode, {
        fyStartMonth: clinic.fyStartMonth,
        momFocus: focusMonthRaw,
      }),
    [trendPeriodMode, clinic.fyStartMonth, focusMonthRaw]
  );
  const focusMonth = useMemo(
    () => clampFocusMonth(focusMonthRaw, monthsInRange),
    [focusMonthRaw, monthsInRange]
  );
  const trendFocusIndex = focusMonthIndex(monthsInRange, focusMonth);
  const trendPeriodCaption = trendPeriodLabel(trendPeriodMode, {
    fyStartMonth: clinic.fyStartMonth,
    momFocus: focusMonth,
  });

  useEffect(() => {
    if (insightsSearch.period != null) return;
    const now = new Date();
    void navigate({
      search: (prev) => ({
        ...prev,
        period: 'ytd',
        year: now.getFullYear(),
        month: now.getMonth() + 1,
      }),
      replace: true,
      resetScroll: false,
    });
  }, [insightsSearch.period, navigate]);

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
  // KPI strip data — current calendar month, plus one month back for the
  // trend badges. now/prevMonth are recomputed each render (cheap, plain
  // Date math) rather than memoized; only their derived year/month numbers
  // feed the query deps, so a re-render mid-month doesn't refetch.
  const now = new Date();
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  // KPI comparison mode — Standard compares to the full prior month (the
  // figures above); Pacing compares to the same elapsed days last month
  // (a fairer "apples to apples" trend early in the month); Projected
  // extrapolates the current daily average across the rest of the month.
  // Scoped to Revenue and Visits only — the other 4 cards are either
  // ratios (Avg charge/session, Repeat-visit rate) or lumpy/event-driven
  // counts (New patients, Packages) that a pacing/extrapolation treatment
  // would misrepresent rather than clarify.
  const [kpiMode, setKpiMode] = useState<KpiComparisonMode>('standard');
  const pacingRange = pacingMonthDateRange({ year: now.getFullYear(), month: now.getMonth() + 1 }, now);
  const pacingReport = useLiveQuery(
    () => (kpiMode === 'pacing' ? reportService.totalsForRange(clinic.id, pacingRange.from, pacingRange.to, department) : undefined),
    [clinic.id, pacingRange.from, pacingRange.to, kpiMode, department]
  );
  const repeatVisitsThisMonth = useLiveQuery(
    () =>
      dashboardService.repeatVisits(
        clinic.id,
        { year: now.getFullYear(), month: now.getMonth() + 1 },
        scope.scopeTherapistId,
        department
      ),
    [clinic.id, now.getFullYear(), now.getMonth(), scope.scopeTherapistId, department]
  );
  const newPatientsThisMonth = useLiveQuery(
    () => dashboardService.monthlyNewCounts(clinic.id, now, scope.scopeTherapistId, department),
    [clinic.id, now.getFullYear(), now.getMonth(), scope.scopeTherapistId, department]
  );
  const newPatientsLastMonth = useLiveQuery(
    () => dashboardService.monthlyNewCounts(clinic.id, prevMonthDate, scope.scopeTherapistId, department),
    [clinic.id, prevMonthDate.getFullYear(), prevMonthDate.getMonth(), scope.scopeTherapistId, department]
  );
  const repeatVisitsLastMonth = useLiveQuery(
    () =>
      dashboardService.repeatVisits(
        clinic.id,
        { year: prevMonthDate.getFullYear(), month: prevMonthDate.getMonth() + 1 },
        scope.scopeTherapistId,
        department
      ),
    [clinic.id, prevMonthDate.getFullYear(), prevMonthDate.getMonth(), scope.scopeTherapistId, department]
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
      (trend ?? []).map((r) => {
        if (scope.isClinicWideView) {
          return partnerSplit ? r.total.postTaxPaise : r.total.billPaise;
        }
        const row = r.rows.find((t) => t.therapistId === scope.myTherapistId);
        return row?.netPostTaxPaise ?? 0;
      }),
    [trend, scope.isClinicWideView, scope.myTherapistId, partnerSplit]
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
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    return (trend ?? [])
      .map((r, i) => (r.month.year === y && r.month.month === m ? i : -1))
      .filter((i) => i >= 0);
  }, [trend]);

  // Revenue and packages-this-month vs last month, from the 6-month trend
  // and monthlyNewCounts pair already being fetched for the chart/other
  // KPIs — their last two entries are this month and last, so no extra
  // query for either KPI card.
  // Clinic-wide (admin) keeps the actual post-tax/billed figure — the
  // financial number the clinic runs on, unaffected by attribution since a
  // total is invariant to how it's split across therapists. A single
  // therapist's own figure instead uses netPostTaxPaise: without package
  // attribution folded in, "my revenue" credits 100% of a package to
  // whoever logged its first (billed) session and 0% to a colleague who
  // ran the rest of it. netPostTaxPaise is genuinely post-tax in
  // partner_split mode, and equals the plain net bill in simple mode
  // (postTaxPaise === actualBillPaise there) — so revenueLabel's
  // "Post-Tax {own}" / "Revenue" split above already describes it
  // accurately in both modes.
  const revenueRow = (report: Pick<MonthlyReport, 'rows' | 'total'> | undefined) => {
    if (!report) return null;
    if (scope.isClinicWideView)
      return partnerSplit ? report.total.postTaxPaise : report.total.billPaise;
    return myMonthRow(report.rows).netPostTaxPaise;
  };
  const revenueThisMonth = trend ? revenueRow(trend[trend.length - 1]) : null;
  const revenueLastMonth = trend && trend.length > 1 ? revenueRow(trend[trend.length - 2]) : null;
  const revenuePacing = revenueRow(pacingReport);

  // Visit count vs last month — the one raw activity number ("are we
  // busier or quieter") the KPI strip didn't carry at all before; every
  // other card here answers a rate/quality question (repeat rate, avg
  // charge), not "how much work happened." Same trend-array reuse as
  // revenue above, no extra query.
  const visitsRow = (report: Pick<MonthlyReport, 'rows' | 'total'> | undefined) => {
    if (!report) return null;
    if (scope.isClinicWideView) return report.total.visitCount;
    return myMonthRow(report.rows).visitCount;
  };
  const visitsThisMonth = trend ? visitsRow(trend[trend.length - 1]) : null;
  const visitsLastMonth = trend && trend.length > 1 ? visitsRow(trend[trend.length - 2]) : null;
  const visitsPacing = visitsRow(pacingReport);

  // Projected mode — linear extrapolation of the current daily average
  // across the rest of the month. Only sound for smooth/cumulative
  // metrics; see the scope note above `kpiMode`.
  const daysInCurrentMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const revenueProjected = revenueThisMonth != null ? Math.round(projectMonthly(revenueThisMonth, now.getDate(), daysInCurrentMonth)) : null;
  const visitsProjected = visitsThisMonth != null ? Math.round(projectMonthly(visitsThisMonth, now.getDate(), daysInCurrentMonth)) : null;

  const revenueDisplay =
    kpiMode === 'projected' ? revenueProjected : revenueThisMonth;
  const revenueCompareValue = kpiMode === 'pacing' ? revenuePacing : revenueLastMonth;
  const revenueCompareLabel = kpiMode === 'pacing' ? 'vs same days last month' : kpiMode === 'projected' ? 'projected · vs last month' : 'vs last month';

  const visitsDisplay = kpiMode === 'projected' ? visitsProjected : visitsThisMonth;
  const visitsCompareValue = kpiMode === 'pacing' ? visitsPacing : visitsLastMonth;
  const visitsCompareLabel = kpiMode === 'pacing' ? 'vs same days last month' : kpiMode === 'projected' ? 'projected · vs last month' : 'vs last month';

  const notProjectable = kpiMode !== 'standard' ? ' (calendar month)' : '';

  // Average charge/session — always the clinic-wide figure, not scoped to
  // just one therapist (per request: "a clinic overall metric"), from the
  // same latest trend entry.
  const latestReport = trend?.[trend.length - 1];
  const avgChargePerSession =
    latestReport && latestReport.total.billedSessionCount > 0
      ? Math.round(latestReport.total.billPaise / latestReport.total.billedSessionCount)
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
  // When HR is off (or plan lacks Clinic+ HR), treat Manager like Front Desk: operational trends only.
  const treatAsFrontDesk = scope.isFrontDesk || (scope.isManager && !canManageHr);
  const showRevenue = !treatAsFrontDesk;
  const showUtilisation = scope.isAdmin || (scope.isManager && canManageHr);
  const showModalities = Boolean(clinic.clinicalDocsEnabled) && (scope.isAdmin || Boolean(scope.myTherapistId));
  const jumpTargets = DASHBOARD_SECTIONS.filter(
    (s) =>
      (s.key !== 'revenue' || showRevenue) &&
      (s.key !== 'therapistComparison' || (showRevenue && showTherapistComparison)) &&
      (s.key !== 'utilisation' || showUtilisation) &&
      (s.key !== 'modalityUsage' || showModalities)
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
    <div className="space-y-5">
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
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">Compare</span>
        <div className={segTrack} role="group" aria-label="Compare">
          {([
            { key: 'standard', label: 'vs last month' },
            { key: 'pacing', label: 'Same day last month' },
            { key: 'projected', label: 'Month-end projection' },
          ] as { key: KpiComparisonMode; label: string }[]).map((opt) => (
            <button
              key={opt.key}
              type="button"
              aria-pressed={kpiMode === opt.key}
              onClick={() => setKpiMode(opt.key)}
              className={segOption(kpiMode === opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <div className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${showRevenue ? 'xl:grid-cols-6' : 'xl:grid-cols-4'}`}>
        {showRevenue && (
          <KpiCard
            label={scope.isClinicWideView ? revenueLabel : `My ${revenueLabel}`}
            value={revenueDisplay != null ? formatAmount(revenueDisplay) : '—'}
            projected={kpiMode === 'projected'}
            trendPct={
              revenueDisplay != null && revenueCompareValue != null
                ? pctChange(revenueDisplay, revenueCompareValue)
                : null
            }
            trendLabel={revenueCompareLabel}
            lastMonthValue={revenueCompareValue != null ? formatAmount(revenueCompareValue) : undefined}
          />
        )}
        <KpiCard
          label={scope.isClinicWideView ? 'Visits' : 'My visits'}
          value={visitsDisplay ?? '—'}
          projected={kpiMode === 'projected'}
          trendPct={
            visitsDisplay != null && visitsCompareValue != null
              ? pctChange(visitsDisplay, visitsCompareValue)
              : null
          }
          trendLabel={visitsCompareLabel}
          lastMonthValue={visitsCompareValue ?? undefined}
        />
        {showRevenue && (
          <KpiCard
            label="Avg. charge / session"
            value={avgChargePerSession != null ? formatAmount(avgChargePerSession) : '—'}
            trendLabel="clinic-wide this month"
          />
        )}
        <KpiCard
          label={scope.isClinicWideView ? 'Repeat visits (30d)' : 'My repeat visits (30d)'}
          value={repeatVisitsThisMonth?.ratePct != null ? `${repeatVisitsThisMonth.ratePct}%` : '—'}
          trendPct={
            kpiMode === 'standard' && repeatVisitsThisMonth?.ratePct != null && repeatVisitsLastMonth?.ratePct != null
              ? pctChange(repeatVisitsThisMonth.ratePct, repeatVisitsLastMonth.ratePct)
              : null
          }
          trendLabel={
            repeatVisitsThisMonth
              ? `${repeatVisitsThisMonth.repeatCount} of ${repeatVisitsThisMonth.totalVisits} visits${notProjectable}`
              : undefined
          }
          lastMonthValue={
            kpiMode === 'standard' && repeatVisitsLastMonth?.ratePct != null ? `${repeatVisitsLastMonth.ratePct}%` : undefined
          }
        />
        <KpiCard
          label={scope.isClinicWideView ? 'New patients' : 'My new patients'}
          value={newPatientsThisMonth?.newPatients ?? '—'}
          trendPct={
            kpiMode === 'standard' && newPatientsThisMonth && newPatientsLastMonth
              ? pctChange(newPatientsThisMonth.newPatients, newPatientsLastMonth.newPatients)
              : null
          }
          trendLabel={`vs last month${notProjectable}`}
          lastMonthValue={kpiMode === 'standard' && newPatientsLastMonth ? newPatientsLastMonth.newPatients : undefined}
        />
        <KpiCard
          label={scope.isClinicWideView ? 'Packages this month' : 'My packages this month'}
          value={newPatientsThisMonth?.newPackages ?? '—'}
          trendLabel={notProjectable ? notProjectable.trim() : undefined}
          lastMonthValue={kpiMode === 'standard' && newPatientsLastMonth ? newPatientsLastMonth.newPackages : undefined}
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
                  ? revenueLabel === 'Revenue'
                    ? 'Revenue trend'
                    : `Revenue trend (${revenueLabel})`
                  : `My revenue trend (${revenueLabel})`
              }
            >
              <InsightsTrendPeriodBar
                clinic={clinic}
                mode={trendPeriodMode}
                onModeChange={(mode) => {
                  const range = buildTrendMonthsInRange(mode, {
                    fyStartMonth: clinic.fyStartMonth,
                    momFocus: focusMonth,
                  });
                  const last = range[range.length - 1];
                  updateTrendPeriod({ period: mode, year: last.year, month: last.month });
                }}
                momFocus={focusMonth}
                onMomFocusChange={(m) => updateTrendPeriod({ period: 'mom', year: m.year, month: m.month })}
                periodCaption={trendPeriodCaption}
              />

              {trend && !hasEnoughTrendHistory && (
                <p className="py-8 text-center text-sm text-[var(--muted)]">
                  Not enough data yet — a trend needs at least two months of visits to be meaningful.
                </p>
              )}
              {trend && hasEnoughTrendHistory && (
                <RevenueTrendPanel
                  categories={categories}
                  revenuePaise={trendRevenuePaise}
                  visitCounts={trendVisitCounts}
                  revenueColumnLabel={revenueLabel}
                  currentMonthIndices={trendInProgressIndices}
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
            <ClinicUtilisationCard />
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
            <SectionCard title="Treatment modalities">
              <p className="mb-3 text-xs text-[var(--muted)]">
                From clinical notes, across all visits.
              </p>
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

        <div
          ref={(el) => {
            if (el) sectionRefs.current.set('referralSources', el);
            else sectionRefs.current.delete('referralSources');
          }}
          className="scroll-mt-[calc(var(--app-header-h,3.5rem)+3.5rem)]"
        >
          <SectionCard title="Referral sources">
            <p className="mb-4 text-xs text-[var(--muted)]">
              Click a slice to view patient breakdown. Doctor and hospital referrals break down by partner name.
            </p>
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
