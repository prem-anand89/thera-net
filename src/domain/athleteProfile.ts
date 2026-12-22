/**
 * The patient's athlete profile and date of birth (spec: docs/superpowers/plans/2026-12-09-sports-acl-spec.md §5).
 *
 * Stored on the patient (`patients.athlete_profile`, a typed object checked by the database, and
 * `patients.date_of_birth`), so one profile serves every episode. The front desk sets sport, level and position in
 * the patient form; the physio sets the rest in the assessment (later step). Any level, Recreational included,
 * unlocks the Sport pack.
 */

export const SPORT_LEVELS = ['recreational', 'club', 'state', 'national', 'professional'] as const;
export type SportLevel = (typeof SPORT_LEVELS)[number];
export const SPORT_LEVEL_LABELS: Record<SportLevel, string> = {
  recreational: 'Recreational',
  club: 'Club',
  state: 'State',
  national: 'National',
  professional: 'Professional',
};

export const SEASON_PHASES = ['off_season', 'pre_season', 'in_season', 'post_season'] as const;
export type SeasonPhase = (typeof SEASON_PHASES)[number];

export const LEG_DOMINANCE = ['right', 'left', 'both'] as const;
export type LegDominance = (typeof LEG_DOMINANCE)[number];

/** Suggestions only; the sport is free text. */
export const SPORT_SUGGESTIONS = [
  'Athletics',
  'Badminton',
  'Basketball',
  'Cricket',
  'Cycling',
  'Football',
  'Gym / strength',
  'Hockey',
  'Kabaddi',
  'Running',
  'Swimming',
  'Tennis',
  'Volleyball',
] as const;

export const SPORT_MAX_LENGTH = 60;
export const POSITION_MAX_LENGTH = 60;

export interface AthleteProfile {
  sport: string;
  level: SportLevel;
  position?: string;
  seasonPhase?: SeasonPhase;
  legDominance?: LegDominance;
  targetEvent?: { name: string; date?: string };
  /** For torque per kg (Nm/kg) from hand-held dynamometry. */
  shankLengthCm?: number;
  sessionsPerWeek?: number;
  hoursPerWeek?: number;
  matchesPerMonth?: number;
}

/** The three fields the patient form edits; the rest are kept as they are. */
export interface AthleteFormFields {
  sport: string;
  level: SportLevel | '';
  position: string;
}

/**
 * The profile to save from the patient form (More details → Sport & training). A blank sport means no profile; a sport
 * with no level chosen counts as Recreational. Fields the form does not show are carried over from `existing`.
 */
export function athleteProfileFromForm(form: AthleteFormFields, existing?: AthleteProfile | null): AthleteProfile | null {
  const sport = form.sport.trim().slice(0, SPORT_MAX_LENGTH);
  if (!sport) return null;
  const position = form.position.trim().slice(0, POSITION_MAX_LENGTH);
  const { position: _oldPosition, ...rest } = existing ?? ({} as Partial<AthleteProfile>);
  void _oldPosition;
  return { ...rest, sport, level: form.level || 'recreational', ...(position ? { position } : {}) };
}

/** True when two profiles hold the same values (key order ignored). */
export function sameAthleteProfile(a: AthleteProfile | null | undefined, b: AthleteProfile | null | undefined): boolean {
  return stableJson(a ?? null) === stableJson(b ?? null);
}

function stableJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  const entries = Object.entries(v as Record<string, unknown>)
    .filter(([, x]) => x !== undefined)
    .sort(([x], [y]) => x.localeCompare(y));
  return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${stableJson(x)}`).join(',')}}`;
}

/** "Football · State · Winger". */
export function athleteLine(profile: AthleteProfile): string {
  return [profile.sport, SPORT_LEVEL_LABELS[profile.level], profile.position].filter(Boolean).join(' · ');
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whole years from a date of birth (YYYY-MM-DD) to `today` (YYYY-MM-DD); null when either is invalid or in the future. */
export function ageFromDateOfBirth(dateOfBirth: string | null | undefined, today: string): number | null {
  const b = dateOfBirth ? ISO_DATE.exec(dateOfBirth) : null;
  const t = ISO_DATE.exec(today);
  if (!b || !t) return null;
  const [by, bm, bd] = [Number(b[1]), Number(b[2]), Number(b[3])];
  const [ty, tm, td] = [Number(t[1]), Number(t[2]), Number(t[3])];
  if (!validDate(by, bm, bd)) return null;
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age >= 0 && age <= 150 ? age : null;
}

function validDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Local calendar date of `now` as YYYY-MM-DD. */
export function localDateStr(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/**
 * The age to show: from the date of birth when one is recorded (never goes stale), else the typed age.
 * `today` defaults to the device's date; pass the clinic's date where it is at hand.
 */
export function patientAge(
  patient: { age?: number | null; dateOfBirth?: string | null } | null | undefined,
  today: string = localDateStr()
): number | null {
  if (!patient) return null;
  return ageFromDateOfBirth(patient.dateOfBirth, today) ?? patient.age ?? null;
}

/** Ranges the database accepts (athlete_profile_is_valid); the editor checks the same ones before saving. */
export const ATHLETE_NUMBER_RANGES = {
  shankLengthCm: { min: 15, max: 80, label: 'Shank length' },
  sessionsPerWeek: { min: 0, max: 28, label: 'Sessions per week' },
  hoursPerWeek: { min: 0, max: 80, label: 'Hours per week' },
  matchesPerMonth: { min: 0, max: 60, label: 'Matches per month' },
} as const;
export type AthleteNumberKey = keyof typeof ATHLETE_NUMBER_RANGES;
export const TARGET_EVENT_NAME_MAX = 80;

/** Blank means "not set" (value undefined, no error); otherwise a finite number inside the range, or an error message. */
export function parseAthleteNumber(key: AthleteNumberKey, text: string): { value?: number; error?: string } {
  const t = text.trim();
  if (!t) return {};
  const { min, max, label } = ATHLETE_NUMBER_RANGES[key];
  const n = Number(t);
  if (!Number.isFinite(n) || n < min || n > max) return { error: `${label} must be between ${min} and ${max}.` };
  return { value: n };
}
