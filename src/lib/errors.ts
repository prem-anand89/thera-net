import type { PostgrestError } from '@supabase/supabase-js';
import { planAndAbove } from '@/domain/plans';
import { hasSupabaseConfig } from './env';

const GENERIC_FALLBACK = 'Something went wrong. Try again, and if it keeps happening, tell your admin.';
const OFFLINE_MESSAGE = "You're offline (or not connected to the server). Check your connection and try again.";

// Ordered [matcher, friendly message] pairs checked against the error message.
// Covers this app's own SQL `raise exception` text (all come back with Postgrest
// code P0001, so message matching is the only way to tell them apart) plus a
// few common unique-constraint names.
const MESSAGE_PATTERNS: Array<[RegExp, string]> = [
  [
    /failed to fetch|load failed|networkerror|network request failed|network unreachable/i,
    "Can't reach the server right now. Your changes are saved on this device and will sync when the connection is back.",
  ],
  [
    /inpatient admissions are not included/i,
    `Inpatient admissions are not included in this clinic's plan. They come with ${planAndAbove('inpatient')}.`,
  ],
  [/invoicing is not included/i, `Bills are not included in this clinic's plan. They come with ${planAndAbove('invoicing')}.`],
  [/locking a pay month is not included/i, `Locking a pay month is not included in this clinic's plan. It comes with ${planAndAbove('teamPay')}.`],
  // Plan limits (enforce_roster_cap, enforce_member_seat_cap), in their wording before and after 25 Dec 2026.
  [
    /plan includes \d+ (team member|therapist)/i,
    "Your plan's therapists are all in use. To add another, upgrade or stop treating patients for someone.",
  ],
  [
    /plan (includes \d+ front desk login|does not include front desk logins)/i,
    'Your plan has no front desk login left. Upgrade to add another.',
  ],
  [/plan (allows up to|includes) \d+ (team )?login/i, "Your plan's logins are all in use. Upgrade, or remove one, to add another."],
  [
    /patients cannot be admitted until payment resumes/i,
    "This clinic's plan is read-only, so patients cannot be admitted until payment resumes.",
  ],
  [
    /issued invoices are immutable/i,
    'This invoice has already been issued and can no longer be edited. Create an amendment instead.',
  ],
  [/visit is on an invoice; its services are frozen/i, 'This visit is already billed, so its services can no longer be changed.'],
  [
    /package already has \d+ of \d+ sessions/i,
    "This package has no sessions left, so this visit can't be saved to it. Check the package, or change the visit to a single session.",
  ],
  // payment_changes (20270211100000)
  [/payment is not on the server any more/i, 'This payment is not on the server. It may have been removed on another device, or not been sent yet. Close this and open it again.'],
  [/(payment|advance) was changed by someone else/i, 'Someone else changed this at the same time. Close this and open it again to see how it is now.'],
  [/amount is more than this visit's bill/i, "That is more than this visit still owes. Check the amount, or change the visit's bill first."],
  [/amount is more than what is due on that visit/i, 'That visit owes less than this payment. Choose another visit.'],
  [/payment date cannot be in the future/i, 'The date can’t be in the future.'],
  [/refund date is before the payment/i, 'The refund can’t be dated before the payment.'],
  [/refund is more than what is left/i, 'That is more than what is left to refund.'],
  [/more than this was already refunded/i, 'More than that was already refunded from this payment.'],
  [/more than this was already used or refunded/i, 'More than that was already used or refunded from this advance.'],
  [
    /draw down more than the advance/i,
    "This payment uses more of the patient's advance than is left. Check the advance on the patient's page and collect this visit another way.",
  ],
  [
    /plan allows \d+ visits\/month/i,
    'This clinic has used all of its visits for that month. The visit stays on this device and is sent once the plan is upgraded.',
  ],
  [
    /read-only -- new visits cannot be added/i,
    "This clinic's plan is read-only, so new visits can't be added. This one stays on this device and is sent once payment resumes.",
  ],
  [
    /read-only -- new patients cannot be added/i,
    "This clinic's plan is read-only, so new patients can't be added. This one stays on this device and is sent once payment resumes.",
  ],
  [/This note is completed\. Choose Edit/i, 'This note is completed. Choose Edit on the note to reopen it, then save again.'],
  [/note is completed and can no longer be changed/i, 'This note is completed and can no longer be changed.'],
  [/Only an admin or the visit's therapist can delete a visit/i, "Only an admin or the visit's therapist can remove a visit."],
  [/remove a visit you logged only on the same day/i, 'You can remove a visit you logged only on the same day, before any payment, bill or completed note.'],
  [
    /visit is on issued invoice.*it cannot be deleted/i,
    'This visit is on an issued invoice and cannot be deleted. Create an amendment instead.',
  ],
  [
    /visit is on issued invoice.*financial fields are frozen/i,
    'This visit is on an issued invoice, so its billing details are locked. Create an amendment instead.',
  ],
  [
    /Therapist is not a member of this clinic/i,
    'The selected therapist is not a member of this clinic. Please select a valid therapist.',
  ],
  [
    /(?<!Therapist is )not a member of this clinic/i,
    "You don't have access to this clinic. Try signing out and back in, or ask your admin.",
  ],
  [
    /belongs to another clinic/i,
    'This patient belongs to another clinic. Switch to that clinic in the account menu and try again.',
  ],
  [
    /^not signed in$/i,
    "Your session isn't active — this can happen right after confirming your email in a different browser or tab. Sign out and sign back in, then try again.",
  ],
  [
    /new row violates row-level security policy/i,
    "You don't have permission to save this change — it may belong to another therapist. Ask your admin if this looks wrong.",
  ],
  [
    /one or more visits are missing, deleted, or already invoiced/i,
    'One of the selected visits is no longer available (it may already be on another invoice). Refresh and try again.',
  ],
  [/Nothing to bill/i, 'These visits have no charge, so there is nothing to put on an invoice.'],
  [/must belong to the same patient/i, 'An invoice can only cover one patient. Select visits of a single patient.'],
  [/must belong to the same department/i, 'Cannot combine visits from different departments on one invoice.'],
  [/Advance belongs to a different department/i, 'This advance belongs to a different department and cannot be applied to this visit.'],
  [
    /does not match the visits|do not add up to its total|does not match its visits|No visits on this invoice/i,
    "This invoice doesn't match the visits selected. Refresh the page and try again; if it keeps happening, tell your admin.",
  ],
  [
    /patient has \d+ visit\(s\); hide the patient instead/i,
    'This patient has recorded visits and cannot be permanently deleted. Use "Hide" instead.',
  ],
  [/patient not found/i, 'This patient could not be found. They may have been removed already — try refreshing.'],
  [
    /therapist has \d+ linked record\(s\); deactivate instead/i,
    'This therapist has visits, notes, or invoices on record and cannot be permanently deleted. Deactivate them instead.',
  ],
  [/therapist not found/i, 'This therapist could not be found. They may have been removed already — try refreshing.'],
  [
    /only clinic admins can permanently delete a therapist/i,
    'Only clinic admins can do this. Ask an admin if you need it done.',
  ],
  [/only clinic admins can wipe clinic data/i, 'Only clinic admins can do this. Ask an admin if you need it done.'],
  [
    /duplicate key value violates unique constraint "patients_clinic_id_mrno_key"/i,
    'A patient with this MR number already exists in this clinic.',
  ],
  [
    /duplicate key value violates unique constraint "service_catalog_clinic_id_name_key"/i,
    'A service with this name already exists.',
  ],
  [
    /duplicate key value violates unique constraint "invoices_clinic_id_invoice_no_key"/i,
    'An invoice with this number already exists.',
  ],
  [
    /violates check constraint "patients_referring_source_check"/i,
    'That referral source is not valid. Pick one of the listed options and save again.',
  ],
  [/duplicate key value violates unique constraint/i, 'That record already exists — check for a duplicate.'],
];

// Postgres/Postgrest error codes used as a fallback when no message pattern
// above matches. P0001 (generic raise exception) is deliberately excluded —
// this app's own exceptions all use it, so it can't distinguish between them.
const CODE_MESSAGES: Record<string, string> = {
  '23505': 'That record already exists — check for a duplicate.',
  '23503': "This action isn't allowed because other records still depend on it.",
  '23514': "This change doesn't match what the clinic allows. Check the fields and try again.",
  '42501': "You don't have permission to do that.",
};

function isPostgrestError(e: unknown): e is PostgrestError {
  return typeof e === 'object' && e !== null && 'message' in e && 'code' in e;
}

function isNetworkError(e: unknown): boolean {
  return e instanceof TypeError && /fetch|load failed|networkerror/i.test(e.message);
}

function matchPattern(message: string): string | undefined {
  return MESSAGE_PATTERNS.find(([pattern]) => pattern.test(message))?.[1];
}

const NETWORK_MESSAGE = /failed to fetch|load failed|networkerror|network request failed|network unreachable|retryable/i;

const TOO_MANY_MESSAGE = 'Too many attempts. Wait a few minutes, then try again.';
const EXPIRED_LINK_MESSAGE = 'This link has expired or was already used. Go back to sign in and ask for a new one.';
const AUTH_FALLBACK = 'Something went wrong. Please try again. If it keeps happening, email support@theranet.in.';

// Supabase Auth error codes (https://supabase.com/docs/guides/auth/debugging/error-codes).
const AUTH_CODE_MESSAGES: Record<string, string> = {
  same_password: 'This is the same as your current password. Choose a different one.',
  weak_password: 'That password is too easy to guess. Use a longer one with letters, numbers and a symbol.',
  otp_expired: EXPIRED_LINK_MESSAGE,
  flow_state_expired: EXPIRED_LINK_MESSAGE,
  flow_state_not_found: EXPIRED_LINK_MESSAGE,
  bad_code_verifier: EXPIRED_LINK_MESSAGE,
  session_expired: 'Your session has ended. Go back to sign in. If you came from an email link, ask for a new one.',
  session_not_found: 'Your session has ended. Go back to sign in. If you came from an email link, ask for a new one.',
  reauthentication_needed: 'For your security, sign out, sign in again, then change your password.',
  over_request_rate_limit: TOO_MANY_MESSAGE,
  over_email_send_rate_limit: TOO_MANY_MESSAGE,
  invalid_credentials: 'Incorrect email or password.',
  email_not_confirmed: 'Please check your email to confirm your account before signing in.',
  user_already_exists: 'There is already an account for this email. Sign in, or reset your password.',
  email_exists: 'There is already an account for this email. Sign in, or reset your password.',
  email_address_invalid: 'Check the email address and try again.',
  signup_disabled: 'New sign-ups are closed at the moment. Email support@theranet.in.',
  user_banned: 'This account is blocked. Email support@theranet.in.',
};

/**
 * Messages for sign-in, sign-up and password errors. Separate from {@link toFriendlyMessage}: Supabase Auth errors carry
 * `message` and `code` like database errors do, and someone who cannot sign in has no admin to ask and nothing saved on
 * the device.
 */
export function authErrorMessage(e: unknown): string {
  const err = (typeof e === 'object' && e !== null ? e : {}) as {
    name?: unknown; message?: unknown; code?: unknown; status?: unknown; reasons?: unknown;
  };
  const name = String(err.name ?? '');
  const message = String(err.message ?? '');
  if (!hasSupabaseConfig || isNetworkError(e) || NETWORK_MESSAGE.test(`${name} ${message}`)) {
    return "Can't reach the server. Check your connection and try again.";
  }
  if (Array.isArray(err.reasons) && err.reasons.includes('pwned')) {
    return 'This password has appeared in a data leak. Choose a different one.';
  }
  const byCode = typeof err.code === 'string' ? AUTH_CODE_MESSAGES[err.code] : undefined;
  if (byCode) return byCode;
  if (name === 'AuthSessionMissingError') return AUTH_CODE_MESSAGES.session_not_found!;
  if (err.status === 429 || /rate limit|too many/i.test(message)) return TOO_MANY_MESSAGE;
  if (/already registered/i.test(message)) return AUTH_CODE_MESSAGES.user_already_exists!;
  return AUTH_FALLBACK;
}

/** Translate any thrown value from a catch block into a message safe to show a clinic user. */
export function toFriendlyMessage(e: unknown): string {
  if (!hasSupabaseConfig || isNetworkError(e)) return OFFLINE_MESSAGE;

  if (isPostgrestError(e)) {
    const byPattern = matchPattern(e.message);
    if (byPattern) return byPattern;
    const byCode = e.code && e.code !== 'P0001' ? CODE_MESSAGES[e.code] : undefined;
    return byCode ?? GENERIC_FALLBACK;
  }

  if (e instanceof Error) {
    return matchPattern(e.message) ?? e.message;
  }

  return GENERIC_FALLBACK;
}
