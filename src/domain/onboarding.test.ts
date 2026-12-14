import { describe, expect, it } from 'vitest';
import { hasPasswordIdentity, isPathAllowedDuringProfileConfirm, therapistNeedsProfileConfirm } from './onboarding';

describe('onboarding helpers', () => {
  it('hasPasswordIdentity when email provider present', () => {
    expect(hasPasswordIdentity([{ provider: 'google' }])).toBe(false);
    expect(hasPasswordIdentity([{ provider: 'google' }, { provider: 'email' }])).toBe(true);
  });

  it('isPathAllowedDuringProfileConfirm lets public and setup routes through but not the app', () => {
    expect(isPathAllowedDuringProfileConfirm('/p/abc123')).toBe(true);
    expect(isPathAllowedDuringProfileConfirm('/hep')).toBe(true);
    expect(isPathAllowedDuringProfileConfirm('/setup')).toBe(true);
    expect(isPathAllowedDuringProfileConfirm('/f/abc')).toBe(true);
    expect(isPathAllowedDuringProfileConfirm('/book/abc')).toBe(true);
    expect(isPathAllowedDuringProfileConfirm('/reset-password')).toBe(true);
    expect(isPathAllowedDuringProfileConfirm('/onboarding/profile')).toBe(false);
    expect(isPathAllowedDuringProfileConfirm('/workspace')).toBe(false);
  });

  it('therapistNeedsProfileConfirm when linked and not confirmed', () => {
    expect(therapistNeedsProfileConfirm({ userId: 'u1', profileConfirmedAt: null }, 'u1')).toBe(true);
    expect(therapistNeedsProfileConfirm({ userId: 'u1', profileConfirmedAt: '2026-01-01T00:00:00Z' }, 'u1')).toBe(false);
    expect(therapistNeedsProfileConfirm(undefined, 'u1')).toBe(false);
  });
});

import { therapistProfileGaps } from './onboarding';
describe('therapistProfileGaps', () => {
  it('is empty with clinical docs off', () => {
    expect(therapistProfileGaps({}, { clinicalDocsEnabled: false })).toEqual([]);
  });
  it('lists what is missing', () => {
    expect(therapistProfileGaps({ qualification: 'BPT' }, { clinicalDocsEnabled: true })).toEqual(['signature', 'registration']);
  });
});
