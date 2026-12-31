import { useClinic } from './clinicContext';
import { useWorkspaceScope } from './useWorkspaceScope';
import { useClinicRole } from './useClinicRole';
import { useEntitlements } from './useEntitlements';
import { hepAvailableForClinic } from '@/domain/hep';

export interface Permissions {
  role: 'admin' | 'therapist' | 'front_desk' | 'manager' | 'unknown';
  isAdmin: boolean;
  isManager: boolean;
  /** HR & Expenses module access: Admin or Manager on Practice Pro with `clinics.hr_enabled` on. */
  canManageHr: boolean;
  /** HR is on for this clinic (Practice Pro, active, and `clinics.hr_enabled`), whoever is looking: leave requests, My leave. */
  hrOn: boolean;
  /** This login is the clinic's shared front desk login (front desk role with the shared-desk switch on). */
  isSharedDesk: boolean;
  /** Monthly P&L Operating net card & CSV on Expenses & P&L: Admin-only (Managers record & list expenses only). */
  canViewPnl: boolean;
  /** Editing therapist pay plans (`therapist_pay_rules`): Admin-only. */
  canEditPayPlans: boolean;
  /** Locking / unlocking monthly pay (`lock_pay_month` / `unlock_pay_month`): Admin-only. */
  canLockPayMonth: boolean;
  /** Editing clinic profile/billing config/features, and the therapist/service roster. */
  canEditSettings: boolean;
  /**
   * Payout- and settlement-shaped aggregates — a colleague's earnings, not
   * a per-visit bill amount. Gates Ledger's Reports sub-tab (the full
   * per-therapist Bill/Clinic Share/TDS/Post-Tax/Partner Share monthly breakdown).
   */
  canViewPayouts: boolean;
  /** Numbers › Payouts (therapist pay plans, month lock, payslips): an admin on a plan with a team to pay (Practice and up). */
  canViewTeamPay: boolean;
  /** Clinical consultation notes: writing, summaries, drafts. Front desk only opens and prints completed ones (`services/frontDeskNotes.ts`). */
  canViewClinicalNotes: boolean;
  /** HEP (home exercise programs): clinical staff only, like clinical notes. Front desk never sees the module. Display-level; RLS and `is_hep_staff` are the real boundary. */
  canUseExercises: boolean;
  /**
   * Issuing invoices / collecting payment at point of care. False for
   * everyone when the legacy `billingEnabled` flag was off (no longer read; billing is always on
   * the module at all); otherwise false for a plain therapist when
   * `clinic.invoicingAccess` is 'billing_staff'. Display-level only — the
   * real boundary is `issue_invoice()`'s own check on the same two fields.
   */
  canBill: boolean;
  /** The plan includes invoicing at all (false on a plan that never issues invoices, or after a downgrade). */
  invoicingOnPlan: boolean;
  /** Who may see invoices at all under the clinic's `invoicingAccess` preference (admin, front desk, or everyone). */
  invoiceRoleOk: boolean;
  /**
   * True until the plan-tier fetch (or its Dexie cache) has resolved at
   * least once. `canBill`/`canViewPayouts` read fail-closed (false) for
   * every render before that — real for a genuinely gated clinic, but also
   * true for every clinic on the very first render, tier notwithstanding.
   * A caller that reacts to "false" by navigating away (not just hiding UI)
   * must wait for this to clear first, or it kicks a fully-entitled admin
   * off a tab on every fresh mount, before their real access ever loads.
   */
  entitlementsLoading: boolean;
  /** Print / save-as-PDF of notes, session logs and insurer packets (Solo and above). Fails closed while the plan loads. */
  canPrintNotes: boolean;
  /**
   * Fascial Manipulation cannot be started in a note (Starter). Notes that already hold it stay readable, and a draft that
   * holds it can be finished. False while the plan is unknown, so FM never disappears from an open note.
   */
  fmLocked: boolean;
  /**
   * Reports → Monthly statement. Admin on every plan: with no partner or
   * therapist split configured (Starter cannot set one) the page is just
   * billed totals, visits and patients. The split-shaped Ledger → Credits
   * bill detail stays on `canViewPayouts`.
   */
  canViewMonthlyStatement: boolean;
  /**
   * Recording a payment against a visit. Same two clinic preferences as `canBill`
   * but not the plan (and on a plan without invoicing, not the billing switch either — see `collectPaymentAllowed`): Starter can't issue invoices, yet still collects (a direct
   * payment on the visit) — there is no billing desk for it to defer to.
   */
  canCollectPayment: boolean;
  /** Correct, move, remove or refund a payment or an advance (`can_change_payments` on the server). */
  canChangePayments: boolean;
  /** Close the day in the Daybook: count the cash against what came in (`can_close_day` on the server). */
  canCloseDay: boolean;
}

