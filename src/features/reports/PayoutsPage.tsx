import { useMemo, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { fiscalYearOf, monthName, monthsOfFiscalYear, type FyMonth } from '@/domain/fiscalYear';
import { clinicBillingConfig, clinicShareLabels } from '@/domain/types';
import { chipSelect, chipSelectChevron as chevron } from '@/components/ui';
import { PartnerSettlementPanel } from './PartnerSettlement';
import { TherapistEarningsCard } from './TherapistEarningsCard';

type Section = 'partner' | 'therapists';

/**
 * Payouts (plan 2026-12-11): what the hospital partner and the therapists are owed and what was paid, one month at
 * a time. The settlement and the therapist pay used to sit at the bottom of the Monthly statement; they live here so
 * the statement is about revenue. Admins only; the partner section needs the partner (revenue split) feature.
 */
export function PayoutsPage() {
  const clinic = useClinic();
  const { canViewTeamPay, canViewPayouts } = usePermissions();
  const labels = clinicShareLabels(clinic);
  const { partnerSplit } = clinicBillingConfig(clinic);
  const showPartner = partnerSplit && canViewPayouts;
  const [section, setSection] = useState<Section>(showPartner ? 'partner' : 'therapists');
  const currentFy = fiscalYearOf(new Date(), clinic.fyStartMonth);
  const [fyStartYear, setFyStartYear] = useState(currentFy.startYear);
  const now = useMemo(() => new Date(), []);
  const [month, setMonth] = useState(`${now.getFullYear()}-${now.getMonth() + 1}`);
  const months = useMemo(() => monthsOfFiscalYear(fyStartYear, clinic.fyStartMonth), [fyStartYear, clinic.fyStartMonth]);
  const selected: FyMonth = useMemo(() => {
    const [year, m] = month.split('-').map(Number);
    return { year, month: m };
  }, [month]);

  if (!canViewTeamPay) return <p className="text-sm text-[var(--muted)]">Payouts are visible to admins on the Clinic plan and above.</p>;

  const tabs: { key: Section; label: string }[] = [
    ...(showPartner ? [{ key: 'partner' as const, label: `${labels.partner} settlement` }] : []),
    { key: 'therapists', label: 'Therapist pay' },
  ];
  const active = tabs.some((t) => t.key === section) ? section : tabs[0].key;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-[var(--ink)]">Payouts</h2>
          <p className="text-xs text-[var(--muted)]">
            {monthName(selected.month)} {selected.year}
          </p>
        </div>
        <div className="ml-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <select className={chipSelect} style={chevron} aria-label="Fiscal year" value={fyStartYear} onChange={(e) => setFyStartYear(Number(e.target.value))}>
            {[currentFy.startYear - 2, currentFy.startYear - 1, currentFy.startYear].map((y) => (
              <option key={y} value={y}>
                FY {fiscalYearOf(new Date(y, clinic.fyStartMonth - 1, 1), clinic.fyStartMonth).label}
              </option>
            ))}
          </select>
          <select className={chipSelect} style={chevron} aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>
                {monthName(m.month)} {m.year}
              </option>
            ))}
          </select>
        </div>
      </div>
      <nav aria-label="Payouts sections" className="flex gap-1 border-b border-[var(--border)]">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-current={active === t.key ? 'page' : undefined}
            onClick={() => setSection(t.key)}
            className={`min-h-11 px-4 text-sm ${active === t.key ? '-mb-px border-b-2 border-[var(--teal)] font-semibold text-[var(--ink)]' : 'text-[var(--muted)]'}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {active === 'partner' && <PartnerSettlementPanel month={selected} />}
      {active === 'therapists' && <TherapistEarningsCard month={selected} />}
    </div>
  );
}
