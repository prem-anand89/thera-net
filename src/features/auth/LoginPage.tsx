import { PasswordInput } from '@/components/PasswordInput';
import { useEffect, useState, type FormEvent } from 'react';
import { getSupabase } from '@/lib/supabase';
import { hasSupabaseConfig } from '@/lib/env';
import { PRIVACY_URL, TERMS_URL } from '@/lib/website';
import { authErrorMessage } from '@/lib/errors';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { chosenPlan, chosenPlanAccountData, openedForSignup, signupLinkUsed } from './chosenPlan';
import { UnsyncedNotice } from '@/app/UnsyncedNotice';
import { EmailAddress } from '@/components/EmailAddress';
import { Field, inputCls, btnPrimary, btnSecondary, ErrorNote, AuthBrandHeader } from '@/components/ui';

/** Supabase sends a dead confirmation link back here with the reason in the address (#error_code=otp_expired). */
function deadLinkMessage(): string | null {
  const code = new URLSearchParams(window.location.hash.slice(1)).get('error_code');
  return code === 'otp_expired'
    ? 'This link has expired or was already used. Try signing in. If your email still needs confirming, you can send a new link from there.'
    : null;
}

/** Where a sign-up confirmation link lands: this app, at whatever address it is being used from. */
function confirmRedirect(): string {
  return `${window.location.origin}/workspace`;
}

/** Google's official four-color "G" mark, per Google's Sign in with Google
 *  branding guidelines — this is the one piece of UI that must render the
 *  same regardless of the app's own theme, so it's plain markup rather than
 *  a themed icon component. */
function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.964 10.706A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.706V4.962H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.038l3.007-2.332z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.962L3.964 7.294C4.672 5.167 6.656 3.58 9 3.58z"
      />
    </svg>
  );
}

/** Google's "light" branded button — fixed white/grey per Google's own
 *  brand guidelines rather than the app's theme tokens, so it stays
 *  recognizable as the Google button in both light and dark mode. */
function GoogleButton({
  onClick,
  busy,
  label,
}: {
  onClick: () => void;
  busy: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="flex w-full items-center justify-center gap-3 rounded-md border border-[#dadce0] bg-white px-4 py-2 text-sm font-medium text-[#3c4043] shadow-sm transition-shadow hover:shadow-md disabled:opacity-50"
    >
      <GoogleIcon />
      {label}
    </button>
  );
}

/** Shown wherever an account can be created: Sign up, and Google on the Sign in page (it signs a new person up too). */
function TermsLine({ action }: { action: string }) {
  const link = 'text-[var(--teal)] underline';
  return (
    <p className="text-center text-xs text-[var(--muted)]">
      {action}, you agree to our{' '}
      <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className={link}>
        Terms
      </a>{' '}
      and{' '}
      <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className={link}>
        Privacy Policy
      </a>
      .
    </p>
  );
}

