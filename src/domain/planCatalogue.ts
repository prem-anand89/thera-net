import { featureOpenToClinic, type EarlyFeature } from './earlyAccess';
import { CLINIC_MODULES } from './modules';
import { PLAN_HEADLINES, featureListNames } from './planOffer';
import { PLAN_FEATURES, PLAN_TIER_LABELS, minimumTierFor, tierRank } from './plans';
import type { PlanTier } from './types';

/**
 * What the website's plan list says in words: names, features and modules, from the same tables the app uses. Written to
 * `supabase/functions/_shared/planWords.ts`, because the `plans` function cannot import the app; `planCatalogue.test.ts`
 * fails when that file is out of date and says how to refresh it.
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

/** The words of the list. The numbers are added by the `plans` function (`_shared/planList.ts`). */
export function planWords() {
  return {
    plans: (Object.keys(PLAN_TIER_LABELS) as PlanTier[]).map((code) => ({ code, name: PLAN_TIER_LABELS[code], for: PLAN_FOR[code] })),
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
