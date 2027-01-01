import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startingPlanNumbers } from '@/test/planNumbers';
import { setPlanNumbers } from './planNumbers';
import { askedTier, planAdds, planChoices, planOffer, priceLines } from './planOffer';
import { tierIncludes, type PlanFeature } from './plans';

const early = { earlyAccess: true };
const other = { earlyAccess: false };

describe('askedTier: the plan that answers what was tapped', () => {
  it('a feature is answered by the first plan that has it', () => {
    expect(askedTier({ feature: 'booking' }, 'lite')).toBe('solo');
    expect(askedTier({ feature: 'teamPay' }, 'solo')).toBe('clinic');
    expect(askedTier({ feature: 'hr' }, 'lite')).toBe('clinic_plus');
  });

  it('a feature the plan already has, or a limit no plan raises, has no answer', () => {
    expect(askedTier({ feature: 'booking' }, 'solo')).toBeNull();
    expect(askedTier({ limit: 'therapists' }, 'clinic_plus')).toBeNull();
  });

  it('a used-up limit is answered by the next plan with more of it', () => {
    expect(askedTier({ limit: 'visitsPerMonth' }, 'lite')).toBe('solo');
    expect(askedTier({ limit: 'therapists' }, 'lite')).toBe('clinic');
    expect(askedTier({ limit: 'therapists' }, 'clinic')).toBe('clinic_plus');
  });

  it('a plan by name, only when it is bigger', () => {
    expect(askedTier({ tier: 'clinic' }, 'solo')).toBe('clinic');
    expect(askedTier({ tier: 'solo' }, 'solo')).toBeNull();
  });
});

describe('planAdds: what a bigger plan has that this one does not', () => {
  it('lists numbers first, then features, from the same tables the limits use', () => {
    expect(planAdds('solo', 'clinic', early)).toEqual([
      '5 therapists',
      '3 office logins',
      'Unlimited front desk logins',
      'Therapist pay and payslips',
      'Inpatient',
    ]);
    expect(planAdds('clinic', 'clinic_plus', early)).toEqual([
      '10 therapists',
      '5 office logins',
      'A manager login for daily running',
      'Leave and attendance, with unpaid leave carried into payslips',
      'Clinic expenses and monthly profit',
    ]);
  });

  it('leaves out what this clinic cannot open yet', () => {
    expect(planAdds('lite', 'solo', early)).toContain('Sports');
    expect(planAdds('lite', 'solo', early)).toContain('Unlimited exercises and home programs');
    expect(planAdds('lite', 'solo', other)).not.toContain('Sports');
    expect(planAdds('lite', 'solo', other)).not.toContain('Unlimited exercises and home programs');
    expect(planAdds('solo', 'clinic', other)).not.toContain('Inpatient');
  });
});

describe('planOffer: what the sheet says', () => {
  it('three short lines for every feature', () => {
    const features = ['invoicing', 'notePrinting', 'fascial', 'booking', 'sports', 'revenueSplit', 'inpatient', 'teamPay', 'hr'] satisfies PlanFeature[];
    for (const feature of features) {
      expect(tierIncludes('lite', feature)).toBe(false);
      const offer = planOffer({ feature }, 'lite', early)!;
      expect(offer.lines, feature).toHaveLength(3);
    }
  });

  it('says where the request came from, and does not repeat the feature under "also"', () => {
    const offer = planOffer({ feature: 'booking' }, 'lite', other)!;
    expect(offer).toMatchObject({ tier: 'solo', source: 'locked', feature: 'booking' });
    expect(offer.also).toContain('Unlimited visits');
    expect(offer.also).not.toContain('Online booking');
  });

  it('does not repeat a feature that is listed line by line', () => {
    const offer = planOffer({ feature: 'hr' }, 'clinic', other)!;
    expect(offer.also).toEqual(['10 therapists', '5 office logins']);
  });

  it('for a limit, the limit itself comes first', () => {
    const offer = planOffer({ limit: 'visitsPerMonth' }, 'lite', other)!;
    expect(offer).toMatchObject({ tier: 'solo', source: 'limit', feature: 'visitsPerMonth' });
    expect(offer.lines[0]).toBe('Unlimited visits');
    expect(offer.lines).toHaveLength(3);
    expect(offer.also).not.toContain('Unlimited visits');
  });

  it('a whole plan lists everything it adds', () => {
    const offer = planOffer({ tier: 'clinic' }, 'solo', early)!;
    expect(offer).toMatchObject({ source: 'account', feature: null, also: [] });
    expect(offer.lines).toEqual(planAdds('solo', 'clinic', early));
  });
});

