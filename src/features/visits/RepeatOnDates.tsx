import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import {
  addDaysIso,
  daysBetween,
  daysInMonthOf,
  MAX_REPEAT_VISITS,
  mondayIndexOf,
  monthStartOf,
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
      <p className="w-full text-xs text-[var(--muted)]" data-testid="repeat-blocked">
        {blockedReason}
      </p>
    );
  }

  return (
    <div data-testid="repeat-on-dates" className={included.length === 0 ? '' : 'w-full space-y-1.5'}>
      {included.length === 0 ? (
        <button
          type="button"
          className="inline-flex h-8 items-center rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--teal)] transition-colors hover:border-[var(--teal)] disabled:opacity-50"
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
  const [viewMonth, setViewMonth] = useState(() =>
    busiestMonth(entries.filter((e) => e.included).map((e) => e.date)) ?? monthStartOf(today)
  );
  const [selected, setSelected] = useState<string | null>(null);
  // Picking days and changing one day are separate, so a tap or drag does one thing.
  const [mode, setMode] = useState<'pick' | 'change'>('pick');
  // Which days of the week a drag takes in, and whether it takes every other day.
  const [weekdays, setWeekdays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [alternate, setAlternate] = useState(false);
  // A drag in progress: where it started, where it is now, and whether it adds days or takes them off.
  const [drag, setDrag] = useState<{ start: string; current: string; add: boolean } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  // Two months side by side from the iPad breakpoint (`--breakpoint-tab`), one on a phone.
  const wide = useMediaQuery('(min-width: 46.5rem)');
  const [note, setNote] = useState<string | null>(null);

  const byDate = useMemo(() => new Map(entries.map((e) => [e.date, e])), [entries]);
  const included = entries.filter((e) => e.included);
  const total = included.length + 1;
  const sel = selected ? byDate.get(selected) : undefined;

  function patch(date: string, p: Partial<RepeatEntry>) {
    onChange(entries.map((e) => (e.date === date ? { ...e, ...p } : e)));
  }

  /** The days a drag from `a` to `b` covers (either direction), after the weekday and every-other-day filters. */
  function dragDays(a: string, b: string): string[] {
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    const out: string[] = [];
    for (let d = lo; d <= hi; d = addDaysIso(d, 1)) {
      if (d > today || d === visitDate) continue;
      if (!weekdays.includes(weekdayOf(d))) continue;
      // Every other day counts from where the finger went down, so the first day is always taken.
      if (alternate && Math.abs(daysBetween(a, d)) % 2 === 1) continue;
      out.push(d);
    }
    return out;
  }

  /**
   * Adds or takes off a set of days. Adding: a day the patient already has a visit on is added unticked (it is
   * probably the same session) unless it is the only day, i.e. a deliberate tap. Taking off drops the day.
   */
  function apply(days: string[], add: boolean) {
    if (days.length === 0) return;
    if (!add) {
      const off = new Set(days);
      if (selected && off.has(selected)) setSelected(null);
      onChange(entries.filter((e) => !off.has(e.date)));
      setNote(null);
      return;
    }
    const room = MAX_REPEAT_VISITS - 1 - included.length;
    const next = new Map(byDate);
    let added = 0;
    for (const d of days) {
      const e = next.get(d);
      if (e?.included) continue;
      const tick = days.length === 1 || !existingByDate.has(d);
      if (tick && added >= room) continue;
      next.set(d, { ...(e ?? { date: d }), included: tick });
      if (tick) added += 1;
    }
    onChange([...next.values()].sort((x, y) => x.date.localeCompare(y.date)));
    const capped = days.filter((d) => !byDate.get(d)?.included && (days.length === 1 || !existingByDate.has(d))).length > room;
    setNote(capped ? `Up to ${MAX_REPEAT_VISITS} visits can be saved at once.` : null);
  }

  // Finish a drag wherever the pointer is let go, even outside the calendar.
  useEffect(() => {
    if (!drag) return;
    function end() {
      const d = dragRef.current;
      if (!d) return;
      setDrag(null);
      apply(d.start === d.current ? [d.start] : dragDays(d.start, d.current), d.add);
    }
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    // apply / dragDays read the latest entries through this render; the listener is re-bound per drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.start, entries, weekdays, alternate]);

  function dayDown(date: string, e: React.PointerEvent<HTMLButtonElement>) {
    if (mode !== 'pick' || e.button > 0) return;
    // Let pointerenter reach the other days on touch too (touch captures the pointer to the first element).
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDrag({ start: date, current: date, add: !byDate.get(date)?.included });
  }

  function dayEnter(date: string) {
    if (drag && drag.current !== date) setDrag({ ...drag, current: date });
  }

  /** Touch fallback: find the day under the finger. */
  function gridMove(e: React.PointerEvent) {
    if (!drag || typeof document.elementFromPoint !== 'function') return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-date]');
    const date = el?.getAttribute('data-date');
    if (date && !el?.hasAttribute('disabled')) dayEnter(date);
  }

  /** Keyboard (Enter / Space) and Change-a-day taps come through click; pointer picks are handled above. */
  function dayClick(date: string, e: React.MouseEvent) {
    if (mode === 'change') {
      if (byDate.get(date)?.included) setSelected(date);
      return;
    }
    if (e.detail === 0) apply([date], !byDate.get(date)?.included);
  }

  useEffect(() => {
    if (mode !== 'change' || !selected) return;
    const el = document.querySelector('[data-testid="repeat-day-panel"]');
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [mode, selected]);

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
  const preview = useMemo(() => (drag ? new Set(dragDays(drag.start, drag.current)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drag, weekdays, alternate]);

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
      const inDrag = preview?.has(date) ?? false;
      let cls = 'border border-transparent text-[var(--ink)]';
      let state = 'not in the list';
      if (own) {
        cls = 'border-2 border-[var(--ink)] bg-[var(--surface)] font-bold text-[var(--ink)]';
        state = 'this visit';
      } else if (future) {
        cls = 'border border-transparent text-[var(--muted)]/50';
        state = 'in the future';
      } else if (inDrag && drag?.add) {
        cls = 'border-transparent bg-[var(--teal)]/70 font-semibold text-white';
        state = e?.included ? 'logged' : 'not in the list';
      } else if (inDrag && !drag?.add) {
        cls = 'border border-dashed border-[var(--rust)] bg-[var(--rust-light)] text-[var(--rust-text)]';
        state = 'logged';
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
          data-date={date}
          disabled={own || future}
          aria-label={`${d} ${title}: ${state}`}
          aria-pressed={isSel}
          onPointerDown={(ev) => dayDown(date, ev)}
          onPointerEnter={() => dayEnter(date)}
          onClick={(ev) => dayClick(date, ev)}
          className={`relative flex h-11 select-none flex-col items-center justify-center rounded-[10px] text-[13px] tab:h-10 ${cls} ${isSel ? 'outline outline-[3px] outline-offset-2 outline-[var(--teal-mid)]' : ''}`}
        >
          {d}
          {e?.included && hasChanges(e) && !inDrag && (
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
          {entries.length > 0 && (
            <button
              type="button"
              className={`${linkBtn} !text-[var(--rust)]`}
              onClick={() => {
                onChange([]);
                setSelected(null);
                setNote(null);
              }}
            >
              Clear all days
            </button>
          )}
        </div>
        <p className="text-xs text-[var(--muted)]">
          {mode === 'pick'
            ? 'Tap a day, or drag across days, to add them. Tap or drag over chosen days to take them off.'
            : 'Tap a chosen day to change its treatments, notes or therapist.'}
        </p>

        {mode === 'pick' && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Days a drag takes in">
            <span className="mr-1 text-xs font-semibold text-[var(--muted)]">A drag takes in</span>
            {WEEKDAY_CHIPS.map(({ n, label }) => (
              <button
                key={n}
                type="button"
                aria-pressed={weekdays.includes(n)}
                className={chip(weekdays.includes(n))}
                onClick={() => setWeekdays(weekdays.includes(n) ? weekdays.filter((d) => d !== n) : [...weekdays, n])}
              >
                {label}
              </button>
            ))}
            <span className="mx-1 h-5 w-px bg-[var(--border)]" aria-hidden="true" />
            <button type="button" aria-pressed={alternate} className={chip(alternate)} onClick={() => setAlternate((a) => !a)}>
              Every other day
            </button>
          </div>
        )}
        {note && (
          <p className="text-xs text-[var(--muted)]" role="status">
            {note}
          </p>
        )}

        <div className="space-y-2">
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
          <div
            className={`mx-auto grid gap-6 ${wide ? 'max-w-3xl grid-cols-2' : 'max-w-md'} ${mode === 'pick' ? 'touch-none' : ''}`}
            data-testid="repeat-calendar"
            onPointerMove={gridMove}
          >
            {shownMonths.map((m) => calendar(m))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[var(--teal)]" />Logged</span>
            <span className="inline-flex items-center gap-1.5"><span className="relative h-3 w-3 rounded bg-[var(--teal)]"><span className="absolute right-0.5 top-0.5 h-1 w-1 rounded-full bg-white" /></span>Changed</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />Already has a visit (dashed: left out)</span>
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
