import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { InfoTip, SectionCard } from '@/components/ui';
import { monthDateRange, type FyMonth } from '@/domain/fiscalYear';
import { minutesOfDay, toLocalDateStr } from '@/domain/schedule';
import {
  utilisationBuckets,
  type UtilisationGranularity,
} from '@/domain/utilisationPeriods';
import {
  clinicUtilisationReport,
  type BucketReport,
} from '@/domain/utilisationReport';
import { attributablePackageGroupIds, payBaseByTherapist } from '@/domain/payBase';
import { loadUtilisationVisits } from '@/services/utilisationVisits';
import { useDepartment } from '@/app/DepartmentContext';
import { inDepartment, therapistsInDepartment } from '@/domain/departments';
import { loadUtilisationDays } from '@/services/utilisationDays';
import { usePastHours } from './usePastHours';
import { PerformanceFilterBar } from './PerformanceFilterBar';
import { UtilisationTrendCard } from './UtilisationTrendCard';
import { CapacityHoursCard } from './CapacityHoursCard';

/**
 * Modern Splose-inspired clinic performance & utilisation overview.
 * Integrates top filter bar (granularity, practitioner, compare switch),
 * twin hero KPI cards (Utilisation Trend line + Revenue Volume bars),
 * and practitioner performance table with inline progress bars.
 */
export function ClinicUtilisationCard({
  controlledGranularity,
  lastMonth,
  focusMonth,
  onSelectMonth,
}: {
  /** Inside Numbers › Trends the page's own period is used, picked with the month in the bar that stays. */
  controlledGranularity?: UtilisationGranularity;
  /** The last month that period shows, when it ended before this month (an older month was picked). */
  lastMonth?: FyMonth;
  focusMonth?: FyMonth;
  onSelectMonth?: (m: FyMonth) => void;
} = {}) {
  const clinic = useClinic();
  const { department, departments } = useDepartment();
  const [localGranularity, setLocalGranularity] = useState<UtilisationGranularity>('ytd');
  const granularity = controlledGranularity ?? localGranularity;

  const hoursKey = useLiveQuery(
    async () => JSON.stringify([clinic.closedWeekdays, (await repos.therapists.list(clinic.id, true)).map((t) => [t.id, t.workingHours, t.careLocations])]),
    [clinic.id, clinic.closedWeekdays]
  );
  // Offline, or until they are read, past days go by today's hours.
  const { history } = usePastHours(clinic.id, true, hoursKey ?? '');

  const report = useLiveQuery(async () => {
    const monthEnd = lastMonth && monthDateRange(lastMonth).to;
    const asOfDay = monthEnd && monthEnd < toLocalDateStr(new Date()) ? new Date(`${monthEnd}T12:00:00`) : new Date();
    const buckets = utilisationBuckets(granularity, clinic.fyStartMonth, asOfDay);
    if (buckets.length === 0) return [];
    const [allVisits, everyone] = await Promise.all([
      repos.visits.list({
        clinicId: clinic.id,
        from: buckets[0].from,
        to: buckets[buckets.length - 1].to,
      }),
      repos.therapists.list(clinic.id, true),
    ]);
    const visits = allVisits.filter((v) => inDepartment(department, v));
    const slotMinutes = clinic.slotDurationMinutes || 30;
    const range = { from: buckets[0].from, to: buckets[buckets.length - 1].to };
    // Shift hours aren't split by department, so work isn't either: everyone who works in this one, with all their visits.
    const withLines = await loadUtilisationVisits(clinic.id, allVisits, range, slotMinutes, repos);
    const lines = withLines.filter((v) => inDepartment(department, v));
    const worksHere = new Set([
      ...therapistsInDepartment(department, everyone).map((t) => t.id),
      ...lines.flatMap((v) => [v.therapistId, ...(v.sharedTherapistId ? [v.sharedTherapistId] : []), ...(v.items ?? []).flatMap((i) => i.assistingTherapistId ?? [])]),
    ]);
    const therapists = everyone.filter((t) => worksHere.has(t.id));
    const workingOn = await loadUtilisationDays(clinic, therapists, history, repos);
    const groupIds = attributablePackageGroupIds(visits);
    const groups = await Promise.all(groupIds.map((g) => repos.visits.listByPackageGroup(g)));
    const packageGroups = new Map(groupIds.map((g, i) => [g, groups[i]]));
    const allIds = [...new Set([...visits.map((v) => v.id), ...groups.flat().map((v) => v.id)])];
    const [allItems, allCredits] = allIds.length
      ? await Promise.all([repos.visitItems.listByVisitIds(allIds), repos.visitCredits.listByVisitIds(allIds)])
      : [[], []];
    const itemsMap = new Map<string, typeof allItems>();
    for (const it of allItems) itemsMap.set(it.visitId, [...(itemsMap.get(it.visitId) ?? []), it]);
    const creditsMap = new Map<string, typeof allCredits>();
    for (const cr of allCredits) creditsMap.set(cr.visitId, [...(creditsMap.get(cr.visitId) ?? []), cr]);
    const revenueByBucket = new Map<string, Map<string, number>>();
    for (const b of buckets) {
      const inBucket = visits.filter((v) => v.visitDate >= b.from && v.visitDate <= b.to);
      const base = payBaseByTherapist({
        visits: inBucket,
        packageGroups,
        items: itemsMap,
        credits: creditsMap,
        splitEnabled: clinic.enableTherapistSplit ?? true,
        from: b.from,
        to: b.to,
      });
      revenueByBucket.set(b.key, new Map([...base.entries()].map(([id, pb]) => [id, pb.clinicSharePaise])));
    }
    const now = new Date();
    return clinicUtilisationReport({
      buckets,
      therapists: therapists.map((t) => ({
        id: t.id,
        name: t.name,
        active: t.active !== false,
        workingHours: t.workingHours,
        photoPath: (t as unknown as { photoPath?: string | null }).photoPath,
      })),
      visits: withLines,
      countedVisits: lines,
      workingOn,
      clinicHours: {
        startHour: clinic.bookingStartHour ?? 9,
        endHour: clinic.bookingEndHour ?? 17,
        operating: clinic.operatingHours ?? null,
      },
      closedDates: [],
      slotMinutes,
      asOf: { date: toLocalDateStr(now), minutes: minutesOfDay(now.toISOString()) },
      revenueByBucket,
    });
  }, [
    clinic,
    history,
    granularity,
    lastMonth?.year,
    lastMonth?.month,
    department,
  ]);

  return (
    <ClinicUtilisationView
      report={report}
      severalDepartments={departments.length > 1}
      granularity={granularity}
      onGranularityChange={setLocalGranularity}
      hideGranularity={controlledGranularity !== undefined}
      focusMonth={focusMonth}
      onSelectMonth={onSelectMonth}
    />
  );
}

