import { useEffect, useState, type FormEvent } from 'react';
import { btnPrimary, btnSecondary, ErrorNote, Field, inputCls } from '@/components/ui';
import { toFriendlyMessage } from '@/lib/errors';
import { getSupabase } from '@/lib/supabase';

const card = 'mx-auto max-w-sm space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5';

function CodeForm({ factorId, button, onDone }: { factorId: string; button: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || code.length !== 6) return;
    setBusy(true);
    setError(null);
    const { error: failed } = await getSupabase()!.auth.mfa.challengeAndVerify({ factorId, code });
    setBusy(false);
    if (failed) {
      setCode('');
      setError(/invalid|expired/i.test(failed.message) ? 'That code didn’t work. Wait for the next one and try again.' : toFriendlyMessage(failed));
    } else onDone();
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="6-digit code">
        <input
          className={`${inputCls} font-num text-center text-xl tracking-[0.4em]`}
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        />
      </Field>
      <ErrorNote message={error} />
      <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || code.length !== 6}>
        {busy ? 'Checking…' : button}
      </button>
    </form>
  );
}

/** Asks for the authenticator code. Shown when the server says it needs one (none yet, or older than 12 hours). */
export function EnterCode({ onDone }: { onDone: () => void }) {
  const [factorId, setFactorId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void getSupabase()!
      .auth.mfa.listFactors()
      .then(({ data }) => setFactorId(data?.totp[0]?.id ?? null));
  }, []);
  return (
    <section className={card}>
      <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Enter your code</h1>
      {factorId === null ? (
        <p className="text-sm text-[var(--muted)]">This login has no authenticator app. It can only be reset in the Supabase dashboard.</p>
      ) : (
        <>
          <p className="text-sm text-[var(--muted)]">Open your authenticator app and type the code for TheraNet.</p>
          {factorId && <CodeForm factorId={factorId} button="Continue" onDone={onDone} />}
        </>
      )}
    </section>
  );
}

/**
 * `/platform-admin?setup=1`: adds an authenticator app to the login in use. Anyone signed in may do this to their own login;
 * it gives access to nothing. The owner does it first, and only then is the login made the owner's (`make_owner`).
 */
export function SetUpAuthenticator() {
  const [state, setState] = useState<{ kind: 'start' } | { kind: 'done' } | { kind: 'scan'; factorId: string; qr: string; secret: string }>({ kind: 'start' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    void getSupabase()!
      .auth.mfa.listFactors()
      .then(({ data }) => {
        if (data?.totp.length) setState({ kind: 'done' });
        setBusy(false);
      });
  }, []);

  async function start() {
    setBusy(true);
    setError(null);
    const { mfa } = getSupabase()!.auth;
    // One left half-done (the page was closed before the code) would block a new one with the same name.
    const { data: before } = await mfa.listFactors();
    for (const f of before?.all ?? []) if (f.status === 'unverified') await mfa.unenroll({ factorId: f.id });
    const { data, error: failed } = await mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'TheraNet' });
    setBusy(false);
    if (failed) setError(toFriendlyMessage(failed));
    else setState({ kind: 'scan', factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  return (
    <section className={card}>
      <h1 className="font-display text-lg font-semibold text-[var(--ink)]">Authenticator app</h1>
      {state.kind === 'done' ? (
        <p role="status" className="text-sm text-[var(--ink)]">Your authenticator app is set up on this login.</p>
      ) : state.kind === 'start' ? (
        <>
          <p className="text-sm text-[var(--muted)]">Install an authenticator app on your phone first, such as Google Authenticator. Then press Start.</p>
          <ErrorNote message={error} />
          <button type="button" className={`${btnPrimary} w-full`} disabled={busy} onClick={() => void start()}>
            Start
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-[var(--muted)]">In the authenticator app, add an account and scan this. On the same phone, choose “Enter a setup key” and paste the key.</p>
          <img src={state.qr} alt="Setup QR code" className="mx-auto h-48 w-48 rounded-lg border border-[var(--border)] bg-white p-2" />
          <div className="flex items-center justify-between gap-3">
            <code className="min-w-0 text-xs break-all text-[var(--ink)]">{state.secret}</code>
            <button type="button" className={`${btnSecondary} shrink-0`} onClick={() => void navigator.clipboard?.writeText(state.secret)}>
              Copy key
            </button>
          </div>
          <CodeForm factorId={state.factorId} button="Turn on" onDone={() => setState({ kind: 'done' })} />
        </>
      )}
    </section>
  );
}
