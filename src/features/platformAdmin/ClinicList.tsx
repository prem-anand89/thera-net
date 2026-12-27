import { useState } from 'react';
import { chipSelect, chipSelectChevron, inputCls, Pill } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { AdminClinic } from '@/services/platformAdminService';
import { attention, byAttention, clinicStage, daysSince, FILTER_LABELS, matchesFilter, matchesSearch, nextStep, PAY_LABELS, payGroup, STAGE_LABELS, STEP_LABELS, type ClinicFilter, type PayGroup } from './clinicStage';

const STAGE_TONE = { new: 'teal', stuck: 'amber', inUse: 'green', quiet: 'slate' } as const;
const FILTERS = Object.keys(FILTER_LABELS) as ClinicFilter[];
const PAY_GROUPS = Object.keys(PAY_LABELS) as PayGroup[];
export const card = 'overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xs';

export const ago = (at: string | null, now: number): string => {
  const d = daysSince(at, now);
  return d === null ? 'never' : d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
export const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const StagePill = ({ clinic, now }: { clinic: AdminClinic; now: number }) => {
  const stage = clinicStage(clinic, now);
  return <Pill tone={STAGE_TONE[stage]}>{STAGE_LABELS[stage]}</Pill>;
};

/** Two letters in a square, so a long list is easier to scan. */
export function Initials({ name, large = false }: { name: string; large?: boolean }) {
  const letters = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('');
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-xl bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)] ${large ? 'h-12 w-12 text-base' : 'h-10 w-10 text-sm'}`}>
      {letters}
    </span>
  );
}

/** How much of a limit is used; no limit has no bar. Amber once `warn`: full is normal for people, but stops new visits. */
export function UsageBar({ used, max, warn }: { used: number; max: number | null; warn: boolean }) {
  if (!max) return null;
  return (
    <span aria-hidden className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-[var(--slate-light)]">
      <span className={`block h-full rounded-full ${warn ? 'bg-[var(--amber)]' : 'bg-[var(--teal)]'}`} style={{ width: `${Math.min(100, (used / max) * 100)}%` }} />
    </span>
  );
}

/** What is true about its money, in a few words. */
export function payLine(c: AdminClinic): string {
  if (c.mark === 'free') return 'Free by choice';
  if (c.paidUntil) return `${c.daysLeft !== null && c.daysLeft < 0 ? 'Ended' : 'Paid until'} ${formatDateDMY(c.paidUntil)}`;
  return c.tier === 'lite' ? 'Free plan' : 'No payment yet';
}

/** Second line of a row when nothing needs the owner: what it has not done yet, else who runs it. */
function quietLine(c: AdminClinic, now: number): string {
  const step = nextStep(c);
  if (c.visits === 0 && step) return `${STEP_LABELS[step]} · joined ${ago(c.joinedAt, now)}`;
  return c.contactName ?? c.contactEmail ?? '';
}

function Tile({ label, hint, n, on, onClick }: { label: string; hint: string; n: number; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${label} ${n}`}
      onClick={onClick}
      className={`rounded-2xl border px-4 py-3 text-left shadow-2xs transition-colors ${on ? 'border-[var(--teal)] bg-[var(--teal-light)]' : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--teal)]'}`}
    >
      <span className="font-num block text-2xl font-semibold tabular-nums text-[var(--ink)]">{n}</span>
      <span className="block text-sm font-medium text-[var(--ink)]">{label}</span>
      <span className="block text-xs text-[var(--muted)]">{hint}</span>
    </button>
  );
}

const COLS = 'tab:grid tab:grid-cols-[minmax(0,1fr)_8.5rem_7rem_6.5rem_5rem] tab:items-center tab:gap-4';

