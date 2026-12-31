import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { dashboardService, repos } from '@/services';
import type { MonthlyReport } from '@/services/reportService';
import { useClinic } from '@/app/clinicContext';
import { clinicBillingConfig, clinicShareLabels } from '@/domain/types';
import { formatAmount, type Paise } from '@/domain/money';
import type { Department } from '@/domain/departments';
import { monthName } from '@/domain/fiscalYear';
import { InfoTip, SectionCard, filterChip } from '@/components/ui';
import { useTherapistUtilisation } from '@/components/useTherapistUtilisation';
import { useShowTherapistComparison } from '@/components/useShowTherapistComparison';
import {
  TherapistComparisonTable,
  type TherapistComparisonRow,
} from '@/components/TherapistComparisonTable';
import { ContributionBar, contributorColor } from '@/components/ContributionBar';
import { MonthlyRevenueChart } from '@/components/MonthlyRevenueChart';
import { MonthlyVisitsChart } from '@/components/MonthlyVisitsChart';

/**
 * Team performance scorecard (Numbers › Trends): compares clinicians fairly across full-time and
 * part-time schedules via Visits/day, Worked ÷ shift hrs utilisation, 30d retention, packages,
 * avg yield/visit, and net share. Clicking any therapist row expands their multi-month trajectory.
 * Accounting columns (Bill Amount, Clinic Share, TDS, Partner Share) stay in Monthly statement.
 */
type TherapistComparisonCardProps = {
  /** Reports → Trends: parent owns period + `revenueTrend` query. */
  controlledTrend?: boolean;
  trendData?: MonthlyReport[];
  chartMonthIndex?: number;
  /** The department chosen in the header: every figure from visits follows it. */
  department?: Department;
  onChartMonthIndexChange?: (index: number) => void;
};