export function LoginPage() {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>(() => (openedForSignup() ? 'signup' : 'signin'));
  useEffect(signupLinkUsed, []);
  // Said once: a refresh should not repeat it.
  useEffect(() => {
    if (deadLinkMessage()) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  }, []);
  const [plan] = useState(chosenPlan);
  const [planData] = useState(chosenPlanAccountData);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(deadLinkMessage);
  const [emailNotConfirmed, setEmailNotConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  /** The address a confirmation email was just sent to (the "Check your email" screen), else null. */
  const [signupSentTo, setSignupSentTo] = useState<string | null>(null);
  /** Sign-up answered for an address that already has an account (Supabase hides this; see onSignup). */
  const [signupExists, setSignupExists] = useState(false);
  const [confirmationResent, setConfirmationResent] = useState(false);

  if (!hasSupabaseConfig) {
    return (
      <div className="mx-4 mt-[max(3rem,env(safe-area-inset-top))] max-w-md rounded-[10px] border border-[var(--rust)] bg-[var(--rust-light)] p-6 text-sm text-[var(--rust-text)] sm:mx-auto sm:mt-24">
        <h1 className="font-display mb-2 text-base font-semibold">Supabase not configured</h1>
        <p>
          Copy <code>.env.example</code> to <code>.env</code> and fill in your Supabase project URL
          and anon key, then restart the dev server. See the README for the one-time project setup
          (migrations, seed, users).
        </p>
      </div>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setEmailNotConfirmed(false);
    setConfirmationResent(false);
    const { error } = await getSupabase()!.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) {
      let message = authErrorMessage(error);
      if (error.message.includes('Invalid login credentials')) {
        message = 'Incorrect email or password.';
      } else if (error.message.includes('Email not confirmed')) {
        message = 'Please check your email to confirm your account before signing in.';
        setEmailNotConfirmed(true);
      } else if (error.message.includes('too many')) {
        message = 'Too many login attempts. Please try again in a few minutes.';
      }
      console.error('Sign in error:', error);
      setError(message);
    }
  }

  async function onSignup(e: FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    setBusy(true);
    setError(null);
    setSignupExists(false);
    const { data, error } = await getSupabase()!.auth.signUp({
      email,
      password,
      // The confirmation link brings the person back to this app (whatever its address), not the project's Site URL.
      options: { emailRedirectTo: confirmRedirect(), ...(planData ? { data: planData } : {}) },
    });
    setBusy(false);
    if (error) {
      setError(authErrorMessage(error));
      return;
    }
    // Supabase does not reveal an existing account: it answers success with no identities and sends no email.
    // Saying "check your email" there leaves the person waiting for a message that never comes.
    if (data.user && (data.user.identities?.length ?? 0) === 0) {
      setSignupExists(true);
      return;
    }
    setPassword('');
    setConfirmPassword('');
    // A session means this project does not require confirmation: useSession picks it up and the app opens.
    if (data.session) return;
    setConfirmationResent(false);
    setSignupSentTo(email);
  }

  async function onRequestReset(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await getSupabase()!.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (error) {
      if (error.message.includes('rate limit')) {
        setError('Too many password reset requests. Please wait a few minutes and try again.');
        return;
      }
      console.error('Password reset error:', error);
    }
    // Always show the same success message — avoids revealing whether the email exists.
    setResetSent(true);
  }

  async function onGoogleSignIn() {
    setBusy(true);
    setError(null);
    // /workspace, not /reset-password — that page unconditionally shows a
    // "choose a new password" form to any session that lands on it, which
    // used to mean every Google sign-in got diverted into a confusing
    // mandatory password-setup step it never needed. /reset-password stays
    // reserved for actual recovery and invite links.
    const { error } = await getSupabase()!.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/workspace`,
      },
    });
    setBusy(false);
    if (error) {
      console.error('Google sign in error:', error);
      setError(authErrorMessage(error));
    }
  }

  async function onResendConfirmation() {
    setBusy(true);
    setError(null);
    const { error } = await getSupabase()!.auth.resend({ type: 'signup', email, options: { emailRedirectTo: confirmRedirect() } });
    setBusy(false);
    if (error) {
      console.error('Resend confirmation error:', error);
      setError(authErrorMessage(error));
    } else {
      setConfirmationResent(true);
    }
  }

  if (mode === 'signup') {
    return (
      <div className="mx-auto max-w-sm px-4 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-24">
        <AuthBrandHeader subtitle="Create an account" />
        <div className="space-y-4 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6">
          {signupSentTo ? (
            <>
              <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Check your email</h2>
              <p className="text-sm text-[var(--ink)]">
                We sent a link to <EmailAddress address={signupSentTo} after="." /> Open it to finish
                creating your account; it brings you straight back here.
              </p>
              <p className="text-xs text-[var(--muted)]">
                Not there after a minute? Look in Spam or Promotions, and check the address above is right.
              </p>
              <ErrorNote message={error} />
              {confirmationResent ? (
                <p className="text-xs text-[var(--moss-strong)]">Sent again. It can take a minute to arrive.</p>
              ) : (
                <button type="button" disabled={busy} className={`${btnSecondary} w-full`} onClick={() => void onResendConfirmation()}>
                  {busy ? 'Sending…' : 'Resend email'}
                </button>
              )}
              <button
                type="button"
                className="w-full text-center text-xs text-[var(--teal)] hover:underline"
                onClick={() => {
                  setSignupSentTo(null);
                  setError(null);
                }}
              >
                Wrong address? Change it
              </button>
              <button
                type="button"
                className="w-full text-center text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                onClick={() => {
                  setMode('signin');
                  setError(null);
                  setSignupSentTo(null);
                }}
              >
                ← Back to sign in
              </button>
            </>
          ) : (
            <>
              {plan && (
                <p className="text-sm text-[var(--ink)]">
                  You chose <span className="font-semibold">{PLAN_TIER_LABELS[plan]}</span>. You’ll start on {PLAN_TIER_LABELS.lite}, free, and we’ll set up{' '}
                  {PLAN_TIER_LABELS[plan]} with you.
                </p>
              )}
              <GoogleButton onClick={onGoogleSignIn} busy={busy} label="Sign up with Google" />
              <ErrorNote message={error} />
              {signupExists && (
                <div className="rounded-[10px] border border-[var(--border)] bg-[var(--paper)] p-3 text-sm text-[var(--ink)]">
                  <p>This email already has an account. Sign in instead, or reset the password if you have forgotten it.</p>
                  <div className="mt-2 flex gap-4 text-xs font-medium">
                    <button
                      type="button"
                      className="text-[var(--teal)] hover:underline"
                      onClick={() => {
                        setMode('signin');
                        setSignupExists(false);
                        setPassword('');
                        setConfirmPassword('');
                      }}
                    >
                      Sign in
                    </button>
                    <button
                      type="button"
                      className="text-[var(--teal)] hover:underline"
                      onClick={() => {
                        setMode('reset');
                        setSignupExists(false);
                      }}
                    >
                      Reset password
                    </button>
                  </div>
                </div>
              )}
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[var(--border)]" />
                <span className="mx-2 text-xs text-[var(--muted)]">or</span>
                <div className="flex-grow border-t border-[var(--border)]" />
              </div>
              <form onSubmit={onSignup} className="space-y-4">
                <Field label="Email">
                  <input
                    type="email"
                    autoComplete="email"
                    required
                    className={inputCls}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Field>
                <Field label="Password">
                  <PasswordInput
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
                <Field label="Confirm Password">
                  <PasswordInput
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </Field>
                <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
                  {busy ? 'Creating account…' : 'Sign up'}
                </button>
                <TermsLine action="By signing up" />
                <button
                  type="button"
                  className="w-full text-center text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setPassword('');
                    setConfirmPassword('');
                  }}
                >
                  ← Back to sign in
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'reset') {
    return (
      <div className="mx-auto max-w-sm px-4 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-24">
        <AuthBrandHeader subtitle="Reset your password" />
        <div className="space-y-4 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6">
          {resetSent ? (
            <p className="text-sm text-[var(--ink)]">
              If an account exists for <span className="font-medium">{email}</span>, a reset link
              has been sent — check your email and follow the link to choose a new password.
            </p>
          ) : (
            <form onSubmit={onRequestReset} className="space-y-4">
              <Field label="Email">
                <input
                  type="email"
                  autoComplete="email"
                  required
                  className={inputCls}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
              <ErrorNote message={error} />
              <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
                {busy ? 'Sending…' : 'Send reset link'}
              </button>
            </form>
          )}
          <button
            type="button"
            className="w-full text-center text-xs text-[var(--muted)] hover:text-[var(--ink)]"
            onClick={() => {
              setMode('signin');
              setError(null);
              setResetSent(false);
            }}
          >
            ← Back to sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-sm px-4 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-24">
      <AuthBrandHeader subtitle="Sign in" />
      <UnsyncedNotice />
      <div className="space-y-4 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6">
        <GoogleButton onClick={onGoogleSignIn} busy={busy} label="Sign in with Google" />
        <TermsLine action="By continuing with Google" />
        <ErrorNote message={error} />
        {emailNotConfirmed &&
          (confirmationResent ? (
            <p className="text-xs text-[var(--muted)]">
              Confirmation email resent — check your inbox (and spam folder).
            </p>
          ) : (
            <button
              type="button"
              className="text-xs text-[var(--teal)] hover:underline"
              disabled={busy}
              onClick={() => void onResendConfirmation()}
            >
              Resend confirmation email
            </button>
          ))}
        <div className="relative flex items-center">
          <div className="flex-grow border-t border-[var(--border)]" />
          <span className="mx-2 text-xs text-[var(--muted)]">or</span>
          <div className="flex-grow border-t border-[var(--border)]" />
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Email">
            <input
              type="email"
              autoComplete="username"
              required
              className={inputCls}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Password">
            <PasswordInput
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="text-center text-xs text-[var(--muted)] hover:text-[var(--ink)]"
              onClick={() => {
                setMode('reset');
                setError(null);
                setEmailNotConfirmed(false);
                setConfirmationResent(false);
              }}
            >
              Forgot password?
            </button>
            <button
              type="button"
              className="text-center text-xs text-[var(--muted)] hover:text-[var(--ink)]"
              onClick={() => {
                setMode('signup');
                setError(null);
                setEmail('');
                setPassword('');
                setEmailNotConfirmed(false);
                setConfirmationResent(false);
              }}
            >
              Don't have an account? Sign up
            </button>
          </div>
          <p className="text-xs text-[var(--muted)]">
            First sign-in needs a connection; after that the app works offline and syncs when back
            online.
          </p>
        </form>
      </div>
    </div>
  );
}
