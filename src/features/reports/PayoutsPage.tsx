import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { syncStatus } from '@/sync/status';
import { syncFreshnessCaption } from '@/domain/syncCopy';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { fiscalYearOf, monthName, monthsOfFiscalYear, type FyMonth } from '@/domain/fiscalYear';
import { clinicBillingConfig, clinicShareLabels } from '@/domain/types';
import { clinicToday } from '@/domain/clinicRegion';
import { planAndAbove } from '@/domain/plans';
import { chipSelect, chipSelectChevron as chevron, SectionCard } from '@/components/ui';
import { PartnerSettlementPanel } from './PartnerSettlement';
import { PayoutsOverview, type PayoutsSection } from './PayoutsOverview';
import { TherapistYearTable } from './TherapistYearTable';
import { TherapistEarningsCard } from './TherapistEarningsCard';
import { formatMonthPickerLabel, useCompactMonth } from './useCompactMonth';


/**
 * Payouts (plan 2026-12-11): what the hospital partner and the therapists are owed and what was paid, one month at
 * a time. The settlement and the therapist pay used to sit at the bottom of the Monthly statement; they live here so
 * the statement is about revenue. Admins only. Therapist pay needs `teamPay` (Practice and up); the partner section needs a partner and `revenueSplit` (Solo and up).
 */
