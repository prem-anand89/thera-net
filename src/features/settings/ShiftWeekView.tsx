import { useMemo, useState } from 'react';
import { ErrorNote, SectionCard, segBtn, segGroup } from '@/components/ui';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { staffRoleLabel, type ClinicStaff } from '@/domain/clinicStaff';
import type { Clinic, ShiftTemplate, Therapist, TherapistShiftAssignment } from '@/domain/types';
import { BarAxis, DayBar, dayRange } from './DayBars';
import { ShiftSheet } from './ShiftSheet';
import { ShiftKey, WeekHeader, WeekStrip, dayLabel, dayTone, shiftLook, SpanText, type ShiftLook } from './WeekStrip';
import { WEEKDAY_META, WEEKDAY_ORDER, clinicSessionsOn, formatDayRanges } from './shiftUtils';
import { daySpans, isClosed, lunchesOf, spansText, uncoveredTimes, valueName, weekHours, weekOfStaff, weekOfTherapist, type Lunches, type Span, type Week, type WeekContext } from './shiftWeek';
import { SPLIT_MIN_GAP_MINUTES } from './shiftDraft';

interface Row {
  key: string;
  id: string;
  name: string;
  role: string | null;
  color?: string;
  photoPath?: string | null;
  week: Week;
  lunches: Lunches;
}

type Opened = { therapistId: string | null; staffId: string | null };

/**
 * The usual week, everyone in one list: therapists, then support staff. **By person** shows each week as letters and
 * colours on a phone and as names with times in one table from the tablet width (`tab:`); **By day** draws who covers which
 * hours. A line counts the therapists each day, amber at none. A tap on a person opens the shift sheet.
 */
export function ShiftWeekView({
  therapists,
  staff,
  staffError,
  templates,
  approved,
  clinic,
}: {
  therapists: Therapist[];
  staff: ClinicStaff[];
  staffError?: string | null;
  templates: ShiftTemplate[];
  approved: TherapistShiftAssignment[];
  clinic: Clinic;
}) {
  const ctx = useMemo<WeekContext>(() => ({ templates, clinic }), [templates, clinic]);
  const look = useMemo(() => shiftLook(templates), [templates]);
  const [view, setView] = useState<'person' | 'day'>('person');
  const [opened, setOpened] = useState<Opened | null>(null);

  const treating = useMemo<Row[]>(
    () =>
      therapists.map((t) => ({ key: `t:${t.id}`, id: t.id, name: t.name, role: null, color: t.color ?? undefined, photoPath: t.photoPath, week: weekOfTherapist(t, approved, ctx), lunches: lunchesOf(t.id, approved) })),
    [therapists, approved, ctx]
  );
  const support = useMemo<Row[]>(
    () => staff.map((s) => ({ key: `s:${s.id}`, id: s.id, name: s.name, role: staffRoleLabel(s.roleKind), week: weekOfStaff(s.shiftSchedule, ctx), lunches: {} })),
    [staff, ctx]
  );
  const open = (row: Row) => setOpened(row.role === null ? { therapistId: row.id, staffId: null } : { therapistId: null, staffId: row.id });

  const counts = useMemo(() => Object.fromEntries(WEEKDAY_ORDER.map((d) => [d, treating.filter((r) => daySpans(r.week[d], d, ctx).length > 0).length])) as Record<number, number>, [treating, ctx]);
  const gaps = treating.length > 0 ? gapText(treating, counts, ctx) : null;

  return (
    <div className="space-y-4" data-testid="shift-week">
      <div className={segGroup} role="group" aria-label="Show the week">
        <button type="button" aria-pressed={view === 'person'} className={segBtn(view === 'person')} onClick={() => setView('person')}>
          By person
        </button>
        <button type="button" aria-pressed={view === 'day'} className={segBtn(view === 'day')} onClick={() => setView('day')}>
          By day
        </button>
      </div>
      <ErrorNote message={staffError ?? null} />

      {view === 'day' ? (
        <ByDay treating={treating} support={support} ctx={ctx} look={look} onOpen={open} />
      ) : (
        <>
          {gaps && (
            <p className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm font-medium text-[var(--amber-strong)]" data-testid="gap-note">
              No therapist: {gaps}.
            </p>
          )}

          {/* Phones: the count, then a card for each group with a strip per person. */}
          <div className="space-y-4 tab:hidden" data-testid="week-phone">
            <SectionCard title="Therapists working" plain>
              <WeekHeader />
              <div className="mt-1 grid grid-cols-7 gap-1">
                {WEEKDAY_ORDER.map((d) => (
                  <Count key={d} day={d} n={counts[d]} closed={isClosed(d, clinic)} />
                ))}
              </div>
            </SectionCard>
            <Group title="Therapists" rows={treating} ctx={ctx} look={look} onOpen={open} empty="No active therapists yet." />
            {support.length > 0 && <Group title="Support & front desk" rows={support} ctx={ctx} look={look} onOpen={open} />}
          </div>

          <div className="hidden tab:block" data-testid="week-table">
            <SectionCard title="Usual week" subtitle="Tap a person to change their shifts." plain>
              <WeekTable treating={treating} support={support} counts={counts} ctx={ctx} look={look} onOpen={open} />
              <div className="mt-3">
                <ShiftKey weeks={[...treating, ...support].map((r) => r.week)} ctx={ctx} look={look} />
              </div>
            </SectionCard>
          </div>
        </>
      )}

      {opened && <ShiftSheet open therapistId={opened.therapistId} staffId={opened.staffId} staff={staff} onClose={() => setOpened(null)} />}
    </div>
  );
}