export function ClinicUtilisationView({
  report,
  granularity,
  onGranularityChange,
  hideGranularity = false,
  severalDepartments = false,
  focusMonth,
  onSelectMonth,
}: {
  report: BucketReport[] | undefined;
  /** The page shows one department at a time, but work and shift hours are counted across all of them. */
  severalDepartments?: boolean;
  granularity: UtilisationGranularity;
  onGranularityChange: (g: UtilisationGranularity) => void;
  hideGranularity?: boolean;
  focusMonth?: FyMonth;
  onSelectMonth?: (m: FyMonth) => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [selectedPractitionerId, setSelectedPractitionerId] = useState<string | null>(null);

  useEffect(() => {
    if (!focusMonth || !report?.length) return;
    const prefix = `${focusMonth.year}-${String(focusMonth.month).padStart(2, '0')}`;
    const match = report.find((b) => b.bucket.from.startsWith(prefix));
    if (match) setSelectedKey(match.bucket.key);
  }, [focusMonth?.year, focusMonth?.month, report]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeIndex = useMemo(() => {
    if (!report?.length) return -1;
    const i = report.findIndex((b) => b.bucket.key === selectedKey);
    return i >= 0 ? i : report.length - 1;
  }, [report, selectedKey]);

  const active = activeIndex >= 0 ? report?.[activeIndex] : undefined;

  // Extract all distinct therapists across the reports for filter bar picker
  const allPractitioners = useMemo(() => {
    if (!report) return [];
    const map = new Map<string, string>();
    for (const b of report) {
      for (const r of b.rows) {
        if (!map.has(r.therapistId)) {
          map.set(r.therapistId, r.name);
        }
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [report]);

  const selectedPractitionerName = useMemo(() => {
    return allPractitioners.find((p) => p.id === selectedPractitionerId)?.name ?? null;
  }, [allPractitioners, selectedPractitionerId]);

  const displayedReports: BucketReport[] = useMemo(() => {
    if (!report) return [];
    if (!selectedPractitionerId) return report;

    const modified = report.map((b) => {
      const row = b.rows.find((r) => r.therapistId === selectedPractitionerId);
      return {
        ...b,
        clinicRatio: row && !row.utilisation.usesClinicHours ? row.utilisation.ratio : null,
        clinicWorkedMinutes: (row?.utilisation.workedMinutes ?? 0) + (row?.utilisation.usesClinicHours ? row.utilisation.offHoursMinutes : 0),
        clinicAvailableMinutes: row && !row.utilisation.usesClinicHours ? row.utilisation.availableMinutes : 0,
        clinicRevenuePaise: row?.revenuePaise ?? 0,
        priorClinicRatio: null,
        priorClinicWorkedMinutes: null,
        priorClinicAvailableMinutes: null,
        priorClinicRevenuePaise: null,
      };
    });

    return modified.map((b, i) => {
      const prior = i > 0 ? modified[i - 1] : null;
      return {
        ...b,
        priorClinicRatio: prior ? prior.clinicRatio : null,
        priorClinicWorkedMinutes: prior ? prior.clinicWorkedMinutes : null,
        priorClinicAvailableMinutes: prior ? prior.clinicAvailableMinutes : null,
        priorClinicRevenuePaise: prior ? prior.clinicRevenuePaise : null,
      };
    });
  }, [report, selectedPractitionerId]);

  const hasAnyData =
    report?.some(
      (b) => (b.clinicRatio != null && b.clinicRatio > 0) || b.clinicRevenuePaise > 0 || b.rows.some((r) => r.utilisation.workedMinutes > 0)
    ) ?? false;
  // Worth naming only when they work: someone without visits is no gap in the figure.
  const noHours = [...new Set((report ?? []).flatMap((b) => b.rows.filter((r) => r.utilisation.usesClinicHours && (r.patientsTreated > 0 || r.utilisation.workedMinutes > 0 || r.utilisation.offHoursMinutes > 0)).map((r) => r.name)))];

  return (
    <SectionCard
      title="Clinic capacity & work hours"
      badge={
        <InfoTip
          align="left"
          text="Worked clinical hours versus available shift capacity across the selected window. Filter by practitioner or compare against the prior period."
        />
      }
    >

      {!report && <p className="py-8 text-center text-sm text-[var(--muted)]">Loading…</p>}
      {report && !hasAnyData && (
        <p className="py-8 text-center text-sm text-[var(--muted)]">
          No visits logged in these periods yet.
        </p>
      )}

      {report && hasAnyData && active && (
        <div className="space-y-4">
          <PerformanceFilterBar
            activePeriodLabel={active.bucket.label}
            granularity={granularity}
            onGranularityChange={(g) => {
              onGranularityChange(g);
              setSelectedKey(null);
            }}
            hideGranularity={hideGranularity}
            practitioners={allPractitioners}
            selectedPractitionerId={selectedPractitionerId}
            onPractitionerChange={setSelectedPractitionerId}
            compareMode={compareMode}
            onCompareModeChange={setCompareMode}
          />

          <div className="grid grid-cols-1 tab:grid-cols-2 gap-4">
            <UtilisationTrendCard
              reports={displayedReports}
              activeIndex={activeIndex}
              onSelectBucket={(i) => {
                const picked = report[i];
                setSelectedKey(picked?.bucket.key ?? null);
                if (picked && onSelectMonth) {
                  const [y, m] = picked.bucket.from.split('-').map(Number);
                  if (y && m) onSelectMonth({ year: y, month: m });
                }
              }}
              compareMode={compareMode}
              title={selectedPractitionerName ? `${selectedPractitionerName} Utilisation` : 'Utilisation'}
              subtitle={
                selectedPractitionerName
                  ? `${selectedPractitionerName} worked hours vs shift capacity`
                  : 'Worked clinical hours ÷ available shift hours'
              }
            />
            <CapacityHoursCard
              reports={displayedReports}
              activeIndex={activeIndex}
              onSelectBucket={(i) => {
                const picked = report[i];
                setSelectedKey(picked?.bucket.key ?? null);
                if (picked && onSelectMonth) {
                  const [y, m] = picked.bucket.from.split('-').map(Number);
                  if (y && m) onSelectMonth({ year: y, month: m });
                }
              }}
              compareMode={compareMode}
              title={selectedPractitionerName ? `${selectedPractitionerName} Work Hours` : 'Capacity & Work Hours'}
              subtitle={
                selectedPractitionerName
                  ? `${selectedPractitionerName} worked hours vs available shift capacity`
                  : 'Worked hours vs available shift capacity'
              }
            />
          </div>
          {(noHours.length > 0 || severalDepartments) && (
            <div className="space-y-1 text-xs text-[var(--muted)]">
              {noHours.length > 0 && <p>Not counted, no shift hours: {noHours.join(', ')}. Set them in Team.</p>}
              {severalDepartments && <p>Counts each therapist's work in every department, against all their shift hours.</p>}
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
