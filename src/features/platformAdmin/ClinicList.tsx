import type { ReactNode } from 'react';
import { ChipCount, chipSelect, chipSelectChevron, filterChip, inputCls, Pill, pillSmAccent } from '@/components/ui';
import { formatDateDM, formatDateDMY } from '@/domain/fiscalYear';
import { toLocalDateStr } from '@/domain/schedule';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { AdminClinic } from '@/services/platformAdminService';
import { ago, attention, clinicStage, GROUP_LABELS, GROUPS, inGroup, matchesSearch, nextStep, SORT_LABELS, SORTS, STAGE_LABELS, STEP_LABELS, type ClinicGroup, type ClinicSort } from './clinicStage';
import { contactLine, lastContact } from './followUps';

const STAGE_TONE = { new: 'teal', stuck: 'amber', inUse: 'green', quiet: 'slate' } as const;
export const card = 'overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xs';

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

/** When the plan runs out, or why it has no end. */
export function planEnds(c: AdminClinic): string {
  // A change to Starter booked for a later day is when the plan actually ends.
  if (c.planned?.tier === 'lite') return `${formatDateDMY(c.planned.on)}, then ${PLAN_TIER_LABELS.lite}`;
  if (c.mark === 'free') return 'No end date, complimentary';
  if (c.paidUntil) return `${formatDateDMY(c.paidUntil)}${c.daysLeft !== null && c.daysLeft < 0 ? ' (ended)' : ''}`;
  return c.tier === 'lite' ? 'No end date, free plan' : 'No end date, not yet paid';
}

/** What is true about its money, in a few words. */
export function payLine(c: AdminClinic): string {
  if (c.mark === 'free') return 'Complimentary';
  if (c.paidUntil) return `${c.daysLeft !== null && c.daysLeft < 0 ? 'Ended' : 'Paid until'} ${formatDateDMY(c.paidUntil)}`;
  return c.tier === 'lite' ? 'Free plan' : 'No payment recorded';
}

/** Why it needs the owner, in words. */
export const needLine = (c: AdminClinic, now: number): string =>
  c.requests.length > 0 ? `Requested ${c.requests.map((r) => PLAN_TIER_LABELS[r.tier]).join(' and ')} ${ago(c.requests[0].createdAt, now)}` : (attention(c) ?? '');

/** Second line of a row when nothing needs the owner: what it has not done yet, else who runs it. */
function quietLine(c: AdminClinic, now: number): string {
  const step = nextStep(c);
  if (c.visits === 0 && step) return `${STEP_LABELS[step]} · joined ${ago(c.joinedAt, now)}`;
  return c.lastVisitSavedAt ? `Last visit ${ago(c.lastVisitSavedAt, now)}${c.quiet?.canArchive ? ' · can be archived' : ''}` : (c.contactName ?? c.contactEmail ?? '');
}

const COLS = 'tab:grid tab:grid-cols-[minmax(0,1fr)_8.5rem_7rem_8.5rem_5.5rem] tab:items-center tab:gap-4';

/** What the Clinics tab shows; kept by the page, so it is still there after opening a clinic. */
export interface ListView {
  group: ClinicGroup | 'people';
  sort: ClinicSort;
  text: string;
}
/** One tap each; the rest are under More groups. */
const MAIN: ClinicGroup[] = ['all', 'active', 'stuck', 'quiet', 'notPaying'];

/** What can be done for clinics nobody uses, said above their list. The server decides each step (`admin_quiet`, `has_records`). */
const UNUSED_HELP: Partial<Record<ListView['group'], string>> = {
  stuck: 'With no records: open the clinic to send a warning after 3 months on Starter, then delete it 30 days later. With records, such as a patient or an appointment, it can only be archived, after 6 months without use.',
  quiet: 'They have patient records, so they are never deleted from here. After 6 months without use, open the clinic to archive it. It comes back by itself when used again.',
};