/**
 * Days with no therapist, then sessions with none at a clinic that shuts at midday ("Sat, Mon–Fri evening"). Part of a
 * session left open shows in By day.
 */
function gapText(treating: readonly Row[], counts: Record<number, number>, ctx: WeekContext): string | null {
  const openDays = WEEKDAY_ORDER.filter((d) => !isClosed(d, ctx.clinic));
  const none = openDays.filter((d) => counts[d] === 0);
  const session = (which: 'first' | 'last') =>
    openDays.filter((d) => {
      const sessions = clinicSessionsOn(ctx.clinic, d);
      if (counts[d] === 0 || sessions.length < 2) return false;
      const [start, end] = which === 'first' ? sessions[0] : sessions[sessions.length - 1];
      return !treating.some((r) => daySpans(r.week[d], d, ctx, r.lunches).some(([a, b]) => Math.min(b, end) > Math.max(a, start)));
    });
  const parts = [
    ...(none.length > 0 ? [formatDayRanges(none)] : []),
    ...([['first', 'morning'], ['last', 'evening']] as const).flatMap(([which, word]) => {
      const days = session(which);
      return days.length > 0 ? [`${formatDayRanges(days)} ${word}`] : [];
    }),
  ];
  return parts.length > 0 ? parts.join(' · ') : null;
}

function Count({ day, n, closed }: { day: number; n: number; closed: boolean }) {
  const label = `${WEEKDAY_META[day].full}: ${closed ? 'clinic closed' : n === 0 ? 'no therapist' : `${n} ${n === 1 ? 'therapist' : 'therapists'}`}`;
  return (
    <span
      role="img"
      aria-label={label}
      className={`flex min-h-9 items-center justify-center rounded-lg text-label font-semibold ${
        closed ? 'bg-[var(--ink)]/[0.04] text-hint font-normal text-[var(--muted)]' : n === 0 ? 'border border-[var(--amber)] bg-[var(--amber-light)] text-[var(--amber-strong)]' : 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
      }`}
    >
      {closed ? 'Shut' : n === 0 ? 'None' : n}
    </span>
  );
}

