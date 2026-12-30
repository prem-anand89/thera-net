import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { clinicToday } from '@/domain/clinicRegion';
import { PLAN_TIER_LABELS, VISIT_CAP_GRACE, visitCapStatus } from '@/domain/plans';
import { PlanLock } from './PlanLock';
import { pillPrimary, pillSmAttention, pillSmNeutral } from './ui';

const ASK = { limit: 'visitsPerMonth' } as const;

/** "1 January": when a used-up month starts again. */
export function nextMonthStart(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return new Date(y, m, 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
}

/** True when nothing more can be saved this month. False until the plan is known, so the form never disappears by mistake. */
export function useVisitsUsedUp(): boolean {
  const clinic = useClinic();
  const { visitCapPerMonth, visitsThisMonth, enforcementEnabled, planPending } = useEntitlements(clinic.id);
  return enforcementEnabled && !planPending && visitCapStatus(visitsThisMonth, visitCapPerMonth) === 'reached';
}

/**
 * Heads-up for a clinic close to its monthly visit limit, or past it. Past it, 20 more visits still save. Renders nothing
 * when the plan has no limit, limits are off, or usage is under 80%. Everyone sees the count; only admins can ask for more.
 */
export function VisitCapNotice() {
  const clinic = useClinic();
  const { tier, visitCapPerMonth, visitsThisMonth, enforcementEnabled, planPending } = useEntitlements(clinic.id);
  if (planPending || !enforcementEnabled || visitCapPerMonth == null) return null;
  const status = visitCapStatus(visitsThisMonth, visitCapPerMonth);
  if (status === 'ok') return null;
  const left = visitCapPerMonth + VISIT_CAP_GRACE - visitsThisMonth;
  const resets = nextMonthStart(clinicToday(clinic));
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm ${
        status === 'near'
          ? 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
          : status === 'grace'
            ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]'
            : 'bg-[var(--rust-light)] text-[var(--rust-text)]'
      }`}
    >
      <span className="min-w-0 flex-1">
        <strong>
          {visitsThisMonth} of {visitCapPerMonth}
        </strong>{' '}
        {status === 'near'
          ? `visits used this month on the ${PLAN_TIER_LABELS[tier]} plan.`
          : status === 'grace'
            ? `visits used this month. You can log ${left} more until ${resets}.`
            : `visits used this month, and the ${VISIT_CAP_GRACE} extra are used too. Visits can be logged again from ${resets}.`}
      </span>
      <PlanLock ask={ASK} className={status === 'near' ? pillSmNeutral : pillSmAttention}>
        Request upgrade
      </PlanLock>
    </div>
  );
}

/** In place of the Log visit form once nothing more can be saved, so nobody fills it in for nothing. */
export function VisitsUsedUp() {
  const clinic = useClinic();
  const { visitCapPerMonth, visitsThisMonth } = useEntitlements(clinic.id);
  return (
    <section className="mx-auto max-w-md space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center">
      <h2 className="font-display text-base font-semibold text-[var(--ink)]">This month’s visits are used up</h2>
      <p className="text-sm text-[var(--muted)]">
        {visitsThisMonth} visits are logged. Your plan has {visitCapPerMonth} a month and {VISIT_CAP_GRACE} extra. Visits can be logged again
        from {nextMonthStart(clinicToday(clinic))}.
      </p>
      <p className="text-sm text-[var(--muted)]">Notes, payments and appointments still work.</p>
      <PlanLock ask={ASK} className={pillPrimary}>
        Request upgrade
      </PlanLock>
    </section>
  );
}