/**
 * Single source of truth for "can this signed-in user do X", computed once
 * from role rather than each screen re-deriving its own `scope.isAdmin`
 * check. Display-level gating only, same caveat as `useClinicRole` — RLS is
 * the real boundary for anything these booleans guard that also has a
 * server-side policy (settings tables, therapist/catalog writes). Screens
 * that need "clinic-wide vs. mine" data scoping rather than a permission
 * check should use `useWorkspaceScope`'s `isClinicWideView` instead — that's
 * a different question from what this hook answers.
 */
/**
 * Recording a payment against a visit. Billing is always on, so this is only the clinic's
 * "who can bill" preference: everyone, or admin and front desk when a billing desk exists.
 * Not tied to the plan (Starter collects without invoicing) or to partner settings.
 */
export function collectPaymentAllowed(input: {
  invoicingAccess: 'everyone' | 'billing_staff';
  isAdmin: boolean;
  isFrontDesk: boolean;
  isManager?: boolean;
}): boolean {
  return input.invoicingAccess === 'everyone' || input.isAdmin || input.isFrontDesk || Boolean(input.isManager);
}

export function computePermissions(input: {
  role: Permissions['role'];
  isAdmin: boolean;
  isFrontDesk: boolean;
  isManager: boolean;
  myTherapistId?: string;
  invoicingAccess: 'everyone' | 'billing_staff';
  hrEnabledFlag: boolean;
  hepAvailable: boolean;
  /** `clinic_members.shared_desk` of this login. */
  sharedDesk?: boolean;
  canFeature: (f: 'invoicing' | 'revenueSplit' | 'notePrinting' | 'fascial' | 'teamPay' | 'hr') => boolean;
  /** The plan is active, or limits are off. The server refuses every HR call on a past due or read-only plan. */
  planActive: boolean;
  entitlementsLoading: boolean;
  /** The plan is not known yet (nothing fetched, nothing cached). */
  planPending: boolean;
}): Permissions {
  const hrEnabled = input.canFeature('hr') && input.planActive && input.hrEnabledFlag;
  const canManageHr = (input.isAdmin || input.isManager) && hrEnabled;
  const managerTreats = input.isManager && Boolean(input.myTherapistId);
  return {
    role: input.role,
    isAdmin: input.isAdmin,
    isManager: input.isManager,
    canManageHr,
    hrOn: hrEnabled,
    isSharedDesk: input.role === 'front_desk' && Boolean(input.sharedDesk),
    canViewPnl: input.isAdmin && hrEnabled,
    canEditPayPlans: input.isAdmin,
    canLockPayMonth: input.isAdmin,
    canEditSettings: input.isAdmin,
    canViewPayouts: (input.isAdmin || (input.isManager && hrEnabled)) && input.canFeature('revenueSplit'),
    canViewTeamPay: (input.isAdmin && input.canFeature('teamPay')) || (input.isManager && hrEnabled),
    canViewClinicalNotes: !input.isFrontDesk && (!input.isManager || managerTreats),
    canUseExercises: (input.role === 'admin' || input.role === 'therapist' || managerTreats) && input.hepAvailable,
    canBill:
      input.canFeature('invoicing') &&
      (input.invoicingAccess === 'everyone' || input.isAdmin || input.isFrontDesk || input.isManager),
    invoicingOnPlan: input.canFeature('invoicing'),
    invoiceRoleOk: input.invoicingAccess === 'everyone' || input.isAdmin || input.isFrontDesk || input.isManager,
    canChangePayments: input.isAdmin || input.isFrontDesk,
    canCloseDay: input.isAdmin || input.isFrontDesk || input.isManager,
    entitlementsLoading: input.entitlementsLoading,
    canPrintNotes: input.canFeature('notePrinting'),
    fmLocked: !input.planPending && !input.canFeature('fascial'),
    canViewMonthlyStatement: input.isAdmin || (input.isManager && hrEnabled),
    canCollectPayment: collectPaymentAllowed({
      invoicingAccess: input.invoicingAccess,
      isAdmin: input.isAdmin,
      isFrontDesk: input.isFrontDesk,
      isManager: input.isManager,
    }),
  };
}

export function usePermissions(): Permissions {
  const clinic = useClinic();
  const scope = useWorkspaceScope();
  const entitlements = useEntitlements(clinic.id);
  const { sharedDesk } = useClinicRole(clinic.id);
  const invoicingAccess = clinic.invoicingAccess ?? 'everyone';
  return computePermissions({
    role: scope.role,
    isAdmin: scope.isAdmin,
    isFrontDesk: scope.isFrontDesk,
    isManager: scope.isManager,
    myTherapistId: scope.myTherapistId,
    invoicingAccess,
    hrEnabledFlag: Boolean(clinic.hrEnabled),
    hepAvailable: hepAvailableForClinic(clinic),
    sharedDesk,
    canFeature: (f) => entitlements.can(f),
    planActive: !entitlements.enforcementEnabled || entitlements.status === 'active',
    entitlementsLoading: entitlements.loading,
    planPending: entitlements.planPending,
  });
}
