import { useState } from 'react';
import { BarChart } from '@/components/BarChart';
import { SERIES_COLORS } from '@/components/chartColors';
import { Pill, pillSmAccent, pillSmNeutral, SectionCard } from '@/components/ui';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { AdminClinic, AdminHome as Home } from '@/services/platformAdminService';
import { card, Initials } from './ClinicList';
import { ago, GROUP_LABELS, inGroup, type ClinicGroup } from './clinicStage';
import { contactLine, inUseToday, lastContact, todo, TODO_GROUPS, usedLine } from './followUps';
import { readyMessage, whatsAppLink } from './messages';

/** What happened, after the clinic's name. */
const EVENT: Record<Home['events'][number]['kind'], (tier: string) => string> = {
  joined: () => 'joined',
  firstPatient: () => 'added its first patient',
  firstVisit: () => 'recorded its first visit',
  asked: (tier) => `requested ${tier}`,
  plan: (tier) => `moved to ${tier}`,
};
/** Rows of one group shown before "Show all". */
const FIRST_ROWS = 5;

function Stat({ label, n, before }: { label: string; n: number; before: number }) {
  const d = n - before;
  return (
    <div className="min-w-0">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="font-num text-2xl font-semibold tabular-nums text-[var(--ink)]">{n}</p>
      <p className={`text-xs font-medium ${d > 0 ? 'text-[var(--moss-strong)]' : d < 0 ? 'text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>
        {d === 0 ? 'No change' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} vs previous 7 days`}
      </p>
    </div>
  );
}

/** Every clinic once in each half. Pressing a line opens that group on the Clinics tab. */
const OVERVIEW: { title: string; groups: ClinicGroup[] }[] = [
  { title: 'By status', groups: ['active', 'new', 'stuck', 'quiet'] },
  { title: 'By plan', groups: ['paying', 'notPaying', 'complimentary', 'starter'] },
];
const BAR: Partial<Record<ClinicGroup, string>> = { paying: 'bg-[var(--moss)]', active: 'bg-[var(--moss)]', notPaying: 'bg-[var(--amber)]', stuck: 'bg-[var(--amber)]', quiet: 'bg-[var(--slate)]' };

/** What the owner does for a clinic from a row. */
export interface ClinicActions {
  onEmail: (c: AdminClinic) => void;
  onWhatsApp: (c: AdminClinic) => void;
  onLater: (c: AdminClinic) => void;
}

