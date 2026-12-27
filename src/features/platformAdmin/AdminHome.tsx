import { BarChart } from '@/components/BarChart';
import { SERIES_COLORS } from '@/components/chartColors';
import { SectionCard } from '@/components/ui';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { AdminClinic, AdminHome as Home } from '@/services/platformAdminService';
import { ago, card, Initials, needLine, StagePill } from './ClinicList';
import { attention, byAttention, inGroup, nextStep, STEP_LABELS, type ClinicGroup } from './clinicStage';

/** What happened, after the clinic's name. */
const EVENT: Record<Home['events'][number]['kind'], (tier: string) => string> = {
  joined: () => 'joined',
  firstPatient: () => 'added its first patient',
  firstVisit: () => 'saved its first visit',
  asked: (tier) => `asked for ${tier}`,
  plan: (tier) => `moved to ${tier}`,
};

function Stat({ label, n, before, note }: { label: string; n: number; before: number; note?: string }) {
  const d = n - before;
  return (
    <div className={`${card} px-4 py-3`}>
      <p className="text-sm font-medium text-[var(--muted)]">{label}</p>
      <p className="font-num mt-1 text-3xl font-semibold tabular-nums text-[var(--ink)]">{n}</p>
      <p className={`mt-0.5 text-xs font-medium ${d > 0 ? 'text-[var(--moss-strong)]' : d < 0 ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>
        {d === 0 ? 'Same as the week before' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} ${d > 0 ? 'more' : 'fewer'} than the week before`}
      </p>
      {note && <p className="mt-0.5 text-xs text-[var(--muted)]">{note}</p>}
    </div>
  );
}

/** Where the clinics are now. Pressing one opens that group on the Clinics tab. */
const GROUPS_NOW: { group: ClinicGroup; label: string }[] = [
  { group: 'all', label: 'Clinics' }, { group: 'paying', label: 'Paying' }, { group: 'notPaying', label: 'Paid plan, not paying' }, { group: 'starter', label: 'On Starter' }, { group: 'stuck', label: 'Stuck' }, { group: 'quiet', label: 'Quiet' },
];

/** The first page of the admin panel: the last 7 days, 8 weeks of growth, what needs the owner, and what happened. */
export function AdminHome({ home, clinics, now, onOpen, onGroup }: { home: Home; clinics: AdminClinic[]; now: number; onOpen: (id: string) => void; onGroup: (g: ClinicGroup) => void }) {
  const last = home.weeks[home.weeks.length - 1];
  const before = home.weeks[home.weeks.length - 2];
  const days = home.weeks.map((w) => new Date(w.from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }));
  const needs = clinics.filter((c) => attention(c) !== null).sort(byAttention);
  // New and stuck within its first month: still worth a message.
  const help = clinics.filter((c) => inGroup(c, 'stuck', now) && attention(c) === null && c.joinedAt !== null && now - Date.parse(c.joinedAt) < 30 * 86_400_000).sort((a, b) => b.joinedAt!.localeCompare(a.joinedAt!));
  const row = (c: AdminClinic, line: string, amber: boolean) => (
    <li key={c.id}>
      <button type="button" onClick={() => onOpen(c.id)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-[var(--teal-mist)]">
        <Initials name={c.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-[var(--ink)]">{c.name}</span>
          <span className={`block text-xs ${amber ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>{line}</span>
        </span>
        <StagePill clinic={c} now={now} />
      </button>
    </li>
  );
  return (
    <div className="space-y-4">
      <section aria-label="The last 7 days" className="space-y-2">
        <h2 className="text-sm font-semibold text-[var(--ink)]">The last 7 days</h2>
        <div className="grid grid-cols-2 gap-3 tab:grid-cols-4">
          <Stat label="New sign-ups" n={last.signUps} before={before.signUps} />
          <Stat label="New clinics" n={last.clinics} before={before.clinics} />
          <Stat label="Clinics in use" n={last.inUse} before={before.inUse} note="Added a patient, visit, note or appointment" />
          <Stat label="Visits added" n={last.visits} before={before.visits} />
        </div>
      </section>

      <section aria-label="All clinics now" className={`${card} grid grid-cols-3 gap-px bg-[var(--border)] tab:grid-cols-6`}>
        {GROUPS_NOW.map(({ group, label }) => {
          const n = clinics.filter((c) => inGroup(c, group, now)).length;
          return (
            <button key={group} type="button" aria-label={`${label} ${n}`} onClick={() => onGroup(group)} className="bg-[var(--surface)] px-2 py-3 text-center hover:bg-[var(--teal-mist)]">
              <span className="font-num block text-xl font-semibold tabular-nums text-[var(--ink)]">{n}</span>
              <span className="block text-xs text-[var(--muted)]">{label}</span>
            </button>
          );
        })}
      </section>

      <div className="grid grid-cols-1 gap-4 tab:grid-cols-2">
        <SectionCard title="New sign-ups" subtitle="Each bar is 7 days, last 8 weeks">
          <BarChart categories={days} series={[{ label: 'Sign-ups', color: SERIES_COLORS[0], values: home.weeks.map((w) => w.signUps) }]} height={190} />
        </SectionCard>
        <SectionCard title="Visits added" subtitle="All clinics, last 8 weeks">
          <BarChart categories={days} series={[{ label: 'Visits', color: SERIES_COLORS[2], values: home.weeks.map((w) => w.visits) }]} height={190} />
        </SectionCard>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 tab:grid-cols-2">
        <SectionCard title="Needs you" subtitle={needs.length + help.length === 0 ? undefined : 'Press one to open it'}>
          {needs.length + help.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Nothing is waiting.</p>
          ) : (
            <ul className="-mx-2 space-y-0.5">
              {needs.slice(0, 8).map((c) => row(c, needLine(c, now), true))}
              {help.slice(0, 5).map((c) => {
                const step = nextStep(c);
                return row(c, `${step ? STEP_LABELS[step] : 'Stuck'} · joined ${ago(c.joinedAt, now)}`, false);
              })}
            </ul>
          )}
        </SectionCard>
        <SectionCard title="What happened" subtitle="Last 30 days">
          {home.events.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Nothing yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {home.events.slice(0, 12).map((e, i) => (
                <li key={`${e.at}${e.kind}${i}`} className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                  <span className="min-w-0 break-words text-[var(--muted)]">
                    <button type="button" className="text-left font-semibold text-[var(--ink)] hover:text-[var(--teal)]" onClick={() => onOpen(e.clinicId)}>
                      {e.clinic}
                    </button>{' '}
                    {EVENT[e.kind](e.tier ? PLAN_TIER_LABELS[e.tier] : '')}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">{ago(e.at, now)}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
