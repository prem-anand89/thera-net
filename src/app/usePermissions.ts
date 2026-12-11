import { useClinic } from './clinicContext';
import { useWorkspaceScope } from './useWorkspaceScope';
import { useEntitlements } from './useEntitlements';
import { hepAvailableForClinic } from '@/domain/hep';

export interface Permissions {
  role: 'admin' | 'therapist' | 'front_desk' | 'unknown';
  isAdmin: boolean;
  /** Editing clinic profile/billing config/features, and the therapist/service roster. */
  canEditSettings: boolean;
  /**
   * Payout- and settlement-shaped aggregates — a colleague's earnings, not
   * a per-visit bill amount. Gates Ledger's Reports sub-tab (the full
   * per-therapist Bill/Clinic Share/TDS/Post-Tax/Partner Share monthly breakdown).
   */
  canViewPayouts: boolean;
  /** Numbers › Payouts (therapist pay plans, month lock, payslips): an admin on a plan with a team to pay (Clinic and up). */
  canViewTeamPay: boolean;
  /** Clinical consultation notes — reception has no clinical-documentation need. */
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
   * Reports → Monthly statement. Admin on every plan: with no partner or
   * therapist split configured (Lite/Solo cannot set one) the page is just
   * billed totals, visits and patients. The split-shaped Ledger → Credits
   * bill detail stays on `canViewPayouts`.
   */
  canViewMonthlyStatement: boolean;
  /**
   * Recording a payment against a visit. Same two clinic preferences as `canBill`
   * but not the plan (and on a plan without invoicing, not the billing switch either — see `collectPaymentAllowed`): Lite can't issue invoices, yet still collects (a direct
   * payment on the visit) — there is no billing desk for it to defer to.
   */
  canCollectPayment: boolean;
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
 * Not tied to the plan (Lite collects without invoicing) or to partner settings.
 */
export function collectPaymentAllowed(input: {
  invoicingAccess: 'everyone' | 'billing_staff';
  isAdmin: boolean;
  isFrontDesk: boolean;
}): boolean {
  return input.invoicingAccess === 'everyone' || input.isAdmin || input.isFrontDesk;
}

export function usePermissions(): Permissions {
  const clinic = useClinic();
  const scope = useWorkspaceScope();
  const entitlements = useEntitlements(clinic.id);
  const invoicingAccess = clinic.invoicingAccess ?? 'everyone';
  return {
    role: scope.role,
    isAdmin: scope.isAdmin,
    canEditSettings: scope.isAdmin,
    // Revenue-split money detail (Ledger → Credits bill amounts) is a Clinic/Clinic+ feature
    // regardless of role — an admin on Lite/Solo doesn't get it either.
    canViewPayouts: scope.isAdmin && entitlements.can('revenueSplit'),
    canViewTeamPay: scope.isAdmin && entitlements.can('teamPay'),
    canViewClinicalNotes: !scope.isFrontDesk,
    canUseExercises: (scope.role === 'admin' || scope.role === 'therapist') && hepAvailableForClinic(clinic),
    // Plan tier is the outermost gate (a Lite clinic can't bill no matter
    // what invoicingAccess says — see issue_invoice()'s own
    // precedence), then the two existing clinic-owned preferences.
    canBill:
      entitlements.can('invoicing') &&
      (invoicingAccess === 'everyone' || scope.isAdmin || scope.isFrontDesk),
    invoicingOnPlan: entitlements.can('invoicing'),
    invoiceRoleOk: invoicingAccess === 'everyone' || scope.isAdmin || scope.isFrontDesk,
    entitlementsLoading: entitlements.loading,
    canPrintNotes: entitlements.can('notePrinting'),
    canViewMonthlyStatement: scope.isAdmin,
    canCollectPayment: collectPaymentAllowed({
      invoicingAccess,
      isAdmin: scope.isAdmin,
      isFrontDesk: scope.isFrontDesk,
    }),
  };
}
