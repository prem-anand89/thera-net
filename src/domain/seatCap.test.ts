import { describe, expect, it } from 'vitest';
import { loginCapReached, loginLimitMessage, officeCapReached, officeLoginsUsed, type LoginLimits } from './seatCap';

const solo = (over: Partial<LoginLimits> = {}): LoginLimits => ({ tier: 'solo', enforcementEnabled: true, loading: false, maxMembers: 2, maxTherapists: 1, maxFrontDesk: 1, ...over });
/** Logins u1, u2, … with these roles. */
const team = (...roles: string[]) => roles.map((role, i) => ({ role, userId: `u${i + 1}` }));
const treat = (...n: number[]) => n.map((i) => ({ userId: `u${i}`, active: true }));

describe('everyone counts once', () => {
  it('a therapist is not an office login, whatever their role; one who stopped treating is', () => {
    const members = team('admin', 'admin', 'therapist', 'manager', 'front_desk');
    expect(officeLoginsUsed(members, treat(1, 3))).toBe(2); // the second admin and the manager
    expect(officeLoginsUsed(members, [...treat(1), { userId: 'u3', active: false }])).toBe(3);
    expect(officeLoginsUsed(members, [{ userId: null, active: true }])).toBe(4); // a therapist without a login is nobody's
  });

  it('Solo: an owner who treats can add one office login; an owner who does not is that one', () => {
    expect(officeCapReached(solo(), team('admin'), treat(1))).toBe(false);
    expect(officeCapReached(solo(), team('admin', 'admin'), treat(1))).toBe(true);
    expect(officeCapReached(solo(), team('admin'), [])).toBe(true);
    expect(loginCapReached(solo(), team('admin'), 'therapist')).toBe(false); // so their therapist can still have a login
    expect(loginCapReached(solo(), team('admin', 'therapist'), 'therapist')).toBe(true);
  });

  it('Practice has three, and its front desk logins never use them up', () => {
    const practice = solo({ tier: 'clinic', maxMembers: 8, maxTherapists: 5, maxFrontDesk: null });
    const members = team('admin', 'admin', 'manager', ...Array<string>(20).fill('front_desk'));
    expect(loginCapReached(practice, members, 'front_desk')).toBe(false);
    expect(officeCapReached(practice, members, treat(1))).toBe(false);
    expect(officeCapReached(practice, members, [])).toBe(true);
    expect(loginCapReached(practice, members, 'therapist')).toBe(false);
  });

  it('front desk: Solo has one, Starter none', () => {
    expect(loginCapReached(solo(), team('admin'), 'front_desk')).toBe(false);
    expect(loginCapReached(solo(), team('admin', 'front_desk'), 'front_desk')).toBe(true);
    expect(loginCapReached(solo({ tier: 'lite', maxFrontDesk: 0 }), team('admin'), 'front_desk')).toBe(true);
  });

  it('is never full while loading, with limits off, or with an unknown list', () => {
    const full = team('admin', 'admin', 'admin');
    for (const plan of [solo({ loading: true }), solo({ enforcementEnabled: false })]) {
      expect(loginCapReached(plan, full, 'admin')).toBe(false);
      expect(officeCapReached(plan, full, [])).toBe(false);
    }
    expect(loginCapReached(solo(), null, 'admin')).toBe(false);
    expect(officeCapReached(solo(), null, [])).toBe(false);
    expect(officeCapReached(solo(), full, undefined)).toBe(false);
    expect(officeCapReached(solo({ maxTherapists: null }), full, [])).toBe(false);
  });
});

describe('loginLimitMessage', () => {
  it('names the limit and the plan with more', () => {
    expect(loginLimitMessage(solo({ tier: 'lite', maxFrontDesk: 0 }), 'front_desk')).toBe('Your plan does not include front desk logins. Solo includes 1 front desk login.');
    expect(loginLimitMessage(solo(), 'front_desk')).toBe('Your plan includes 1 front desk login, and it is in use. Practice includes unlimited front desk logins.');
    expect(loginLimitMessage(solo(), 'office')).toBe('Your plan includes 1 office login, for an admin or manager who does not treat patients, and it is in use. Practice includes 3 office logins.');
    expect(loginLimitMessage(solo({ tier: 'clinic_plus', maxMembers: 15, maxTherapists: 10 }), 'office')).toBe('Your plan includes 5 office logins, for an admin or manager who does not treat patients, and they are all in use.');
  });
});
