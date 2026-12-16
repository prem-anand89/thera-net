import { describe, expect, it } from 'vitest';
import { deskLoginCount, isDeskLogin, isLastDeskLogin } from './deskLogins';

const fd = { userId: 'u1', role: 'front_desk' };
const mgr = { userId: 'u2', role: 'manager' };
const admin = { userId: 'u3', role: 'admin' };

describe('desk logins', () => {
  it('counts front desk and non-treating managers only', () => {
    expect(deskLoginCount([fd, mgr, admin], [])).toBe(2);
    expect(isDeskLogin(admin, [])).toBe(false);
  });
  it('a manager with an active therapist row treats, so is not the desk', () => {
    expect(isDeskLogin(mgr, [{ userId: 'u2', active: true }])).toBe(false);
    expect(isDeskLogin(mgr, [{ userId: 'u2', active: false }])).toBe(true);
  });
  it('knows the last desk login', () => {
    expect(isLastDeskLogin(fd, [fd, admin], [])).toBe(true);
    expect(isLastDeskLogin(fd, [fd, mgr], [])).toBe(false);
    expect(isLastDeskLogin(admin, [fd, admin], [])).toBe(false);
  });
});
