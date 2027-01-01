import { clinicCurrencyCode } from './clinicRegion';
import { featureOpenToClinic, type EarlyAccessClinic } from './earlyAccess';
import { formatAmount } from './money';
import { planNumbers, tierLimits, type TierLimits } from './planNumbers';
import { hasMore, limitOf, minimumTierFor, nextTierWithMore, peopleLabel, tierIncludes, tierRank, tiersAbove, type PlanFeature } from './plans';
import type { PlanTier } from './types';

/**
 * What the "what you get" sheet says (`PlanSheet`), and what Account says the next plan adds. The words are here; which
 * plan has what comes from `plans.ts`, so the two cannot disagree.
 */

/** What someone tapped: a feature their plan does not have, a limit that is used up, or a plan by name. */
export type PlanAsk = { feature: PlanFeature } | { limit: keyof TierLimits } | { tier: PlanTier };
export type PaidTier = Exclude<PlanTier, 'lite'>;
/** How someone wants to pay, when the website link said so. */
export type PlanBilling = 'yearly' | 'monthly';

/** `listed`: the feature goes into a plan's list as its three lines, because one name would undersell it. */
const FEATURES: Record<PlanFeature, { name: string; lines: [string, string, string]; listed?: true }> = {
  invoicing: { name: 'Bills and receipts', lines: ['Numbered bills for visits and packages', 'Print, save as PDF or send on WhatsApp', 'See what is paid and what is still due'] },
  notePrinting: { name: 'Printing notes', lines: ['Print a note or save it as a PDF', 'Session log and insurer packet', 'A summary to give the patient'] },
  fascial: { name: 'Fascial Manipulation', lines: ['Segments, movement and palpation grids in your notes', 'Sequences suggested from your grades', 'A log of the segments treated at each visit'] },
  booking: { name: 'Online booking', lines: ['Your own booking link to share', 'Patients ask for a time, you confirm it', 'Your open days and hours are respected'] },
  sports: { name: 'Sports', lines: ['ACL pathway inside your notes', 'Sport tests with side to side results', 'A report to print for the athlete'] },
  revenueSplit: { name: 'Partner revenue share', lines: ['Share visit revenue with a hospital or centre', 'Each side’s share worked out for every visit', 'A monthly settlement to agree on'] },
  teamPay: { name: 'Therapist pay and payslips', lines: ['Each therapist’s pay worked out from their visits', 'Lock a month once it is agreed', 'Payslips to print or share'] },
  inpatient: { name: 'Inpatient', lines: ['Admit and discharge patients', 'Ward rounds for the day', 'One bill for the whole stay'] },
  hr: { name: 'Leave, attendance, expenses and profit', lines: ['A manager login for daily running', 'Leave and attendance, with unpaid leave carried into payslips', 'Clinic expenses and monthly profit'], listed: true },
};

/** What a plan is for, said first wherever the plan is offered. Only where the list alone does not make it clear. */
export const PLAN_HEADLINES: Partial<Record<PlanTier, string>> = { clinic_plus: 'Run your clinic without being there' };

/** How a feature is named in a plan's list: one name, or its three lines. */
export const featureListNames = (feature: PlanFeature): string[] => (FEATURES[feature].listed ? FEATURES[feature].lines : [FEATURES[feature].name]);

const TESTED_FIRST = ['sports', 'inpatient'] as const;
const openToClinic = (feature: PlanFeature, clinic: EarlyAccessClinic) =>
  (TESTED_FIRST as readonly PlanFeature[]).includes(feature) ? featureOpenToClinic(feature as (typeof TESTED_FIRST)[number], clinic) : true;

