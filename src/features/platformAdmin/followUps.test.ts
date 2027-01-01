import { describe, expect, it } from 'vitest';
import { addDays, toLocalDateStr } from '@/domain/schedule';
import type { AdminClinic, ClinicActivity } from '@/services/platformAdminService';
import { comesBackOn, contactLine, inUseToday, todo, usedLine } from './followUps';

const now = new Date(2027, 0, 15, 14, 0).getTime();
const today = toLocalDateStr(new Date(now));
const at = (days: number) => new Date(now - days * 86_400_000).toISOString();
const used = (change: Partial<ClinicActivity> = {}): ClinicActivity => ({ id: 'c1', lastUsedAt: at(0), visitsToday: 2, visitsWeek: 9, visitsWeekBefore: 10, planLooks: 0, planLookedAt: null, whatsappAt: null, email: null, followUpOn: null, followUpNote: null, followUpSetAt: null, followUpAuto: false, ...change });
const clinic = (change: Partial<AdminClinic> = {}): AdminClinic => ({
  id: 'c1', name: 'Apex', phone: null, countryCode: '+91', joinedAt: at(60), tier: 'solo', status: 'active', mark: 'normal', visitsThisMonth: 9, visitsLastMonth: 20, visitCap: null, therapists: 1, maxTherapists: 1,
  frontDesk: 0, maxFrontDesk: 1, otherLogins: 0, maxOtherLogins: 2, officeLogins: 0, maxOfficeLogins: 1, therapistsWithoutLogin: 0, services: 3, patients: 9, visits: 90, lastVisitSavedAt: at(0), lastActiveAt: at(0),
  paidUntil: null, daysLeft: null, waitingInvites: 0, contactName: null, contactEmail: 'a@example.com', requests: [], planned: null, activity: used(), ...change,
});
const asked = (days: number) => [{ id: 'r1', tier: 'clinic' as const, billing: 'yearly' as const, createdAt: at(days) }];
const group = (c: AdminClinic) => todo(c, now)?.group ?? null;

