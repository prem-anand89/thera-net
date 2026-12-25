import { describe, expect, it } from 'vitest';
import { planCatalogue } from './planCatalogue';

/** Out of date? Run `npx vitest run src/domain/planCatalogue.test.ts -u` and commit `public/plans.json`. */
describe('the plan list for the website', () => {
  it('public/plans.json is what the app says now', async () => {
    await expect(`${JSON.stringify(planCatalogue(), null, 2)}\n`).toMatchFileSnapshot('../../public/plans.json');
  });

  it('has the agreed prices, and the yearly total is twelve of its monthly figure', () => {
    expect(planCatalogue().plans.map((p) => p.price)).toEqual([
      null,
      { monthly: 399, yearlyPerMonth: 299, yearlyTotal: 3588 },
      { monthly: 1299, yearlyPerMonth: 999, yearlyTotal: 11988 },
      { monthly: 2099, yearlyPerMonth: 1599, yearlyTotal: 19188 },
    ]);
  });

  it('marks what is still being tested, and never mentions the safety limit on logins', () => {
    const c = planCatalogue();
    expect(c.features.filter((f) => f.comingSoon).map((f) => f.name)).toEqual(['Sports', 'Inpatient']);
    expect(c.modules.filter((m) => m.comingSoon).map((m) => m.name)).toEqual(['Sports', 'Exercises', 'Inpatient']);
    expect(JSON.stringify(c)).not.toMatch(/therapist logins|otherLogins/i);
  });
});
