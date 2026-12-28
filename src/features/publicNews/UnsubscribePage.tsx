import { useState } from 'react';
import { useParams } from '@tanstack/react-router';
import { BrandLogo } from '@/components/BrandMark';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { getSupabase } from '@/lib/supabase';

/**
 * Stopping product news (`/unsubscribe/<id of the email>`), with no sign-in. Nothing happens until the button is pressed,
 * because mail scanners open links by themselves.
 */
export function UnsubscribePage() {
  const { messageId } = useParams({ strict: false }) as { messageId: string };
  const [state, setState] = useState<'ask' | 'stopped' | 'started' | 'unknown'>('ask');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(stop: boolean) {
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error('not configured');
      const { data, error: failed } = await supabase.rpc('set_product_news', { p_message: messageId, p_stop: stop });
      if (failed) throw failed;
      setState(data ? (stop ? 'stopped' : 'started') : 'unknown');
    } catch {
      setError('That did not work. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  const words = {
    ask: ['Stop product news?', 'You will still get important emails, such as payments, changes to the Terms and sign-in links.'],
    stopped: ['Product news is stopped', 'You will still get important emails about your account.'],
    started: ['Product news is on again', 'You can stop it from any of those emails.'],
    unknown: ['This link does not work', 'Reply to any email from TheraNet and we will stop them for you.'],
  }[state];

  return (
    <main className="mx-auto min-h-screen max-w-sm space-y-5 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <BrandLogo height={30} />
      <div role="status" className="space-y-2">
        <h1 className="font-display text-xl font-semibold text-[var(--ink)]">{words[0]}</h1>
        <p className="text-sm text-[var(--muted)]">{words[1]}</p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-[var(--error)]">
          {error}
        </p>
      )}
      {state === 'ask' && (
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => void set(true)}>
          {busy ? 'Stopping…' : 'Stop product news'}
        </button>
      )}
      {state === 'stopped' && (
        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void set(false)}>
          Undo
        </button>
      )}
    </main>
  );
}
