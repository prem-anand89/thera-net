import { useState, type ReactNode } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { usePermissions } from '@/app/usePermissions';
import { askedTier, type PaidTier, type PlanAsk } from '@/domain/planOffer';
import { PlanSheet } from './PlanSheet';
import { pillSmNeutral } from './ui';

/**
 * The plan that would answer `ask`, or null when nothing should be offered: not an admin (other staff never see a lock),
 * the plan is still loading (a lock must not flash), limits are off, or no bigger plan has it.
 */
export function usePlanLock(ask: PlanAsk): PaidTier | null {
  const clinic = useClinic();
  const { isAdmin } = usePermissions();
  const { tier, enforcementEnabled, planPending } = useEntitlements(clinic.id);
  return isAdmin && enforcementEnabled && !planPending ? askedTier(ask, tier) : null;
}

/** A pill for something on a bigger plan. Tapping it opens `PlanSheet`; nothing opens on its own. */
export function PlanLock({
  ask,
  children,
  className = pillSmNeutral,
  ariaLabel,
  role,
}: {
  ask: PlanAsk;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  role?: 'menuitem';
}) {
  const [open, setOpen] = useState(false);
  if (!usePlanLock(ask)) return null;
  return (
    <>
      <button type="button" role={role} className={className} aria-haspopup="dialog" aria-label={ariaLabel} onClick={() => setOpen(true)}>
        {children}
      </button>
      <PlanSheet ask={ask} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
