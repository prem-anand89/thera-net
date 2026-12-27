import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { HowToPay } from '@/components/HowToPay';
import { pillSmNeutral } from '@/components/ui';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { chosenPlanToMention, dismissChosenPlan } from '@/features/auth/chosenPlan';

/** On Workspace after signing up from a plan on the website: what they chose, and what they have until it is set up. */
export function ChosenPlanNote() {
  const clinic = useClinic();
  const { tier, planPending } = useEntitlements(clinic.id);
  const chosen = useLiveQuery(() => chosenPlanToMention(clinic.id, tier), [clinic.id, tier]);
  if (planPending || !chosen) return null;
  return (
    <div role="status" className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--paper)] px-4 py-3">
      <p className="text-sm text-[var(--ink)]">
        You chose {PLAN_TIER_LABELS[chosen.tier]}
        {chosen.billing && `, billed ${chosen.billing}`}. You’re on {PLAN_TIER_LABELS[tier]} until it’s set up, and we’ll contact you.
      </p>
      <div className="flex shrink-0 flex-wrap justify-end gap-2">
        {chosen.requestId && <HowToPay requestId={chosen.requestId} />}
        <button type="button" className={pillSmNeutral} onClick={() => void dismissChosenPlan(clinic.id)}>
          Got it
        </button>
      </div>
    </div>
  );
}
