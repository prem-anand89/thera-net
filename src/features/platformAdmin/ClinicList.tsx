import { useState } from 'react';
import { ChipCount, filterChip, inputCls, Pill } from '@/components/ui';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { AdminClinic } from '@/services/platformAdminService';
import { clinicStage, daysSince, FILTER_LABELS, matchesFilter, matchesSearch, nextStep, overLimits, PAY_LABELS, payGroup, STAGE_LABELS, STEP_LABELS, type ClinicFilter, type PayGroup } from './clinicStage';

const STAGE_TONE = { new: 'teal', stuck: 'amber', inUse: 'green', quiet: 'slate' } as const;
const FILTERS = Object.keys(FILTER_LABELS) as ClinicFilter[];
const PAY_GROUPS = Object.keys(PAY_LABELS) as PayGroup[];

export const ago = (at: string | null, now: number): string => {
  const d = daysSince(at, now);
  return d === null ? 'never' : d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

export const StagePill = ({ clinic, now }: { clinic: AdminClinic; now: number }) => {
  const stage = clinicStage(clinic, now);
  return <Pill tone={STAGE_TONE[stage]}>{STAGE_LABELS[stage]}</Pill>;
};

/** The one thing to know first about a clinic, in words. */
function headline(c: AdminClinic, now: number): string {
  if (c.requests.length) return `Asked for ${c.requests.map((r) => PLAN_TIER_LABELS[r.tier]).join(' and ')} ${ago(c.requests[0].createdAt, now)}`;
  const over = overLimits(c);
  if (over.length) return `Over the limit: ${over.join(', ')}`;
  const step = nextStep(c);
  if (c.visits === 0 && step) return `${STEP_LABELS[step]} · joined ${ago(c.joinedAt, now)}`;
  return `${c.visitsThisMonth} ${c.visitsThisMonth === 1 ? 'visit' : 'visits'} this month · last saved ${ago(c.lastVisitSavedAt, now)}`;
}

export function ClinicList({ clinics, now, onOpen }: { clinics: AdminClinic[]; now: number; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<ClinicFilter>('all');
  const [pay, setPay] = useState<PayGroup | null>(null);
  const [text, setText] = useState('');
  // The two rows work together ("Paying" and "Quiet"), so each counts what the other leaves.
  const inFilter = clinics.filter((c) => matchesFilter(c, filter, now));
  const inPay = pay === null ? clinics : clinics.filter((c) => payGroup(c) === pay);
  const shown = inFilter.filter((c) => (pay === null || payGroup(c) === pay) && matchesSearch(c, text));
  return (
    <div className="space-y-3">
      <input type="search" aria-label="Search clinics" placeholder="Name, phone or email" className={inputCls} value={text} onChange={(e) => setText(e.target.value)} />
      <div role="group" aria-label="Paying or not" className="flex flex-wrap gap-1.5">
        {PAY_GROUPS.map((g) => (
          <button key={g} type="button" aria-pressed={pay === g} className={filterChip(pay === g)} onClick={() => setPay(pay === g ? null : g)}>
            {PAY_LABELS[g]}
            <ChipCount n={inFilter.filter((c) => payGroup(c) === g).length} />
          </button>
        ))}
      </div>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const n = inPay.filter((c) => matchesFilter(c, f, now)).length;
          // An empty group is only noise, but the one chosen stays so it can be left.
          if (n === 0 && f !== 'all' && f !== filter) return null;
          return (
            <button key={f} type="button" aria-pressed={filter === f} className={filterChip(filter === f)} onClick={() => setFilter(f)}>
              {FILTER_LABELS[f]}
              <ChipCount n={n} />
            </button>
          );
        })}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-8 text-center text-sm text-[var(--muted)]">No clinics here.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          {shown.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onOpen(c.id)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--paper)]">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-[var(--ink)]">{c.name}</span>
                  <span className="block text-xs text-[var(--muted)]">{headline(c, now)}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-xs font-medium text-[var(--ink)]">{PLAN_TIER_LABELS[c.tier]}</span>
                  <StagePill clinic={c} now={now} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
