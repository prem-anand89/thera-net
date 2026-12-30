/**
 * Time helpers for the pathway: weeks since surgery (month-only dates are approximate) and the
 * age-based time note before RTS testing (spec 6.1). All dates are clinic dates, YYYY-MM-DD.
 */

const FULL = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;

function utcDays(iso: string): number | null {
  const m = FULL.exec(iso);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const back = new Date(t);
  // Reject impossible dates such as 2026-02-31.
  if (back.getUTCMonth() !== Number(m[2]) - 1) return null;
  return Math.floor(t / 86_400_000);
}

export function daysBetween(fromIso: string, toIso: string): number | null {
  const a = utcDays(fromIso);
  const b = utcDays(toIso);
  return a === null || b === null ? null : b - a;
}

export interface ParsedSurgeryDate {
  /** Full date used for arithmetic; month-only dates become the 15th. */
  date: string;
  approximate: boolean;
}

/** `YYYY-MM-DD` as is; `YYYY-MM` becomes the 15th and is marked approximate; anything else null. */
export function parseSurgeryDate(
  input: string | undefined | null,
  options: { monthOnlyDay?: '01' | '15' } = {},
): ParsedSurgeryDate | null {
  if (!input) return null;
  const s = input.trim();
  if (FULL.test(s)) return utcDays(s) === null ? null : { date: s, approximate: false };
  const m = MONTH.exec(s);
  if (m) {
    const month = Number(m[2]);
    if (month < 1 || month > 12) return null;
    return { date: `${m[1]}-${m[2]}-${options.monthOnlyDay ?? '15'}`, approximate: true };
  }
  return null;
}

export interface WeeksSince {
  /** Whole weeks; negative before surgery. */
  weeks: number;
  /** Months, one decimal (30.44-day months). */
  months: number;
  approximate: boolean;
}

export function weeksSinceSurgery(surgeryDate: string | undefined | null, onDate: string): WeeksSince | null {
  const parsed = parseSurgeryDate(surgeryDate);
  if (!parsed) return null;
  const days = daysBetween(parsed.date, onDate);
  if (days === null) return null;
  return {
    weeks: Math.floor(days / 7),
    months: Math.round((days / 30.44) * 10) / 10,
    approximate: parsed.approximate,
  };
}

/** A clinic date moved by whole days (YYYY-MM-DD in, YYYY-MM-DD out). */
export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export type TimeNoteLevel = 'none' | 'soft' | 'strong';
export interface TimeNote {
  level: TimeNoteLevel;
  text: string;
}

/**
 * Time note before RTS testing. Never a block. Under 20 gets a stronger amber note recommending
 * 9 to 12 months and all criteria; 20 and over gets a soft note. `floorMonths` is the config's
 * floor (9 primary, 12 revision, null non-op: no floor).
 */
export function rtsTimeNote(
  ageYears: number | null | undefined,
  monthsSinceSurgery: number | null,
  floorMonths: number | null,
): TimeNote {
  if (floorMonths === null) {
    return { level: 'none', text: 'Managed without surgery: rehab usually takes more than 6 months, and longer for pivoting and cutting sports. The criteria decide.' };
  }
  const early = monthsSinceSurgery !== null && monthsSinceSurgery < floorMonths;
  const young = typeof ageYears === 'number' && ageYears < 20;
  if (young) {
    return {
      level: 'strong',
      text:
        `Under 20: returning to sport earlier than ${floorMonths} months carries a higher re-injury risk. ` +
        `Aim for 9 to 12 months and meet all criteria.` +
        (early ? ` Currently ${monthsSinceSurgery} months after surgery.` : ''),
    };
  }
  return {
    level: early ? 'soft' : 'none',
    text: early
      ? `About ${floorMonths} months after surgery is the usual earliest point for return to sport; criteria decide.`
      : `Past ${floorMonths} months; criteria decide.`,
  };
}

/** Soft early-milestone notes (spec 6.2). Returns the note when the milestone is being tried early. */
export const EARLY_MILESTONES = {
  running: { weeks: 12, label: 'Return to running is usually considered from about 12 weeks.' },
  hops: { weeks: 12, label: 'Hops and plyometrics are usually started from about 12 to 16 weeks.' },
  cutting: { weeks: 22, label: 'Cutting and change of direction usually start from about 5 to 6 months.' },
} as const;

export function earlyMilestoneNote(
  kind: keyof typeof EARLY_MILESTONES,
  weeksSince: number | null,
): string | null {
  if (weeksSince === null) return null;
  const e = EARLY_MILESTONES[kind];
  return weeksSince < e.weeks ? e.label : null;
}
