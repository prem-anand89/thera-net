import type { PlanTier } from './types';

/**
 * What a plan switches on. Who may use a feature inside a clinic is `usePermissions`; whether a clinic with a partner
 * hospital shows partner sections is the clinic's own setting. Writing notes is never gated; `notePrinting` (print / save
 * as PDF of a note, session log or insurer packet) and starting Fascial Manipulation in a note (`fascial`) are.
 *
 * `tier_has_feature()` (migration 20270109110000) holds the same ticks for the server; `planLimits.parity.test.ts`
 * keeps the two equal. `fascial` is the one tick only the app checks: notes are saved whatever they hold.
 */
export type PlanFeature = 'invoicing' | 'notePrinting' | 'fascial' | 'booking' | 'sports' | 'revenueSplit' | 'inpatient' | 'teamPay' | 'hr';

/**
 * Each plan includes everything before it. Solo adds bills, printing, online booking, Fascial Manipulation, Sports and the partner
 * hospital's share (`revenueSplit`, with its settlement in Numbers › Payouts); Practice adds therapist pay, month lock and payslips
 * (`teamPay`) and inpatient; Practice Pro adds the HR module (`hr`: manager role, leave, attendance, expenses, monthly
 * profit; the clinic also has to switch it on). How many people and visits a plan has is a number: see `TIER_LIMITS`.
 */
const TIER_FEATURES: Record<PlanTier, Record<PlanFeature, boolean>> = {
  lite: { invoicing: false, notePrinting: false, fascial: false, booking: false, sports: false, revenueSplit: false, inpatient: false, teamPay: false, hr: false },
  solo: { invoicing: true, notePrinting: true, fascial: true, booking: true, sports: true, revenueSplit: true, inpatient: false, teamPay: false, hr: false },
  clinic: { invoicing: true, notePrinting: true, fascial: true, booking: true, sports: true, revenueSplit: true, inpatient: true, teamPay: true, hr: false },
  clinic_plus: { invoicing: true, notePrinting: true, fascial: true, booking: true, sports: true, revenueSplit: true, inpatient: true, teamPay: true, hr: true },
};

/**
 * What a tier includes in numbers. These are the DEFAULTS for a tier: a clinic's own `clinic_plans` row can differ
 * (a tuned clinic), and enforcement always reads the clinic's row, never this table. The SQL function
 * `plan_tier_defaults()` (migration 20270109100000) returns the same numbers; `planLimits.parity.test.ts` keeps the
 * two equal so the wording here and the limits on the server cannot drift apart. `null` = unlimited.
 */
export interface TierLimits {
  /** Active therapists (people who treat patients), with or without a login. */
  therapists: number;
  /** Front desk logins. */
  frontDesk: number | null;
  /** Every other login: admin, therapist, manager. A safety limit, so a second therapist is not added as an extra admin. */
  otherLogins: number;
  visitsPerMonth: number | null;
  /** HEP: library exercises the clinic can keep (not deleted). Mirrors `hep_tier_limits()` (HEP migration). */
  exercises: number | null;
  /** HEP: programs with status 'active' at once. Paused, ended and completed ones don't count. */
  activePrograms: number | null;
}
export const TIER_LIMITS: Record<PlanTier, TierLimits> = {
  lite: { therapists: 1, frontDesk: 0, otherLogins: 1, visitsPerMonth: 50, exercises: 10, activePrograms: 5 },
  solo: { therapists: 1, frontDesk: 2, otherLogins: 1, visitsPerMonth: null, exercises: null, activePrograms: null },
  clinic: { therapists: 5, frontDesk: null, otherLogins: 8, visitsPerMonth: null, exercises: null, activePrograms: null },
  clinic_plus: { therapists: 10, frontDesk: null, otherLogins: 15, visitsPerMonth: null, exercises: null, activePrograms: null },
};

export function tierIncludes(tier: PlanTier, feature: PlanFeature): boolean {
  return TIER_FEATURES[tier][feature];
}

export const PLAN_FEATURES = Object.keys(TIER_FEATURES.lite) as PlanFeature[];

/** The names people see. The stored codes never change. `plan_tier_label()` in SQL says the same. */
export const PLAN_TIER_LABELS: Record<PlanTier, string> = {
  lite: 'Starter',
  solo: 'Solo',
  clinic: 'Practice',
  clinic_plus: 'Practice Pro',
};

const TIER_ORDER: PlanTier[] = ['lite', 'solo', 'clinic', 'clinic_plus'];
/** 0 for the smallest plan, so two plans can be compared. */
export const tierRank = (tier: PlanTier): number => TIER_ORDER.indexOf(tier);
/** Every bigger plan, smallest first. */
export const tiersAbove = (tier: PlanTier): PlanTier[] => TIER_ORDER.slice(tierRank(tier) + 1);

