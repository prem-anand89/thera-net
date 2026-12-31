/** Fiscal-year helpers. Indian clinics typically run April→March (fyStartMonth = 4); configurable per clinic. */

export interface FiscalYear {
  /** Calendar year the FY starts in, e.g. 2026 for FY 26-27 */
  startYear: number;
  /** Two-digit label used in invoice numbers and reports, e.g. "26-27" */
  label: string;
}

function two(n: number): string {
  return String(n % 100).padStart(2, '0');
}

export function fiscalYearOf(date: Date | string, fyStartMonth = 4): FiscalYear {
  const d = typeof date === 'string' ? new Date(`${date.slice(0, 10)}T00:00:00`) : date;
  const startYear = d.getMonth() + 1 >= fyStartMonth ? d.getFullYear() : d.getFullYear() - 1;
  return { startYear, label: `${two(startYear)}-${two(startYear + 1)}` };
}

export interface FyMonth {
  year: number;
  /** 1-12 */
  month: number;
}

/** The 12 calendar months of a fiscal year, in FY order (e.g. Apr 2026 … Mar 2027). */
export function monthsOfFiscalYear(startYear: number, fyStartMonth = 4): FyMonth[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m0 = fyStartMonth - 1 + i;
    return { year: startYear + Math.floor(m0 / 12), month: (m0 % 12) + 1 };
  });
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function monthName(month: number): string {
  return MONTH_NAMES[month - 1];
}

/** First/last ISO dates (yyyy-mm-dd) of a calendar month, for visit_date range filters. */
export function monthDateRange({ year, month }: FyMonth): { from: string; to: string } {
  const from = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const to = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { from, to };
}

/** The prior calendar month's range, clipped to the same number of elapsed
 *  days as `today` is into `current`'s month — a fair "apples to apples"
 *  comparison for month-to-date figures (e.g. today is the 8th of the
 *  current month -> the prior month's 1st through its 8th, or its last day
 *  if the prior month is shorter). */
export function pacingMonthDateRange(current: FyMonth, today: Date): { from: string; to: string } {
  const elapsedDays = today.getFullYear() === current.year && today.getMonth() + 1 === current.month ? today.getDate() : new Date(current.year, current.month, 0).getDate();
  const priorMonth0 = current.month - 1 === 0 ? 12 : current.month - 1;
  const priorYear = current.month - 1 === 0 ? current.year - 1 : current.year;
  const priorLastDay = new Date(priorYear, priorMonth0, 0).getDate();
  const day = Math.min(elapsedDays, priorLastDay);
  const from = `${priorYear}-${String(priorMonth0).padStart(2, '0')}-01`;
  const to = `${priorYear}-${String(priorMonth0).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { from, to };
}

/** Linear end-of-month projection from a month-to-date total: the daily
 *  average so far, extrapolated across the whole month. Only a reasonable
 *  fit for smooth/cumulative metrics (revenue, visit counts) — not for
 *  ratios (an average, a rate) or lumpy/event-driven counts, which the
 *  caller should exclude rather than project. */
export function projectMonthly(valueSoFar: number, dayOfMonth: number, daysInMonth: number): number {
  if (dayOfMonth <= 0) return 0;
  return (valueSoFar / dayOfMonth) * daysInMonth;
}

/** First/last ISO dates spanning a whole fiscal year — the `from` of its
 *  first month through the `to` of its last, for filters where "no specific
 *  month picked" should mean "the whole selected FY," not "no filter." */
export function fiscalYearDateRange(startYear: number, fyStartMonth = 4): { from: string; to: string } {
  const months = monthsOfFiscalYear(startYear, fyStartMonth);
  return {
    from: monthDateRange(months[0]).from,
    to: monthDateRange(months[months.length - 1]).to,
  };
}

/** Year-to-date: the selected FY's start through `asOf` (defaults to
 *  today) — a "YTD" filter option, distinct from `fiscalYearDateRange`'s
 *  full 12-month span. `asOf` before the FY's own start (picking a future
 *  FY) clamps `to` to the FY's first day rather than returning a range
 *  that ends before it begins. */
export function fiscalYearToDateRange(
  startYear: number,
  fyStartMonth = 4,
  asOf: Date = new Date()
): { from: string; to: string } {
  const { from } = fiscalYearDateRange(startYear, fyStartMonth);
  const today = `${asOf.getFullYear()}-${String(asOf.getMonth() + 1).padStart(2, '0')}-${String(asOf.getDate()).padStart(2, '0')}`;
  return { from, to: today > from ? today : from };
}

/** ISO date (or timestamp) to display format, e.g. "2026-07-05" -> "05/07/26".
 *  Reserved for dates that can meaningfully be a different year from
 *  today — "last visit"/"first seen" stats, a stale package's start date,
 *  historical import rows, and the like — everywhere else prefer the
 *  shorter `formatDateDM`. */
export function formatDateDMY(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}/${y.slice(2)}`;
}

/** ISO date (or timestamp) to display format without the year, e.g.
 *  "2026-07-05" -> "05/07" — the default for dates that are always close
 *  to "now" in context (a visit row, an invoice's issue date, a printed
 *  document's date), where the year is redundant and just eats space. */
export function formatDateDM(isoDate: string): string {
  const [, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}`;
}

/** Like `formatDateDM`, but a date from another year says so: "05/07" this year, "5 Jul 2025" for last year's. */
export function formatDateDMOrYear(isoDate: string, today: Date = new Date()): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d || y === today.getFullYear()) return formatDateDM(isoDate);
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).slice(0, 3);
  return `${d} ${month} ${y}`;
}

/** First/last ISO dates of the Monday–Sunday calendar week containing `asOf`. */
export function currentWeekRange(asOf: Date = new Date()): { from: string; to: string } {
  const d = new Date(asOf.getFullYear(), asOf.getMonth(), asOf.getDate());
  // getDay(): 0=Sun..6=Sat; shift so Monday is the start of the week.
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const iso = (x: Date) =>
    `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  return { from: iso(monday), to: iso(sunday) };
}