/** `people` is the list for the No clinic group: logins without a clinic. */
export function ClinicList({ clinics, now, view, onView, onOpen, onEmailAll, peopleCount, people }: { clinics: AdminClinic[]; now: number; view: ListView; onView: (v: ListView) => void; onOpen: (id: string) => void; /** One email to every clinic in this group, written on Messages. */ onEmailAll: (g: 'stuck' | 'quiet') => void; peopleCount: number; people: ReactNode }) {
  const { group, sort, text } = view;
  const set = (change: Partial<ListView>) => onView({ ...view, ...change });
  const count = (g: ClinicGroup) => clinics.filter((c) => inGroup(c, g, now)).length;
  const shown = group === 'people' ? [] : clinics.filter((c) => inGroup(c, group, now) && matchesSearch(c, text)).sort(SORTS[sort]);
  const narrowed = group !== 'all' || text.trim() !== '';
  const more = GROUPS.filter((g) => !MAIN.includes(g));
  const today = toLocalDateStr(new Date(now));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" aria-label="Search clinics" placeholder="Search by name, phone or email" className={`${inputCls} min-w-0 basis-full tab:flex-1 tab:basis-0`} value={text} onChange={(e) => set({ text: e.target.value, group: group === 'people' ? 'all' : group })} />
        <select aria-label="Order" className={chipSelect} style={chipSelectChevron} value={sort} onChange={(e) => set({ sort: e.target.value as ClinicSort })}>
          {(Object.keys(SORT_LABELS) as ClinicSort[]).map((o) => (
            <option key={o} value={o}>{SORT_LABELS[o]}</option>
          ))}
        </select>
        <select aria-label="More groups" className={chipSelect} style={chipSelectChevron} value={more.includes(group as ClinicGroup) ? group : ''} onChange={(e) => set({ group: (e.target.value || 'all') as ClinicGroup })}>
          <option value="">More groups</option>
          {more.map((g) => (
            <option key={g} value={g}>{GROUP_LABELS[g]} ({count(g)})</option>
          ))}
        </select>
      </div>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {MAIN.map((g) => (
          <button key={g} type="button" aria-pressed={group === g} className={filterChip(group === g)} onClick={() => set({ group: g })}>
            {g === 'all' ? 'All' : GROUP_LABELS[g]}
            <ChipCount n={count(g)} />
          </button>
        ))}
        <button type="button" aria-pressed={group === 'people'} className={filterChip(group === 'people')} onClick={() => set({ group: 'people', text: '' })}>
          No clinic
          <ChipCount n={peopleCount} />
        </button>
      </div>

      {group === 'people' ? people : (
      <div className={card}>
        {(group === 'stuck' || group === 'quiet') && count(group) > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--teal-mist)] px-4 py-3">
            <p className="min-w-0 flex-1 basis-64 text-xs text-[var(--ink)]">{UNUSED_HELP[group]}</p>
            <button type="button" className={pillSmAccent} onClick={() => onEmailAll(group)}>
              Email all {count(group)}
            </button>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-2.5 text-xs text-[var(--muted)]">
          <span role="status">{shown.length} {shown.length === 1 ? 'clinic' : 'clinics'}</span>
          {narrowed && (
            <button type="button" className="rounded-full px-2 py-1 font-medium text-[var(--teal)] hover:bg-[var(--teal-light)]" onClick={() => set({ group: 'all', text: '' })}>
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
              <span>Last contacted</span>
              <span>Status</span>
            </div>
            <ul className="divide-y divide-[var(--border)]">
              {shown.map((c) => {
                const need = attention(c);
                const spoke = lastContact(c);
                const later = c.activity?.followUpOn && !c.activity.followUpAuto && c.activity.followUpOn > today ? c.activity.followUpOn : null;
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => onOpen(c.id)} className={`flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-[var(--teal-mist)] ${COLS}`}>
                      <span className="flex min-w-0 flex-1 items-center gap-3">
                        <Initials name={c.name} />
                        <span className="min-w-0">
                          <span className="line-clamp-2 text-sm font-semibold text-[var(--ink)] tab:line-clamp-1">{c.name}</span>
                          <span className={`block text-xs ${need ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>
                            {need ? needLine(c, now) : quietLine(c, now)}
                          </span>
                          <span className="mt-0.5 block text-xs text-[var(--muted)] tab:hidden">
                            {PLAN_TIER_LABELS[c.tier]} · {c.visitsThisMonth} {c.visitsThisMonth === 1 ? 'visit' : 'visits'} this month, {c.visitsLastMonth} last month
                          </span>
                          <span className="mt-0.5 block text-xs text-[var(--muted)] tab:hidden">
                            {contactLine(c, now)}{later && `, follow up ${formatDateDM(later)}`}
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
                        <span className="block text-xs text-[var(--muted)]">{c.visitsLastMonth} last month</span>
                        <UsageBar used={c.visitsThisMonth} max={c.visitCap} warn={c.visitCap !== null && c.visitsThisMonth >= c.visitCap} />
                      </span>
                      <span className="hidden min-w-0 tab:block">
                        <span className="block text-sm text-[var(--ink)]">{spoke ? upperFirst(ago(spoke.at, now)) : 'Not yet'}</span>
                        {later && <span className="block text-xs text-[var(--muted)]">Follow up {formatDateDM(later)}</span>}
                      </span>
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
      )}
    </div>
  );
}