/** `Infinity` for "unlimited", so tiers compare with plain numbers. */
const asNumber = (n: number | null) => (n === null ? Infinity : n);

/** The lowest tier above `tier` that includes more of `limit`. Null when nothing above has more. */
export function nextTierWithMore(tier: PlanTier, limit: keyof TierLimits): PlanTier | null {
  const current = asNumber(TIER_LIMITS[tier][limit]);
  return TIER_ORDER.slice(TIER_ORDER.indexOf(tier) + 1).find((t) => asNumber(TIER_LIMITS[t][limit]) > current) ?? null;
}

const PEOPLE_WORDS = { therapists: 'therapist', frontDesk: 'front desk login', otherLogins: 'login' } as const;
export type PeopleLimit = keyof typeof PEOPLE_WORDS;

/** "1 therapist", "2 front desk logins", "unlimited front desk logins" */
export function peopleLabel(limit: PeopleLimit, n: number | null): string {
  const word = PEOPLE_WORDS[limit];
  return n === null ? `unlimited ${word}s` : `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** "Practice includes 5 therapists", or '' when no bigger plan has more. */
export function moreOnNextPlan(tier: PlanTier, limit: PeopleLimit): string {
  const next = nextTierWithMore(tier, limit);
  return next ? `${PLAN_TIER_LABELS[next]} includes ${peopleLabel(limit, TIER_LIMITS[next][limit])}` : '';
}

/** One line for what a plan includes, from the numbers: "1 therapist · 2 front desk logins · unlimited visits". */
export function tierLimitsSummary(tier: PlanTier): string {
  const { therapists, frontDesk, visitsPerMonth } = TIER_LIMITS[tier];
  return [
    peopleLabel('therapists', therapists),
    ...(frontDesk === 0 ? [] : [peopleLabel('frontDesk', frontDesk)]),
    visitsPerMonth === null ? 'unlimited visits' : `${visitsPerMonth} visits a month`,
  ].join(' · ');
}

/** The lowest tier that includes `feature` — for "Included in Solo and
 *  above" style locked-section copy. Every feature is included by at least
 *  one tier (clinic_plus always has everything), so this never falls through. */
export function minimumTierFor(feature: PlanFeature): PlanTier {
  return TIER_ORDER.find((tier) => tierIncludes(tier, feature))!;
}

/** Where a feature starts, in words: "Solo and above", or just "Practice Pro" for the biggest plan. */
export function planAndAbove(feature: PlanFeature): string {
  const tier = minimumTierFor(feature);
  return tier === TIER_ORDER[TIER_ORDER.length - 1] ? PLAN_TIER_LABELS[tier] : `${PLAN_TIER_LABELS[tier]} and above`;
}

/**
 * [from, to] bounds (YYYY-MM-DD, both inclusive) for the calendar month
 * containing `now` — matches `visitCapPerMonth`'s "per month" and the
 * planned `check_visit_cap()` SQL function (Phase 2), so the client-side
 * count and the server boundary agree on what "this month" means.
 */
export function currentMonthRange(now = new Date()): { from: string; to: string } {
  const year = now.getFullYear();
  const month = now.getMonth();
  const pad = (n: number) => n.toString().padStart(2, '0');
  
  const from = `${year}-${pad(month + 1)}-01`;
  
  const toDate = new Date(year, month + 1, 0);
  const to = `${year}-${pad(month + 1)}-${pad(toDate.getDate())}`;
  
  return { from, to };
}

/** Share of the monthly visit cap at which the app starts warning. */
export const VISIT_CAP_WARN_AT = 0.8;

/** Visits a clinic can still log past its cap. The same number as `v_buffer` in `enforce_clinic_plan_on_visit_insert()`. */
export const VISIT_CAP_GRACE = 20;

/**
 * Where a clinic stands against its monthly visit cap: 'ok' (or no cap), 'near' from 80% of it, 'grace' once it is used
 * up but visits still save, 'reached' when the extra ones are used too and nothing more can be saved.
 */
export function visitCapStatus(used: number, cap: number | null): 'ok' | 'near' | 'grace' | 'reached' {
  if (cap == null || cap <= 0) return 'ok';
  if (used >= cap + VISIT_CAP_GRACE) return 'reached';
  if (used >= cap) return 'grace';
  return used >= Math.ceil(cap * VISIT_CAP_WARN_AT) ? 'near' : 'ok';
}
