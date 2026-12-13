import { describe, expect, it } from 'vitest';
import { filterNavItems, shouldShowDesktopNav, shouldShowPhoneAppHeader, shouldShowPhoneBottomNav } from './Shell';
import { isChromelessPrintRoute } from './phoneChrome';

describe('filterNavItems', () => {
  it('shows core nav items including Reports to an admin in the header nav', () => {
    const items = filterNavItems('admin');
    const paths = items.map((i) => i.to);
    expect(paths).toEqual(['/workspace', '/schedule', '/ledger', '/insights', '/hep']);
    expect(paths).not.toContain('/settings');
  });

  it('hides Reports from a plain therapist', () => {
    const items = filterNavItems('therapist');
    const paths = items.map((i) => i.to);
    expect(paths).toEqual(['/workspace', '/schedule', '/ledger', '/hep']);
    expect(paths).not.toContain('/settings');
    expect(paths).not.toContain('/insights');
  });

  it('shows Reports for front desk but never HEP (clinical staff only)', () => {
    const items = filterNavItems('front_desk');
    const paths = items.map((i) => i.to);
    expect(paths).toEqual(['/workspace', '/schedule', '/ledger', '/insights']);
    expect(paths).not.toContain('/hep');
    expect(paths).not.toContain('/settings');
  });

  it('hides Schedule and Reports while role is unknown', () => {
    const items = filterNavItems('unknown');
    const paths = items.map((i) => i.to);
    expect(paths).toEqual(['/workspace', '/ledger']);
  });

  it('shows Numbers to a pure Operations Manager without HEP, and adds HEP when linked as a Clinical Manager', () => {
    expect(filterNavItems('manager', false).map((i) => i.to)).toEqual(['/workspace', '/schedule', '/ledger', '/insights']);
    expect(filterNavItems('manager', true).map((i) => i.to)).toEqual(['/workspace', '/schedule', '/ledger', '/insights', '/hep']);
  });
});

describe('shouldShowPhoneBottomNav', () => {
  it('hides phone bottom nav on /visits/new and /onboarding*', () => {
    expect(shouldShowPhoneBottomNav('/visits/new')).toBe(false);
    expect(shouldShowPhoneBottomNav('/onboarding')).toBe(false);
    expect(shouldShowPhoneBottomNav('/onboarding/profile')).toBe(false);
    expect(shouldShowPhoneBottomNav('/workspace')).toBe(true);
    expect(shouldShowPhoneBottomNav('/ledger')).toBe(true);
    expect(shouldShowPhoneBottomNav('/schedule')).toBe(true);
    expect(shouldShowPhoneBottomNav('/patients/abc')).toBe(true);
  });
});

describe('shouldShowDesktopNav', () => {
  it('hides desktop nav links on /onboarding*', () => {
    expect(shouldShowDesktopNav('/onboarding')).toBe(false);
    expect(shouldShowDesktopNav('/onboarding/profile')).toBe(false);
    expect(shouldShowDesktopNav('/workspace')).toBe(true);
    expect(shouldShowDesktopNav('/ledger')).toBe(true);
  });
});

describe('shouldShowPhoneAppHeader', () => {
  it('hides the app header on phones only on the focused New visit page', () => {
    expect(shouldShowPhoneAppHeader('/visits/new')).toBe(false);
    expect(shouldShowPhoneAppHeader('/workspace')).toBe(true);
    expect(shouldShowPhoneAppHeader('/visits')).toBe(true);
    expect(shouldShowPhoneAppHeader('/patients/abc')).toBe(true);
  });
});

describe('isChromelessPrintRoute', () => {
  it('matches every print, slip, packet, session-log, and trends-print route', () => {
    expect(isChromelessPrintRoute('/invoices/i1/print')).toBe(true);
    expect(isChromelessPrintRoute('/patients/p1/advances/a1/print')).toBe(true);
    expect(isChromelessPrintRoute('/patients/p1/notes/n1/print')).toBe(true);
    expect(isChromelessPrintRoute('/insights/print')).toBe(true);
    expect(isChromelessPrintRoute('/invoices/i1/slip')).toBe(true);
    expect(isChromelessPrintRoute('/insights/trends-print')).toBe(true);
    expect(isChromelessPrintRoute('/patients/p1/session-log/e1')).toBe(true);
    expect(isChromelessPrintRoute('/patients/p1/insurer-packet/e1')).toBe(true);
    expect(isChromelessPrintRoute('/patients/p1')).toBe(false);
    expect(isChromelessPrintRoute('/insights')).toBe(false);
  });
});
