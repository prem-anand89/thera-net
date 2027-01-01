import { toLocalDateStr } from '@/domain/schedule';
import type { AdminClinic } from '@/services/platformAdminService';

const DAY = 86_400_000;
/** Joined this long ago with no visit yet = stuck. */
export const STUCK_AFTER_DAYS = 3;
/** No visit saved for this long = quiet. */
export const QUIET_AFTER_DAYS = 14;

export type ClinicStage = 'new' | 'stuck' | 'inUse' | 'quiet';
export const STAGE_LABELS: Record<ClinicStage, string> = { new: 'New', stuck: 'Not started', inUse: 'Active', quiet: 'Inactive' };

/** Whole days since; null when it never happened. */
export const daysSince = (at: string | null, now: number): number | null => (at === null ? null : Math.floor((now - Date.parse(at)) / DAY));

/** The calendar day of a moment, on the owner's own clock (YYYY-MM-DD). */
export const dayOf = (at: string): string => toLocalDateStr(new Date(at));
/** Calendar days since: last night is 1, even a few hours ago. */
export const calendarDaysSince = (at: string, now: number): number => Math.round((Date.parse(`${toLocalDateStr(new Date(now))}T00:00:00Z`) - Date.parse(`${dayOf(at)}T00:00:00Z`)) / DAY);

/** "today", "yesterday" or "5 days ago", by the calendar. */
export const ago = (at: string | null, now: number): string => {
  if (at === null) return 'never';
  const d = calendarDaysSince(at, now);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};

/** Where a clinic is, from what it has saved. The one place these words are decided. */
export function clinicStage(c: Pick<AdminClinic, 'joinedAt' | 'visits' | 'lastVisitSavedAt'>, now: number): ClinicStage {
  if (c.visits > 0) return (daysSince(c.lastVisitSavedAt, now) ?? Infinity) < QUIET_AFTER_DAYS ? 'inUse' : 'quiet';
  const joined = daysSince(c.joinedAt, now);
  return joined !== null && joined < STUCK_AFTER_DAYS ? 'new' : 'stuck';
}

/** The first thing a clinic has not done yet; null once it has five visits. */
export function nextStep(c: Pick<AdminClinic, 'services' | 'patients' | 'visits'>): 'services' | 'patient' | 'visit' | 'moreVisits' | null {
  if (c.services === 0) return 'services';
  if (c.patients === 0) return 'patient';
  if (c.visits === 0) return 'visit';
  return c.visits < 5 ? 'moreVisits' : null;
}
export const STEP_LABELS = { services: 'No services yet', patient: 'No patients yet', visit: 'No visits yet', moreVisits: 'Under 5 visits' } as const;

const above = (used: number, max: number | null) => max !== null && used > max;
/** What the clinic has more of than its plan allows. At the visit limit counts too: the next visit is refused. */
export function overLimits(c: Pick<AdminClinic, 'therapists' | 'maxTherapists' | 'frontDesk' | 'maxFrontDesk' | 'officeLogins' | 'maxOfficeLogins' | 'visitsThisMonth' | 'visitCap'>): string[] {
  return [
    above(c.therapists, c.maxTherapists) && `${c.therapists} therapists of ${c.maxTherapists}`,
    above(c.frontDesk, c.maxFrontDesk) && `${c.frontDesk} front desk logins of ${c.maxFrontDesk}`,
    above(c.officeLogins, c.maxOfficeLogins) && `${c.officeLogins} office logins of ${c.maxOfficeLogins}`,
    c.visitCap !== null && c.visitsThisMonth >= c.visitCap && `${c.visitsThisMonth} visits of ${c.visitCap} this month`,
  ].filter((x): x is string => Boolean(x));
}

export type ClinicFilter = 'all' | 'asked' | 'stuck' | 'quiet' | 'ending' | 'over' | 'test' | 'unused' | 'archived';
export const FILTER_LABELS: Record<ClinicFilter, string> = {
  all: 'All', asked: 'Plan requested', stuck: 'Not started', quiet: 'Inactive', ending: 'Plan ending', over: 'Over limit', test: 'Test clinics', unused: 'Never used', archived: 'Archived',
};

/** A day (YYYY-MM-DD) that has come. */
export const dayHasCome = (day: string, now: number): boolean => Date.parse(`${day}T00:00:00`) <= now;

/** Test clinics, and archived ones, are only in their own filter, so they never count anywhere else. Free ones have no plan that ends. */
export function matchesFilter(c: AdminClinic, filter: ClinicFilter, now: number): boolean {
  if (filter === 'test' || c.mark === 'test') return filter === 'test' && c.mark === 'test';
  if (filter === 'archived' || c.quiet?.archived) return filter === 'archived' && Boolean(c.quiet?.archived);
  switch (filter) {
    case 'all': return true;
    case 'asked': return c.requests.length > 0;
    case 'stuck': return clinicStage(c, now) === 'stuck';
    case 'quiet': return clinicStage(c, now) === 'quiet';
    case 'ending': return c.mark === 'normal' && c.daysLeft !== null && c.daysLeft <= 7;
    case 'over': return overLimits(c).length > 0;
    case 'unused': return Boolean(c.quiet?.canWarn || c.quiet?.warningWaiting || c.quiet?.deleteFrom);
  }
}

