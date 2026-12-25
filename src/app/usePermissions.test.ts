import { describe, expect, it } from 'vitest';
import { tierIncludes } from '@/domain/plans';
import { collectPaymentAllowed, computePermissions } from './usePermissions';

const base = { invoicingAccess: 'everyone' as const, isAdmin: false, isFrontDesk: false };

describe('collectPaymentAllowed', () => {
  it('collects by default, on any plan', () => {
    expect(collectPaymentAllowed(base)).toBe(true);
  });

  it('billing_staff clinics keep collection to admin, manager and front desk', () => {
    const staffOnly = { ...base, invoicingAccess: 'billing_staff' as const };
    expect(collectPaymentAllowed(staffOnly)).toBe(false);
    expect(collectPaymentAllowed({ ...staffOnly, isAdmin: true })).toBe(true);
    expect(collectPaymentAllowed({ ...staffOnly, isFrontDesk: true })).toBe(true);
    expect(collectPaymentAllowed({ ...staffOnly, isManager: true })).toBe(true);
  });
});

describe('computePermissions (HR & Manager role)', () => {
  const clinicPlus = {
    invoicingAccess: 'billing_staff' as const,
    hrEnabledFlag: true,
    hepAvailable: true,
    canFeature: () => true,
    planActive: true,
    entitlementsLoading: false,
    planPending: false,
  };

  it('HR is off while the plan is past due or read-only, because the server refuses every HR call then', () => {
    const admin = { role: 'admin' as const, isAdmin: true, isFrontDesk: false, isManager: false, myTherapistId: undefined };
    expect(computePermissions({ ...clinicPlus, ...admin }).hrOn).toBe(true);
    const p = computePermissions({ ...clinicPlus, ...admin, planActive: false });
    expect(p.hrOn).toBe(false);
    expect(p.canManageHr).toBe(false);
    expect(p.canViewPnl).toBe(false);
    expect(p.canViewTeamPay).toBe(true);
  });

  it('Fascial Manipulation is locked on Starter only, and never while the plan is unknown', () => {
    const therapist = { ...clinicPlus, role: 'therapist' as const, isAdmin: false, isFrontDesk: false, isManager: false, myTherapistId: 't1' };
    const locked = (tier: 'lite' | 'solo', planPending = false) =>
      computePermissions({ ...therapist, planPending, canFeature: (f) => tierIncludes(tier, f) }).fmLocked;
    expect(locked('lite')).toBe(true);
    expect(locked('solo')).toBe(false);
    expect(locked('lite', true)).toBe(false);
  });

  it('a Solo admin has the partner share but no therapist pay', () => {
    const p = computePermissions({
      ...clinicPlus,
      role: 'admin',
      isAdmin: true,
      isFrontDesk: false,
      isManager: false,
      myTherapistId: undefined,
      canFeature: (f) => tierIncludes('solo', f),
    });
    expect(p.canViewPayouts).toBe(true);
    expect(p.canViewTeamPay).toBe(false);
  });

  it('pure Operations Manager gets billing/payouts/HR drafting, no clinical notes, no pay-plan edits, no lock, no P&L', () => {
    const p = computePermissions({
      ...clinicPlus,
      role: 'manager',
      isAdmin: false,
      isFrontDesk: false,
      isManager: true,
      myTherapistId: undefined,
    });
    expect(p.canManageHr).toBe(true);
    expect(p.canViewTeamPay).toBe(true);
    expect(p.canViewPayouts).toBe(true);
    expect(p.canViewMonthlyStatement).toBe(true);
    expect(p.canBill).toBe(true);
    expect(p.canCollectPayment).toBe(true);
    expect(p.canViewClinicalNotes).toBe(false);
    expect(p.canUseExercises).toBe(false);
    expect(p.canViewPnl).toBe(false);
    expect(p.canEditPayPlans).toBe(false);
    expect(p.canLockPayMonth).toBe(false);
    expect(p.canEditSettings).toBe(false);
  });

  it('Clinical Manager (linked to a therapist row) gains clinical notes and HEP while keeping admin boundaries off', () => {
    const p = computePermissions({
      ...clinicPlus,
      role: 'manager',
      isAdmin: false,
      isFrontDesk: false,
      isManager: true,
      myTherapistId: 'th-1',
    });
    expect(p.canViewClinicalNotes).toBe(true);
    expect(p.canUseExercises).toBe(true);
    expect(p.canViewPnl).toBe(false);
    expect(p.canEditPayPlans).toBe(false);
    expect(p.canLockPayMonth).toBe(false);
    expect(p.canEditSettings).toBe(false);
  });

  it('turning hrEnabled off revokes Manager HR/Payouts access and Admin P&L, while keeping Admin teamPay', () => {
    const mgr = computePermissions({
      ...clinicPlus,
      hrEnabledFlag: false,
      role: 'manager',
      isAdmin: false,
      isFrontDesk: false,
      isManager: true,
    });
    expect(mgr.canManageHr).toBe(false);
    expect(mgr.canViewTeamPay).toBe(false);
    expect(mgr.canViewMonthlyStatement).toBe(false);

    const admin = computePermissions({
      ...clinicPlus,
      hrEnabledFlag: false,
      role: 'admin',
      isAdmin: true,
      isFrontDesk: false,
      isManager: false,
    });
    expect(admin.canManageHr).toBe(false);
    expect(admin.canViewPnl).toBe(false);
    expect(admin.canViewTeamPay).toBe(true);
  });
});
