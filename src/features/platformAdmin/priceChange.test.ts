import { describe, expect, it } from 'vitest';
import { first, prices } from '@/test/adminPrices';
import type { AdminPrices } from '@/services/platformAdminService';
import { changedPlans, changeDays, changeNotes, changesBetween, listOn, readForm, TIERS, toForm, type PriceForm, type PriceList } from './priceChange';

const now = () => listOn(prices(), '2027-02-10');
const typed = (change: (f: PriceForm) => void): PriceForm => {
  const f = toForm(now());
  change(f);
  return f;
};
const list = (change: (f: PriceForm) => void) => readForm(typed(change)) as PriceList;

describe('the list on a day', () => {
  it('is the newest that has started', () => {
    expect(['2026-12-31', '2027-02-10', '2027-03-01'].map((d) => listOn(prices(), d).plans.solo.monthlyPaise)).toEqual([39900, 42900, 44900]);
    expect(changeDays(prices())).toEqual(['2027-03-01', '2027-01-01', '2026-01-01']);
  });
});

describe('the form', () => {
  it('gives back the same numbers when nothing is typed', () => {
    const same = readForm(toForm(now())) as PriceList;
    expect(changesBetween(now(), same)).toEqual([]);
    expect(changedPlans(now(), same)).toEqual({});
  });

  it('reads rupees, office logins and empty limits, and sends only the plans that changed', () => {
    const l = list((f) => Object.assign(f.plans.clinic, { monthly: '1399', therapists: '6', office: '2', frontDesk: '9' }));
    expect(changedPlans(now(), l)).toEqual({ clinic: { ...first.plans.clinic, monthlyPaise: 139900, therapists: 6, otherLogins: 8, frontDesk: 9 } });
    expect(changesBetween(now(), l).map((c) => `${c.group} ${c.label}: ${c.from} > ${c.to} ${c.up}`)).toEqual([
      'Practice Monthly price: ₹1,299 > ₹1,399 true', 'Practice Therapists: 5 > 6 true', 'Practice Office logins: 3 > 2 false', 'Practice Front desk logins: No limit > 9 false',
    ]);
  });

  it('says what is wrong, in words', () => {
    const problem = (change: (f: PriceForm) => void) => (readForm(typed(change)) as { problem: string }).problem;
    expect(problem((f) => (f.plans.solo.monthly = ''))).toBe('Solo needs a monthly price.');
    expect(problem((f) => (f.plans.solo.monthly = '4.5'))).toBe('Solo: Monthly price must be a whole number.');
    expect(problem((f) => (f.plans.solo.yearly = '500'))).toContain('cannot be more than the monthly price');
    expect(problem((f) => (f.plans.clinic.therapists = ''))).toBe('Practice needs at least 1 therapist.');
    expect(problem((f) => (f.plans.clinic.office = ''))).toContain('It can be 0.');
    expect(problem((f) => (f.extraClinicPercent = '0'))).toContain('from 1 to 100%');
  });

  it('changes the offers on their own', () => {
    const l = list((f) => Object.assign(f, { launchUntil: '', extraClinicPercent: '60' }));
    expect(changedPlans(now(), l)).toEqual({});
    expect(changesBetween(now(), l).map((c) => `${c.label}: ${c.from} > ${c.to}`)).toEqual(['Launch price for clinics joining by: 30/06/27 > No end date', 'An extra clinic pays: 50% > 60%']);
  });
});

describe('what to know before confirming', () => {
  const notes = (change: (f: PriceForm) => void, over: Partial<AdminPrices> = {}, on = '2027-02-20') => changeNotes(changesBetween(now(), list(change)), prices(over), on).join(' | ');
  it('warns about 30 days only for a higher price when someone pays', () => {
    const up = (f: PriceForm) => void (f.plans.solo.monthly = '499');
    expect(notes(up)).not.toContain('30 days');
    expect(notes(up, { paying: 2 })).toContain('2 clinics have paid. Your Terms promise 30 days’ notice');
    expect(notes((f) => void (f.plans.solo.monthly = '400'), { paying: 2 })).not.toContain('30 days');
  });
  it('says who gets a limit, and that today cannot be undone', () => {
    expect(notes((f) => void (f.plans.clinic_plus.therapists = '12'))).toContain('also apply to clinics already on that plan (6)');
    expect(notes((f) => void (f.plans.clinic.therapists = '4'))).toContain('Clinics on it now keep what they have.');
    expect(notes((f) => void (f.plans.lite.exercises = '5'))).toContain('apply to every clinic on the plan at once');
    expect(notes((f) => void (f.plans.solo.monthly = '499'), {}, '2027-02-10')).toContain('starts right away and cannot be undone');
  });
});
