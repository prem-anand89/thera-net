import { useEffect, useMemo, useState } from 'react';
import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import {
  addDaysIso,
  datesForCount,
  datesInRange,
  daysInMonthOf,
  MAX_REPEAT_VISITS,
  mondayIndexOf,
  monthEndOf,
  monthStartOf,
  type RepeatPattern,
  weekdayOf,
} from '@/domain/repeatDates';
import type { Therapist, TreatmentItem, UUID } from '@/domain/types';
import { btnPrimary, inputCls, SheetDialog } from '@/components/ui';
import { useMediaQuery } from '@/components/useMediaQuery';

/** One extra date the visit will also be logged on. Fields left undefined follow the visit on the form. */
export interface RepeatEntry {
  date: string;
  /** False = the day is in the list but skipped (it did not happen, or it already has a visit). */
  included: boolean;
  treatmentIds?: UUID[];
  notes?: string;
  therapistId?: UUID;
}

const WEEKDAY_CHIPS: Array<{ n: number; label: string }> = [
  { n: 1, label: 'Mon' },
  { n: 2, label: 'Tue' },
  { n: 3, label: 'Wed' },
  { n: 4, label: 'Thu' },
  { n: 5, label: 'Fri' },
  { n: 6, label: 'Sat' },
  { n: 0, label: 'Sun' },
];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Quick = 'week' | 'fortnight' | 'month' | 'lastMonth' | 'custom';
type PatternKey = 'daily' | 'alternate' | 'monsat' | 'choose';

const chip = (on: boolean) => `toggle-chip ${on ? 'on' : ''}`;
const linkBtn =
  'inline-flex min-h-11 items-center px-1 text-xs font-medium text-[var(--teal)] hover:underline tab:min-h-8';

export function hasChanges(e: RepeatEntry): boolean {
  return e.treatmentIds !== undefined || e.notes !== undefined || e.therapistId !== undefined;
}

/** "16/11/26 – 30/11/26" for the first and last day (one date when there is one). */
export function rangeText(dates: string[]): string {
  if (dates.length === 0) return '';
  const sorted = [...dates].sort();
  const a = formatDateDMY(sorted[0]);
  const b = formatDateDMY(sorted[sorted.length - 1]);
  return a === b ? a : `${a} – ${b}`;
}

/** The month (its first day) holding the most of `dates`; the latest on a tie. Undefined for none. */
export function busiestMonth(dates: string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const d of dates) counts.set(monthStartOf(d), (counts.get(monthStartOf(d)) ?? 0) + 1);
  let best: string | undefined;
  for (const [m, n] of counts) if (!best || n > counts.get(best)! || (n === counts.get(best)! && m > best)) best = m;
  return best;
}

interface Props {
  /** The date on the form: the visit that is logged anyway. */
  visitDate: string;
  today: string;
  entries: RepeatEntry[];
  onChange: (entries: RepeatEntry[]) => void;
  /** Dates this patient already has a visit on (count). */
  existingByDate: ReadonlyMap<string, number>;
  treatments: TreatmentItem[];
  /** Who may be picked for a single day: not anyone the visit already shares a service with. */
  therapists: Therapist[];
  primaryId: UUID;
  /** What a day shows until it is changed: the form's own treatments and notes. */
  formTreatmentIds: UUID[];
  formNotes: string;
  billPaise: number;
  /** Set when the form can't be repeated (a package, an inpatient stay): said in one line, no controls. */
  blockedReason: string | null;
  disabled?: boolean;
}

/**
 * "Also log on other dates…": the visit on the form copied onto earlier days (a course of sessions done before it
 * was entered). The form shows one summary line; the days are picked in a sheet: quick ranges and a pattern fill
 * a month calendar, a tap on a day skips it or opens it to change that day's treatments, notes or therapist.
 * Presentational: entries in, entries out; the page saves them.
 */