/** Clinics that use TheraNet and may need an answer. Clinics nobody uses are on the Clinics tab (owner, 2027-01-01). */
function ToDo({ clinics, now, onOpen, onEmail, onWhatsApp, onLater }: { clinics: AdminClinic[]; now: number; onOpen: (id: string) => void } & ClinicActions) {
  const [full, setFull] = useState<string[]>([]);
  const list = clinics.flatMap((c) => {
    const t = todo(c, now);
    return t ? [{ c, ...t }] : [];
  });
  if (list.length === 0) return <p className={`${card} px-4 py-3 text-sm text-[var(--muted)]`}>No requests or follow-ups today.</p>;
  return (
    <section aria-label="To do" className={card}>
      <h2 className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3 font-display text-base font-semibold text-[var(--ink)]">
        To do <Pill tone="teal">{list.length}</Pill>
      </h2>
      {TODO_GROUPS.map(([group, title]) => {
        const rows = list.filter((x) => x.group === group);
        if (rows.length === 0) return null;
        const open = full.includes(group);
        return (
          <div key={group} className="border-b border-[var(--border)] last:border-0">
            <h3 className="flex items-center justify-between bg-[var(--paper)] px-4 py-1.5 text-xs font-semibold text-[var(--muted)]">
              {title} <span className="font-num tabular-nums">{rows.length}</span>
            </h3>
            <ul className="divide-y divide-[var(--border)]">
              {(open ? rows : rows.slice(0, FIRST_ROWS)).map(({ c, line }) => {
                const whatsapp = whatsAppLink(c, readyMessage(c, window.location.origin, now).text);
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                    <button type="button" className="flex min-w-0 flex-1 basis-56 items-center gap-3 text-left" onClick={() => onOpen(c.id)}>
                      <Initials name={c.name} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[var(--ink)]">{c.name}</span>
                        <span className={`block text-xs ${group === 'money' ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>{line}</span>
                        <span className={`block text-xs break-words ${lastContact(c)?.failed ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--muted)]'}`}>
                          {contactLine(c, now)}
                          {c.activity?.followUpNote && `: ${c.activity.followUpNote}`}
                        </span>
                      </span>
                    </button>
                    <span className="ml-13 flex items-center gap-2 tab:ml-0">
                      {whatsapp && (
                        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={pillSmAccent} onClick={() => onWhatsApp(c)}>
                          WhatsApp
                        </a>
                      )}
                      {c.contactEmail && (
                        <button type="button" className={whatsapp ? pillSmNeutral : pillSmAccent} onClick={() => onEmail(c)}>
                          Email
                        </button>
                      )}
                      <button type="button" className={pillSmNeutral} onClick={() => onLater(c)}>
                        Later
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
            {rows.length > FIRST_ROWS && (
              <button type="button" aria-expanded={open} className="min-h-10 w-full px-4 text-left text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-mist)]" onClick={() => setFull((f) => (open ? f.filter((x) => x !== group) : [...f, group]))}>
                {open ? 'Show fewer' : `Show all ${rows.length}`}
              </button>
            )}
          </div>
        );
      })}
    </section>
  );
}

function InUse({ clinics, now, onOpen }: { clinics: AdminClinic[]; now: number; onOpen: (id: string) => void }) {
  const list = inUseToday(clinics, now);
  const visits = list.reduce((n, c) => n + c.activity!.visitsToday, 0);
  return (
    <section aria-label="In use today" className={card}>
      <h2 className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3 font-display text-base font-semibold text-[var(--ink)]">
        In use today <Pill tone="green">{list.length}</Pill>
        <span className="ml-auto text-xs font-normal text-[var(--muted)]">
          {visits} {visits === 1 ? 'visit' : 'visits'} today
        </span>
      </h2>
      {list.length === 0 ? (
        <p className="px-4 py-3 text-sm text-[var(--muted)]">No clinic has opened TheraNet yet today.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {list.map((c) => {
            const a = c.activity!;
            const used = usedLine(a.lastUsedAt!, now);
            return (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen(c.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--teal-mist)]">
                  <Initials name={c.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[var(--ink)]">{c.name}</span>
                    <span className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
                      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${used.live ? 'bg-[var(--moss)]' : 'bg-[var(--slate-light)]'}`} />
                      {used.text} · {PLAN_TIER_LABELS[c.tier]}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-[var(--muted)]">
                    <span className="font-num block text-sm font-semibold tabular-nums text-[var(--ink)]">
                      {a.visitsToday} {a.visitsToday === 1 ? 'visit' : 'visits'}
                    </span>
                    {a.visitsWeek} in 7 days
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The way to clinics nobody uses: each line opens its list. They stay off the to-do list. */
const UNUSED: [ClinicGroup, string][] = [['stuck', 'Joined 3 or more days ago, never recorded a visit'], ['quiet', 'Had visits, none in the last 14 days']];
function NotInUse({ clinics, now, onGroup }: { clinics: AdminClinic[]; now: number; onGroup: (g: ClinicGroup) => void }) {
  return (
    <section aria-label="Not using TheraNet" className={card}>
      <h2 className="border-b border-[var(--border)] px-4 py-3 font-display text-base font-semibold text-[var(--ink)]">Not using TheraNet</h2>
      <div className="grid grid-cols-2 divide-x divide-[var(--border)]">
        {UNUSED.map(([g, line]) => (
          <button key={g} type="button" onClick={() => onGroup(g)} className="px-4 py-3 text-left hover:bg-[var(--teal-mist)]">
            <span className="flex items-baseline gap-2 text-sm font-semibold text-[var(--ink)]">
              <span className="font-num text-2xl tabular-nums">{clinics.filter((c) => inGroup(c, g, now)).length}</span> {GROUP_LABELS[g]}
            </span>
            <span className="block text-xs text-[var(--muted)]">{line}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/** The first page of the admin panel: what may need an answer, who is using TheraNet today, then the figures. */
export function AdminHome({ home, clinics, now, onOpen, onGroup, ...actions }: { home: Home; clinics: AdminClinic[]; now: number; onOpen: (id: string) => void; onGroup: (g: ClinicGroup) => void } & ClinicActions) {
  const last = home.weeks[home.weeks.length - 1];
  const before = home.weeks[home.weeks.length - 2];
  const days = home.weeks.map((w) => new Date(w.from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }));
  const total = clinics.filter((c) => inGroup(c, 'all', now)).length;
  return (
    <div className="grid grid-cols-1 items-start gap-4 desktop:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <ToDo clinics={clinics} now={now} onOpen={onOpen} {...actions} />
        <InUse clinics={clinics} now={now} onOpen={onOpen} />
        <NotInUse clinics={clinics} now={now} onGroup={onGroup} />
      </div>
      <div className="space-y-4">
        <SectionCard title="The last 7 days">
          <div className="grid grid-cols-2 gap-4">
            <Stat label="New sign-ups" n={last.signUps} before={before.signUps} />
            <Stat label="New clinics" n={last.clinics} before={before.clinics} />
            <Stat label="Clinics with activity" n={last.inUse} before={before.inUse} />
            <Stat label="Visits recorded" n={last.visits} before={before.visits} />
          </div>
        </SectionCard>

        <SectionCard title={`${total} ${total === 1 ? 'clinic' : 'clinics'}`} subtitle="Test clinics not included">
          <div className="space-y-4">
            {OVERVIEW.map(({ title, groups }) => (
              <div key={title}>
                <h3 className="mb-1 text-xs font-semibold text-[var(--muted)]">{title}</h3>
                <ul className="-mx-2">
                  {groups.map((g) => {
                    const n = clinics.filter((c) => inGroup(c, g, now)).length;
                    return (
                      <li key={g}>
                        <button type="button" aria-label={`${GROUP_LABELS[g]} ${n}`} onClick={() => onGroup(g)} className="flex min-h-9 w-full items-center gap-3 rounded-lg px-2 text-sm hover:bg-[var(--teal-mist)]">
                          <span className="w-28 shrink-0 text-left text-[var(--ink)]">{GROUP_LABELS[g]}</span>
                          <span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--slate-light)]">
                            <span className={`block h-full rounded-full ${BAR[g] ?? 'bg-[var(--teal)]'}`} style={{ width: `${total ? (n / total) * 100 : 0}%` }} />
                          </span>
                          <span className="font-num w-8 shrink-0 text-right font-semibold tabular-nums text-[var(--ink)]">{n}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Growth" subtitle="Per 7 days, last 8 weeks" collapsible storageKey="thera-net:admin-growth">
          <h3 className="mb-1 text-xs font-semibold text-[var(--muted)]">Visits recorded</h3>
          <BarChart categories={days} series={[{ label: 'Visits', color: SERIES_COLORS[2], values: home.weeks.map((w) => w.visits) }]} height={170} />
          <h3 className="mt-4 mb-1 text-xs font-semibold text-[var(--muted)]">New sign-ups</h3>
          <BarChart categories={days} series={[{ label: 'Sign-ups', color: SERIES_COLORS[0], values: home.weeks.map((w) => w.signUps) }]} height={170} />
        </SectionCard>

        <SectionCard title="Recent activity" subtitle="Last 30 days" collapsible storageKey="thera-net:admin-recent">
          {home.events.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">No activity yet.</p>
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
