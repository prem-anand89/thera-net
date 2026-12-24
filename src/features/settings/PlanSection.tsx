import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { useLiveQuery } from 'dexie-react-hooks';
import { PLAN_TIER_LABELS, planAndAbove, tierLimitsSummary, type PlanFeature } from '@/domain/plans';
import { therapistsUsed } from '@/domain/roster';
import { loginsUsed } from '@/domain/seatCap';
import { repos } from '@/services';
import { SectionCard, Pill, StatTile, pillAccent } from '@/components/ui';
import { VisitCapNotice } from '@/components/VisitCapNotice';

const PLAN_STATUS_LABELS: Record<'active' | 'past_due' | 'read_only', string> = {
  active: 'Active',
  past_due: 'Past due',
  read_only: 'Read-only',
};

/** Read-only — nothing here is admin-editable, matching the server model
 *  (clinic_plans has no write policy at all; see Phase 0 of the tier plan). */
export function PlanSection({ onOpenModules }: { onOpenModules: () => void }) {
  const clinic = useClinic();
  const entitlements = useEntitlements(clinic.id);
  const {
    tier,
    status,
    maxMembers,
    visitCapPerMonth,
    maxTherapists,
    maxFrontDesk,
    members,
    visitsThisMonth,
    loading,
    enforcementEnabled,
  } = entitlements;
  const roster = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const statusTone = status === 'active' ? 'green' : status === 'read_only' ? 'amber' : 'slate';
  const features: { key: PlanFeature; label: string }[] = [
    // Whole features (Inpatient, HR, online booking…) are on the Modules tab with their plan; these have no switch there.
    { key: 'invoicing', label: 'Billing & invoicing' },
    { key: 'notePrinting', label: 'Print / PDF of notes' },
    { key: 'teamPay', label: 'Therapist pay and payslips' },
  ];
  /** "3 / 5", or just "3" when there is no limit. A dash while the count is unknown. */
  const used = (n: number | undefined, max: number | null) => (max === null ? `${n ?? '—'}` : `${n ?? '—'} / ${max}`);

  return (
    <div className="space-y-4">
      <SectionCard id="settings-card-account-plan" title="Your plan">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-display text-lg font-semibold text-[var(--ink)]">
            {loading ? '…' : PLAN_TIER_LABELS[tier]}
          </span>
          {!loading && <Pill tone={statusTone}>{PLAN_STATUS_LABELS[status]}</Pill>}
        </div>
        {!loading && !enforcementEnabled && (
          <p className="mt-2 text-xs text-[var(--muted)]">
            Tier limits are paused for pilot testing — every plan currently has full access
            regardless of what's shown below.
          </p>
        )}
        {status === 'read_only' && (
          <p className="mt-2 text-xs text-[var(--rust)]">
            New visits, invoices, and patients are on hold until payment resumes. Existing records
            stay fully visible.
          </p>
        )}
        <div className="mt-3">
          <VisitCapNotice />
        </div>
        {!loading && <p className="mt-1 text-xs text-[var(--muted)]">{tierLimitsSummary(tier)}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:w-fit">
          <StatTile label="Therapists" value={used(roster && therapistsUsed(roster), maxTherapists)} />
          <StatTile label="Front desk logins" value={used(members ? loginsUsed(members, 'front_desk') : undefined, maxFrontDesk)} />
          <StatTile label="Admin and therapist logins" value={used(members ? loginsUsed(members, 'admin') : undefined, maxMembers)} />
          <StatTile label="Visits this month" value={used(visitsThisMonth, visitCapPerMonth)} />
        </div>
      </SectionCard>
      <SectionCard id="settings-card-account-included" title="What's included">
        <ul className="divide-y divide-[var(--border)]">
          {features.map((f) => (
            <li
              key={f.key}
              className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0"
            >
              <span className="text-[var(--ink)]">{f.label}</span>
              {entitlements.can(f.key) ? (
                <Pill tone="green">Included</Pill>
              ) : (
                <span className="text-right text-xs text-[var(--muted)]">
                  Included in {planAndAbove(f.key)}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--border)] pt-3">
          <p className="text-sm text-[var(--muted)]">Features you turn on or off, such as online booking and HR, are in Modules.</p>
          <button type="button" className={pillAccent} onClick={onOpenModules}>
            Open Modules
          </button>
        </div>
      </SectionCard>
    </div>
  );
}
