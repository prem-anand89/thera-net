import { describe, expect, it } from 'vitest';
import type { AdminClinic } from '@/services/platformAdminService';
import { changeWarnings } from './ChangePlanDialog';
import { ago } from './ClinicList';
import { attention, byAttention, clinicStage, matchesFilter, matchesSearch, nextStep, overLimits, payGroup, GROUPS, inGroup } from './clinicStage';
import { greet, readyMessage, whatsAppLink } from './messages';

const NOW = Date.parse('2027-01-20T10:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
export const clinic = (change: Partial<AdminClinic> = {}): AdminClinic => ({
  id: 'c1', name: 'Apex Physio', phone: '98765 43210', countryCode: '+91', joinedAt: daysAgo(30), tier: 'solo', status: 'active', mark: 'normal',
  visitsThisMonth: 4, visitsLastMonth: 9, visitCap: null, therapists: 1, maxTherapists: 1, frontDesk: 0, maxFrontDesk: 2, otherLogins: 1, maxOtherLogins: 2, officeLogins: 0, maxOfficeLogins: 1, therapistsWithoutLogin: 0,
  services: 6, patients: 8, visits: 20, lastVisitSavedAt: daysAgo(1), lastActiveAt: daysAgo(0), paidUntil: null, daysLeft: null, waitingInvites: 0,
  contactName: 'Asha', contactEmail: 'asha@example.com', requests: [], planned: null, ...change,
});

describe('clinicStage', () => {
  it.each([
    ['a visit saved 13 days ago', { lastVisitSavedAt: daysAgo(13.9) }, 'inUse'],
    ['none for 14 days', { lastVisitSavedAt: daysAgo(14) }, 'quiet'],
    ['joined 2 days ago, no visit', { visits: 0, joinedAt: daysAgo(2.9) }, 'new'],
    ['joined 3 days ago, no visit', { visits: 0, joinedAt: daysAgo(3) }, 'stuck'],
    ['never finished joining', { visits: 0, joinedAt: null }, 'stuck'],
    ['an old visit but a recent join', { joinedAt: daysAgo(1), lastVisitSavedAt: daysAgo(1) }, 'inUse'],
  ])('%s', (_n, change, stage) => expect(clinicStage(clinic(change), NOW)).toBe(stage));

  it('names the first thing missing', () => {
    expect(nextStep({ services: 0, patients: 0, visits: 0 })).toBe('services');
    expect(nextStep({ services: 6, patients: 0, visits: 0 })).toBe('patient');
    expect(nextStep({ services: 6, patients: 1, visits: 0 })).toBe('visit');
    expect(nextStep({ services: 6, patients: 1, visits: 4 })).toBe('moreVisits');
    expect(nextStep({ services: 6, patients: 1, visits: 5 })).toBeNull();
  });
});

describe('when it was, in words', () => {
  const on = (day: number, hour: number) => new Date(2027, 0, day, hour).toISOString();
  it('goes by the calendar day, not by 24 hours', () => {
    const morning = new Date(2027, 0, 20, 9).getTime();
    expect([on(20, 1), on(19, 22), on(18, 23), on(1, 10)].map((at) => ago(at, morning))).toEqual(['today', 'yesterday', '2 days ago', '19 days ago']);
    expect([ago(null, morning), ago(on(21, 1), morning)]).toEqual(['never', 'today']);
  });
});

describe('limits and filters', () => {
  it('over means more than allowed; at the visit limit counts, unlimited never does', () => {
    expect(overLimits(clinic())).toEqual([]);
    expect(overLimits(clinic({ therapists: 2, visitCap: 50, visitsThisMonth: 50 }))).toEqual(['2 therapists of 1', '50 visits of 50 this month']);
    expect(overLimits(clinic({ maxFrontDesk: null, frontDesk: 40 }))).toEqual([]);
  });

  it('a test clinic is only among the test clinics', () => {
    const test = clinic({ mark: 'test', visits: 0, requests: [{ id: 'r', tier: 'clinic', billing: null, createdAt: daysAgo(1) }] });
    expect((['all', 'asked', 'stuck', 'quiet', 'ending', 'over'] as const).some((f) => matchesFilter(test, f, NOW))).toBe(false);
    expect(matchesFilter(test, 'test', NOW)).toBe(true);
    expect(matchesFilter(clinic(), 'test', NOW)).toBe(false);
  });

  it('a clinic that is free by choice never has a plan ending', () => {
    expect(matchesFilter(clinic({ daysLeft: 7 }), 'ending', NOW)).toBe(true);
    expect(matchesFilter(clinic({ daysLeft: 8 }), 'ending', NOW)).toBe(false);
    expect(matchesFilter(clinic({ daysLeft: null }), 'ending', NOW)).toBe(false);
    expect(matchesFilter(clinic({ daysLeft: -20, mark: 'free' }), 'ending', NOW)).toBe(false);
  });

  it('paying means a payment that is still running, not only a paid plan', () => {
    expect(payGroup(clinic({ tier: 'clinic', daysLeft: 0 }))).toBe('paying');
    expect(payGroup(clinic({ tier: 'clinic', daysLeft: -1 }))).toBe('notPaying');
    expect(payGroup(clinic({ tier: 'clinic_plus' }))).toBe('notPaying');
    expect(payGroup(clinic({ tier: 'lite' }))).toBe('starter');
    // Given by choice: not one that should have paid.
    expect(payGroup(clinic({ tier: 'clinic', mark: 'free' }))).toBe('complimentary');
    expect(GROUPS.filter((g) => inGroup(clinic({ tier: 'clinic', mark: 'free' }), g, NOW))).toEqual(['all', 'active', 'complimentary']);
  });

  it('is found by name, person, email or part of the phone number, however it is typed', () => {
    for (const q of ['apex', 'ASHA', 'asha@', '9876543', '765-432', ' ']) expect(matchesSearch(clinic(), q), q).toBe(true);
    for (const q of ['zen', '123', '55555']) expect(matchesSearch(clinic(), q), q).toBe(false);
  });
});

describe('changing to a smaller plan', () => {
  it('warns about people over the new limits and what they used lately', () => {
    const c = clinic({ tier: 'clinic_plus', therapists: 4, frontDesk: 3, officeLogins: 2 });
    expect(changeWarnings(c, 'solo', { invoices: 5, leave: 1, visits: 90 })).toEqual(['4 therapists of 1', '3 front desk logins of 1', '2 office logins of 1', '1 leave request in the last 30 days']);
    expect(changeWarnings(c, 'lite', { invoices: 5 })).toContain('5 bills made in the last 30 days');
  });
  it('a bigger plan has nothing to warn about', () => expect(changeWarnings(clinic({ therapists: 9 }), 'clinic', { invoices: 5 })).toEqual([]));
});

describe('ready messages', () => {
  const text = (c: AdminClinic) => readyMessage(c, 'https://app.example.com', NOW).text;
  it('fits where the clinic is, and a plan request comes first', () => {
    expect(text(clinic({ visits: 0, patients: 0 }))).toContain('add your first patient');
    expect(text(clinic({ visits: 0 }))).toContain('log a visit');
    expect(text(clinic({ lastVisitSavedAt: daysAgo(40) }))).toContain('hasn’t logged a visit');
    expect(text(clinic({ visits: 0, requests: [{ id: 'r1', tier: 'clinic', billing: 'yearly', createdAt: daysAgo(1) }] }))).toContain('Practice plan for Apex Physio. You can see how to pay here: https://app.example.com/pay/r1');
  });
  it('greets by name, but not by a job title', () => {
    expect([greet('Asha'), greet('Therapist'), greet('admin '), greet(null)]).toEqual(['Hi Asha', 'Hi', 'Hi', 'Hi']);
  });
  it('goes to the saved number, or nowhere without one', () => {
    expect(whatsAppLink(clinic(), 'Hi there')).toBe('https://wa.me/919876543210?text=Hi%20there');
    expect(whatsAppLink(clinic({ phone: '+971 50 123 4567' }), 'Hi')).toContain('wa.me/971501234567');
    expect(whatsAppLink(clinic({ phone: null }), 'Hi')).toBeNull();
  });
});

describe('what needs the owner', () => {
  const ask = { requests: [{ id: 'r', tier: 'clinic' as const, billing: null, createdAt: daysAgo(1) }] };
  it('says why, a request first', () => {
    expect(attention(clinic(ask))).toBe('asked');
    expect(attention(clinic({ therapists: 3 }))).toBe('Over limit: 3 therapists of 1');
    expect([7, 1, 0, -2].map((daysLeft) => attention(clinic({ daysLeft })))).toEqual(['Plan ends in 7 days', 'Plan ends in 1 day', 'Plan ends today', 'Plan has ended']);
  });
  it('says nothing for a clinic that is fine, free by choice with an old payment, or a test', () => {
    expect([clinic(), clinic({ daysLeft: 8 }), clinic({ mark: 'free', daysLeft: 0 }), clinic({ mark: 'test', ...ask })].map(attention)).toEqual([null, null, null, null]);
  });
  it('comes first in the list; the rest by who used it last', () => {
    const list = [clinic({ id: 'old', lastActiveAt: daysAgo(9) }), clinic({ id: 'over', therapists: 3 }), clinic({ id: 'today', lastActiveAt: daysAgo(0) }), clinic({ id: 'never', lastActiveAt: null }), clinic({ id: 'asked', ...ask })];
    expect(list.sort(byAttention).map((c) => c.id)).toEqual(['asked', 'over', 'today', 'old', 'never']);
  });
});

describe('the renewal message', () => {
  const ending = clinic({ paidUntil: '2027-01-24', daysLeft: 4 });
  it('says when the plan ends and what the renewal costs', () => {
    expect(readyMessage(ending, 'https://app.example.com', NOW, 42900).text).toContain('The Solo plan for Apex Physio is paid until 24/01/27. The renewal is ₹429. Shall I send you the payment details?');
    expect(readyMessage(ending, 'https://app.example.com', NOW, 42900, 'link1').text).toContain('The renewal is ₹429. You can pay here: https://app.example.com/pay/link1');
    expect(readyMessage(ending, 'https://app.example.com', NOW, 0, 'link1').text).not.toContain('/pay/');
    expect(readyMessage(ending, 'https://app.example.com', NOW, 0).text).toContain('Your credit covers the renewal.');
  });
  it('is not sent to a free or test clinic', () => {
    expect(readyMessage({ ...ending, mark: 'free' }, 'x', NOW).text).not.toContain('renewal');
    expect(readyMessage({ ...ending, tier: 'lite' }, 'x', NOW).text).not.toContain('paid until');
  });
});

it('an archived clinic is only in Archived, and needs nothing', () => {
  const c = { id: 'c', mark: 'normal', tier: 'lite', requests: [], visits: 3, lastVisitSavedAt: '2026-01-01T00:00:00Z', joinedAt: '2026-01-01T00:00:00Z', daysLeft: null, quiet: { archived: true } } as unknown as Parameters<typeof attention>[0];
  const now = Date.parse('2027-01-01T00:00:00Z');
  expect(GROUPS.filter((g) => inGroup(c, g, now))).toEqual(['archived']);
  expect(attention(c, now)).toBeNull();
});
