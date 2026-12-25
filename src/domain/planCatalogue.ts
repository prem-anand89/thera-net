import { featureOpenToClinic, type EarlyFeature } from './earlyAccess';
import { CLINIC_MODULES } from './modules';
import { LAUNCH_PRICE_UNTIL, PLAN_HEADLINES, PLAN_PRICES, featureListNames } from './planOffer';
import { PLAN_FEATURES, PLAN_TIER_LABELS, TIER_LIMITS, minimumTierFor, tierRank } from './plans';
import type { PlanTier } from './types';

/**
 * The plan list the website reads (`public/plans.json`, served at `/plans.json`): names, prices, limits, features and
 * modules, from the same tables the app uses. `planCatalogue.test.ts` fails when the file is out of date and says how to
 * refresh it. The limit on admin and therapist logins is left out: it is a safety limit, not something to sell.
 */
const PLAN_FOR: Record<PlanTier, string> = {
  lite: 'Trying it out',
  solo: 'One therapist',
  clinic: 'A small team',
  clinic_plus: PLAN_HEADLINES.clinic_plus!,
};

/** Rows of the plan table that are not a `PlanFeature`. */
const ALWAYS = ['Patients, schedule and payments', 'Full MSK assessment, session notes and safety checks'];
const TEAM_PERFORMANCE = 'Compare therapists’ performance';

const EARLY_FEATURES: readonly EarlyFeature[] = ['sports', 'exercises', 'inpatient'];
/** Still being tested, so the website says "Coming soon". */
const comingSoon = (feature: string) =>
  EARLY_FEATURES.some((f) => f === feature && !featureOpenToClinic(f, { earlyAccess: false }));

export function planCatalogue() {
  const rupees = (paise: number) => paise / 100;
  return {
    version: 1,
    currency: 'INR',
    launchPriceUntil: LAUNCH_PRICE_UNTIL,
    /** Smallest first; each has everything before it. `null` = unlimited. */
    plans: (Object.keys(PLAN_TIER_LABELS) as PlanTier[]).map((code) => {
      const { therapists, frontDesk, visitsPerMonth, exercises, activePrograms } = TIER_LIMITS[code];
      const price = code === 'lite' ? null : PLAN_PRICES[code];
      return {
        code,
        name: PLAN_TIER_LABELS[code],
        for: PLAN_FOR[code],
        limits: { therapists, frontDeskLogins: frontDesk, visitsPerMonth, exercises, activeHomePrograms: activePrograms },
        price: price && {
          monthly: rupees(price.monthlyPaise),
          yearlyPerMonth: rupees(price.yearlyPerMonthPaise),
          yearlyTotal: rupees(price.yearlyPerMonthPaise * 12),
        },
      };
    }),
    /** `startsAt`: the smallest plan that has it. */
    features: [
      ...ALWAYS.map((name) => ({ name, startsAt: 'lite' as PlanTier, comingSoon: false })),
      ...PLAN_FEATURES.flatMap((f) => featureListNames(f).map((name) => ({ name, startsAt: minimumTierFor(f), comingSoon: comingSoon(f) }))),
      { name: TEAM_PERFORMANCE, startsAt: 'clinic' as PlanTier, comingSoon: false },
    ].sort((a, b) => tierRank(a.startsAt) - tierRank(b.startsAt)),
    modules: CLINIC_MODULES.map((m) => ({
      name: m.name,
      description: m.description,
      startsAt: m.feature ? minimumTierFor(m.feature) : ('lite' as PlanTier),
      comingSoon: m.early !== null && comingSoon(m.early),
    })),
  };
}
