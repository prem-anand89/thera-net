import { addDays, toLocalDateStr } from '@/domain/schedule';
import { formatDateDMY } from '@/domain/fiscalYear';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import type { AdminClinic } from '@/services/platformAdminService';
import { ago, nextStep, overLimits, STEP_LABELS } from './clinicStage';

/** Why a clinic is on the owner's to-do list. Only clinics that use TheraNet: one nobody uses is there only on a day set for it. */
export type TodoGroup = 'money' | 'again' | 'grow' | 'slow';
export const TODO_GROUPS: [TodoGroup, string][] = [
  ['money', 'Requests and plans ending'],
  ['again', 'Follow up today'],
  ['grow', 'May need a bigger plan'],
  ['slow', 'Using it less than usual'],
];

const EMAIL_STATES: Record<string, string> = {
  waiting: 'Email being sent', failing: 'Email not sent yet', sent: 'Emailed', delivered: 'Email delivered', opened: 'Email opened',
  delayed: 'Email delayed', bounced: 'Email bounced', blocked: 'Email blocked', spam: 'Email marked as spam',
};

/** The last message to a clinic. WhatsApp is "opened": what was sent there is not known. */
export function lastContact(c: AdminClinic): { at: string; text: string; failed: boolean } | null {
  const email = c.activity?.email ?? null;
  const whatsapp = c.activity?.whatsappAt ?? null;
  if (whatsapp && (!email || whatsapp > email.at)) return { at: whatsapp, text: 'WhatsApp opened', failed: false };
  return email && { at: email.at, text: EMAIL_STATES[email.state] ?? 'Emailed', failed: ['bounced', 'blocked', 'spam', 'failing'].includes(email.state) };
}
export const contactLine = (c: AdminClinic, now: number): string => {
  const last = lastContact(c);
  return last ? `${last.text} ${ago(last.at, now)}` : 'Not contacted yet';
};

const todayOf = (now: number) => toLocalDateStr(new Date(now));
/** At 80% of the month's visits: the same point at which the clinic is told. */
const nearVisitLimit = (c: AdminClinic) => c.visitCap !== null && c.visitsThisMonth >= c.visitCap * 0.8;
/** Under half of the week before, when that was a busy one. */
const slowing = (c: AdminClinic) => (c.activity?.visitsWeekBefore ?? 0) >= 8 && c.activity!.visitsWeek * 2 < c.activity!.visitsWeekBefore;

function why(c: AdminClinic, now: number): { group: TodoGroup; line: string } | null {
  const asked = c.requests[0];
  if (asked) return { group: 'money', line: `Requested ${c.requests.map((r) => PLAN_TIER_LABELS[r.tier]).join(' and ')}${asked.billing ? `, ${asked.billing}` : ''}, ${ago(asked.createdAt, now)}` };
  if (c.mark === 'normal' && c.daysLeft !== null && c.daysLeft <= 7) {
    return { group: 'money', line: c.daysLeft < 0 ? `${PLAN_TIER_LABELS[c.tier]} ended ${formatDateDMY(c.paidUntil!)}` : c.daysLeft === 0 ? 'Plan ends today' : `Plan ends in ${c.daysLeft} ${c.daysLeft === 1 ? 'day' : 'days'}` };
  }
  const a = c.activity;
  // A day set by itself only keeps a clinic off the list; one the owner picked is a reason of its own.
  if (a?.followUpOn && !a.followUpAuto && a.followUpOn <= todayOf(now)) {
    const step = c.visits === 0 ? nextStep(c) : null;
    return { group: 'again', line: step ? `${STEP_LABELS[step]}, joined ${ago(c.joinedAt, now)}` : `Last visit ${ago(c.lastVisitSavedAt, now)}` };
  }
  if (c.visits > 0) {
    const plan = PLAN_TIER_LABELS[c.tier];
    const over = overLimits(c);
    if (over.length > 0) return { group: 'grow', line: `${plan}, at its limit: ${over.join(', ')}` };
    if (nearVisitLimit(c)) return { group: 'grow', line: `${plan}, ${c.visitsThisMonth} of ${c.visitCap} visits used this month` };
  }
  if (a && a.planLooks > 0 && c.tier !== 'clinic_plus') return { group: 'grow', line: `${PLAN_TIER_LABELS[c.tier]}, looked at the plans ${ago(a.planLookedAt, now)}` };
  if (slowing(c)) return { group: 'slow', line: `${a!.visitsWeek} ${a!.visitsWeek === 1 ? 'visit' : 'visits'} in the last 7 days, ${a!.visitsWeekBefore} in the 7 before` };
  return null;
}

/** What the owner could do for this clinic today; null when nothing, or when a later day is set and nothing new has come since. */
export function todo(c: AdminClinic, now: number): { group: TodoGroup; line: string } | null {
  if (c.mark === 'test' || c.quiet?.archived) return null;
  const reason = why(c, now);
  const later = c.activity?.followUpOn ? c.activity.followUpOn > todayOf(now) : false;
  if (!reason || !later) return reason;
  const since = Date.parse(c.activity?.followUpSetAt ?? '') || 0;
  const ends = c.mark === 'normal' && c.paidUntil ? Date.parse(`${c.paidUntil}T00:00:00`) : null;
  const news = [
    ...c.requests.map((r) => Date.parse(r.createdAt)),
    ...(c.activity?.planLookedAt ? [Date.parse(c.activity.planLookedAt)] : []),
    // Its last week has begun, or the plan has run out.
    ...(ends === null ? [] : [ends - 7 * 86_400_000, ends + 86_400_000]),
  ];
  return news.some((at) => at > since && at <= now) ? reason : null;
}

/** When a clinic comes back after a message: three days for a request, the day before its plan ends, otherwise a week. */
export function comesBackOn(c: AdminClinic, now: number): string {
  const days = c.requests.length > 0 ? 3 : c.mark === 'normal' && c.daysLeft !== null && c.daysLeft >= 0 && c.daysLeft <= 7 ? Math.max(1, c.daysLeft - 1) : 7;
  return addDays(todayOf(now), days);
}

/** "Using it now" within a quarter of an hour. */
const NOW_MINUTES = 15;
/** Clinics used since midnight, the latest first. */
export function inUseToday(clinics: AdminClinic[], now: number): AdminClinic[] {
  return clinics
    .filter((c) => c.mark !== 'test' && c.activity?.lastUsedAt && toLocalDateStr(new Date(c.activity.lastUsedAt)) === todayOf(now))
    .sort((a, b) => b.activity!.lastUsedAt!.localeCompare(a.activity!.lastUsedAt!));
}
export function usedLine(at: string, now: number): { text: string; live: boolean } {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (minutes < NOW_MINUTES) return { text: 'Using it now', live: true };
  return { text: minutes < 60 ? `Last used ${minutes} min ago` : `Last used ${Math.round(minutes / 60)} h ago`, live: false };
}
