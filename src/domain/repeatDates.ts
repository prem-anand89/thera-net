/**
 * Dates for "Also log on other dates" on the New Visit form: the same visit logged again on earlier days.
 * Pure calendar maths on yyyy-mm-dd strings (no time zones: the caller passes the clinic's today).
 */

/** Most visits one Save may create (the one on the form plus its repeats). */
export const MAX_REPEAT_VISITS = 60;

export type RepeatPattern = 'daily' | 'alternate' | 'weekdays';

export interface RepeatRule {
  pattern: RepeatPattern;
  /** Days of the week for the `weekdays` pattern; 0 = Sunday … 6 = Saturday. */
  weekdays: readonly number[];
}

const DAY_MS = 86_400_000;

function toDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

function fromDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(iso: string): number {
  return new Date(toDay(iso) * DAY_MS).getUTCDay();
}

export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && fromDay(toDay(s)) === s;
}

function matches(rule: RepeatRule, offset: number, iso: string): boolean {
  if (rule.pattern === 'daily') return true;
  if (rule.pattern === 'alternate') return offset % 2 === 0;
  return rule.weekdays.includes(weekdayOf(iso));
}

/** Dates from `from` to `to` (both included, never after `today`) that fit the rule, oldest first. */
export function datesInRange(from: string, to: string, rule: RepeatRule, today: string): string[] {
  if (!isIsoDate(from) || !isIsoDate(to)) return [];
  const last = Math.min(toDay(to), toDay(today));
  const out: string[] = [];
  for (let day = toDay(from); day <= last && out.length < MAX_REPEAT_VISITS; day += 1) {
    const iso = fromDay(day);
    if (matches(rule, day - toDay(from), iso)) out.push(iso);
  }
  return out;
}

/** The first `count` dates from `from` onward that fit the rule, stopping at `today`. */
export function datesForCount(from: string, count: number, rule: RepeatRule, today: string): string[] {
  if (!isIsoDate(from) || !Number.isFinite(count) || count < 1) return [];
  const want = Math.min(Math.floor(count), MAX_REPEAT_VISITS);
  const start = toDay(from);
  const last = toDay(today);
  const out: string[] = [];
  for (let day = start; day <= last && out.length < want; day += 1) {
    const iso = fromDay(day);
    if (matches(rule, day - start, iso)) out.push(iso);
  }
  return out;
}

/** `iso` moved by `n` days (negative = earlier). */
export function addDaysIso(iso: string, n: number): string {
  return fromDay(toDay(iso) + n);
}

/** The first day of `iso`'s month, moved by `n` months. */
export function monthStartOf(iso: string, n = 0): string {
  const [y, m] = iso.split('-').map(Number);
  const idx = y * 12 + (m - 1) + n;
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

/** The last day of `iso`'s month. */
export function monthEndOf(iso: string): string {
  return addDaysIso(monthStartOf(iso, 1), -1);
}

/** Days in `iso`'s month. */
export function daysInMonthOf(iso: string): number {
  return Number(monthEndOf(iso).slice(8, 10));
}

/** Monday = 0 … Sunday = 6, for laying a month out from Monday. */
export function mondayIndexOf(iso: string): number {
  return (weekdayOf(iso) + 6) % 7;
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: string, b: string): number {
  return toDay(b) - toDay(a);
}