export function ClinicList({ clinics, now, onOpen }: { clinics: AdminClinic[]; now: number; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<ClinicFilter>('all');
  const [pay, setPay] = useState<PayGroup | null>(null);
  const [text, setText] = useState('');
  const count = (f: ClinicFilter) => clinics.filter((c) => matchesFilter(c, f, now)).length;
  const real = clinics.filter((c) => matchesFilter(c, 'all', now));
  const shown = clinics
    .filter((c) => matchesFilter(c, filter, now) && (pay === null || payGroup(c) === pay) && matchesSearch(c, text))
    .sort((a, b) => byAttention(a, b));
  // A tile shows its own group alone; pressing it again goes back to everyone.
  const only = (f: ClinicFilter, p: PayGroup | null) => {
    const same = filter === f && pay === p;
    setFilter(same ? 'all' : f);
    setPay(same ? null : p);
  };
  const narrowed = filter !== 'all' || pay !== null || text.trim() !== '';
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 tab:grid-cols-4">
        <Tile label="Paying" hint="A payment is running" n={real.filter((c) => payGroup(c) === 'paying').length} on={pay === 'paying' && filter === 'all'} onClick={() => only('all', 'paying')} />
        <Tile label="Asked for a plan" hint="Waiting for you" n={count('asked')} on={filter === 'asked' && pay === null} onClick={() => only('asked', null)} />
        <Tile label="Stuck" hint="Joined, no visit yet" n={count('stuck')} on={filter === 'stuck' && pay === null} onClick={() => only('stuck', null)} />
        <Tile label="Quiet" hint="No visit for 14 days" n={count('quiet')} on={filter === 'quiet' && pay === null} onClick={() => only('quiet', null)} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search clinics" placeholder="Search by name, phone or email" className={`${inputCls} min-w-0 basis-full tab:flex-1 tab:basis-0`} value={text} onChange={(e) => setText(e.target.value)} />
        <select aria-label="Paying or not" className={chipSelect} style={chipSelectChevron} value={pay ?? ''} onChange={(e) => setPay((e.target.value || null) as PayGroup | null)}>
          <option value="">Paying or not</option>
          {PAY_GROUPS.map((g) => (
            <option key={g} value={g}>{PAY_LABELS[g]}</option>
          ))}
        </select>
        <select aria-label="Show" className={chipSelect} style={chipSelectChevron} value={filter} onChange={(e) => setFilter(e.target.value as ClinicFilter)}>
          {FILTERS.map((f) => (
            <option key={f} value={f}>{f === 'all' ? 'All clinics' : FILTER_LABELS[f]} ({count(f)})</option>
          ))}
        </select>
      </div>

      <div className={card}>
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5 text-xs text-[var(--muted)]">
          <span role="status">{shown.length} {shown.length === 1 ? 'clinic' : 'clinics'}</span>
          {narrowed && (
            <button type="button" className="rounded-full px-2 py-1 font-medium text-[var(--teal)] hover:bg-[var(--teal-light)]" onClick={() => { setFilter('all'); setPay(null); setText(''); }}>
              Show all
            </button>
          )}
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-[var(--muted)]">No clinics here.</p>
        ) : (
          <>
            <div aria-hidden className={`hidden border-b border-[var(--border)] bg-[var(--paper)] px-4 py-2 text-xs font-medium text-[var(--muted)] ${COLS}`}>
              <span>Clinic</span>
              <span>Plan</span>
              <span>Visits this month</span>
              <span>Last visit</span>
              <span>Status</span>
            </div>
            <ul className="divide-y divide-[var(--border)]">
              {shown.map((c) => {
                const need = attention(c);
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => onOpen(c.id)} className={`flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-[var(--teal-mist)] ${COLS}`}>
                      <span className="flex min-w-0 flex-1 items-center gap-3">
                        <Initials name={c.name} />
                        <span className="min-w-0">
                          <span className="line-clamp-2 text-sm font-semibold text-[var(--ink)] tab:line-clamp-1">{c.name}</span>
                          <span className={`block text-xs ${need ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>
                            {need === 'asked' ? `Asked for ${c.requests.map((r) => PLAN_TIER_LABELS[r.tier]).join(' and ')} ${ago(c.requests[0].createdAt, now)}` : (need ?? quietLine(c, now))}
                          </span>
                          <span className="mt-0.5 block text-xs text-[var(--muted)] tab:hidden">
                            {PLAN_TIER_LABELS[c.tier]} · {c.visitsThisMonth} {c.visitsThisMonth === 1 ? 'visit' : 'visits'} this month
                          </span>
                        </span>
                      </span>
                      <span className="hidden min-w-0 tab:block">
                        <span className="block text-sm font-medium text-[var(--ink)]">{PLAN_TIER_LABELS[c.tier]}</span>
                        <span className="block text-xs text-[var(--muted)]">{payLine(c)}</span>
                      </span>
                      <span className="hidden tab:block">
                        <span className="font-num text-sm font-medium tabular-nums text-[var(--ink)]">
                          {c.visitsThisMonth}
                          {c.visitCap !== null && <span className="font-normal text-[var(--muted)]"> of {c.visitCap}</span>}
                        </span>
                        <UsageBar used={c.visitsThisMonth} max={c.visitCap} warn={c.visitCap !== null && c.visitsThisMonth >= c.visitCap} />
                      </span>
                      <span className="hidden text-sm text-[var(--ink)] tab:block">{upperFirst(ago(c.lastVisitSavedAt, now))}</span>
                      <span className="flex shrink-0">
                        <StagePill clinic={c} now={now} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
