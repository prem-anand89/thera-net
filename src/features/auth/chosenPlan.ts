import { tierRank } from '@/domain/plans';
import type { PaidTier, PlanBilling } from '@/domain/planOffer';
import type { PlanTier, UUID } from '@/domain/types';
import { db } from '@/lib/db';
import { planRequestService } from '@/services/planRequestService';

/**
 * The plan someone tapped on the website (`/?signup=1&plan=solo`, optionally `&billing=yearly` or `monthly`), kept until their first clinic exists and then sent as
 * an upgrade request. Every clinic starts on Starter, so choosing Starter is the same as choosing nothing.
 *
 * It is kept on this device, which covers Google sign-up, and in the account's own data at email sign-up
 * (`chosen_plan`, `chosen_billing`), which covers confirming the email on another device.
 */
const KEY = 'theranet:chosen-plan';
/** Long enough to find the confirmation email; short enough not to be taken for the next person on a shared device. */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

let openSignup = false;

const paidTier = (code: unknown): PaidTier | null => (code === 'solo' || code === 'clinic' || code === 'clinic_plus' ? code : null);
const billingOf = (value: unknown): PlanBilling | null => (value === 'yearly' || value === 'monthly' ? value : null);

/** Reads the website's link. Call once at start-up, before the router redirects `/` and drops the query. */
export function captureSignupLink(search: string = window.location.search): void {
  const params = new URLSearchParams(search);
  if (params.get('signup') !== '1') return;
  openSignup = true;
  const plan = paidTier(params.get('plan'));
  const billing = billingOf(params.get('billing'));
  try {
    // The newest link wins, including one that names no paid plan.
    if (plan) localStorage.setItem(KEY, JSON.stringify({ plan, at: Date.now(), ...(billing ? { billing } : {}) }));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: sign-up still works, only the choice is lost.
  }
}

/** True when this page was opened by a sign-up link, until `signupLinkUsed`. */
export const openedForSignup = (): boolean => openSignup;
/** The sign-up form has been shown, so a later sign-out in the same tab shows Sign in as usual. */
export const signupLinkUsed = (): void => {
  openSignup = false;
};

function savedChoice(): { plan: PaidTier; billing: PlanBilling | null } | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { plan?: unknown; at?: unknown; billing?: unknown } | null;
    if (!saved || typeof saved.at !== 'number' || Date.now() - saved.at > KEEP_MS) return null;
    const plan = paidTier(saved.plan);
    return plan && { plan, billing: billingOf(saved.billing) };
  } catch {
    return null;
  }
}
export const chosenPlan = (): PaidTier | null => savedChoice()?.plan ?? null;

/** The choice as it is kept with the account at email sign-up; null when there is none. */
export function chosenPlanAccountData(): { chosen_plan: PaidTier; chosen_billing?: PlanBilling } | null {
  const choice = savedChoice();
  return choice && { chosen_plan: choice.plan, ...(choice.billing ? { chosen_billing: choice.billing } : {}) };
}

const noteKey = (clinicId: UUID) => `chosenPlan:${clinicId}`;

/**
 * Sends the chosen plan as an upgrade request for a clinic that was just created, and returns the request's id. Never
 * throws: the clinic matters more.
 * `accountData` is the signed-in account's `user_metadata`.
 */
export async function requestChosenPlan(clinic: { id: UUID; name: string }, accountData?: { chosen_plan?: unknown; chosen_billing?: unknown } | null): Promise<UUID | null> {
  const kept = savedChoice();
  // Plan and billing come from the same place, so a newer link is never paired with an older answer.
  const tier = kept ? kept.plan : paidTier(accountData?.chosen_plan);
  const billing = kept ? kept.billing : billingOf(accountData?.chosen_billing);
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
  if (!tier) return null;
  try {
    const id = await planRequestService.send(clinic, { tier, source: 'signup', feature: null, billing });
    await db.meta.put({ key: noteKey(clinic.id), value: `${tier}:${billing ?? ''}:${id}` });
    return id;
  } catch (e) {
    console.error('Could not send the chosen plan:', e);
    return null;
  }
}

/** What Workspace says about the plan chosen at sign-up: null once dismissed, or once the clinic has it. */
export async function chosenPlanToMention(clinicId: UUID, current: PlanTier): Promise<{ tier: PaidTier; billing: PlanBilling | null; requestId: UUID | null } | null> {
  // "solo:yearly:<request id>". Notes kept by older versions end after the plan or the billing.
  const [plan, billing, requestId] = String((await db.meta.get(noteKey(clinicId)))?.value ?? '').split(':');
  const tier = paidTier(plan);
  return tier && tierRank(tier) > tierRank(current) ? { tier, billing: billingOf(billing), requestId: requestId || null } : null;
}
export const dismissChosenPlan = (clinicId: UUID) => db.meta.delete(noteKey(clinicId));