export function RepeatOnDates({
  visitDate,
  today,
  entries,
  onChange,
  existingByDate,
  treatments,
  therapists,
  primaryId,
  formTreatmentIds,
  formNotes,
  billPaise,
  blockedReason,
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const included = entries.filter((e) => e.included);
  const skipped = entries.length - included.length;
  const changed = entries.filter((e) => e.included && hasChanges(e)).length;
  const earlierMonth = included.some((e) => e.date < monthStartOf(today));

  if (blockedReason) {
    return (
      <p className="text-xs text-[var(--muted)]" data-testid="repeat-blocked">
        {blockedReason}
      </p>
    );
  }

  return (
    <div data-testid="repeat-on-dates" className="space-y-1.5">
      {included.length === 0 ? (
        <button
          type="button"
          className={linkBtn}
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          + Log on other dates
        </button>
      ) : (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[var(--ink)]" data-testid="repeat-summary">
              Also on {included.length} other {included.length === 1 ? 'day' : 'days'}
            </span>
            <button type="button" className={linkBtn} disabled={disabled} onClick={() => setOpen(true)}>
              Edit
            </button>
          </div>
          <p className="text-xs text-[var(--muted)]">
            {rangeText(included.map((e) => e.date))}
            {changed > 0 ? ` · ${changed} ${changed === 1 ? 'day' : 'days'} changed` : ''}
            {skipped > 0 ? ` · ${skipped} skipped` : ''}
          </p>
        </div>
      )}
      {included.length > 0 && earlierMonth && (
        <p className="text-xs text-[var(--amber-strong)]">
          Some days are in an earlier month, so that month&apos;s totals, the hospital&apos;s share and any therapist pay
          worked out for it will change.
        </p>
      )}
      {open && (
        <DatesSheet
          visitDate={visitDate}
          today={today}
          entries={entries}
          onChange={onChange}
          existingByDate={existingByDate}
          treatments={treatments}
          therapists={therapists}
          primaryId={primaryId}
          formTreatmentIds={formTreatmentIds}
          formNotes={formNotes}
          billPaise={billPaise}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function DatesSheet({
  visitDate,
  today,
  entries,
  onChange,
  existingByDate,
  treatments,
  therapists,
  primaryId,
  formTreatmentIds,
  formNotes,
  billPaise,
  onClose,
}: Omit<Props, 'blockedReason' | 'disabled'> & { onClose: () => void }) {
  const [quick, setQuick] = useState<Quick | null>(null);
  const [pattern, setPattern] = useState<PatternKey>('daily');
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [countMode, setCountMode] = useState(false);
  const [count, setCount] = useState('10');
  const [viewMonth, setViewMonth] = useState(() =>
    busiestMonth(entries.filter((e) => e.included).map((e) => e.date)) ?? monthStartOf(today)
  );
  const [selected, setSelected] = useState<string | null>(null);
  // Picking days and changing one day are separate, so a tap does one thing: add or take off a day, or open it.
  const [mode, setMode] = useState<'pick' | 'change'>('pick');
  // Two months side by side from the iPad breakpoint (`--breakpoint-tab`), one on a phone.
  const wide = useMediaQuery('(min-width: 46.5rem)');
  const [note, setNote] = useState<string | null>(null);

  const byDate = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const included = entries.filter((e) => e.included);
  const total = included.length + 1;
  const sel = selected ? byDate.get(selected) : undefined;

  /** Replace the list with the days a range and pattern give, keeping what was changed on days that stay. */
  function generate(rangeFrom: string, rangeTo: string, p: PatternKey, wd: number[], byCount?: number) {
    const rule =
      p === 'daily'
        ? { pattern: 'daily' as RepeatPattern, weekdays: [] }
        : p === 'alternate'
          ? { pattern: 'alternate' as RepeatPattern, weekdays: [] }
          : { pattern: 'weekdays' as RepeatPattern, weekdays: p === 'monsat' ? [1, 2, 3, 4, 5, 6] : wd };
    const raw =
      byCount !== undefined
        ? datesForCount(rangeFrom, byCount, rule, today)
        : datesInRange(rangeFrom, rangeTo, rule, today);
    const fit = raw.filter((d) => d !== visitDate);
    const days = fit.slice(0, MAX_REPEAT_VISITS - 1);
    if (days.length === 0) {
      onChange([]);
      setNote('No days fit. Check the dates (none can be in the future) and the pattern.');
      return;
    }
    onChange(
      days.map((date): RepeatEntry => {
        const before = byDate.get(date);
        // A day this patient already has a visit on starts skipped: it is probably the same session.
        return before ?? { date, included: !existingByDate.has(date) };
      })
    );
    setNote(fit.length > days.length ? `Up to ${MAX_REPEAT_VISITS} visits can be saved at once.` : null);
    setSelected(null);
    setViewMonth(busiestMonth(days) ?? monthStartOf(today));
  }

  function pickQuick(q: Quick) {
    setQuick(q);
    if (q === 'custom') return;
    const range: [string, string] =
      q === 'week'
        ? [addDaysIso(today, -7), today]
        : q === 'fortnight'
          ? [addDaysIso(today, -14), today]
          : q === 'month'
            ? [monthStartOf(today), today]
            : [monthStartOf(today, -1), monthEndOf(monthStartOf(today, -1))];
    setFrom(range[0]);
    setTo(range[1]);
    generate(range[0], range[1], pattern, weekdays);
  }

  function pickPattern(p: PatternKey) {
    setPattern(p);
    if (from && (countMode ? count : to)) {
      generate(from, to || today, p, weekdays, countMode ? Number(count) : undefined);
    }
  }

  function toggleWeekday(n: number) {
    const next = weekdays.includes(n) ? weekdays.filter((d) => d !== n) : [...weekdays, n];
    setWeekdays(next);
    if (from) generate(from, to || today, 'choose', next, countMode ? Number(count) : undefined);
  }

  function applyCustom() {
    if (!from) return setNote('Choose the first day.');
    generate(from, to || today, pattern, weekdays, countMode ? Number(count) : undefined);
  }

  function patch(date: string, p: Partial<RepeatEntry>) {
    onChange(entries.map((e) => (e.date === date ? { ...e, ...p } : e)));
  }

  /**
   * Pick days: a tap adds a day, a tap on a chosen day takes it off (a day the patient already has a visit on goes
   * back to unticked). Change a day: a tap on a chosen day opens it below; other days do nothing.
   */
  // Opening a day in "Change a day" brings its panel into view (on a phone it is below the fold).
  useEffect(() => {
    if (mode !== 'change' || !selected) return;
    const el = document.querySelector('[data-testid="repeat-day-panel"]');
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [mode, selected]);

  function tapDay(date: string) {
    const e = byDate.get(date);
    if (mode === 'change') {
      if (e?.included) setSelected(date);
      return;
    }
    if (e?.included) {
      if (selected === date) setSelected(null);
      if (existingByDate.has(date) && !hasChanges(e)) patch(date, { included: false });
      else onChange(entries.filter((x) => x.date !== date));
    } else if (e) {
      patch(date, { included: true });
    } else {
      onChange([...entries, { date, included: true }].sort((x, y) => x.date.localeCompare(y.date)));
    }
  }

  // The months on show: one, or two side by side with this month never left of a future one.
  const thisMonth = monthStartOf(today);
  const leftMonth = wide && viewMonth >= thisMonth ? monthStartOf(today, -1) : viewMonth;
  const shownMonths = wide ? [leftMonth, monthStartOf(leftMonth, 1)] : [leftMonth];
  const lastShown = shownMonths[shownMonths.length - 1];
  const canNext = lastShown < thisMonth;
  const monthName = (m: string) => `${MONTH_NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
  const viewTitle =
    shownMonths.length === 1
      ? monthName(leftMonth)
      : leftMonth.slice(0, 4) === lastShown.slice(0, 4)
        ? `${MONTH_NAMES[Number(leftMonth.slice(5, 7)) - 1]} – ${monthName(lastShown)}`
        : `${monthName(leftMonth)} – ${monthName(lastShown)}`;
  const inView = included.filter((e) => shownMonths.some((m) => e.date.startsWith(m.slice(0, 7)))).length;

  function calendar(month: string) {
    const lead = mondayIndexOf(month);
    const days = daysInMonthOf(month);
    const title = monthName(month);
    const cells: JSX.Element[] = [];
    for (let i = 0; i < lead; i += 1) cells.push(<span key={`pad-${i}`} />);
    for (let d = 1; d <= days; d += 1) {
      const date = `${month.slice(0, 8)}${String(d).padStart(2, '0')}`;
      const e = byDate.get(date);
      const future = date > today;
      const own = date === visitDate;
      const existing = existingByDate.has(date);
      let cls = 'border border-transparent text-[var(--ink)]';
      let state = 'not in the list';
      if (own) {
        cls = 'border-2 border-[var(--ink)] bg-[var(--surface)] font-bold text-[var(--ink)]';
        state = 'this visit';
      } else if (future) {
        cls = 'border border-transparent text-[var(--muted)]/50';
        state = 'in the future';
      } else if (e?.included) {
        cls = 'border-transparent bg-[var(--teal)] font-semibold text-white';
        state = hasChanges(e) ? 'logged, changed' : 'logged';
      } else if (e) {
        cls = 'border border-dashed border-[var(--muted)] bg-[var(--surface)] text-[var(--muted)]';
        state = 'skipped';
      } else if (existing) {
        state = 'already has a visit';
      }
      const isSel = mode === 'change' && selected === date;
      cells.push(
        <button
          key={date}
          type="button"
          disabled={own || future}
          aria-label={`${d} ${title}: ${state}`}
          aria-pressed={isSel}
          onClick={() => tapDay(date)}
          className={`relative flex h-11 flex-col items-center justify-center rounded-[10px] text-[13px] tab:h-10 ${cls} ${isSel ? 'outline outline-[3px] outline-offset-2 outline-[var(--teal-mid)]' : ''}`}
        >
          {d}
          {e?.included && hasChanges(e) && (
            <span aria-hidden="true" className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-white" />
          )}
          {existing && !own && (
            <span aria-hidden="true" className="absolute bottom-1 h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />
          )}
        </button>
      );
    }
    return (
      <div key={month} className="min-w-0 space-y-1.5">
        {wide && <p className="text-center text-sm font-semibold text-[var(--ink)]">{title}</p>}
        <div className="grid grid-cols-7 gap-1">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((h, i) => (
            <span key={i} className="text-center text-[11px] font-semibold text-[var(--muted)]">
              {h}
            </span>
          ))}
          {cells}
        </div>
      </div>
    );
  }

  const effectiveTreatments = sel ? (sel.treatmentIds ?? formTreatmentIds) : [];
  const earlierMonth = included.some((e) => e.date < monthStartOf(today));

  return (
    <SheetDialog
      open
      title="Log on other dates"
      onClose={onClose}
      wide
      footer={
        <div className="flex w-full items-center justify-between gap-3 !flex-none">
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-[var(--ink)]">
              {included.length} {included.length === 1 ? 'day' : 'days'} + this visit
            </span>
            <span className="block font-num text-xs text-[var(--muted)]" data-testid="repeat-total">
              {total} visits{billPaise > 0 ? ` · ${formatAmount(billPaise * total)}` : ''}
            </span>
          </span>
          <button type="button" className={btnPrimary} onClick={onClose}>
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-[var(--muted)]">
          Each day becomes its own visit with the same services, price, shares and payment.
        </p>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[var(--muted)]">Days</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which days">
            {(
              [
                ['week', 'Last 7 days'],
                ['fortnight', 'Last 2 weeks'],
                ['month', 'This month'],
                ['lastMonth', 'Last month'],
                ['custom', 'Custom…'],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={quick === key} className={chip(quick === key)} onClick={() => pickQuick(key)}>
                {label}
              </button>
            ))}
          </div>

          {quick === 'custom' && (
            <div className="space-y-2 rounded-lg bg-[var(--paper)] p-2.5">
              <div className="grid gap-2 tab:grid-cols-3">
                <label className="block text-xs text-[var(--muted)]">
                  {countMode ? 'Starting' : 'From'}
                  <input type="date" className={inputCls} value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
                </label>
                {countMode ? (
                  <label className="block text-xs text-[var(--muted)]">
                    Sessions
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={MAX_REPEAT_VISITS - 1}
                      className={inputCls}
                      value={count}
                      onChange={(e) => setCount(e.target.value)}
                    />
                  </label>
                ) : (
                  <label className="block text-xs text-[var(--muted)]">
                    To
                    <input type="date" className={inputCls} value={to} max={today} onChange={(e) => setTo(e.target.value)} />
                  </label>
                )}
                <div className="flex items-end gap-2">
                  <button type="button" className={btnPrimary} onClick={applyCustom}>
                    Apply
                  </button>
                </div>
              </div>
              <button type="button" className={linkBtn} onClick={() => setCountMode((m) => !m)}>
                {countMode ? 'Use an end date instead' : 'Count sessions instead of an end date'}
              </button>
            </div>
          )}

          <p className="pt-1 text-xs font-semibold text-[var(--muted)]">On</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which days of the week">
            {(
              [
                ['daily', 'Every day'],
                ['alternate', 'Alternate days'],
                ['monsat', 'Mon–Sat'],
                ['choose', 'Choose days…'],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={pattern === key} className={chip(pattern === key)} onClick={() => pickPattern(key)}>
                {label}
              </button>
            ))}
          </div>
          {pattern === 'choose' && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days of the week">
              {WEEKDAY_CHIPS.map(({ n, label }) => (
                <button key={n} type="button" aria-pressed={weekdays.includes(n)} className={chip(weekdays.includes(n))} onClick={() => toggleWeekday(n)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {note ? (
              <p className="text-xs text-[var(--muted)]" role="status">
                {note}
              </p>
            ) : (
              <span />
            )}
            {entries.length > 0 && (
              <button
                type="button"
                className={`${linkBtn} !text-[var(--rust)]`}
                onClick={() => {
                  onChange([]);
                  setSelected(null);
                  setQuick(null);
                  setNote(null);
                }}
              >
                Clear all days
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="What a tap does" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 text-xs">
              {(
                [
                  ['pick', 'Pick days'],
                  ['change', 'Change a day'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  disabled={value === 'change' && included.length === 0}
                  className={`min-h-11 rounded-full px-3.5 font-medium disabled:opacity-40 tab:min-h-8 ${mode === value ? 'bg-[var(--teal)] text-white' : 'text-[var(--muted)]'}`}
                  onClick={() => {
                    setMode(value);
                    if (value === 'pick') setSelected(null);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-[var(--muted)]">
              {mode === 'pick'
                ? 'Tap a day to add it; tap it again to take it off.'
                : 'Tap a chosen day to change its treatments, notes or therapist.'}
            </p>
          </div>
          <div className={`mx-auto flex items-center justify-between gap-2 ${wide ? 'max-w-3xl' : 'max-w-md'}`}>
            <button
              type="button"
              aria-label="Previous month"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-lg text-[var(--ink)] hover:bg-[var(--paper)] tab:min-h-9 tab:min-w-9"
              onClick={() => setViewMonth(monthStartOf(leftMonth, -1))}
            >
              ‹
            </button>
            <p className="text-center" aria-live="polite">
              <span className="block text-sm font-semibold text-[var(--ink)]">{viewTitle}</span>
              <span className="block text-xs text-[var(--muted)]">
                {inView === 0 ? 'No days chosen' : `${inView} ${inView === 1 ? 'day' : 'days'} chosen`}
                {included.length > inView ? ` · ${included.length} in all` : ''}
              </span>
            </p>
            <button
              type="button"
              aria-label="Next month"
              disabled={!canNext}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-lg text-[var(--ink)] hover:bg-[var(--paper)] disabled:opacity-30 tab:min-h-9 tab:min-w-9"
              onClick={() => setViewMonth(monthStartOf(leftMonth, 1))}
            >
              ›
            </button>
          </div>
          <div className={`mx-auto grid gap-6 ${wide ? 'max-w-3xl grid-cols-2' : 'max-w-md'}`} data-testid="repeat-calendar">
            {shownMonths.map((m) => calendar(m))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[var(--teal)]" />Logged</span>
            <span className="inline-flex items-center gap-1.5"><span className="relative h-3 w-3 rounded bg-[var(--teal)]"><span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-white" /></span>Changed</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border border-dashed border-[var(--muted)]" />Skipped</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />Already has a visit</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded border-2 border-[var(--ink)]" />This visit</span>
            {mode === 'change' && (
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[var(--teal)] outline outline-2 outline-offset-1 outline-[var(--teal-mid)]" />Open below</span>
            )}
          </div>
        </div>

        {mode === 'change' && selected && sel && (
          <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" data-testid="repeat-day-panel">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[var(--ink)]">
                {WEEKDAY_NAMES[weekdayOf(sel.date)]} {formatDateDMY(sel.date)}
                {sel.included ? '' : ' · skipped'}
              </span>
              <span className="flex gap-1">
                {hasChanges(sel) && (
                  <button type="button" className={linkBtn} onClick={() => patch(sel.date, { treatmentIds: undefined, notes: undefined, therapistId: undefined })}>
                    Same as the visit
                  </button>
                )}
                <button
                  type="button"
                  className={`${linkBtn} ${sel.included ? '!text-[var(--rust)]' : ''}`}
                  onClick={() => patch(sel.date, { included: !sel.included })}
                >
                  {sel.included ? 'Skip this day' : 'Include this day'}
                </button>
              </span>
            </div>
            {(existingByDate.get(sel.date) ?? 0) > 0 && (
              <p className="text-xs text-[var(--amber-strong)]">
                This patient already has {existingByDate.get(sel.date) === 1 ? 'a visit' : `${existingByDate.get(sel.date)} visits`} on this day.
              </p>
            )}
            {sel.included && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {treatments.map((t) => {
                    const on = effectiveTreatments.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        className={chip(on)}
                        onClick={() =>
                          patch(sel.date, {
                            treatmentIds: on ? effectiveTreatments.filter((v) => v !== t.id) : [...effectiveTreatments, t.id],
                          })
                        }
                      >
                        {t.name}
                      </button>
                    );
                  })}
                </div>
                <label className="block text-xs text-[var(--muted)]">
                  Notes for this day
                  <input
                    className={inputCls}
                    value={sel.notes ?? formNotes}
                    onChange={(e) => patch(sel.date, { notes: e.target.value })}
                  />
                </label>
                <label className="block text-xs text-[var(--muted)]">
                  Treated by
                  <select
                    className={inputCls}
                    value={sel.therapistId ?? primaryId}
                    onChange={(e) => patch(sel.date, { therapistId: e.target.value === primaryId ? undefined : e.target.value })}
                  >
                    {therapists.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-[11px] text-[var(--muted)]">Opens with the visit&apos;s treatments and notes. Only therapists the visit isn&apos;t already shared with are offered.</p>
              </>
            )}
          </div>
        )}

        {earlierMonth && (
          <p className="text-xs text-[var(--amber-strong)]">
            Some days are in an earlier month, so that month&apos;s totals, the hospital&apos;s share and any therapist
            pay worked out for it will change.
          </p>
        )}
      </div>
    </SheetDialog>
  );
}
