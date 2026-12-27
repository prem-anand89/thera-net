/**
 * The plan list for the website: the words from the app (`planWords.ts`, generated) and the numbers the owner has set
 * (`plan_numbers()` in the database). Pure, so the app's tests can read it.
 */
interface TierNumbers {
  monthlyPaise: number | null;
  yearlyPerMonthPaise: number | null;
  therapists: number | null;
  frontDesk: number | null;
  otherLogins: number;
  visitsPerMonth: number | null;
  exercises: number | null;
  activePrograms: number | null;
}
export interface ListNumbers {
  launchUntil: string | null;
  extraClinicPercent: number;
  plans: Record<string, TierNumbers>;
}
interface Words {
  plans: { code: string; name: string; for: string }[];
  features: unknown[];
  modules: unknown[];
}

/** Throws when a plan has no numbers: no list is better than half of one. `officeLogins`: admins and managers who do not treat patients; a therapist's login is included. */
export function planList(words: Words, numbers: ListNumbers) {
  const rupees = (paise: number) => paise / 100;
  return {
    version: 1,
    currency: 'INR',
    launchPriceUntil: numbers.launchUntil,
    /** What every clinic after a person's first pays of the price. */
    extraClinicPercent: numbers.extraClinicPercent,
    /** Smallest first; each has everything before it. `null` = unlimited. */
    plans: words.plans.map((plan) => {
      const n = numbers.plans[plan.code];
      if (!n) throw new Error(`No numbers for ${plan.code}`);
      return {
        ...plan,
        limits: { therapists: n.therapists, officeLogins: n.therapists === null ? null : Math.max(0, n.otherLogins - n.therapists), frontDeskLogins: n.frontDesk, visitsPerMonth: n.visitsPerMonth, exercises: n.exercises, activeHomePrograms: n.activePrograms },
        price:
          n.monthlyPaise === null
            ? null
            : {
                monthly: rupees(n.monthlyPaise),
                yearlyPerMonth: n.yearlyPerMonthPaise === null ? null : rupees(n.yearlyPerMonthPaise),
                yearlyTotal: n.yearlyPerMonthPaise === null ? null : rupees(n.yearlyPerMonthPaise * 12),
              },
      };
    }),
    features: words.features,
    modules: words.modules,
  };
}
