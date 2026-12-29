import { useMemo, useState } from 'react';
import { linkChip } from '@/components/ui';
import { TimesEditor } from '@/components/schedule/TimesEditor';
import { workingHoursProblem } from '@/domain/schedule';
import type { ShiftTemplate } from '@/domain/types';
import { WEEKDAY_META, WEEKDAY_ORDER, clinicSessionsOn, formatBreakDuration, formatDayRanges, formatRange12h, minutesToTimeInput, timeInputToMinutes } from './shiftUtils';
import { CLINIC, OFF, daySpans, followsClinic, isClosed, lunchFits, sameSpans, sameValue, spansText, type DayValue, type Lunches, type Span, type Week, type WeekContext } from './shiftWeek';
import { SpanText, WeekHeader, dayLabel, dayTone, type ShiftLook } from './WeekStrip';

/** The days set in this sheet; a day that is not here keeps what it has. */
export type Picked = Partial<Record<number, DayValue>>;
type Pick = { kind: 'shift'; templateId: string } | { kind: 'custom' } | { kind: 'off' } | { kind: 'clinic' };

const samePick = (a: Pick | null, b: Pick) => a !== null && a.kind === b.kind && (a.kind !== 'shift' || a.templateId === (b as { templateId: string }).templateId);

/** Where the Custom times start: the times someone already has on a day without a shift type, else the clinic's own. */
function startingSpans(base: Week | null, ctx: WeekContext, allowBreaks: boolean): Span[] {
  const own = base && WEEKDAY_ORDER.map((d) => base[d]).find((v): v is Extract<DayValue, { kind: 'custom' }> => v.kind === 'custom');
  const openDay = WEEKDAY_ORDER.find((d) => !isClosed(d, ctx.clinic)) ?? 1;
  const sessions = clinicSessionsOn(ctx.clinic, openDay);
  const spans: Span[] = own ? own.spans : sessions.length > 0 ? sessions : [[540, 1020]];
  return allowBreaks ? spans : [[spans[0][0], spans[spans.length - 1][1]]];
}

/**
 * The one way to change a week: 1. pick a shift, Custom times, Off or clinic hours, 2. tap the days it applies to. Used for
 * one person, several people (`base` null: an untouched day keeps what each has), support staff and a therapist's own
 * request. Tapping a day again puts it back.
 */
