import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useParams } from '@tanstack/react-router';
import { getSupabase, publicLogoUrl } from '@/lib/supabase';
import { hasSupabaseConfig } from '@/lib/env';
import { btnPrimary } from '@/components/ui';
import { PoweredBy } from '@/components/BrandMark';

/**
 * Public, unauthenticated patient feedback form — /f/$token. No login, no
 * Shell chrome (see Shell.tsx's early-return for this path). The token is
 * the entire authorization; get_feedback_request_by_token()/
 * submit_feedback_response() are the only anonymous write path in the app
 * (docs/HANDOFF-patient-comms.md). Both RPCs return the same generic
 * "invalid or expired" message regardless of the real reason, so this page
 * never tries to distinguish "not found" from "expired" from "already
 * responded" — showing that distinction back to the caller would turn the
 * endpoint into an oracle for probing which tokens exist.
 */
export function FeedbackFormPage() {
  const { token } = useParams({ strict: false }) as { token: string };
  const [clinicName, setClinicName] = useState<string | null>(null);
  const [clinicLogo, setClinicLogo] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [invalid, setInvalid] = useState(false);
  /** Not loaded (no connection, server busy): offers Try again. Says nothing about whether the link is good. */
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [googleReviewUrl, setGoogleReviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!hasSupabaseConfig) {
      setChecking(false);
      setInvalid(true);
      return;
    }
    const supabase = getSupabase()!;
    (async () => {
      const { data, error: rpcError } = await supabase.rpc('get_feedback_request_by_token', {
        p_token: token,
      });
      // The server's own refusal has the code P0001 with its one generic message; anything else never reached an answer.
      if (rpcError && !(rpcError.code === 'P0001' && /invalid or has expired/i.test(rpcError.message))) {
        setLoadFailed(true);
      } else if (rpcError || !data) {
        setInvalid(true);
      } else {
        const info = data as { clinicName: string; logoPath: string | null };
        setClinicName(info.clinicName);
        setClinicLogo(publicLogoUrl(info.logoPath));
      }
      setChecking(false);
    })();
  }, [token, attempt]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (rating < 1) {
      setError('Please choose a rating.');
      return;
    }
    setBusy(true);
    setError(null);
    const { data, error: rpcError } = await getSupabase()!.rpc('submit_feedback_response', {
      p_token: token,
      p_rating: rating,
      p_comment: comment.trim() || null,
    });
    setBusy(false);
    if (rpcError) {
      // Deliberately not toFriendlyMessage() here — that helper falls back
      // to a generic message for this RPC's error code (P0001), but this
      // RPC's raised text IS the message meant for the patient to read.
      setError(rpcError.message);
      return;
    }
    // The RPC itself decides whether this qualifies (rating = 5 AND the
    // clinic has one configured) — returns null for anything else, so no
    // client-side rating/URL logic needed here, just "show it if present".
    setGoogleReviewUrl((data as string | null) ?? null);
    setDone(true);
  }

  if (checking) {
    return <Centered>Loading…</Centered>;
  }

  if (loadFailed) {
    return (
      <Centered>
        <div className="space-y-4" role="alert">
          <p className="text-sm text-[var(--ink)]">Couldn’t load the feedback form. Check your internet connection and try again.</p>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              setLoadFailed(false);
              setChecking(true);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </button>
        </div>
      </Centered>
    );
  }

  if (invalid) {
    return (
      <Centered>
        <p className="text-sm text-[var(--muted)]">
          This link is invalid or has expired. Please contact the clinic if you'd still like to
          share feedback.
        </p>
      </Centered>
    );
  }

  if (done) {
    return (
      <Centered>
        <div className="space-y-4">
          <p className="text-sm text-[var(--ink)]">Thank you for your feedback!</p>
          {googleReviewUrl && (
            <a
              href={googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`${btnPrimary} inline-block`}
            >
              Leave a Google review
            </a>
          )}
        </div>
      </Centered>
    );
  }

  return (
    <div className="mx-auto max-w-sm px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:pt-16">
      <div className="mb-6 text-center">
        {clinicLogo && (
          <img
            src={clinicLogo}
            alt=""
            className="mx-auto mb-3 h-12 w-12 rounded-2xl border border-[var(--border)] object-cover"
          />
        )}
        <h1 className="font-display text-lg font-semibold text-[var(--ink)]">{clinicName}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">How was your visit?</p>
      </div>
      <form
        onSubmit={onSubmit}
        className="space-y-4 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-6"
      >
        <div className="flex justify-center gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`${n} star${n === 1 ? '' : 's'}`}
              onClick={() => setRating(n)}
              className="min-h-11 min-w-11 text-3xl leading-none"
            >
              <span className={n <= rating ? 'text-[var(--rust)]' : 'text-[var(--border)]'}>★</span>
            </button>
          ))}
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--muted)]">
            Anything you'd like to share? (optional)
          </span>
          <textarea
            className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--paper)] p-2 text-base text-[var(--ink)] sm:text-sm"
            rows={4}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
        {error && <p className="text-sm text-[var(--rust)]">{error}</p>}
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
          {busy ? 'Submitting…' : 'Submit feedback'}
        </button>
      </form>
      <PoweredBy />
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="flex min-h-[60vh] items-center justify-center px-6 text-center">{children}</div>
      <PoweredBy />
    </>
  );
}