/** Why the owner should look at this clinic: `asked`, or the reason in words; null when nothing does. Test clinics never do. */
export function attention(c: AdminClinic, now: number = Date.now()): string | null {
  if (c.mark === 'test' || c.quiet?.archived) return null;
  if (c.requests.length > 0) return 'asked';
  const over = overLimits(c);
  if (over.length > 0) return `Over limit: ${over.join(', ')}`;
  if (c.mark === 'normal' && c.daysLeft !== null && c.daysLeft <= 7) return c.daysLeft < 0 ? 'Plan has ended' : c.daysLeft === 0 ? 'Plan ends today' : `Plan ends in ${c.daysLeft} ${c.daysLeft === 1 ? 'day' : 'days'}`;
  if (c.quiet?.canWarn) return 'Never used in 3 months';
  if (c.quiet?.deleteFrom && dayHasCome(c.quiet.deleteFrom, now)) return 'Warned, and can be deleted';
  return null;
}
/** Requests first, then anything else that needs a look, then the most recently used. */
export function byAttention(a: AdminClinic, b: AdminClinic): number {
  const rank = (c: AdminClinic) => (attention(c) === 'asked' ? 0 : attention(c) ? 1 : 2);
  return rank(a) - rank(b) || (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? '') || a.name.localeCompare(b.name);
}

/** Who really pays: a payment that is still running. Being on a paid plan is not enough, as plans are also given. */
export type PayGroup = 'paying' | 'notPaying' | 'starter' | 'complimentary';
export const PAY_LABELS: Record<PayGroup, string> = { paying: 'Paying', notPaying: 'Unpaid plan', starter: 'Starter', complimentary: 'Complimentary' };
export function payGroup(c: Pick<AdminClinic, 'tier' | 'daysLeft' | 'mark'>): PayGroup {
  if (c.mark === 'free') return 'complimentary';
  if (c.tier === 'lite') return 'starter';
  return c.daysLeft !== null && c.daysLeft >= 0 ? 'paying' : 'notPaying';
}

/** The one list of groups on the Clinics tab. */
export type ClinicGroup = ClinicFilter | PayGroup | 'active' | 'new';
export const GROUP_LABELS: Record<ClinicGroup, string> = { ...FILTER_LABELS, ...PAY_LABELS, all: 'All clinics', active: STAGE_LABELS.inUse, new: STAGE_LABELS.new };
export const GROUPS: ClinicGroup[] = ['all', 'asked', 'ending', 'over', 'new', 'active', 'stuck', 'quiet', 'unused', 'paying', 'notPaying', 'complimentary', 'starter', 'archived', 'test'];
const isPayGroup = (g: ClinicGroup): g is PayGroup => g in PAY_LABELS;
export const inGroup = (c: AdminClinic, g: ClinicGroup, now: number): boolean =>
  isPayGroup(g) ? matchesFilter(c, 'all', now) && payGroup(c) === g
    : g === 'active' || g === 'new' ? matchesFilter(c, 'all', now) && clinicStage(c, now) === (g === 'new' ? 'new' : 'inUse')
    : matchesFilter(c, g, now);

export type ClinicSort = 'needs' | 'newest' | 'busiest' | 'contact' | 'name';
export const SORT_LABELS: Record<ClinicSort, string> = { needs: 'Needs attention first', newest: 'Newest first', busiest: 'Most visits first', contact: 'Contacted longest ago', name: 'By name' };
const lastSpoke = (c: AdminClinic) => [c.activity?.whatsappAt ?? '', c.activity?.email?.at ?? ''].sort()[1];
export const SORTS: Record<ClinicSort, (a: AdminClinic, b: AdminClinic) => number> = {
  needs: byAttention,
  newest: (a, b) => (b.joinedAt ?? '').localeCompare(a.joinedAt ?? ''),
  busiest: (a, b) => b.visitsThisMonth - a.visitsThisMonth || a.name.localeCompare(b.name),
  // Never contacted comes first.
  contact: (a, b) => lastSpoke(a).localeCompare(lastSpoke(b)) || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name),
};

export function matchesSearch(c: Pick<AdminClinic, 'name' | 'phone' | 'contactEmail' | 'contactName'>, text: string): boolean {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return [c.name, c.contactEmail, c.contactName].some((v) => v?.toLowerCase().includes(q)) || (digits.length >= 4 && Boolean(c.phone?.replace(/\D/g, '').includes(digits)));
}
