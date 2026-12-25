import { AuthApiError, AuthSessionMissingError, AuthWeakPasswordError } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./env', () => ({ hasSupabaseConfig: true }));

const { toFriendlyMessage, authErrorMessage } = await import('./errors');

function postgrestError(message: string, code: string) {
  return { message, code, details: null, hint: null } as never;
}

describe('toFriendlyMessage', () => {
  it('translates known P0001 raise-exception text', () => {
    expect(toFriendlyMessage(postgrestError('issued invoices are immutable; corrections require an amendment record', 'P0001'))).toBe(
      'This invoice has already been issued and can no longer be edited. Create an amendment instead.'
    );
  });

  it('explains a refused admission: plan without inpatient, and a read-only plan', () => {
    expect(
      toFriendlyMessage(postgrestError('inpatient admissions are not included in the Solo plan -- upgrade to Clinic or above', '42501'))
    ).toMatch(/not included in this clinic's plan/);
    expect(
      toFriendlyMessage(postgrestError("this clinic's plan is read-only -- patients cannot be admitted until payment resumes", '42501'))
    ).toMatch(/read-only, so patients cannot be admitted/);
  });

  it('gives plan limits a plain message, in the old and the new server wording', () => {
    const msg = (text: string) => toFriendlyMessage(postgrestError(text, 'P0001'));
    const therapists = "Your plan's therapists are all in use. To add another, upgrade or stop treating patients for someone.";
    expect(msg('Your plan includes 1 team member(s) without a login, and they are all in use. Switch one off, or upgrade, to add another.')).toBe(therapists);
    expect(msg('Your plan includes 5 therapists, and they are all in use.')).toBe(therapists);
    const logins = "Your plan's logins are all in use. Upgrade, or remove one, to add another.";
    expect(msg("This clinic's plan allows up to 1 team login. Upgrade to add more.")).toBe(logins);
    expect(msg('Your plan includes 8 logins, and they are all in use.')).toBe(logins);
    const desk = 'Your plan has no front desk login left. Upgrade to add another.';
    expect(msg('Your plan includes 2 front desk logins, and they are all in use.')).toBe(desk);
    expect(msg('Your plan does not include front desk logins.')).toBe(desk);
  });

  it('names the plan a missing feature comes with, whatever the server calls the plan', () => {
    for (const text of ['invoicing is not included in the Lite plan -- upgrade to Solo or above', 'invoicing is not included in the Starter plan -- it comes with Solo and above']) {
      expect(toFriendlyMessage(postgrestError(text, 'P0001'))).toBe("Bills are not included in this clinic's plan. They come with Solo and above.");
    }
    for (const text of ['inpatient admissions are not included in the Solo plan -- upgrade to Clinic or above', 'inpatient admissions are not included in the Solo plan -- they come with Practice and above']) {
      expect(toFriendlyMessage(postgrestError(text, '42501'))).toMatch(/They come with Practice and above/);
    }
    expect(toFriendlyMessage(postgrestError('Locking a pay month is not included in the Solo plan; upgrade to Clinic or above.', '42501'))).toMatch(/comes with Practice and above/);
  });

  it('distinguishes the two "visit is on issued invoice" variants with an interpolated id', () => {
    const invoiceId = '3f2b6c1a-000-000-000-abcdef123456';
    expect(
      toFriendlyMessage(postgrestError(`visit is on issued invoice ${invoiceId}; it cannot be deleted`, 'P0001'))
    ).toBe('This visit is on an issued invoice and cannot be deleted. Create an amendment instead.');
    expect(
      toFriendlyMessage(postgrestError(`visit is on issued invoice ${invoiceId}; financial fields are frozen`, 'P0001'))
    ).toBe('This visit is on an issued invoice, so its billing details are locked. Create an amendment instead.');
  });

  it('prefers a specific unique-constraint pattern over the generic code message', () => {
    expect(
      toFriendlyMessage(
        postgrestError('duplicate key value violates unique constraint "patients_clinic_id_mrno_key"', '23505')
      )
    ).toBe('A patient with this MR number already exists in this clinic.');
  });

  it('gives an actionable message for an RLS rejection (e.g. editing a colleague\'s visit)', () => {
    expect(
      toFriendlyMessage(
        postgrestError(
          'new row violates row-level security policy (USING expression) for table "visits"',
          '42501'
        )
      )
    ).toBe("You don't have permission to save this change — it may belong to another therapist. Ask your admin if this looks wrong.");
  });

  it('falls back to the generic 42501 code message when the RLS wording doesn\'t match the pattern', () => {
    expect(toFriendlyMessage(postgrestError('permission denied for table visits', '42501'))).toBe(
      "You don't have permission to do that."
    );
  });

  it('falls back to the generic code message for an unrecognized 23505', () => {
    expect(toFriendlyMessage(postgrestError('duplicate key value violates unique constraint "some_other_key"', '23505'))).toBe(
      'That record already exists — check for a duplicate.'
    );
  });

  it('treats a network TypeError as offline', () => {
    expect(toFriendlyMessage(new TypeError('Failed to fetch'))).toBe(
      "You're offline (or not connected to the server). Check your connection and try again."
    );
  });

  it('falls back for an unrecognized value', () => {
    expect(toFriendlyMessage({ weird: 'object' })).toBe(
      'Something went wrong. Try again, and if it keeps happening, tell your admin.'
    );
    expect(toFriendlyMessage(42)).toBe('Something went wrong. Try again, and if it keeps happening, tell your admin.');
  });

  it('passes through an already-friendly hand-written Error unchanged', () => {
    expect(toFriendlyMessage(new Error('Select a therapist'))).toBe('Select a therapist');
    expect(toFriendlyMessage(new Error('Supabase is not configured'))).toBe('Supabase is not configured');
  });

  it('translates the hard_delete_therapist rejection', () => {
    expect(
      toFriendlyMessage(postgrestError('therapist has 3 linked record(s); deactivate instead of deleting', 'P0001'))
    ).toBe('This therapist has visits, notes, or invoices on record and cannot be permanently deleted. Deactivate them instead.');
  });

  it('translates a referring-source check constraint into an actionable message', () => {
    expect(
      toFriendlyMessage(
        postgrestError(
          'new row for relation "patients" violates check constraint "patients_referring_source_check"',
          '23514'
        )
      )
    ).toBe('That referral source is not valid. Pick one of the listed options and save again.');
  });
});

describe('toFriendlyMessage: invoice integrity checks', () => {
  const friendly = (m: string) => toFriendlyMessage(new Error(`Could not issue invoice: ${m}`));

  it('a zero total says there is nothing to bill', () => {
    expect(friendly('Nothing to bill: these visits have no charge')).toBe(
      'These visits have no charge, so there is nothing to put on an invoice.'
    );
  });

  it('visits of two patients say an invoice covers one patient', () => {
    expect(friendly('All visits on one invoice must belong to the same patient')).toBe(
      'An invoice can only cover one patient. Select visits of a single patient.'
    );
  });

  it.each([
    "The invoice total does not match the visits' bills",
    'The invoice lines do not add up to its total',
    'The patient on this invoice does not match its visits',
    'No visits on this invoice',
  ])('"%s" asks to refresh and try again', (message) => {
    expect(friendly(message)).toBe(
      "This invoice doesn't match the visits selected. Refresh the page and try again; if it keeps happening, tell your admin."
    );
  });
});

describe('toFriendlyMessage when Supabase is not configured', () => {
  it('always reports offline', async () => {
    vi.resetModules();
    vi.doMock('./env', () => ({ hasSupabaseConfig: false }));
    const { toFriendlyMessage: toFriendlyMessageUnconfigured } = await import('./errors');
    expect(toFriendlyMessageUnconfigured(new Error('anything'))).toBe(
      "You're offline (or not connected to the server). Check your connection and try again."
    );
  });
});

describe('authErrorMessage', () => {
  it('a dropped connection on sign-up does not claim anything was saved on the device', () => {
    const e = Object.assign(new Error('Load failed'), { name: 'AuthRetryableFetchError' });
    const msg = authErrorMessage(e);
    expect(msg).toBe("Can't reach the server. Check your connection and try again.");
    expect(msg).not.toMatch(/saved on this device/);
  });

  it('other auth errors keep their own text', () => {
    expect(authErrorMessage(new Error('User already registered'))).toBe('There is already an account for this email. Sign in, or reset your password.');
  });
});

describe('authErrorMessage with real Supabase Auth errors', () => {
  const cases: Array<[unknown, RegExp]> = [
    [new AuthApiError('New password should be different from the old password.', 422, 'same_password'), /same as your current password/],
    [new AuthWeakPasswordError('Password is too weak.', 422, ['length']), /too easy to guess/],
    [new AuthWeakPasswordError('Password is known to be weak.', 422, ['pwned']), /data leak/],
    [new AuthApiError('Email link is invalid or has expired', 403, 'otp_expired'), /expired or was already used/],
    [new AuthApiError('email rate limit exceeded', 429, 'over_email_send_rate_limit'), /Too many attempts/],
    [new AuthApiError('Request rate limit reached', 429, undefined), /Too many attempts/],
    [new AuthApiError('Invalid login credentials', 400, 'invalid_credentials'), /Incorrect email or password/],
    [new AuthSessionMissingError(), /session has ended/],
    [new AuthApiError('Database error saving new user', 500, 'unexpected_failure'), /support@theranet\.in/],
    [{ something: 'odd' }, /support@theranet\.in/],
  ];

  it.each(cases)('%s', (error, expected) => {
    const msg = authErrorMessage(error);
    expect(msg).toMatch(expected);
    expect(msg).not.toMatch(/admin/i);
  });
});
