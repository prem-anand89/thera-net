import { describe, expect, it } from 'vitest';
import { deskPresentFor } from './deskPresence';

const base = { isFrontDesk: false, isManager: false, myTherapistId: undefined, clinicHasDesk: null };

describe('deskPresentFor', () => {
  it('front desk and a non-treating manager are the desk without any lookup', () => {
    expect(deskPresentFor({ ...base, isFrontDesk: true })).toBe(true);
    expect(deskPresentFor({ ...base, isManager: true })).toBe(true);
  });
  it('an admin or a treating manager follows the clinic answer; unknown means no', () => {
    expect(deskPresentFor({ ...base })).toBe(false);
    expect(deskPresentFor({ ...base, clinicHasDesk: true })).toBe(true);
    expect(deskPresentFor({ ...base, clinicHasDesk: false })).toBe(false);
    expect(deskPresentFor({ ...base, isManager: true, myTherapistId: 't1', clinicHasDesk: false })).toBe(false);
    expect(deskPresentFor({ ...base, isManager: true, myTherapistId: 't1', clinicHasDesk: true })).toBe(true);
  });
});
