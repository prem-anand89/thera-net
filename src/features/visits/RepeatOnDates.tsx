import { useState } from 'react';
import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import {
  datesForCount,
  datesInRange,
  MAX_REPEAT_VISITS,
  type RepeatPattern,
  weekdayOf,
} from '@/domain/repeatDates';
import type { Therapist, TreatmentItem, UUID } from '@/domain/types';
import { inputCls } from '@/components/ui';

/** One extra date the visit will also be logged on. `null` fields follow the visit on the form. */
export interface RepeatEntry {
  date: string;
  included: boolean;
  /** Treatments for this date only; undefined = the form's. */
  treatmentIds?: UUID[];
  /** "Other treatments / notes" for this date only; undefined = the form's. */
  notes?: string;
  /** Who treated on this date; undefined = the form's therapist. */
  therapistId?: UUID;
}

const WEEKDAYS: Array<{ n: number; label: string }> = [
  { n: 1, label: 'Mon' },
  { n: 2, label: 'Tue' },
  { n: 3, label: 'Wed' },
  { n: 4, label: 'Thu' },
  { n: 5, label: 'Fri' },
  { n: 6, label: 'Sat' },
  { n: 0, label: 'Sun' },
];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface Props {
  /** The date on the form: the one visit that is logged anyway, so it is never offered again. */
  visitDate: string;
  today: string;
  entries: RepeatEntry[];
  onChange: (entries: RepeatEntry[]) => void;
  /** Dates this patient already has a visit on (count), to flag a repeat of the same day. */
  existingByDate: ReadonlyMap<string, number>;
  treatments: TreatmentItem[];
  therapists: Therapist[];
  /** The therapist on the form, named on a row that follows it. */
  primaryId: UUID;
  billPaise: number;
  /** Set when the form can't be repeated (a package, an inpatient stay): the panel says why and stays shut. */
  blockedReason: string | null;
  disabled?: boolean;
}