function Group({ title, rows, ctx, look, onOpen, empty }: { title: string; rows: Row[]; ctx: WeekContext; look: ShiftLook; onOpen: (row: Row) => void; empty?: string }) {
  return (
    <SectionCard title={title} plain>
      {rows.length === 0 ? (
        <p className="py-2 text-sm text-[var(--muted)]">{empty}</p>
      ) : (
        <>
          <div className="divide-y divide-[var(--border)]">
            {rows.map((r) => (
              <button key={r.key} type="button" aria-label={`Change ${r.name}'s shifts`} onClick={() => onOpen(r)} className="block w-full py-3 text-left first:pt-0 active:bg-[var(--paper)]">
                <span className="mb-1.5 flex items-start justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: r.color ?? (r.role ? 'var(--muted)' : 'var(--teal)') }} />
                    <span className="min-w-0 break-words text-sm font-medium text-[var(--ink)]">{r.name}</span>
                  </span>
                  <span className="shrink-0 text-label text-[var(--muted)]">
                    {r.role ? `${r.role} · ` : ''}
                    {weekHours(r.week, ctx)}h
                  </span>
                </span>
                <WeekStrip week={r.week} lunches={r.lunches} ctx={ctx} look={look} label={`${r.name}'s week`} />
              </button>
            ))}
          </div>
          <ShiftKey weeks={rows.map((r) => r.week)} ctx={ctx} look={look} />
        </>
      )}
    </SectionCard>
  );
}

/** Tablet and up: one table for everyone, with the count under the therapists. */
function WeekTable({ treating, support, counts, ctx, look, onOpen }: { treating: Row[]; support: Row[]; counts: Record<number, number>; ctx: WeekContext; look: ShiftLook; onOpen: (row: Row) => void }) {
  const groupHead = (title: string) => (
    <tr>
      <th scope="rowgroup" colSpan={9} className="pb-1 pt-3 text-left font-display text-sm font-semibold text-[var(--ink)]">
        {title}
      </th>
    </tr>
  );
  const personRow = (r: Row) => (
    <tr key={r.key} className="group cursor-pointer border-t border-[var(--border)] transition-colors hover:bg-[var(--paper)]/60" onClick={() => onOpen(r)}>
      <td className="py-1.5 pr-2">
        <button
          type="button"
          aria-label={`Change ${r.name}'s shifts`}
          onClick={(e) => {
            e.stopPropagation();
            onOpen(r);
          }}
          className="flex min-h-11 w-full items-center gap-2.5 text-left"
        >
          <PersonAvatar name={r.name} color={r.color} photoPath={r.photoPath} />
          <span className="min-w-0">
            <span className="block break-words text-sm font-medium text-[var(--ink)]">{r.name}</span>
            {r.role && <span className="block text-xs text-[var(--muted)]">{r.role}</span>}
          </span>
        </button>
      </td>
      {WEEKDAY_ORDER.map((d) => {
        const v = r.week[d];
        const spans = daySpans(v, d, ctx, r.lunches);
        return (
          <td key={d} className="p-0.5">
            <span
              title={spansText(spans)}
              aria-label={dayLabel(v, d, ctx, r.lunches)}
              role="img"
              className={`flex min-h-11 w-full flex-col items-center justify-center overflow-hidden rounded-lg border px-0.5 py-1 text-center leading-tight ${dayTone(v, d, ctx, look)}`}
            >
              <span className="line-clamp-2 max-w-full break-words text-xs font-medium">{v.kind === 'clinic' && spans.length > 0 ? 'Clinic' : valueName(v, d, ctx)}</span>
              {spans.length > 0 && (
                <span className="text-hint">
                  <SpanText spans={spans} />
                </span>
              )}
            </span>
          </td>
        );
      })}
      <td className="py-1.5 pl-1 text-right text-sm text-[var(--ink)]">{weekHours(r.week, ctx)}h</td>
    </tr>
  );
  return (
    <table className="w-full table-fixed border-collapse text-xs">
      <thead>
        <tr className="text-[var(--muted)]">
          <th scope="col" className="w-[22%] py-1.5 text-left font-normal">
            Person
          </th>
          {WEEKDAY_ORDER.map((d) => (
            <th key={d} scope="col" className="px-0.5 py-1.5 text-center font-normal">
              {WEEKDAY_META[d].short}
            </th>
          ))}
          <th scope="col" className="w-[8%] py-1.5 text-right font-normal">
            Total
          </th>
        </tr>
      </thead>
      <tbody>
        {groupHead('Therapists')}
        {treating.length === 0 && (
          <tr>
            <td colSpan={9} className="py-3 text-sm text-[var(--muted)]">
              No active therapists yet.
            </td>
          </tr>
        )}
        {treating.map(personRow)}
        {treating.length > 0 && (
          <tr className="border-t border-[var(--border)]">
            <th scope="row" className="py-1.5 text-left text-label font-normal text-[var(--muted)]">
              Therapists working
            </th>
            {WEEKDAY_ORDER.map((d) => (
              <td key={d} className="p-0.5">
                <Count day={d} n={counts[d]} closed={isClosed(d, ctx.clinic)} />
              </td>
            ))}
            <td />
          </tr>
        )}
      </tbody>
      {support.length > 0 && (
        <tbody>
          {groupHead('Support & front desk')}
          {support.map(personRow)}
        </tbody>
      )}
    </table>
  );
}

