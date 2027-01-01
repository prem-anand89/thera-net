import { HowToPay } from '@/components/HowToPay';
import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { useLiveQuery } from 'dexie-react-hooks';
import { featureOpenToClinic } from '@/domain/earlyAccess';
import { usePlanNumbers } from '@/app/usePlanNumbers';
import { officeLogins, tierLimits } from '@/domain/planNumbers';
import { PLAN_HEADLINES, includedFeatures, planAdds } from '@/domain/planOffer';
import { PLAN_TIER_LABELS, tierLimitsSummary, tierRank, tiersAbove } from '@/domain/plans';
import { therapistsUsed } from '@/domain/roster';
import { loginsUsed, officeLoginsUsed } from '@/domain/seatCap';
import type { PlanTier } from '@/domain/types';
import { useExercises } from '@/features/hep/useHepData';
import { repos } from '@/services';
import { hepService } from '@/services/hepService';
import { PlanLock } from '@/components/PlanLock';
import { requestedOnLabel } from '@/components/PlanSheet';
import { usePlanRequests } from '@/components/usePlanRequests';
import { usePermissions } from '@/app/usePermissions';
import { SeePlans } from '@/components/PlansSheet';
import { SectionCard, Pill, StatTile, pillAccent, pillNeutral, pillPrimary } from '@/components/ui';
import { VisitCapNotice } from '@/components/VisitCapNotice';

const PLAN_STATUS_LABELS: Record<'active' | 'past_due' | 'read_only', string> = {
  active: 'Active',
  past_due: 'Past due',
  read_only: 'Read-only',
};

function Ticked({ children }: { children: string }) {
  return (
    <li className="flex items-start gap-2">
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--teal)]">
        <path d="M4.5 10.5l3.5 3.5 7.5-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{children}</span>
    </li>
  );
}

/** Exercises and active home programs against the plan. Programs live on the server, so that count is a dash offline. */
function ExerciseTiles({ clinicId, tier }: { clinicId: string; tier: PlanTier }) {
  const exercises = useExercises(clinicId);
  const [programs, setPrograms] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => hepService.countActivePrograms(clinicId))
      .then((n) => live && setPrograms(n))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [clinicId]);
  return (
    <>
      <StatTile label="Exercises" value={`${exercises?.length ?? '—'} / ${tierLimits(tier)?.exercises}`} />
      <StatTile label="Active home programs" value={`${programs ?? '—'} / ${tierLimits(tier)?.activePrograms}`} />
    </>
  );
}

/** Read-only — nothing here is admin-editable, matching the server model
 *  (clinic_plans has no write policy at all; see Phase 0 of the tier plan). */
export function PlanSection({ onOpenModules }: { onOpenModules: () => void }) {
  usePlanNumbers();
  const clinic = useClinic();
  const {
    tier,
    status,
    visitCapPerMonth,
    maxTherapists,
    maxFrontDesk,
    maxMembers,
    members,
    visitsThisMonth,
    loading,
    enforcementEnabled,
    planPending,
    can,
  } = useEntitlements(clinic.id);
  const roster = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const statusTone = status === 'active' ? 'green' : status === 'read_only' ? 'amber' : 'slate';
  // What an admin can ask for. Nothing while the plan is unknown or limits are off, so it never flashes.
  const { isAdmin } = usePermissions();
  const bigger = isAdmin && enforcementEnabled && !planPending ? tiersAbove(tier) : [];
  const asked = (usePlanRequests(clinic.id, bigger.length > 0) ?? []).filter((r) => tierRank(r.requestedTier) > tierRank(tier));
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
          <SeePlans className={`${pillPrimary} ml-auto`} />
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
        <div className="mt-4 grid grid-cols-2 gap-3 sm:w-fit sm:grid-cols-4">
          <StatTile label="Therapists" value={used(roster && therapistsUsed(roster), maxTherapists)} />
          <StatTile label="Office logins" value={used(members && roster ? officeLoginsUsed(members, roster) : undefined, officeLogins({ therapists: maxTherapists, otherLogins: maxMembers }))} />
          {maxFrontDesk !== 0 && <StatTile label="Front desk logins" value={used(members ? loginsUsed(members, 'front_desk') : undefined, maxFrontDesk)} />}
          <StatTile label="Visits this month" value={used(visitsThisMonth, visitCapPerMonth)} />
          {enforcementEnabled && !planPending && typeof tierLimits(tier)?.exercises === 'number' && featureOpenToClinic('exercises', clinic) && <ExerciseTiles clinicId={clinic.id} tier={tier} />}
        </div>
        <p className="mt-2 text-xs text-[var(--muted)]">A therapist’s login is included. An office login is for an admin or manager who does not treat patients.</p>
      </SectionCard>
      <SectionCard id="settings-card-account-included" title="What's included">
        <ul className="grid gap-x-6 gap-y-2 text-sm text-[var(--ink)] sm:grid-cols-2">
          {['Patients, schedule and visits', 'Notes and payments', ...(planPending ? [] : includedFeatures(can, clinic))].map((name) => (
            <Ticked key={name}>{name}</Ticked>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--border)] pt-3">
          <p className="text-sm text-[var(--muted)]">Features you turn on or off, such as online booking and HR, are in Modules.</p>
          <button type="button" className={pillAccent} onClick={onOpenModules}>
            Open Modules
          </button>
        </div>
      </SectionCard>
      {bigger.length > 0 && (
        <SectionCard id="settings-card-account-next" title={`${PLAN_TIER_LABELS[bigger[0]]} adds`}>
          {PLAN_HEADLINES[bigger[0]] && <p className="mb-2 text-sm font-medium text-[var(--ink)]">{PLAN_HEADLINES[bigger[0]]}</p>}
          <ul className="grid gap-x-6 gap-y-2 text-sm text-[var(--ink)] sm:grid-cols-2">
            {planAdds(tier, bigger[0], clinic).map((name) => (
              <Ticked key={name}>{name}</Ticked>
            ))}
          </ul>
          {asked.map((r) => (
            <div key={r.id} className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-[var(--moss-light)] px-3.5 py-2.5 text-sm text-[var(--moss-strong)]">
              <p>
                Upgrade to {PLAN_TIER_LABELS[r.requestedTier]} requested on {requestedOnLabel(r.createdAt, clinic)}. We’ll contact you.
              </p>
              <HowToPay requestId={r.id} />
            </div>
          ))}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
            <span className="mr-auto text-sm text-[var(--muted)]">Prices and how to upgrade</span>
            {bigger.map((t, i) => (
              <PlanLock key={t} ask={{ tier: t }} className={i === 0 ? pillAccent : pillNeutral}>
                See {PLAN_TIER_LABELS[t]}
              </PlanLock>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