export function PayoutsPage({
  selectedMonth,
  onSelectMonth,
  initialSection,
  hidePeriodControls = false,
  onPeriodScopeChange,
}: {
  selectedMonth?: FyMonth;
  onSelectMonth?: (m: FyMonth) => void;
  initialSection?: PayoutsSection;
  hidePeriodControls?: boolean;
  onPeriodScopeChange?: (scope: 'month' | 'year') => void;
} = {}) {
  const clinic = useClinic();
  const compactMonth = useCompactMonth();
  const { canViewTeamPay, canViewPayouts } = usePermissions();
  const labels = clinicShareLabels(clinic);
  const { partnerSplit } = clinicBillingConfig(clinic);
  const showPartner = partnerSplit && canViewPayouts;
  // Only surface the sync caption when this device actually has unsynced visits
  // (when synced, the top-bar sync indicator already communicates freshness without taking a row).
  const syncSnapshot = useSyncExternalStore(syncStatus.subscribe, () => syncStatus.get());
  const unsyncedVisits = useLiveQuery(() => db.outbox.filter((e) => e.table === 'visits').count(), []) ?? 0;
  const syncCaption = unsyncedVisits > 0 ? syncFreshnessCaption(unsyncedVisits, 'visits', syncSnapshot.lastSyncAt) : null;
  const [section, setSection] = useState<PayoutsSection>(initialSection ?? 'therapists');
  // "Now" is the clinic's date (its time zone), not the device clock.
  const today = clinicToday(clinic);
  const now = useMemo(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }), [today]);
  const currentFy = fiscalYearOf(new Date(now.year, now.month - 1, 1), clinic.fyStartMonth);
  // In the first days of a month the admin is settling the one that just ended, so open on that (and on its
  // financial year, which differs at a year boundary).
  const initial = useMemo(() => {
    if (selectedMonth) return selectedMonth;
    const back = Number(today.slice(8, 10)) <= 10;
    const m = back ? (now.month === 1 ? 12 : now.month - 1) : now.month;
    const y = back && now.month === 1 ? now.year - 1 : now.year;
    return { year: y, month: m };
  }, [selectedMonth, today, now]);
  const [fyStartYear, setFyStartYear] = useState(fiscalYearOf(new Date(initial.year, initial.month - 1, 1), clinic.fyStartMonth).startYear);
  const [month, setMonth] = useState(`${initial.year}-${initial.month}`);

  useEffect(() => {
    if (!selectedMonth) return;
    setFyStartYear(fiscalYearOf(new Date(selectedMonth.year, selectedMonth.month - 1, 1), clinic.fyStartMonth).startYear);
    setMonth(`${selectedMonth.year}-${selectedMonth.month}`);
  }, [selectedMonth?.year, selectedMonth?.month, clinic.fyStartMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!initialSection) return;
    setSection(initialSection);
  }, [initialSection]);

  const months = useMemo(() => monthsOfFiscalYear(fyStartYear, clinic.fyStartMonth), [fyStartYear, clinic.fyStartMonth]);
  const selected: FyMonth = useMemo(() => {
    const [year, m] = month.split('-').map(Number);
    return { year, month: m };
  }, [month]);

  function selectMonth(next: FyMonth) {
    setFyStartYear(fiscalYearOf(new Date(next.year, next.month - 1, 1), clinic.fyStartMonth).startYear);
    setMonth(`${next.year}-${next.month}`);
    onSelectMonth?.(next);
  }

  // A new financial year keeps the month inside it: this month if it belongs to that year, else its latest month
  // that has started (or its first month).
  function changeFy(startYear: number) {
    setFyStartYear(startYear);
    const inYear = monthsOfFiscalYear(startYear, clinic.fyStartMonth);
    const started = inYear.filter((m) => m.year < now.year || (m.year === now.year && m.month <= now.month));
    const pick = started[started.length - 1] ?? inYear[0];
    setMonth(`${pick.year}-${pick.month}`);
    onSelectMonth?.(pick);
  }

  // Without therapist pay on the plan (Solo) there is one section, the partner settlement, so no tabs and no Summary.
  const tabs: { key: PayoutsSection; label: string }[] = [
    ...(canViewTeamPay ? [{ key: 'therapists' as const, label: 'Therapist pay' }] : []),
    ...(showPartner ? [{ key: 'partner' as const, label: `${labels.partner} settlement` }] : []),
    ...(canViewTeamPay ? [{ key: 'overview' as const, label: 'Summary' }] : []),
  ];
  const active = tabs.some((t) => t.key === section) ? section : tabs[0]?.key;
  const isWholeYearView = active === 'overview';

  useEffect(() => {
    onPeriodScopeChange?.(isWholeYearView ? 'year' : 'month');
  }, [isWholeYearView, onPeriodScopeChange]);

  if (tabs.length === 0) return <p className="text-sm text-[var(--muted)]">Payouts are visible to admins on {planAndAbove('teamPay')}.</p>;

  const elapsed = months.filter((m) => m.year < now.year || (m.year === now.year && m.month <= now.month));
  const open = (m: FyMonth, to: Exclude<PayoutsSection, 'overview'>) => {
    selectMonth(m);
    setSection(to);
  };

  return (
    <div className="space-y-4">
      {(!hidePeriodControls || syncCaption) && (
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="sr-only">Payouts</h2>
            {!hidePeriodControls && (
              <p className="text-sm font-medium text-[var(--ink)]">
                {isWholeYearView ? `FY ${fiscalYearOf(new Date(fyStartYear, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label}` : `${monthName(selected.month)} ${selected.year}`}
              </p>
            )}
            {syncCaption && <p className="text-xs font-medium text-[var(--amber-strong)]" data-testid="payouts-sync-caption">{syncCaption}</p>}
          </div>
          {!hidePeriodControls && (
            <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <select className={chipSelect} style={chevron} aria-label="Fiscal year" value={fyStartYear} onChange={(e) => changeFy(Number(e.target.value))}>
                {[currentFy.startYear - 2, currentFy.startYear - 1, currentFy.startYear].map((y) => (
                  <option key={y} value={y}>
                    FY {fiscalYearOf(new Date(y, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label}
                  </option>
                ))}
              </select>
              {!isWholeYearView && (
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
              )}
            </div>
          )}
        </div>
      )}
      {tabs.length > 1 && <div className="border-b border-[var(--border)]">
        <nav
          aria-label="Payouts sections"
          className="flex flex-nowrap gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-current={active === t.key ? 'page' : undefined}
              onClick={() => setSection(t.key)}
              className={`min-h-10 shrink-0 whitespace-nowrap px-3 text-xs sm:min-h-11 sm:px-4 sm:text-sm ${active === t.key ? '-mb-px border-b-2 border-[var(--teal)] font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>}
      {active === 'overview' && (
        <div className="space-y-4">
          <PayoutsOverview months={elapsed} showPartner={showPartner} selectedMonth={selected} onOpen={open} />
          <SectionCard title="By therapist — whole year">
            <TherapistYearTable months={elapsed} onOpen={(m) => open(m, 'therapists')} />
          </SectionCard>
        </div>
      )}
      {active === 'partner' && (
        <PartnerSettlementPanel
          month={selected}
          earlierMonths={elapsed.filter((m) => m.year < selected.year || (m.year === selected.year && m.month < selected.month))}
          onOpenMonth={(m) => open(m, 'partner')}
        />
      )}
      {active === 'therapists' && <TherapistEarningsCard month={selected} />}
    </div>
  );
}