/** Lunch is a break, not a gap in cover, so only a break of 2 hours or more (a split shift) leaves the time open. */
function withoutLunch(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const [a, b] of spans) {
    const last = out[out.length - 1];
    if (last && a - last[1] < SPLIT_MIN_GAP_MINUTES) last[1] = b;
    else out.push([a, b]);
  }
  return out;
}

/** One day of the usual week: who works, drawn along the day, and the hours no therapist covers. */
function ByDay({ treating, support, ctx, look, onOpen }: { treating: Row[]; support: Row[]; ctx: WeekContext; look: ShiftLook; onOpen: (row: Row) => void }) {
  const [day, setDay] = useState(() => {
    const today = new Date().getDay();
    return isClosed(today, ctx.clinic) ? WEEKDAY_ORDER.find((d) => !isClosed(d, ctx.clinic)) ?? 1 : today;
  });
  const spansOf = (r: Row, d = day) => daySpans(r.week[d], d, ctx, r.lunches);
  const everyone = [...treating, ...support];
  const range = dayRange(everyone.flatMap((r) => WEEKDAY_ORDER.flatMap((d) => spansOf(r, d))), ctx.clinic);
  const open = clinicSessionsOn(ctx.clinic, day);
  const working = everyone.filter((r) => spansOf(r).length > 0);
  const off = everyone.filter((r) => spansOf(r).length === 0);
  const missing = uncoveredTimes(day, treating.flatMap((r) => withoutLunch(spansOf(r))), ctx.clinic);
  return (
    <SectionCard title={WEEKDAY_META[day].full} plain>
      <div className="space-y-3">
        <div className="grid grid-cols-7 gap-1 tab:flex tab:flex-wrap tab:gap-2" role="group" aria-label="Day">
          {WEEKDAY_ORDER.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === day}
              aria-label={WEEKDAY_META[d].full}
              onClick={() => setDay(d)}
              className={`min-h-11 min-w-0 rounded-lg border text-label tab:px-4 ${
                d === day ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              {WEEKDAY_META[d].short}
            </button>
          ))}
        </div>
        {open.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">The clinic is closed on {WEEKDAY_META[day].full}s.</p>
        ) : (
          missing.length > 0 &&
          treating.length > 0 && (
            <p className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm font-medium text-[var(--amber-strong)]" data-testid="day-gap">
              {treating.some((r) => spansOf(r).length > 0) ? `No therapist ${spansText(missing)}.` : `No therapist on ${WEEKDAY_META[day].full}.`}
            </p>
          )
        )}
        {working.length > 0 && (
          <div className="space-y-2.5">
            <BarAxis range={range} />
            {working.map((r) => (
              <button key={r.key} type="button" aria-label={`Change ${r.name}'s shifts`} onClick={() => onOpen(r)} className="block w-full text-left">
                <span className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="min-w-0 break-words text-sm font-medium text-[var(--ink)]">{r.name}</span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">
                    {r.role ? `${r.role} · ` : ''}
                    {valueName(r.week[day], day, ctx)}
                  </span>
                </span>
                <DayBar spans={spansOf(r)} range={range} open={open} tone={dayTone(r.week[day], day, ctx, look)} label={r.name} />
              </button>
            ))}
          </div>
        )}
        {off.length > 0 && open.length > 0 && <p className="text-label text-[var(--muted)]">Off: {off.map((r) => r.name).join(', ')}</p>}
        <p className="text-xs text-[var(--muted)]">The usual week. Leave and holidays are not shown here.</p>
      </div>
    </SectionCard>
  );
}
