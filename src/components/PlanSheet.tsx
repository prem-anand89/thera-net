import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { usePlanNumbers } from '@/app/usePlanNumbers';
import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { PLAN_HEADLINES, planOffer, priceLines, type PlanAsk, type PlanOffer } from '@/domain/planOffer';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { toFriendlyMessage } from '@/lib/errors';
import { planRequestService } from '@/services/planRequestService';
import { HowToPay } from './HowToPay';
import { btnPrimary, btnSecondary, ErrorNote, SheetDialog } from './ui';
import { announcePlanRequest, usePlanRequests } from './usePlanRequests';

/** "3 Jan", in the clinic's time zone. */
export function requestedOnLabel(createdAt: string, clinic: { timezone?: string | null }): string {
  return new Date(createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: clinicTimezone(clinic) });
}

/** Everything about asking for one plan: whether it was already asked for, and sending it. */
function useUpgradeRequest(offer: PlanOffer) {
  const clinic = useClinic();
  const requests = usePlanRequests(clinic.id, true);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const plan = PLAN_TIER_LABELS[offer.tier];
  const earlier = requests?.find((r) => r.requestedTier === offer.tier);

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setSent(await planRequestService.send(clinic, offer));
      announcePlanRequest();
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const done = sent
    ? 'Request sent. We’ll contact you.'
    : earlier
      ? `Upgrade to ${plan} requested on ${requestedOnLabel(earlier.createdAt, clinic)}. We’ll contact you.`
      : null;
  return { busy, error, done, requestId: sent ?? earlier?.id ?? null, checking: requests === null, send };
}

/** `asked`: a request is open. It keeps the price of its day, which How to pay shows, so today's price is left out here. */
function OfferBody({ offer, showPlan, asked }: { offer: PlanOffer; showPlan: boolean; asked: boolean }) {
  const clinic = useClinic();
  usePlanNumbers();
  const price = asked ? null : priceLines(offer.tier, clinic, clinicToday(clinic));
  return (
    <div className="space-y-4">
      {showPlan && (
        <p className="text-sm text-[var(--muted)]">
          {offer.featureName ? (
            <>
              Included in <span className="font-semibold text-[var(--ink)]">{PLAN_TIER_LABELS[offer.tier]}</span>
            </>
          ) : (
            (PLAN_HEADLINES[offer.tier] ?? 'What you would get')
          )}
        </p>
      )}
      <ul className="space-y-2">
        {offer.lines.map((line) => (
          <li key={line} className="flex items-start gap-2.5 text-sm text-[var(--ink)]">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--teal)]">
              <path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{line}</span>
          </li>
        ))}
      </ul>
      {offer.also.length > 0 && (
        <p className="text-xs text-[var(--muted)]">
          {PLAN_TIER_LABELS[offer.tier]} also has: {offer.also.map((a) => a.charAt(0).toLowerCase() + a.slice(1)).join(', ')}.
        </p>
      )}
      {price && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] px-3.5 py-3">
          <p className="font-display text-base font-semibold text-[var(--ink)]">{price.monthly}</p>
          {price.yearly && <p className="mt-0.5 text-xs text-[var(--muted)]">{price.yearly}</p>}
        </div>
      )}
    </div>
  );
}

function RequestButton({ request }: { request: ReturnType<typeof useUpgradeRequest> }) {
  return (
    <button type="button" className={btnPrimary} disabled={request.busy || request.checking} onClick={() => void request.send()}>
      {request.busy ? 'Sending…' : 'Request upgrade'}
    </button>
  );
}

const Done = ({ text, requestId }: { text: string; requestId: string | null }) => (
  <div role="status" className="flex items-center justify-between gap-3 rounded-xl bg-[var(--moss-light)] px-3.5 py-3 text-sm font-medium text-[var(--moss-strong)]">
    <p>{text}</p>
    {requestId && <HowToPay requestId={requestId} />}
  </div>
);

function OfferSheet({ offer, onClose }: { offer: PlanOffer; onClose: () => void }) {
  const request = useUpgradeRequest(offer);
  return (
    <SheetDialog
      open
      title={offer.featureName ?? PLAN_TIER_LABELS[offer.tier]}
      onClose={onClose}
      busy={request.busy}
      error={request.error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={request.busy} onClick={onClose}>
            Close
          </button>
          {!request.done && <RequestButton request={request} />}
        </>
      }
    >
      <div className="space-y-4">
        <OfferBody offer={offer} showPlan asked={request.requestId !== null} />
        {request.done && <Done text={request.done} requestId={request.requestId} />}
      </div>
    </SheetDialog>
  );
}

/**
 * What a bigger plan would give, with its price and Request upgrade. The one sheet behind every locked feature, used-up
 * limit and plan name. Opens only from a tap, and only for admins (`PlanLock`).
 */
export function PlanSheet({ ask, open, onClose }: { ask: PlanAsk; open: boolean; onClose: () => void }) {
  const clinic = useClinic();
  const { tier } = useEntitlements(clinic.id);
  const offer = open ? planOffer(ask, tier, clinic) : null;
  return offer ? <OfferSheet offer={offer} onClose={onClose} /> : null;
}

/** The same content as the sheet, set in the page: for a tab whose whole screen is on a bigger plan. */
export function PlanPanel({ ask }: { ask: PlanAsk }) {
  const clinic = useClinic();
  const { tier } = useEntitlements(clinic.id);
  const offer = planOffer(ask, tier, clinic);
  return offer ? <OfferPanel offer={offer} /> : null;
}

function OfferPanel({ offer }: { offer: PlanOffer }) {
  const request = useUpgradeRequest(offer);
  return (
    <section className="mx-auto w-full max-w-md space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="font-display text-base font-semibold text-[var(--ink)]">{offer.featureName ?? PLAN_TIER_LABELS[offer.tier]}</h2>
      <OfferBody offer={offer} showPlan asked={request.requestId !== null} />
      <ErrorNote message={request.error} />
      {request.done ? <Done text={request.done} requestId={request.requestId} /> : <RequestButton request={request} />}
    </section>
  );
}
