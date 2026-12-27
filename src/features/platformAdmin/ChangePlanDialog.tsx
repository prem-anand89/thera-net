import { useState } from 'react';
import { btnPrimary, btnSecondary, Field, inputCls, SheetDialog } from '@/components/ui';
import { featureListNames, planAdds } from '@/domain/planOffer';
import { PLAN_FEATURES, PLAN_TIER_LABELS, tierIncludes, tierLimitsSummary, tierRank } from '@/domain/plans';
import { tierLimits } from '@/domain/planNumbers';
import type { PlanTier } from '@/domain/types';
import type { AdminClinic, AdminClinicDetail } from '@/services/platformAdminService';
import { overLimits } from './clinicStage';

const TIERS = Object.keys(PLAN_TIER_LABELS) as PlanTier[];
/** What they did in the last 30 days that a plan without it would stop. */
const USED_FEATURE: { key: string; feature: 'invoicing' | 'inpatient' | 'hr'; words: (n: number) => string }[] = [
  { key: 'invoices', feature: 'invoicing', words: (n) => `${n} ${n === 1 ? 'bill' : 'bills'} made` },
  { key: 'admissions', feature: 'inpatient', words: (n) => `${n} inpatient ${n === 1 ? 'stay' : 'stays'} added` },
  { key: 'leave', feature: 'hr', words: (n) => `${n} leave ${n === 1 ? 'request' : 'requests'}` },
  { key: 'attendance', feature: 'hr', words: (n) => `${n} attendance ${n === 1 ? 'entry' : 'entries'}` },
];
const FEATURE_FROM = { invoicing: 'solo', inpatient: 'clinic', hr: 'clinic_plus' } as const;

/** What a move costs the clinic: people over the new limits, and things it used lately that would stop. */
export function changeWarnings(c: AdminClinic, to: PlanTier, used: AdminClinicDetail['used']): string[] {
  if (tierRank(to) >= tierRank(c.tier)) return [];
  const l = tierLimits(to);
  const over = !l ? [] : overLimits({ ...c, maxTherapists: l.therapists, maxFrontDesk: l.frontDesk, maxOtherLogins: l.otherLogins, visitCap: l.visitsPerMonth });
  const lost = USED_FEATURE.filter((u) => (used[u.key] ?? 0) > 0 && tierRank(FEATURE_FROM[u.feature]) > tierRank(to)).map((u) => `${u.words(used[u.key]!)} in the last 30 days`);
  return [...over, ...lost];
}

const List = ({ title, lines, warn = false }: { title: string; lines: string[]; warn?: boolean }) =>
  lines.length === 0 ? null : (
    <div className={`rounded-xl px-3.5 py-3 text-sm ${warn ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]' : 'bg-[var(--paper)] text-[var(--ink)]'}`}>
      <p className="font-semibold">{title}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {lines.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );

export function ChangePlanDialog({ clinic, used, busy, error, onClose, onChange }: {
  clinic: AdminClinic;
  used: AdminClinicDetail['used'];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onChange: (tier: PlanTier, on: string | null, note: string) => void;
}) {
  // Starts on what they asked for. Otherwise on nothing, so a plan is never changed by pressing the first button seen.
  const [tier, setTier] = useState<PlanTier | null>(clinic.requests.find((r) => r.tier !== clinic.tier)?.tier ?? null);
  const [later, setLater] = useState(false);
  const [on, setOn] = useState('');
  const [note, setNote] = useState('');
  const smaller = tier !== null && tierRank(tier) < tierRank(clinic.tier);
  // The new limits are on the plan's own button, so only features are listed as lost.
  const lost = tier && smaller ? PLAN_FEATURES.filter((f) => tierIncludes(clinic.tier, f) && !tierIncludes(tier, f)).flatMap(featureListNames) : [];
  return (
    <SheetDialog
      open
      title={`Change plan: ${clinic.name}`}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || tier === null || (later && !on)} onClick={() => tier && onChange(tier, later ? on : null, note.trim())}>
            {busy ? 'Saving…' : tier === null ? 'Choose a plan' : later ? `Plan the change to ${PLAN_TIER_LABELS[tier]}` : `Change to ${PLAN_TIER_LABELS[tier]} now`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="Plan" className="space-y-2">
          {TIERS.map((t) => {
            const current = t === clinic.tier;
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={tier === t}
                disabled={current}
                onClick={() => setTier(t)}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left text-sm disabled:opacity-60 ${
                  tier === t ? 'border-[var(--teal)] bg-[var(--teal-light)]' : 'border-[var(--border)]'
                }`}
              >
                <span>
                  <span className="font-semibold text-[var(--ink)]">{PLAN_TIER_LABELS[t]}</span>
                  <span className="block text-xs text-[var(--muted)]">{tierLimitsSummary(t)}</span>
                </span>
                {current && <span className="shrink-0 text-xs text-[var(--muted)]">Now</span>}
              </button>
            );
          })}
        </div>
        {tier && (
          <>
            <List warn title="Please check first" lines={changeWarnings(clinic, tier, used)} />
            <List title={smaller ? 'They lose' : 'They get'} lines={smaller ? lost : planAdds(clinic.tier, tier, { earlyAccess: false })} />
            {smaller && <p className="text-xs text-[var(--muted)]">Nothing is deleted, and nobody loses their login. Limits set by hand for this clinic stay.</p>}
            <div role="group" aria-label="When" className="grid grid-cols-2 gap-2">
              {[false, true].map((l) => (
                <button
                  key={String(l)}
                  type="button"
                  aria-pressed={later === l}
                  onClick={() => setLater(l)}
                  className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-medium ${later === l ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]' : 'border-[var(--border)] text-[var(--muted)]'}`}
                >
                  {l ? 'On a later day' : 'Now'}
                </button>
              ))}
            </div>
            {later && (
              <Field label="Day">
                <input type="date" className={inputCls} value={on} onChange={(e) => setOn(e.target.value)} />
              </Field>
            )}
            <Field label="Why (only you see this)">
              <input type="text" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </>
        )}
      </div>
    </SheetDialog>
  );
}
