/**
 * Partial history dates (owner, 2026-11-27): a year, a year and month, or a full date, stored as
 * `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. The picker links Year and "≈ N yrs ago", offers a month list and a
 * day box that only accepts days the month has, and refuses anything after today. `today` is the
 * clinic's date (`clinicToday(clinic)`, `YYYY-MM-DD`), never the device's.
 */

export interface PartialDateParts {
  year: string;
  /** `01`–`12`, or '' */
  month: string;
  /** `01`–`31`, or '' */
  day: string;
}

const ISO_PARTIAL = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/;

export function parsePartialDate(iso?: string): PartialDateParts {
  const m = ISO_PARTIAL.exec((iso ?? '').trim());
  if (!m) return { year: '', month: '', day: '' };
  return { year: m[1]!, month: m[2] ?? '', day: m[3] ?? '' };
}

/** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`; undefined until the year has four digits. A day needs a month. */
export function buildPartialDate(parts: PartialDateParts): string | undefined {
  const y = parts.year.trim();
  if (!/^\d{4}$/.test(y)) return undefined;
  if (!parts.month) return y;
  const mm = parts.month.padStart(2, '0');
  if (!parts.day) return `${y}-${mm}`;
  return `${y}-${mm}-${parts.day.padStart(2, '0')}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function todayParts(today: string): { y: number; m: number; d: number } {
  const [y, m, d] = today.split('-').map(Number);
  return { y: y!, m: m!, d: d! };
}

/** Whole years between the year and today's year ("≈ N yrs ago"); null for a year that is not four digits. */
export function yearsAgoFromYear(year: string, today: string): number | null {
  if (!/^\d{4}$/.test(year)) return null;
  return todayParts(today).y - Number(year);
}

/** The year for "≈ N yrs ago"; null for a negative or non-numeric N. */
export function yearFromYearsAgo(yearsAgo: string, today: string): string | null {
  if (!/^\d{1,3}$/.test(yearsAgo.trim())) return null;
  const y = todayParts(today).y - Number(yearsAgo);
  return y >= 1900 ? String(y) : null;
}

/**
 * Why a date cannot be saved, or null when it can. Checked at the precision given: a year after this
 * year, a month after this month, a day after today, a day the month does not have, a year before 1900.
 */
export function partialDateProblem(parts: PartialDateParts, today: string): string | null {
  if (!/^\d{4}$/.test(parts.year)) return null;
  const t = todayParts(today);
  const y = Number(parts.year);
  if (y < 1900) return 'Year must be 1900 or later';
  if (y > t.y) return "That's after today";
  if (!parts.month) return null;
  const m = Number(parts.month);
  if (y === t.y && m > t.m) return "That's after today";
  if (!parts.day) return null;
  const d = Number(parts.day);
  if (d < 1 || d > daysInMonth(y, m)) return `That month has ${daysInMonth(y, m)} days`;
  if (y === t.y && m === t.m && d > t.d) return "That's after today";
  return null;
}
