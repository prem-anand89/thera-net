import { describe, expect, it } from 'vitest';
import { loginCapReached, loginLimitMessage, type LoginLimits } from './seatCap';

const solo = (over: Partial<LoginLimits> = {}): LoginLimits => ({ tier: 'solo', enforcementEnabled: true, loading: false, maxMembers: 1, maxFrontDesk: 2, ...over });
const team = (...roles: string[]) => roles.map((role) => ({ role }));

describe('loginCapReached', () => {
  it('Solo with an admin and one front desk login can add front desk, but not a therapist', () => {
    const members = team('admin', 'front_desk');
    expect(loginCapReached(solo(), members, 'front_desk')).toBe(false);
    expect(loginCapReached(solo(), members, 'therapist')).toBe(true);
  });
  it('Solo with two front desk logins cannot add a third', () => {
    expect(loginCapReached(solo(), team('admin', 'front_desk', 'front_desk'), 'front_desk')).toBe(true);
  });
  it('a plan with unlimited front desk never fills up on them, and they never use up the other logins', () => {
    const practice = solo({ tier: 'clinic', maxMembers: 2, maxFrontDesk: null });
    const members = team('admin', ...Array<string>(20).fill('front_desk'));
    expect(loginCapReached(practice, members, 'front_desk')).toBe(false);
    expect(loginCapReached(practice, members, 'manager')).toBe(false);
  });
  it('Starter has no front desk login at all', () => {
    expect(loginCapReached(solo({ tier: 'lite', maxFrontDesk: 0 }), team('admin'), 'front_desk')).toBe(true);
  });
  it('is never full while loading, with limits off, or with an unknown member list', () => {
    const full = team('admin');
    expect(loginCapReached(solo({ loading: true }), full, 'admin')).toBe(false);
    expect(loginCapReached(solo({ enforcementEnabled: false }), full, 'admin')).toBe(false);
    expect(loginCapReached(solo(), null, 'admin')).toBe(false);
    expect(loginCapReached(solo(), undefined, 'admin')).toBe(false);
  });
});

describe('loginLimitMessage', () => {
  it('names the limit and the plan with more', () => {
    expect(loginLimitMessage(solo({ tier: 'lite', maxFrontDesk: 0 }), 'front_desk')).toBe('Your plan does not include front desk logins. Solo includes 2 front desk logins.');
    expect(loginLimitMessage(solo(), 'front_desk')).toBe('Your plan includes 2 front desk logins, and they are all in use. Practice includes unlimited front desk logins.');
    expect(loginLimitMessage(solo(), 'admin')).toBe('Your plan includes 1 login, and it is in use. Practice includes 8 logins.');
    expect(loginLimitMessage(solo({ tier: 'clinic_plus', maxMembers: 15 }), 'manager')).toBe('Your plan includes 15 logins, and they are all in use.');
  });
});