describe('prices (agreed 25 Dec 2026)', () => {
  it('follows the numbers the owner has set, and shows none while they are not known', () => {
    const n = startingPlanNumbers();
    try {
      setPlanNumbers({ ...n, launchUntil: null, plans: { ...n.plans, solo: { ...n.plans.solo, monthlyPaise: 49900, yearlyPerMonthPaise: 39900 } } });
      expect(priceLines('solo', { currencyCode: 'INR' }, '2030-01-01')).toEqual({ monthly: '₹499 a month', yearly: 'or ₹399 a month, paid once a year (₹4,788)' });
      setPlanNumbers(null);
      expect(priceLines('solo', { currencyCode: 'INR' }, '2026-12-25')).toBeNull();
    } finally {
      setPlanNumbers(n);
    }
  });

  it('always shows the yearly total beside its monthly figure', () => {
    expect(priceLines('clinic', { currencyCode: 'INR' }, '2026-12-25')).toEqual({
      monthly: '₹1,299 a month',
      yearly: 'or ₹999 a month, paid once a year (₹11,988)',
    });
  });

  it('stops offering the launch price after its last day', () => {
    expect(priceLines('solo', { currencyCode: 'INR' }, '2027-06-30')?.yearly).not.toBeNull();
    expect(priceLines('solo', { currencyCode: 'INR' }, '2027-07-01')).toEqual({ monthly: '₹399 a month', yearly: null });
  });

  it('shows no price to a clinic that does not work in rupees', () => {
    expect(priceLines('solo', { currencyCode: 'AED' }, '2026-12-25')).toBeNull();
  });
});

describe('planChoices: every bigger plan side by side', () => {
  const clinic = { earlyAccess: false, currencyCode: 'INR' };
  const numbers = startingPlanNumbers();
  beforeEach(() => setPlanNumbers(numbers));
  afterEach(() => setPlanNumbers(null));

  it('lists the bigger plans, each with what it adds to the one before', () => {
    const all = planChoices('lite', 1, clinic, '2027-01-01');
    expect(all.map((c) => c.tier)).toEqual(['solo', 'clinic', 'clinic_plus']);
    expect(all[1].adds).toEqual(planAdds('solo', 'clinic', clinic));
    expect(planChoices('clinic_plus', 1, clinic, '2027-01-01')).toEqual([]);
  });

  it('marks the smallest one that holds the clinic’s therapists', () => {
    const fits = (therapists: number) => planChoices('lite', therapists, clinic, '2027-01-01').filter((c) => c.fits).map((c) => c.tier);
    expect(fits(1)).toEqual(['solo']);
    expect(fits(numbers.plans.solo.therapists! + 1)).toEqual(['clinic']);
  });

  it('a year is twelve of its months, and is not offered after its last day', () => {
    setPlanNumbers({ ...numbers, launchUntil: '2027-03-31' });
    const [first] = planChoices('lite', 1, clinic, '2027-03-31');
    expect(first.yearly).toEqual({ perMonthPaise: numbers.plans.solo.yearlyPerMonthPaise, totalPaise: numbers.plans.solo.yearlyPerMonthPaise! * 12 });
    expect(planChoices('lite', 1, clinic, '2027-04-01')[0].yearly).toBeNull();
  });

  it('shows no price to a clinic that bills in another currency', () => {
    expect(planChoices('lite', 1, { ...clinic, currencyCode: 'USD' }, '2027-01-01').every((c) => !c.yearly && !c.monthly)).toBe(true);
  });
});
