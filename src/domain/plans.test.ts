import { startingPlanNumbers } from '@/test/planNumbers';
import { officeLogins, readPlanNumbers, setPlanNumbers, tierLimits } from './planNumbers';
import { describe, expect, it } from 'vitest';
import {
  PLAN_TIER_LABELS,
  currentMonthRange,
  minimumTierFor,
  moreOnNextPlan,
  nextTierWithMore,
  planAndAbove,
  tierIncludes,
  tierLimitsSummary,
  visitCapStatus,
  type PlanFeature,
} from './plans';
import type { PlanTier } from './types';

const TIERS: PlanTier[] = ['lite', 'solo', 'clinic', 'clinic_plus'];

/** The plan table agreed on 25 Dec 2026: the tier each feature starts at. */
const STARTS_AT: Record<PlanFeature, PlanTier> = {
  invoicing: 'solo',
  notePrinting: 'solo',
  fascial: 'solo',
  booking: 'solo',
  sports: 'solo',
  revenueSplit: 'solo',
  inpatient: 'clinic',
  teamPay: 'clinic',
  hr: 'clinic_plus',
};

describe('which plan includes which feature', () => {
  for (const [feature, start] of Object.entries(STARTS_AT) as [PlanFeature, PlanTier][]) {
    it(`${feature} starts at ${start} and stays on every bigger plan`, () => {
      expect(TIERS.map((t) => tierIncludes(t, feature))).toEqual(TIERS.map((_, i) => i >= TIERS.indexOf(start)));
      expect(minimumTierFor(feature)).toBe(start);
    });
  }

  it('says where a feature starts in words', () => {
    expect(planAndAbove('booking')).toBe('Solo and above');
    expect(planAndAbove('inpatient')).toBe('Practice and above');
    expect(planAndAbove('hr')).toBe('Practice Pro');
  });
});

describe('PLAN_TIER_LABELS', () => {
  it('uses the names people see', () => {
    expect(TIERS.map((t) => PLAN_TIER_LABELS[t])).toEqual(['Starter', 'Solo', 'Practice', 'Practice Pro']);
  });
});

describe('currentMonthRange', () => {
  it('spans the first to the last day of the given month', () => {
    expect(currentMonthRange(new Date('2026-02-15T12:00:00Z'))).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('handles a 31-day month', () => {
    expect(currentMonthRange(new Date('2026-01-01T12:00:00Z'))).toEqual({ from: '2026-01-01', to: '2026-01-31' });
  });

  it('handles a leap-year February', () => {
    expect(currentMonthRange(new Date('2028-02-01T12:00:00Z'))).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});

describe('visitCapStatus', () => {
  it('is ok with no cap or well under it', () => {
    expect(visitCapStatus(500, null)).toBe('ok');
    expect(visitCapStatus(39, 50)).toBe('ok');
  });
  it('warns from 80%, allows 20 more past the cap, then stops', () => {
    expect([40, 49].map((n) => visitCapStatus(n, 50))).toEqual(['near', 'near']);
    expect([50, 69].map((n) => visitCapStatus(n, 50))).toEqual(['grace', 'grace']);
    expect([70, 71].map((n) => visitCapStatus(n, 50))).toEqual(['reached', 'reached']);
  });
});

const limits = (t: PlanTier) => tierLimits(t)!;
describe('plan limits and their helpers', () => {
  it('has the agreed numbers', () => {
    const row = (t: PlanTier) => [limits(t).therapists, limits(t).frontDesk, limits(t).otherLogins, limits(t).visitsPerMonth, limits(t).exercises, limits(t).activePrograms];
    expect(row('lite')).toEqual([1, 0, 2, 50, 10, 5]);
    expect(row('solo')).toEqual([1, 1, 2, null, null, null]);
    expect(row('clinic')).toEqual([5, null, 8, null, null, null]);
    expect(row('clinic_plus')).toEqual([10, null, 15, null, null, null]);
  });

  it('counts everyone once: the office logins are the logins left after the therapists', () => {
    expect(TIERS.map((t) => officeLogins(limits(t)))).toEqual([1, 1, 3, 5]);
    expect(officeLogins({ therapists: 10, otherLogins: 100 })).toBe(90); // set by hand for one clinic
    expect(officeLogins({ therapists: null, otherLogins: 4 })).toBeNull();
    expect(nextTierWithMore('lite', 'otherLogins')).toBe('clinic');
  });

  it('summarises a tier from the numbers', () => {
    expect(tierLimitsSummary('lite')).toBe('1 therapist · 1 office login · 50 visits a month');
    expect(tierLimitsSummary('solo')).toBe('1 therapist · 1 office login · 1 front desk login · unlimited visits');
    expect(tierLimitsSummary('clinic')).toBe('5 therapists · 3 office logins · unlimited front desk logins · unlimited visits');
  });

  it('finds the next tier that includes more of something', () => {
    expect(nextTierWithMore('lite', 'therapists')).toBe('clinic'); // Solo also has 1
    expect(nextTierWithMore('lite', 'visitsPerMonth')).toBe('solo');
    expect(nextTierWithMore('solo', 'frontDesk')).toBe('clinic'); // unlimited
    expect(nextTierWithMore('clinic', 'visitsPerMonth')).toBeNull();
    expect(nextTierWithMore('clinic_plus', 'therapists')).toBeNull();
  });

  it('words what the next plan adds', () => {
    expect(moreOnNextPlan('lite', 'frontDesk')).toBe('Solo includes 1 front desk login');
    expect(moreOnNextPlan('solo', 'frontDesk')).toBe('Practice includes unlimited front desk logins');
    expect(moreOnNextPlan('solo', 'therapists')).toBe('Practice includes 5 therapists');
    expect(moreOnNextPlan('clinic_plus', 'otherLogins')).toBe('');
  });

  it('never has fewer of anything on a higher tier', () => {
    const size = (n: number | null) => n ?? Infinity;
    for (let i = 1; i < TIERS.length; i++) {
      for (const key of ['therapists', 'frontDesk', 'otherLogins', 'visitsPerMonth', 'exercises', 'activePrograms'] as const) {
        expect(size(limits(TIERS[i])[key])).toBeGreaterThanOrEqual(size(limits(TIERS[i - 1])[key]));
      }
    }
  });

  it('says nothing while a device has no numbers yet, instead of guessing', () => {
    setPlanNumbers(null);
    try {
      expect(tierLimitsSummary('solo')).toBe('');
      expect(moreOnNextPlan('solo', 'therapists')).toBe('');
      expect(nextTierWithMore('lite', 'visitsPerMonth')).toBeNull();
    } finally {
      setPlanNumbers(startingPlanNumbers());
    }
  });

  it('a list with something missing or of the wrong kind is not taken', () => {
    const good = startingPlanNumbers();
    expect(readPlanNumbers(good)).toEqual(good);
    for (const bad of [null, 'x', {}, { ...good, extraClinicPercent: '50' }, { ...good, plans: { ...good.plans, clinic: undefined } }, { ...good, plans: { ...good.plans, solo: { ...good.plans.solo, monthlyPaise: '39900' } } }]) {
      expect(readPlanNumbers(bad)).toBeNull();
    }
  });
});