/**
 * "Also log on other dates…": the visit on the form, copied onto more earlier days (a course of sessions done
 * before they were entered). Pick a range and a pattern, untick the days that didn't happen, and change a day's
 * treatments or therapist if it differed. Presentational: entries in, entries out; the page saves them.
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
  billPaise,
  blockedReason,
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'range' | 'count'>('range');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [count, setCount] = useState('10');
  const [pattern, setPattern] = useState<RepeatPattern>('daily');
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const included = entries.filter((e) => e.included);
  const total = included.length + 1;

  function addDates() {
    const rule = { pattern, weekdays };
    const raw =
      mode === 'range'
        ? datesInRange(from, to || today, rule, today)
        : datesForCount(from, Number(count), rule, today);
    const fresh = raw.filter((d) => d !== visitDate && !entries.some((e) => e.date === d));
    if (raw.length === 0) {
      setNote(
        pattern === 'weekdays' && weekdays.length === 0
          ? 'Choose at least one day of the week.'
          : 'No dates fit. Check the start date (it cannot be in the future) and the pattern.'
      );
      return;
    }
    const room = Math.max(0, MAX_REPEAT_VISITS - 1 - entries.length);
    const taken = fresh.slice(0, room);
    const skipped = raw.length - fresh.length;
    onChange(
      [
        ...entries,
        // A day this patient already has a visit on starts unticked: it is probably the same session.
        ...taken.map((date): RepeatEntry => ({ date, included: !existingByDate.has(date) })),
      ].sort((a, b) => a.date.localeCompare(b.date))
    );
    setNote(
      [
        `${taken.length} ${taken.length === 1 ? 'date' : 'dates'} added.`,
        skipped > 0 ? `${skipped} already in the list or the visit's own date.` : '',
        fresh.length > room ? `Up to ${MAX_REPEAT_VISITS} visits can be saved at once.` : '',
      ]
        .filter(Boolean)
        .join(' ')
    );
  }

  function patch(date: string, p: Partial<RepeatEntry>) {
    onChange(entries.map((e) => (e.date === date ? { ...e, ...p } : e)));
  }

  if (blockedReason) {
    return (
      <p className="text-xs text-[var(--muted)]" data-testid="repeat-blocked">
        {blockedReason}
      </p>
    );
  }

  return (
    <div className="space-y-3" data-testid="repeat-on-dates">
      <button
        type="button"
        className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-[var(--teal)] hover:underline tab:min-h-8"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? '▾' : '▸'} Also log on other dates…
        {included.length > 0 && <span className="text-[var(--muted)]"> · {included.length} added</span>}
      </button>

      {open && (
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-3">
          <p className="text-xs text-[var(--muted)]">
            Copies this whole visit (services, therapist, shares, price, treatments) onto earlier days, for sessions already done.
            Each day is its own visit.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="How to pick the dates" className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5 text-xs">
              {(
                [
                  ['range', 'Date range'],
                  ['count', 'Number of sessions'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  className={`min-h-11 rounded-full px-3 font-medium tab:min-h-8 ${mode === value ? 'bg-[var(--teal)] text-white' : 'text-[var(--muted)]'}`}
                  onClick={() => setMode(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block text-xs text-[var(--muted)]">
              {mode === 'range' ? 'From' : 'Starting'}
              <input type="date" className={inputCls} value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
            </label>
            {mode === 'range' ? (
              <label className="block text-xs text-[var(--muted)]">
                To
                <input type="date" className={inputCls} value={to} max={today} placeholder={today} onChange={(e) => setTo(e.target.value)} />
              </label>
            ) : (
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
            )}
            <label className="block text-xs text-[var(--muted)]">
              On
              <select className={inputCls} value={pattern} onChange={(e) => setPattern(e.target.value as RepeatPattern)}>
                <option value="daily">Every day</option>
                <option value="alternate">Every other day</option>
                <option value="weekdays">Chosen days of the week</option>
              </select>
            </label>
          </div>

          {pattern === 'weekdays' && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days of the week">
              {WEEKDAYS.map(({ n, label }) => {
                const on = weekdays.includes(n);
                return (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={on}
                    className={`toggle-chip ${on ? 'on' : ''}`}
                    onClick={() => setWeekdays(on ? weekdays.filter((d) => d !== n) : [...weekdays, n])}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-full bg-[var(--teal)] px-4 tab:min-h-9 text-xs font-semibold text-white disabled:opacity-50"
              disabled={!from}
              onClick={addDates}
            >
              Add these dates
            </button>
            {entries.length > 0 && (
              <button type="button" className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--rust)] hover:underline tab:min-h-8" onClick={() => onChange([])}>
                Clear all
              </button>
            )}
            {note && (
              <span className="text-xs text-[var(--muted)]" role="status">
                {note}
              </span>
            )}
          </div>

          {entries.length > 0 && (
            <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]" data-testid="repeat-list">
              {entries.map((e) => {
                const existing = existingByDate.get(e.date) ?? 0;
                const changed = e.treatmentIds !== undefined || e.notes !== undefined || e.therapistId !== undefined;
                return (
                  <li key={e.date} className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <label className="flex min-h-11 min-w-0 items-center gap-3 text-sm tab:min-h-8">
                        <input
                          type="checkbox"
                          className="h-5 w-5 shrink-0"
                          checked={e.included}
                          onChange={(ev) => patch(e.date, { included: ev.target.checked })}
                        />
                        <span className="font-medium text-[var(--ink)]">
                          {WEEKDAY_NAMES[weekdayOf(e.date)]} {formatDateDMY(e.date)}
                        </span>
                      </label>
                      {existing > 0 && (
                        <span className="rounded-full bg-[var(--amber-soft,#fdf3dc)] px-2 py-0.5 text-[11px] text-[var(--amber,#8a5a00)]">
                          {existing === 1 ? 'Already has a visit' : `Already has ${existing} visits`}
                        </span>
                      )}
                      {changed && <span className="text-[11px] text-[var(--teal)]">Changed</span>}
                      <span className="ml-auto flex items-center gap-3">
                        <button
                          type="button"
                          className="inline-flex min-h-11 items-center px-1 text-xs font-medium text-[var(--teal)] hover:underline tab:min-h-8"
                          aria-expanded={editing === e.date}
                          onClick={() => setEditing(editing === e.date ? null : e.date)}
                        >
                          Change…
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${formatDateDMY(e.date)}`}
                          className="inline-flex min-h-11 min-w-11 items-center justify-center text-xs text-[var(--muted)] hover:text-[var(--rust)] tab:min-h-8 tab:min-w-8"
                          onClick={() => onChange(entries.filter((x) => x.date !== e.date))}
                        >
                          ✕
                        </button>
                      </span>
                    </div>
                    {editing === e.date && (
                      <div className="mt-2 space-y-2 rounded-md bg-[var(--paper)] p-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {treatments.map((t) => {
                            const ids = e.treatmentIds ?? [];
                            const on = ids.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                aria-pressed={on}
                                className={`toggle-chip ${on ? 'on' : ''}`}
                                onClick={() => patch(e.date, { treatmentIds: on ? ids.filter((v) => v !== t.id) : [...ids, t.id] })}
                              >
                                {t.name}
                              </button>
                            );
                          })}
                        </div>
                        <input
                          className={inputCls}
                          aria-label={`Other treatments / notes on ${formatDateDMY(e.date)}`}
                          placeholder="Notes for this day"
                          value={e.notes ?? ''}
                          onChange={(ev) => patch(e.date, { notes: ev.target.value })}
                        />
                        <label className="block text-xs text-[var(--muted)]">
                          Treated by
                          <select
                            className={inputCls}
                            value={e.therapistId ?? primaryId}
                            onChange={(ev) => patch(e.date, { therapistId: ev.target.value === primaryId ? undefined : ev.target.value })}
                          >
                            {therapists.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="flex gap-3">
                          <button
                            type="button"
                            className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--muted)] hover:underline tab:min-h-8"
                            onClick={() => patch(e.date, { treatmentIds: undefined, notes: undefined, therapistId: undefined })}
                          >
                            Same as the form
                          </button>
                          <button type="button" className="inline-flex min-h-11 items-center text-xs font-medium text-[var(--teal)] hover:underline tab:min-h-8" onClick={() => setEditing(null)}>
                            Done
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {included.length > 0 && (
            <p className="text-xs font-medium text-[var(--ink)]" data-testid="repeat-summary">
              {total} visits in all ({included.length} more than this one)
              {billPaise > 0 ? ` · ${formatAmount(billPaise * total)}` : ''}
            </p>
          )}
          {included.some((e) => e.date < today.slice(0, 7) + '-01') && (
            <p className="text-xs text-[var(--muted)]">
              Some of these days fall in an earlier month. That month&apos;s totals, the hospital&apos;s share and any therapist pay worked out for it will change.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