/** Every feature `can` says yes to that this clinic can open, by name: what Account lists as included. */
export function includedFeatures(can: (feature: PlanFeature) => boolean, clinic: EarlyAccessClinic): string[] {
  return (Object.keys(FEATURES) as PlanFeature[]).filter((f) => can(f) && openToClinic(f, clinic)).flatMap(featureListNames);
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One limit of a plan in words: "5 therapists", "Unlimited visits". Only for a plan whose limits are known (`hasMore`). */
function limitLine(tier: PlanTier, limit: keyof TierLimits): string {
  const n = limitOf(tierLimits(tier)!, limit);
  switch (limit) {
    case 'therapists':
    case 'frontDesk':
    case 'otherLogins':
      return sentence(peopleLabel(limit, n));
    case 'visitsPerMonth':
      return n === null ? 'Unlimited visits' : `${n} visits a month`;
    case 'exercises':
    case 'activePrograms':
      return n === null ? 'Unlimited exercises and home programs' : `${n} ${limit === 'exercises' ? 'exercises' : 'active home programs'}`;
  }
}

/** What `to` has that `from` does not: numbers first, then features. Leaves out what this clinic cannot open yet. */
export function planAdds(from: PlanTier, to: PlanTier, clinic: EarlyAccessClinic): string[] {
  const limits = (['therapists', 'otherLogins', 'frontDesk', 'visitsPerMonth', 'exercises'] as const).filter(
    (l) => hasMore(from, to, l) && (l !== 'exercises' || featureOpenToClinic('exercises', clinic))
  );
  const features = (Object.keys(FEATURES) as PlanFeature[]).filter((f) => !tierIncludes(from, f) && tierIncludes(to, f) && openToClinic(f, clinic));
  return [...limits.map((l) => limitLine(to, l)), ...features.flatMap(featureListNames)];
}

/** The plan that answers what was tapped, or null when the clinic has it already or no plan has more. */
export function askedTier(ask: PlanAsk, current: PlanTier): PaidTier | null {
  const tier = 'feature' in ask ? minimumTierFor(ask.feature) : 'limit' in ask ? nextTierWithMore(current, ask.limit) : ask.tier;
  return tier && tier !== 'lite' && tierRank(tier) > tierRank(current) ? tier : null;
}

export interface PlanOffer {
  tier: PaidTier;
  /** The name of the feature tapped; null for a limit or a whole plan. */
  featureName: string | null;
  lines: string[];
  /** What else the plan adds. */
  also: string[];
  /** For the request: where it came from and what was tapped. */
  source: 'locked' | 'limit' | 'account' | 'signup';
  feature: string | null;
}

export function planOffer(ask: PlanAsk, current: PlanTier, clinic: EarlyAccessClinic): PlanOffer | null {
  const tier = askedTier(ask, current);
  if (!tier) return null;
  const all = planAdds(current, tier, clinic);
  if ('feature' in ask) {
    const { name, lines } = FEATURES[ask.feature];
    return { tier, featureName: name, lines, also: all.filter((a) => !featureListNames(ask.feature).includes(a)), source: 'locked', feature: ask.feature };
  }
  if ('limit' in ask) {
    const first = limitLine(tier, ask.limit);
    const rest = all.filter((a) => a !== first);
    return { tier, featureName: null, lines: [first, ...rest.slice(0, 2)], also: rest.slice(2), source: 'limit', feature: ask.limit };
  }
  return { tier, featureName: null, lines: all, also: [], source: 'account', feature: null };
}

export interface PlanChoice {
  tier: PaidTier;
  adds: string[];
  /** Per month, and what is paid at once; null where no price can be shown (not in rupees, not known, or no such price now). */
  monthly: { perMonthPaise: number; totalPaise: number } | null;
  yearly: { perMonthPaise: number; totalPaise: number } | null;
  /** The smallest one with room for the therapists the clinic has. */
  fits: boolean;
}

/** Every plan bigger than the present one, smallest first, each with what it adds to the one before it. */
export function planChoices(current: PlanTier, therapists: number, clinic: EarlyAccessClinic & { currencyCode?: string | null }, today: string): PlanChoice[] {
  const numbers = planNumbers();
  const bigger = tiersAbove(current) as PaidTier[];
  const rupees = clinicCurrencyCode(clinic) === 'INR';
  const fitting = bigger.find((t) => {
    const max = tierLimits(t)?.therapists;
    return max === null || (max !== undefined && max >= therapists);
  });
  return bigger.map((tier, i) => {
    const price = rupees ? numbers?.plans[tier] : undefined;
    const monthly = price?.monthlyPaise ?? null;
    const yearly = numbers && (numbers.launchUntil === null || today <= numbers.launchUntil) ? (price?.yearlyPerMonthPaise ?? null) : null;
    return {
      tier,
      adds: planAdds(i === 0 ? current : bigger[i - 1], tier, clinic),
      monthly: monthly === null ? null : { perMonthPaise: monthly, totalPaise: monthly },
      yearly: yearly === null ? null : { perMonthPaise: yearly, totalPaise: yearly * 12 },
      fits: tier === fitting,
    };
  });
}

/** The price in words; null for a clinic that does not work in rupees (plan prices exist only in rupees), and while prices are not known. */
export function priceLines(tier: PaidTier, clinic: { currencyCode?: string | null }, today: string): { monthly: string; yearly: string | null } | null {
  const numbers = planNumbers();
  if (!numbers || clinicCurrencyCode(clinic) !== 'INR') return null;
  const { monthlyPaise, yearlyPerMonthPaise } = numbers.plans[tier];
  if (monthlyPaise === null) return null;
  return {
    monthly: `${formatAmount(monthlyPaise)} a month`,
    yearly:
      yearlyPerMonthPaise !== null && (numbers.launchUntil === null || today <= numbers.launchUntil)
        ? `or ${formatAmount(yearlyPerMonthPaise)} a month, paid once a year (${formatAmount(yearlyPerMonthPaise * 12)})`
        : null,
  };
}