describe('who is on the to-do list', () => {
  it.each<[string, Partial<AdminClinic>, string | null]>([
    ['a clinic that just uses it', {}, null],
    ['one nobody uses', { visits: 0, patients: 0, visitsThisMonth: 0, lastVisitSavedAt: null }, null],
    ['one that stopped weeks ago', { lastVisitSavedAt: at(40), activity: used({ visitsWeek: 0, visitsWeekBefore: 0 }) }, null],
    ['a request', { requests: asked(1) }, 'money'],
    ['a request from a clinic with no visit yet', { visits: 0, requests: asked(1) }, 'money'],
    ['a plan ending this week', { daysLeft: 7, paidUntil: '2027-01-22' }, 'money'],
    ['a plan ending later', { daysLeft: 8, paidUntil: '2027-01-23' }, null],
    ['a complimentary plan', { daysLeft: 1, paidUntil: '2027-01-16', mark: 'free' }, null],
    ['80% of the visits used', { tier: 'lite', visitCap: 50, visitsThisMonth: 40 }, 'grow'],
    ['under 80%', { tier: 'lite', visitCap: 50, visitsThisMonth: 39 }, null],
    ['more therapists than the plan has', { therapists: 2 }, 'grow'],
    ['looked at the plans', { activity: used({ planLooks: 1, planLookedAt: at(2) }) }, 'grow'],
    ['looked at them on the biggest plan', { tier: 'clinic_plus', maxTherapists: 10, activity: used({ planLooks: 1, planLookedAt: at(2) }) }, null],
    ['under half of a busy week', { activity: used({ visitsWeek: 3, visitsWeekBefore: 8 }) }, 'slow'],
    ['half of it', { activity: used({ visitsWeek: 4, visitsWeekBefore: 8 }) }, null],
    ['fewer after a quiet week', { activity: used({ visitsWeek: 0, visitsWeekBefore: 7 }) }, null],
    ['a day set for today, though nobody uses it', { visits: 0, lastVisitSavedAt: null, activity: used({ followUpOn: today }) }, 'again'],
    ['a test clinic', { mark: 'test', requests: asked(1) }, null],
    ['an archived one', { requests: asked(1), quiet: { archived: true } as AdminClinic['quiet'] }, null],
  ])('%s', (_, change, want) => {
    expect(group(clinic(change))).toBe(want);
  });

  it('a later day hides it until then, unless it asks or looks at the plans after that day was chosen', () => {
    const later = { followUpOn: addDays(today, 3), followUpSetAt: at(2) };
    expect(group(clinic({ requests: asked(4), activity: used(later) }))).toBeNull();
    expect(group(clinic({ requests: asked(1), activity: used(later) }))).toBe('money');
    expect(group(clinic({ activity: used({ ...later, planLooks: 1, planLookedAt: at(1) }) }))).toBe('grow');
  });

  it('Later works for a clinic never written to, and a request made since still shows', () => {
    const later = { followUpOn: addDays(today, 30), followUpSetAt: at(2), planLooks: 1, planLookedAt: at(3), whatsappAt: at(20) };
    expect(group(clinic({ activity: used(later) }))).toBeNull();
    expect(group(clinic({ requests: asked(1), activity: used({ ...later, whatsappAt: null }) }))).toBe('money');
  });

  it('a later day does not hide a plan whose last week begins, or that runs out, after it was chosen', () => {
    const later = (setDaysAgo: number) => ({ activity: used({ followUpOn: addDays(today, 30), followUpSetAt: at(setDaysAgo) }) });
    expect(group(clinic({ daysLeft: 6, paidUntil: '2027-01-21', ...later(3) }))).toBe('money');
    expect(group(clinic({ daysLeft: 4, paidUntil: '2027-01-19', ...later(1) }))).toBeNull();
    expect(group(clinic({ daysLeft: -1, paidUntil: '2027-01-14', ...later(3) }))).toBe('money');
  });

  it('a day set by itself after a message brings it back only while there is still a reason', () => {
    const waited = used({ followUpOn: today, followUpSetAt: at(7), followUpAuto: true });
    expect(group(clinic({ activity: waited }))).toBeNull();
    expect(group(clinic({ requests: asked(9), activity: waited }))).toBe('money');
  });

  it('comes back in three days for a request, before a plan ends, otherwise in a week', () => {
    expect(comesBackOn(clinic({ requests: asked(0) }), now)).toBe(addDays(today, 3));
    expect(comesBackOn(clinic({ daysLeft: 5 }), now)).toBe(addDays(today, 4));
    expect(comesBackOn(clinic({ daysLeft: 0 }), now)).toBe(addDays(today, 1));
    expect(comesBackOn(clinic(), now)).toBe(addDays(today, 7));
  });
});

it('the last message is the newer of WhatsApp and email, with what became of the email', () => {
  const line = (a: Partial<ClinicActivity>) => contactLine(clinic({ activity: used(a) }), now);
  expect(line({})).toBe('Not contacted yet');
  expect(line({ whatsappAt: at(5), email: { at: at(2), state: 'bounced' } })).toBe('Email bounced 2 days ago');
  expect(line({ whatsappAt: at(1), email: { at: at(2), state: 'opened' } })).toBe('WhatsApp opened yesterday');
});

it('in use today is by the calendar day, the latest first', () => {
  const c = (id: string, lastUsedAt: string | null, mark: AdminClinic['mark'] = 'normal') => clinic({ id, mark, activity: used({ id, lastUsedAt }) });
  const hours = (n: number) => new Date(now - n * 3_600_000).toISOString();
  expect(inUseToday([c('a', hours(3)), c('b', hours(0)), c('last night', hours(15)), c('never', null), c('test', hours(0), 'test')], now).map((x) => x.id)).toEqual(['b', 'a']);
  expect([usedLine(hours(0.2), now).text, usedLine(hours(0.25), now).text, usedLine(hours(3), now).text]).toEqual(['Using it now', 'Last used 15 min ago', 'Last used 3 h ago']);
});
