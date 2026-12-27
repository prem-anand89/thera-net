import { useState } from 'react';
import { btnPrimary, btnSecondary, Field, inputCls, segBtn, segGroup, SheetDialog } from '@/components/ui';
import { formatAmount } from '@/domain/money';
import { featureListNames, planAdds } from '@/domain/planOffer';
import { PLAN_FEATURES, PLAN_TIER_LABELS, tierIncludes, tierRank } from '@/domain/plans';
import { officeLogins, planNumbers, tierLimits } from '@/domain/planNumbers';
import type { PlanTier } from '@/domain/types';
import type { AdminClinic, AdminClinicDetail } from '@/services/platformAdminService';
import { overLimits } from './clinicStage';

/** Room for a two-line label on a phone, so the buttons stay put whichever plan is picked. */
const tall = 'min-h-14 tab:min-h-11';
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
  const over = !l ? [] : overLimits({ ...c, maxTherapists: l.therapists, maxFrontDesk: l.frontDesk, maxOfficeLogins: officeLogins(l), visitCap: l.visitsPerMonth });
  const lost = USED_FEATURE.filter((u) => (used[u.key] ?? 0) > 0 && tierRank(FEATURE_FROM[u.feature]) > tierRank(to)).map((u) => `${u.words(used[u.key]!)} in the last 30 days`);
  return [...over, ...lost];
}

/** One plan: its price and limits, the same size whichever is picked. */
function PlanCard({ tier, current, picked, onPick }: { tier: PlanTier; current: boolean; picked: boolean; onPick: () => void }) {
  const n = planNumbers()?.plans[tier];
  const count = (v: number | null) => (v === null ? 'No limit' : v === 0 ? 'None' : String(v));
  return (
    <button
      type="button"
      role="radio"
      aria-checked={picked}
      disabled={current}
      onClick={onPick}
      className={`flex flex-col rounded-xl border px-3 py-3 text-left ${picked ? 'border-[var(--teal)] bg-[var(--teal-light)] ring-1 ring-[var(--teal)]' : 'border-[var(--border)] hover:border-[var(--teal)]'} ${current ? 'bg-[var(--paper)] hover:border-[var(--border)]' : ''}`}
    >
      <span className="font-semibold text-[var(--ink)]">{PLAN_TIER_LABELS[tier]}</span>
      <span className="text-xs text-[var(--muted)]">{current ? 'Current plan' : !n ? '' : n.monthlyPaise === null ? 'Free' : `${formatAmount(n.yearlyPerMonthPaise ?? n.monthlyPaise)} a month${n.yearlyPerMonthPaise === null ? '' : ', yearly'}`}</span>
      {n && (
        <span className="mt-2 block w-full space-y-0.5 text-xs text-[var(--muted)]">
          {([['Therapists', n.therapists], ['Office logins', officeLogins(n)], ['Front desk', n.frontDesk], ['Visits a month', n.visitsPerMonth]] as const).map(([label, v]) => (
            <span key={label} className="flex justify-between gap-2">
              <span>{label}</span>
              <span className="font-medium text-[var(--ink)]">{count(v)}</span>
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

const List = ({ title, lines, warn = false }: { title: string; lines: string[]; warn?: boolean }) =>
  lines.length === 0 ? null : (
    <div className={warn ? '-mx-1 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-[var(--amber-strong)]' : 'text-[var(--ink)]'}>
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
  // The new limits are on the plan's own card, so only features are listed as lost.
  const lost = tier && smaller ? PLAN_FEATURES.filter((f) => tierIncludes(clinic.tier, f) && !tierIncludes(tier, f)).flatMap(featureListNames) : [];
  return (
    <SheetDialog
      open
      title={`Change plan: ${clinic.name}`}
      onClose={onClose}
      wide
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={`${btnSecondary} ${tall}`} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={`${btnPrimary} ${tall}`} disabled={busy || tier === null || (later && !on)} onClick={() => tier && onChange(tier, later ? on : null, note.trim())}>
            {busy ? 'Saving…' : tier === null ? 'Select a plan' : later ? `Schedule ${PLAN_TIER_LABELS[tier]}` : `Change to ${PLAN_TIER_LABELS[tier]} now`}
          </button>
        </>
      }
    >
      {/* Nothing here changes height when a plan is picked: the cards are one size, and what changes has its own scrolling box. */}
      <div className="space-y-4">
        <div role="radiogroup" aria-label="Plan" className="grid grid-cols-2 gap-2 tab:grid-cols-4">
          {TIERS.map((t) => (
            <PlanCard key={t} tier={t} current={t === clinic.tier} picked={t === tier} onPick={() => setTier(t)} />
          ))}
        </div>
        <div tabIndex={0} role="region" aria-label="What changes" className="h-52 overflow-y-auto rounded-xl bg-[var(--paper)] px-4 py-3 text-sm">
          {!tier ? (
            <p className="flex h-full items-center justify-center text-center text-[var(--muted)]">Select a plan to see what changes.</p>
          ) : (
            <div className="grid grid-cols-1 items-start gap-3 tab:grid-cols-2">
              <List warn title="Check before changing" lines={changeWarnings(clinic, tier, used)} />
              <List title={smaller ? 'Features removed' : 'Features added'} lines={smaller ? lost : planAdds(clinic.tier, tier, { earlyAccess: false })} />
              {(clinic.daysLeft ?? -1) > 0 && (
                <p className="text-xs text-[var(--muted)] tab:col-span-2">
                  {tier === 'lite' ? 'The unused part of what they paid becomes credit for a later plan.' : 'They have paid time left. To turn it into credit, use Record payment for the new plan instead.'}
                </p>
              )}
              {smaller && <p className="text-xs text-[var(--muted)] tab:col-span-2">Nothing is deleted, and nobody loses their login. Limits set by hand for this clinic stay.</p>}
            </div>
          )}
        </div>
        <div className="grid gap-4 tab:grid-cols-2">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[var(--muted)]">Effective</p>
            <div className="flex gap-2">
              <div role="group" aria-label="Effective" className={`${segGroup} shrink-0`}>
                {[false, true].map((l) => (
                  <button key={String(l)} type="button" aria-pressed={later === l} className={segBtn(later === l)} onClick={() => setLater(l)}>
                    {l ? 'On a date' : 'Now'}
                  </button>
                ))}
              </div>
              <input type="date" aria-label="Date" className={`${inputCls} min-w-0 ${later ? '' : 'invisible'}`} value={on} onChange={(e) => setOn(e.target.value)} />
            </div>
          </div>
          <Field label="Internal note">
            <input type="text" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </div>
    </SheetDialog>
  );
}