export function WeekEditor({
  base,
  picked,
  onPicked,
  lunches,
  onLunches,
  ctx,
  look,
  allowBreaks,
  disabled = false,
}: {
  base: Week | null;
  picked: Picked;
  onPicked: (next: Picked) => void;
  /** Lunch starts in force, by shift type; `onLunches` absent hides moving them. */
  lunches: Lunches;
  onLunches?: (next: Lunches) => void;
  ctx: WeekContext;
  look: ShiftLook;
  allowBreaks: boolean;
  disabled?: boolean;
}) {
  const active = useMemo(() => ctx.templates.filter((t) => t.active), [ctx.templates]);
  const [pick, setPick] = useState<Pick | null>(null);
  const [spans, setSpans] = useState<Span[]>(() => startingSpans(base, ctx, allowBreaks));
  const [nudge, setNudge] = useState(false);
  const [lunchOpen, setLunchOpen] = useState(false);

  const problem = pick?.kind === 'custom' ? workingHoursProblem({ '1': spans })?.replace(/^\w+: /, '') ?? null : null;
  const template = pick?.kind === 'shift' ? active.find((t) => t.id === pick.templateId) ?? null : null;
  const value: DayValue | null = !pick ? null : pick.kind === 'custom' ? { kind: 'custom', spans } : pick.kind === 'shift' ? pick : pick.kind === 'off' ? OFF : CLINIC;

  const shown = (d: number): DayValue | null => picked[d] ?? base?.[d] ?? null;
  const without = (from: Picked, d: number): Picked => {
    const next = { ...from };
    delete next[d];
    return next;
  };
  const put = (from: Picked, d: number, v: DayValue): Picked => (base && sameValue(base[d], v) ? without(from, d) : { ...from, [d]: v });

  function tap(d: number) {
    if (!value) {
      // A day with its own times: open those, ready to change. Any other day needs a shift picked first.
      const now = shown(d);
      if (now?.kind !== 'custom') return setNudge(true);
      setSpans(now.spans);
      return choose({ kind: 'custom' });
    }
    if (problem) return;
    const now = shown(d);
    onPicked(now && sameValue(now, value) ? without(picked, d) : put(picked, d, value));
  }
  const openDays = WEEKDAY_ORDER.filter((d) => !isClosed(d, ctx.clinic));
  const choose = (next: Pick) => {
    setPick(next);
    setNudge(false);
    setLunchOpen(false);
  };

  // Custom days set here with other times than the ones now typed: said, so nobody saves times they thought they changed.
  const behind = pick?.kind === 'custom' && !problem ? WEEKDAY_ORDER.filter((d) => picked[d]?.kind === 'custom' && !sameSpans((picked[d] as { spans: Span[] }).spans, spans)) : [];

  // Other Custom times in this week, to pick up again instead of typing them.
  const otherTimes =
    pick?.kind === 'custom'
      ? WEEKDAY_ORDER.map(shown).flatMap((v) => (v?.kind === 'custom' ? [v.spans] : [])).filter((s, i, all) => !sameSpans(s, spans) && all.findIndex((x) => sameSpans(x, s)) === i)
      : [];
  // Someone who only followed the clinic so far: the days not tapped stay on clinic hours, which is easy to miss.
  const worksSet = WEEKDAY_ORDER.some((d) => picked[d]?.kind === 'shift' || picked[d]?.kind === 'custom');
  const stillClinic = base && worksSet && followsClinic(base, ctx) ? openDays.filter((d) => !picked[d]) : [];

  const inactive = base ? ctx.templates.filter((t) => !t.active && WEEKDAY_ORDER.some((d) => shown(d)?.kind === 'shift' && (shown(d) as { templateId: string }).templateId === t.id)) : [];

  const lunchLength = template && template.breakDurationMinutes > 0 && template.breakDurationMinutes < 120 ? template.breakDurationMinutes : 0;
  const lunchAt = template ? lunches[template.id] ?? template.defaultBreakStartMinute ?? null : null;

  const chip = (key: string, label: string, next: Pick, dot: string) => {
    const on = samePick(pick, next);
    return (
      <button
        key={key}
        type="button"
        aria-pressed={on}
        disabled={disabled}
        onClick={() => choose(next)}
        className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-sm ${
          on ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)] ring-1 ring-[var(--teal)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]'
        }`}
      >
        <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full border ${dot}`} />
        {label}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <fieldset className="min-w-0 space-y-2">
        <legend className="mb-1.5 text-label font-medium text-[var(--muted)]">1. Pick a shift</legend>
        <div className="flex flex-wrap gap-1.5">
          {active.map((t) => {
            const pal = look.paletteOf(t.id);
            return chip(t.id, t.name, { kind: 'shift', templateId: t.id }, `${pal.bg} ${pal.border}`);
          })}
          {chip('custom', 'Custom', { kind: 'custom' }, 'border-[var(--muted)]/50 bg-[var(--ink)]/[0.07]')}
          {chip('off', 'Off', { kind: 'off' }, 'border-dashed border-[var(--muted)]')}
          {chip('clinic', 'Clinic hours', { kind: 'clinic' }, 'border-[var(--border)] bg-[var(--surface)]')}
        </div>

        {inactive.length > 0 && (
          <p className="rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--ink)]" data-testid="hidden-type-note">
            {inactive.map((t) => t.name).join(' and ')} {inactive.length === 1 ? 'is' : 'are'} inactive. The days on {inactive.length === 1 ? 'it' : 'them'} stay as they are until you pick something else for them.
          </p>
        )}

        {template && (
          <div className="space-y-2">
            <p className="text-xs text-[var(--muted)]">
              {daySpans({ kind: 'shift', templateId: template.id }, 1, ctx, lunches).map(([a, b]) => formatRange12h(a, b)).join(' & ')}
              {lunchLength > 0 && ` · ${formatBreakDuration(lunchLength)}`}
            </p>
            {onLunches && lunchLength > 0 && !lunchOpen && (
              <button type="button" className={linkChip} disabled={disabled} onClick={() => setLunchOpen(true)}>
                Change lunch time
              </button>
            )}
            {onLunches && lunchLength > 0 && lunchOpen && (
              <LunchField
                key={template.id}
                template={template}
                start={lunchAt}
                onChange={(m) => onLunches({ ...lunches, [template.id]: m === template.defaultBreakStartMinute ? null : m })}
              />
            )}
          </div>
        )}
        {pick?.kind === 'custom' && (
          <div className="space-y-2">
            <TimesEditor intervals={spans} onChange={setSpans} allowBreaks={allowBreaks} />
            {otherTimes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]" data-testid="other-custom">
                <span>Also this week:</span>
                {otherTimes.map((s) => (
                  <button key={spansText(s)} type="button" className={linkChip} disabled={disabled} onClick={() => setSpans(s)}>
                    Load {spansText(s)}
                  </button>
                ))}
              </div>
            )}
            {problem && (
              <p role="alert" className="text-xs text-[var(--rust)]">
                {problem.charAt(0).toUpperCase() + problem.slice(1)}
              </p>
            )}
          </div>
        )}
        {pick?.kind === 'clinic' && <p className="text-xs text-[var(--muted)]">Follows the clinic&apos;s opening hours, and changes with them.</p>}
      </fieldset>

      <fieldset className="min-w-0 space-y-1.5">
        <legend className="mb-1.5 text-label font-medium text-[var(--muted)]">2. Tap the days it applies to</legend>
        <WeekHeader />
        <div className="grid grid-cols-7 gap-1">
          {WEEKDAY_ORDER.map((d) => {
            const v = shown(d);
            const changed = picked[d] !== undefined;
            const daySpan = v ? daySpans(v, d, ctx, lunches) : [];
            return (
              <button
                key={d}
                type="button"
                disabled={disabled || Boolean(problem)}
                aria-pressed={changed}
                aria-label={v ? dayLabel(v, d, ctx, lunches) : `${WEEKDAY_META[d].full}: no change`}
                onClick={() => tap(d)}
                className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-lg border px-0.5 text-center leading-tight disabled:opacity-60 ${
                  v ? dayTone(v, d, ctx, look) : 'border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                } ${changed ? 'ring-2 ring-[var(--teal)] ring-offset-1 ring-offset-[var(--surface)]' : ''}`}
              >
                {!v ? (
                  <span className="text-hint">Keep</span>
                ) : (
                  <>
                    {v.kind === 'shift' && <span className="text-sm font-semibold">{look.codeOf(v.templateId)}</span>}
                    <span className="text-hint">{daySpan.length > 0 ? <SpanText spans={daySpan} /> : isClosed(d, ctx.clinic) ? 'Shut' : 'Off'}</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {value && !problem && (
            <button type="button" className={linkChip} disabled={disabled} onClick={() => onPicked(openDays.reduce((acc, d) => put(acc, d, value), picked))}>
              All open days
            </button>
          )}
          {value && !problem && openDays.some((d) => d === 6 || d === 0) && (
            <button type="button" className={linkChip} disabled={disabled} onClick={() => onPicked(openDays.filter((d) => d >= 1 && d <= 5).reduce((acc, d) => put(acc, d, value), picked))}>
              Mon–Fri
            </button>
          )}
          {Object.keys(picked).length > 0 && (
            <button type="button" className={linkChip} disabled={disabled} onClick={() => onPicked({})}>
              Undo changes
            </button>
          )}
        </div>
        {nudge && (
          <p role="status" className="text-xs text-[var(--amber-strong)]">
            Pick a shift above first, then tap the days.
          </p>
        )}
        {behind.length > 0 && (
          <p className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--paper)] px-3 py-2 text-xs text-[var(--muted)]" data-testid="other-times">
            <span>
              {formatDayRanges(behind)} {behind.length === 1 ? 'keeps its' : 'keep their'} own times. Tap another day to give it {spansText(spans)}.
            </span>
            <button type="button" className={linkChip} onClick={() => onPicked(behind.reduce((acc, d) => put(acc, d, { kind: 'custom', spans }), picked))}>
              Use {spansText(spans)} for {formatDayRanges(behind)} too
            </button>
          </p>
        )}
        {stillClinic.length > 0 && (
          <p className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--ink)]" data-testid="still-clinic">
            <span>
              {formatDayRanges(stillClinic)} {stillClinic.length === 1 ? 'stays' : 'stay'} on clinic hours.
            </span>
            <button type="button" className={linkChip} disabled={disabled} onClick={() => onPicked(stillClinic.reduce((acc, d) => put(acc, d, OFF), picked))}>
              Set {stillClinic.length === 1 ? 'it' : 'them'} off
            </button>
          </p>
        )}
      </fieldset>
    </div>
  );
}

/** Lunch start for a shift type. One that does not fit is said here, and `lunchFits` keeps the sheet from saving it. */
function LunchField({ template, start, onChange }: { template: ShiftTemplate; start: number | null; onChange: (minute: number) => void }) {
  const [text, setText] = useState(start === null ? '' : minutesToTimeInput(start));
  const at = text ? timeInputToMinutes(text) : null;
  return (
    <label className="block text-label font-medium text-[var(--muted)]">
      Lunch starts at
      <input
        type="time"
        step={300}
        className="mt-1 block min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-base text-[var(--ink)] sm:text-sm"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value) onChange(timeInputToMinutes(e.target.value));
        }}
      />
      {at !== null && !lunchFits(template, at) && <span className="mt-1 block text-xs text-[var(--rust)]">Lunch must fit inside {formatRange12h(template.startMinute, template.endMinute)}.</span>}
    </label>
  );
}
