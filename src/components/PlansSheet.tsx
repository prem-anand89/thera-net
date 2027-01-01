import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { usePermissions } from '@/app/usePermissions';
import { usePlanNumbers } from '@/app/usePlanNumbers';
import { clinicToday } from '@/domain/clinicRegion';
import { formatAmount } from '@/domain/money';
import { planChoices, type PlanChoice } from '@/domain/planOffer';
import { PLAN_TIER_LABELS, tiersAbove } from '@/domain/plans';
import { therapistsUsed } from '@/domain/roster';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';
import { planRequestService } from '@/services/planRequestService';
import { btnPrimary, btnSecondary, Pill, pillSmNeutral, segBtn, segGroup, SheetDialog } from './ui';
import { announcePlanRequest } from './usePlanRequests';

/** An admin whose clinic could have a bigger plan. Other staff never see plans; nobody does while limits are off. */
export function useCanSeePlans(): boolean {
  const clinic = useClinic();
  const { isAdmin } = usePermissions();
  const { tier, enforcementEnabled, planPending } = useEntitlements(clinic.id);
  return Boolean(isAdmin && enforcementEnabled && !planPending && tiersAbove(tier).length > 0);
}

/** "See plans", wherever a clinic may want a bigger one. Nothing for those who cannot ask. */
export function SeePlans({ className = pillSmNeutral }: { className?: string }) {
  const [open, setOpen] = useState(false);
  if (!useCanSeePlans()) return null;
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        See plans
      </button>
      <PlansSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Every bigger plan side by side. Choosing one saves the request and goes straight to its payment page. */
export function PlansSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <Plans onClose={onClose} /> : null;
}

/** Lines of a plan shown before "more". */
const FIRST_LINES = 4;

function Plans({ onClose }: { onClose: () => void }) {
  const clinic = useClinic();
  const navigate = useNavigate();
  usePlanNumbers();
  const { tier } = useEntitlements(clinic.id);
  const roster = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const choices = planChoices(tier, roster ? therapistsUsed(roster) : 0, clinic, clinicToday(clinic));
  const hasYearly = choices.some((c) => c.yearly);
  const hasMonthly = choices.some((c) => c.monthly);
  const [yearly, setYearly] = useState(true);
  const byYear = yearly && hasYearly;
  const [full, setFull] = useState<PlanChoice['tier'][]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void planRequestService.noteLook(clinic.id), [clinic.id]);

  async function choose(c: PlanChoice) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const price = byYear ? c.yearly : c.monthly;
    try {
      const requestId = await planRequestService.send(clinic, { tier: c.tier, source: 'account', feature: null, billing: price ? (byYear ? 'yearly' : 'monthly') : null });
      announcePlanRequest();
      onClose();
      void navigate({ to: '/pay/$requestId', params: { requestId } });
    } catch (e) {
      setError(toFriendlyMessage(e));
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      wide
      title="Choose a plan"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--muted)]">
          You are on {PLAN_TIER_LABELS[tier]}. Choosing a plan opens its payment page; nothing changes until you have paid.
        </p>
        {hasYearly && hasMonthly && (
          <div role="group" aria-label="Billing" className={segGroup}>
            <button type="button" aria-pressed={byYear} className={segBtn(byYear)} onClick={() => setYearly(true)}>
              Yearly
            </button>
            <button type="button" aria-pressed={!byYear} className={segBtn(!byYear)} onClick={() => setYearly(false)}>
              Monthly
            </button>
          </div>
        )}
        <ul className="grid gap-3 tab:grid-cols-[repeat(auto-fit,minmax(0,1fr))]">
          {choices.map((c) => {
            const price = byYear ? c.yearly : c.monthly;
            const name = PLAN_TIER_LABELS[c.tier];
            return (
              <li key={c.tier} className={`flex flex-col gap-2 rounded-2xl border p-4 ${c.fits ? 'border-[var(--teal)]' : 'border-[var(--border)]'}`}>
                <p className="flex flex-wrap items-center gap-2 font-display text-base font-semibold text-[var(--ink)]">
                  {name} {c.fits && <Pill tone="teal">Fits your clinic</Pill>}
                </p>
                {price && (
                  <p className="text-sm text-[var(--ink)]">
                    <span className="font-num text-xl font-semibold tabular-nums">{formatAmount(price.perMonthPaise)}</span> a month
                    {byYear && <span className="block text-xs text-[var(--muted)]">Paid once a year: {formatAmount(price.totalPaise)}</span>}
                  </p>
                )}
                <ul className="flex-1 list-disc space-y-1 pl-4 text-xs text-[var(--muted)]">
                  {(full.includes(c.tier) ? c.adds : c.adds.slice(0, FIRST_LINES)).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {c.adds.length > FIRST_LINES && !full.includes(c.tier) && (
                  <button type="button" className="min-h-9 self-start text-xs font-medium text-[var(--teal)]" aria-label={`Show ${c.adds.length - FIRST_LINES} more in ${name}`} onClick={() => setFull((f) => [...f, c.tier])}>
                    Show {c.adds.length - FIRST_LINES} more
                  </button>
                )}
                <button type="button" className={`${c.fits ? btnPrimary : btnSecondary} w-full`} disabled={busy} onClick={() => void choose(c)}>
                  Choose {name}
                </button>
              </li>
            );
          })}
        </ul>
        {(hasYearly || hasMonthly) && <p className="text-xs text-[var(--muted)]">The payment page shows your exact amount. It is less when part of your present plan is unused, or for a second clinic.</p>}
      </div>
    </SheetDialog>
  );
}
