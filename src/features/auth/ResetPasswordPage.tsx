import { PasswordInput } from '@/components/PasswordInput';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { getSupabase } from '@/lib/supabase';
import { hasSupabaseConfig } from '@/lib/env';
import { authErrorMessage } from '@/lib/errors';
import { Field, btnPrimary, ErrorNote, AuthBrandHeader } from '@/components/ui';

/**
 * Landing page for a Supabase password-recovery or team-invite email link.
 * Handles both link shapes Supabase can send: an implicit-flow token in the
 * URL fragment (auto-detected by the client before this component mounts)
 * and a PKCE `?code=` query param (needs an explicit exchange, done below).
 */
export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);
  const [ready, setReady] = useState(false);
  const [inviteSetup, setInviteSetup] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!hasSupabaseConfig) return;
    const supabase = getSupabase()!;
    (async () => {
      const code = new URL(window.location.href).searchParams.get('code');
      if (code) await supabase.auth.exchangeCodeForSession(code);
      const { data } = await supabase.auth.getSession();
      setReady(Boolean(data.session));
      if (data.session) {
        const { data: userData } = await supabase.auth.getUser();
        setInviteSetup(userData.user?.user_metadata?.require_password_setup === true);
      }
      setChecking(false);
    })();
  }, []);

  if (!hasSupabaseConfig) {
    return (
      <div className="mx-4 mt-[max(3rem,env(safe-area-inset-top))] max-w-md rounded-[10px] border border-[var(--rust)] bg-[var(--rust-light)] p-6 text-sm text-[var(--rust-text)] sm:mx-auto sm:mt-24">
        <h1 className="font-display mb-2 text-base font-semibold">Supabase not configured</h1>
        <p>
          Copy <code>.env.example</code> to <code>.env</code> and restart the dev server.
        </p>
      </div>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }
    setBusy(true);
    const { error } = await getSupabase()!.auth.updateUser({
      password,
      data: { require_password_setup: false },
    });
    if (error) {
      setError(authErrorMessage(error));
      setBusy(false);
      return;
    }
    setDone(true);
    setBusy(false);
  }

  return (
    <div className="mx-auto max-w-sm px-4 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-24">
      <AuthBrandHeader
        subtitle={
          inviteSetup
            ? 'Choose a password to finish joining your clinic'
            : 'Choose a new password'
        }
      />
      <div className="space-y-4 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6">
        {checking ? (
          <p className="text-sm text-[var(--muted)]">Checking your link…</p>
        ) : done ? (
          <>
            <p className="text-sm text-[var(--ink)]">
              Password updated. You're signed in — continue to the app.
            </p>
            <button
              type="button"
              className={`${btnPrimary} w-full`}
              onClick={() => void navigate({ to: '/workspace' })}
            >
              Continue
            </button>
          </>
        ) : !ready ? (
          <>
            <p className="text-sm text-[var(--muted)]">
              This link has expired or was already used. If you set a password before, sign in with it. If not, choose
              Forgot password on the sign-in page, or ask your clinic to send the invite again.
            </p>
            <button type="button" className={`${btnPrimary} w-full`} onClick={() => void navigate({ to: '/' })}>
              Go to sign in
            </button>
          </>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4">
            <Field label="New password">
              <PasswordInput
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Field label="Confirm new password">
              <PasswordInput
                autoComplete="new-password"
                required
                minLength={8}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            <ErrorNote message={error} />
            <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
              {busy ? 'Saving…' : inviteSetup ? 'Set password & continue' : 'Set new password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
