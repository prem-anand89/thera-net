import { describe, expect, it } from 'vitest';
import { startingPlanNumbers } from '@/test/planNumbers';
import { planList } from '../../supabase/functions/_shared/planList';
import { planWords } from './planCatalogue';

const list = (change = (n: ReturnType<typeof startingPlanNumbers>) => n) => planList(planWords(), change(startingPlanNumbers()));

/** Out of date? Run `npx vitest run src/domain/planCatalogue.test.ts -u`, commit the file and deploy the `plans` function. */
describe('the plan list for the website', () => {
  it('has the words the app uses now', async () => {
    const file = `// Generated from src/domain/planCatalogue.ts. Do not edit: see planCatalogue.test.ts.\nexport const PLAN_WORDS = ${JSON.stringify(planWords(), null, 2)};\n`;
    await expect(file).toMatchFileSnapshot('../../supabase/functions/_shared/planWords.ts');
  });

  it('takes its prices and limits from the numbers, and the yearly total is twelve of its monthly figure', () => {
    expect(list().plans.map((p) => p.price)).toEqual([
      null,
      { monthly: 399, yearlyPerMonth: 299, yearlyTotal: 3588 },
      { monthly: 1299, yearlyPerMonth: 999, yearlyTotal: 11988 },
      { monthly: 2099, yearlyPerMonth: 1599, yearlyTotal: 19188 },
    ]);
    const changed = list((n) => ({ ...n, launchUntil: null, plans: { ...n.plans, solo: { ...n.plans.solo, monthlyPaise: 49900, yearlyPerMonthPaise: null, therapists: 2 } } }));
    expect(changed.launchPriceUntil).toBeNull();
    expect(changed.plans[1]).toMatchObject({ price: { monthly: 499, yearlyPerMonth: null, yearlyTotal: null }, limits: { therapists: 2 } });
  });

  it('gives the three numbers of people, each person counted once', () => {
    expect(list().plans.map((p) => [p.limits.therapists, p.limits.officeLogins, p.limits.frontDeskLogins])).toEqual([[1, 1, 0], [1, 1, 1], [5, 3, null], [10, 5, null]]);
  });

  it('is never made with a plan missing', () => {
    expect(() => list((n) => ({ ...n, plans: { ...n.plans, clinic: undefined as never } }))).toThrow('No numbers for clinic');
  });

  it('marks what is still being tested, and never mentions the safety limit on logins', () => {
    const w = planWords();
    expect(w.features.filter((f) => f.comingSoon).map((f) => f.name)).toEqual(['Sports', 'Inpatient']);
    expect(w.modules.filter((m) => m.comingSoon).map((m) => m.name)).toEqual(['Sports', 'Exercises', 'Inpatient']);
    expect(JSON.stringify(list())).not.toMatch(/therapist logins|otherLogins/i);
  });
});