export function TherapistComparisonCard({
  controlledTrend = false,
  trendData,
  chartMonthIndex: chartMonthIndexProp,
  department,
  onChartMonthIndexChange,
}: TherapistComparisonCardProps = {}) {
  const clinic = useClinic();
  const showComparison = useShowTherapistComparison();
  const { partnerSplit } = clinicBillingConfig(clinic);
  const labels = clinicShareLabels(clinic);

  const trendQuery = useLiveQuery(
    () => (showComparison && !controlledTrend ? dashboardService.revenueTrend(clinic.id) : undefined),
    [clinic.id, showComparison, controlledTrend]
  );
  const trend = controlledTrend ? trendData : (trendData ?? trendQuery);
  const therapists = useLiveQuery(
    () => (showComparison ? repos.therapists.list(clinic.id, true) : undefined),
    [clinic.id, showComparison]
  );

  const categories = useMemo(
    () =>
      (trend ?? []).map(
        (r) => `${monthName(r.month.month).slice(0, 3)} '${String(r.month.year).slice(2)}`
      ),
    [trend]
  );
  const therapistNames = useMemo(
    () => [...new Set((trend ?? []).flatMap((r) => r.rows.map((row) => row.therapistName)))].sort(),
    [trend]
  );

  const [selectedTherapistName, setSelectedTherapistName] = useState<string | null>(null);
  const [individualIndex, setIndividualIndex] = useState<number | null>(null);

  const [chartMonthIndexLocal, setChartMonthIndexLocal] = useState(0);
  const chartMonthIndex = chartMonthIndexProp ?? chartMonthIndexLocal;
  const setChartMonthIndex = onChartMonthIndexChange ?? setChartMonthIndexLocal;
  useEffect(() => {
    if (controlledTrend) return;
    if (trend?.length) setChartMonthIndexLocal(trend.length - 1);
  }, [trend?.length, controlledTrend]);

  const chartMonth = trend?.[chartMonthIndex];
  const chartMonthIsInProgress = useMemo(() => {
    if (!chartMonth) return false;
    const now = new Date();
    return chartMonth.month.year === now.getFullYear() && chartMonth.month.month === now.getMonth() + 1;
  }, [chartMonth]);

  const therapistLiveStats = useLiveQuery(
    async () => {
      if (!showComparison || !chartMonth || !therapists?.length) return undefined;
      const asOf = new Date(chartMonth.month.year, chartMonth.month.month - 1, 15);
      const people = await Promise.all(
        therapists.map(async (t) => {
          const [rep, counts] = await Promise.all([
            dashboardService.repeatVisits(clinic.id, chartMonth.month, t.id, department),
            dashboardService.monthlyNewCounts(clinic.id, asOf, t.id, department),
          ]);
          return {
            therapistId: t.id,
            name: t.name,
            retentionPct: rep.ratePct,
            newPackages: counts.newPackages,
            newPatients: counts.newPatients,
          };
        })
      );
      const [rep, counts] = await Promise.all([
        dashboardService.repeatVisits(clinic.id, chartMonth.month, undefined, department),
        dashboardService.monthlyNewCounts(clinic.id, asOf, undefined, department),
      ]);
      return { people, clinic: { retentionPct: rep.ratePct, newPatients: counts.newPatients } };
    },
    [clinic.id, showComparison, chartMonth?.month.year, chartMonth?.month.month, therapists, department]
  );

  const utilisationById = useTherapistUtilisation(chartMonth?.month, therapists, showComparison);

  const statsByName = useMemo(
    () => new Map((therapistLiveStats?.people ?? []).map((s) => [s.name, s])),
    [therapistLiveStats]
  );

  const comparisonRows = useMemo((): TherapistComparisonRow[] => {
    return therapistNames.map((name) => {
      const row = chartMonth?.rows.find((r) => r.therapistName === name);
      const live = statsByName.get(name);
      const util = live ? utilisationById?.get(live.therapistId) : undefined;
      return {
        therapistName: name,
        billPaise: row?.billPaise ?? 0,
        postTaxPaise: row?.postTaxPaise ?? 0,
        netPostTaxPaise: row?.netPostTaxPaise ?? 0,
        visitCount: row?.visitCount ?? 0,
        patientsTreated: row?.patientsTreated ?? 0,
        assistedVisitCount: row?.assistedVisitCount ?? 0,
        activeDays: util?.activeDays,
        retentionPct: live?.retentionPct ?? null,
        newPackages: live?.newPackages ?? 0,
        newPatients: live?.newPatients,
        utilisation: util ? util.ratio : undefined,
        utilisationClinicHours: util?.usesClinicHours,
        workedMinutes: util?.workedMinutes,
        offHoursMinutes: util?.offHoursMinutes,
        availableMinutes: util?.availableMinutes,
      };
    });
  }, [therapistNames, chartMonth, statsByName, utilisationById]);

  const comparisonTotal = useMemo((): TherapistComparisonRow | undefined => {
    if (!chartMonth) return undefined;
    let totalWorked = 0;
    let totalAvailable = 0;
    if (utilisationById) {
      for (const u of utilisationById.values()) {
        // Only average clinic-wide utilisation across therapists with personal shift hours set.
        if (u.usesClinicHours) continue;
        totalWorked += u.workedMinutes ?? 0;
        totalAvailable += u.availableMinutes ?? 0;
      }
    }
    const clinicUtilRatio = totalAvailable > 0 ? totalWorked / totalAvailable : null;

    return {
      therapistName: 'Total',
      billPaise: chartMonth.total.billPaise,
      postTaxPaise: chartMonth.total.postTaxPaise,
      netPostTaxPaise: chartMonth.total.netPostTaxPaise,
      visitCount: chartMonth.total.visitCount,
      patientsTreated: chartMonth.total.patientsTreated,
      retentionPct: therapistLiveStats?.clinic.retentionPct ?? null,
      newPatients: therapistLiveStats?.clinic.newPatients,
      newPackages: (therapistLiveStats?.people ?? []).reduce((s, t) => s + t.newPackages, 0),
      utilisation: clinicUtilRatio,
    };
  }, [chartMonth, therapistLiveStats, utilisationById]);

  // Always keep the multi-month therapist trend panel open, defaulting to the top active therapist
  // in the focus month (falling back to the first therapist alphabetically).
  const defaultTherapistName = useMemo(() => {
    if (therapistNames.length === 0) return null;
    if (!comparisonRows.length) return therapistNames[0];
    const ranked = [...comparisonRows].sort(
      (a, b) => b.patientsTreated - a.patientsTreated || b.netPostTaxPaise - a.netPostTaxPaise
    );
    return ranked[0]?.therapistName ?? therapistNames[0];
  }, [therapistNames, comparisonRows]);

  const activeDrillName =
    (selectedTherapistName && therapistNames.includes(selectedTherapistName) ? selectedTherapistName : null) ??
    defaultTherapistName;

  const individualRevenuePaise = useMemo(() => {
    if (!activeDrillName) return [];
    return (trend ?? []).map((m) => {
      const row = m.rows.find((r) => r.therapistName === activeDrillName);
      return row?.netPostTaxPaise ?? 0;
    });
  }, [trend, activeDrillName]);

  const individualVisitCounts = useMemo(() => {
    if (!activeDrillName) return [];
    return (trend ?? []).map((m) => {
      const row = m.rows.find((r) => r.therapistName === activeDrillName);
      return row?.patientsTreated ?? 0;
    });
  }, [trend, activeDrillName]);

  const individualTotalRevenue = useMemo(
    () => individualRevenuePaise.reduce((sum, v) => sum + v, 0),
    [individualRevenuePaise]
  );
  const individualTotalVisits = useMemo(
    () => individualVisitCounts.reduce((sum, v) => sum + v, 0),
    [individualVisitCounts]
  );

  /** From the table or the names in the contribution chart: the charts change where they are, the page stays still. */
  const pick = (name: string) => {
    setSelectedTherapistName(name);
    setIndividualIndex(null);
  };

  /** The selected therapist's part of the clinic's net share, for the focus month and the month before. */
  const contribution = (index: number): number | null => {
    const rows = trend?.[index]?.rows ?? [];
    const total = rows.reduce((sum, r) => sum + Math.max(0, r.netPostTaxPaise), 0);
    const mine = rows.find((r) => r.therapistName === activeDrillName)?.netPostTaxPaise ?? 0;
    return total > 0 ? Math.round((Math.max(0, mine) / total) * 100) : null;
  };

  if (!showComparison) return null;

  const activeMonthLabel = categories[chartMonthIndex];

  return (
    <SectionCard
      title="Team performance"
      badge={
        <InfoTip
          align="left"
          text="Tap a therapist to show their charts at the bottom of this card. Tap a column heading to sort by it."
        />
      }
      action={
        controlledTrend && activeMonthLabel ? (
          <span className="rounded-full border border-[var(--border)] bg-[var(--paper)] px-2.5 py-0.5 text-xs font-medium text-[var(--muted)]">
            {activeMonthLabel}
            {chartMonthIsInProgress ? ' · live' : ''}
          </span>
        ) : undefined
      }
    >
      {trend && therapistNames.length === 0 && (
        <p className="text-sm text-[var(--muted)]">No visits recorded in this period.</p>
      )}

      {trend && therapistNames.length > 0 && (
        <div className="space-y-4">
          {!controlledTrend && categories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <span className="mr-1 shrink-0 text-xs text-[var(--muted)]">Month:</span>
              {categories.map((label, i) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={chartMonthIndex === i}
                  onClick={() => setChartMonthIndex(i)}
                  className={`shrink-0 ${filterChip(chartMonthIndex === i)}`}
                >
                  {label}
                  {i === categories.length - 1 && chartMonthIsInProgress && i === chartMonthIndex ? ' · live' : ''}
                </button>
              ))}
            </div>
          )}

          <TherapistComparisonTable
            rows={comparisonRows}
            total={comparisonTotal}
            showPostTax={partnerSplit}
            ownLabel={labels.own}
            selectedTherapistName={activeDrillName}
            colorOf={(name) => contributorColor(therapistNames.indexOf(name))}
            onSelectTherapist={pick}
          />

          <ContributionBar
            label={activeMonthLabel}
            people={therapistNames.map((name) => {
              const row = chartMonth?.rows.find((r) => r.therapistName === name);
              return { name, netPaise: row?.netPostTaxPaise ?? 0, billedPaise: (row?.billPaise ?? 0) + (row?.sharedPaise ?? 0) };
            })}
            selected={activeDrillName}
            onSelect={pick}
          />

          {activeDrillName && categories.length > 1 && (
            <div
              data-testid="therapist-trend-drilldown"
              className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--paper)]/70 p-3.5 sm:p-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="text-sm font-semibold text-[var(--ink)]">
                    <span
                      aria-hidden="true"
                      className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm"
                      style={{ background: contributorColor(therapistNames.indexOf(activeDrillName)) }}
                    />
                    {activeDrillName}
                    <span className="ml-2 text-xs font-normal text-[var(--muted)]">
                      {categories[0]} to {categories[categories.length - 1]}
                    </span>
                  </span>
                  {contribution(chartMonthIndex) != null && (
                    <span className="text-xs text-[var(--muted)]">
                      Contribution in {activeMonthLabel}: <strong className="font-num text-[var(--ink)]">{contribution(chartMonthIndex)}%</strong>
                      {chartMonthIndex > 0 && contribution(chartMonthIndex - 1) != null && ` (${categories[chartMonthIndex - 1]}: ${contribution(chartMonthIndex - 1)}%)`}
                    </span>
                  )}
                  <span className="text-xs text-[var(--muted)]">
                    Period total:{' '}
                    <strong className="font-num text-[var(--ink)]">
                      {formatAmount(individualTotalRevenue as Paise)}
                    </strong>{' '}
                    · <strong className="font-num text-[var(--ink)]">{individualTotalVisits} visits</strong>
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <MonthlyRevenueChart
                  categories={categories}
                  revenuePaise={individualRevenuePaise}
                  formatRevenue={formatAmount}
                  selectedIndex={individualIndex ?? chartMonthIndex}
                  onSelectIndex={setIndividualIndex}
                />
                <MonthlyVisitsChart
                  categories={categories}
                  visitCounts={individualVisitCounts}
                  selectedIndex={individualIndex ?? chartMonthIndex}
                  onSelectIndex={setIndividualIndex}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
