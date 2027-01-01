import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { useSession } from '@/app/useSession';
import { findGuides } from '@/components/helpGuides';
import type { HelpView } from '@/components/help';
import { Steps } from '@/components/Steps';
import { btnPrimary, btnSecondary, Field, inputCls, pillAccent, pillNeutral, SheetDialog } from '@/components/ui';
import { minimumTierFor, PLAN_TIER_LABELS } from '@/domain/plans';
import { toFriendlyMessage } from '@/lib/errors';
import { getSupabase } from '@/lib/supabase';
import { SUPPORT_WHATSAPP } from '@/lib/website';

type View = HelpView | 'support' | 'bug' | 'feature' | 'sent';
type Form = Exclude<View, 'menu' | 'sent'>;

/** Each form: its title, the one box to write in, and how the message to support begins. */
const FORMS: Record<Form, { title: string; label: string; placeholder: string; category: 'support' | 'bug' | 'feature'; begin: string }> = {
  support: { title: 'Write to us', label: 'How can we help?', placeholder: 'Tell us what you need help with', category: 'support', begin: 'Topic: Question' },
  call: { title: 'Ask for a call', label: 'When suits you, and on which number?', placeholder: 'Weekdays after 6 PM, on the clinic’s number', category: 'support', begin: 'Topic: Setup call' },
  bug: { title: 'Report a problem', label: 'What went wrong?', placeholder: 'What you pressed, and what happened', category: 'bug', begin: 'What went wrong:' },
  feature: { title: 'Suggest an idea', label: 'Your idea', placeholder: 'What should TheraNet do?', category: 'feature', begin: 'The idea:' },
};

/** Help: guides to search, and ways to reach TheraNet. `start` opens one of its forms at once. */
export function HelpFeedbackDialog({ isOpen, onClose, start = 'menu' }: { isOpen: boolean; onClose: () => void; start?: HelpView }) {
  return isOpen ? <Help onClose={onClose} start={start} /> : null;
}

function Help({ onClose, start }: { onClose: () => void; start: HelpView }) {
  const { session } = useSession();
  const clinic = useClinic();
  const plan = useEntitlements(clinic.id);
  const [view, setView] = useState<View>(start);
  const [find, setFind] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = (next: View) => {
    setError(null);
    setView(next);
  };
  async function send(form: Form) {
    if (busy || !message.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase client not found');
      const { error: failed } = await supabase.functions.invoke('brevo-mailer', {
        body: {
          type: 'feedback',
          category: FORMS[form].category,
          message: `${FORMS[form].begin}\n\n${message.trim()}`,
          userId: session?.user.id,
          userName: session?.user.user_metadata?.display_name || session?.user.email,
          clinicId: clinic?.id,
        },
      });
      if (failed) throw failed;
      setMessage('');
      setView('sent');
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (view === 'sent') {
    return (
      <SheetDialog open title="Message sent" onClose={onClose} footer={<button type="button" className={btnPrimary} onClick={onClose}>Close</button>}>
        <p role="status" className="text-sm text-[var(--ink)]">Thank you. We’ll answer by email or call you.</p>
      </SheetDialog>
    );
  }

  if (view !== 'menu') {
    const form = FORMS[view];
    return (
      <SheetDialog
        open
        title={form.title}
        onClose={onClose}
        busy={busy}
        error={error}
        footer={
          <>
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => go('menu')}>
              Back
            </button>
            <button type="button" className={btnPrimary} disabled={busy || !message.trim()} onClick={() => void send(view)}>
              {busy ? 'Sending…' : 'Send'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label={form.label}>
            <textarea rows={4} className={inputCls} disabled={busy} placeholder={form.placeholder} value={message} onChange={(e) => setMessage(e.target.value)} />
          </Field>
          <p className="text-xs text-[var(--muted)]">Your clinic’s name, phone and your email go with it. Please leave out patients’ names.</p>
        </div>
      </SheetDialog>
    );
  }

  const guides = findGuides(find);
  return (
    <SheetDialog open title="Help" onClose={onClose} footer={<button type="button" className={btnSecondary} onClick={onClose}>Close</button>}>
      <div className="space-y-4">
        <input type="search" aria-label="Search help" placeholder="What do you need help with?" className={inputCls} value={find} onChange={(e) => setFind(e.target.value)} />
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {guides.map((g) => (
            <li key={g.title}>
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center px-3.5 py-2 text-sm font-medium text-[var(--ink)]">{g.title}</summary>
                <div className="px-3.5 pb-4">
                  <Steps items={g.steps} />
                  {g.needs && !plan.planPending && !plan.can(g.needs) && (
                    <p className="mt-3 text-xs text-[var(--muted)]">Included from the {PLAN_TIER_LABELS[minimumTierFor(g.needs)]} plan.</p>
                  )}
                </div>
              </details>
            </li>
          ))}
          {guides.length === 0 && <li className="px-3.5 py-3 text-sm text-[var(--muted)]">No guide for that yet. Ask us below.</li>}
        </ul>
        <section aria-label="Ask TheraNet" className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--ink)]">Ask TheraNet</h3>
          <div className="flex flex-wrap gap-2">
            {SUPPORT_WHATSAPP && (
              <a href={`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(`Hi TheraNet, this is ${clinic?.name ?? 'a clinic'}. I need help with `)}`} target="_blank" rel="noopener noreferrer" className={pillAccent}>
                WhatsApp
              </a>
            )}
            <button type="button" className={pillAccent} onClick={() => go('support')}>
              Write to us
            </button>
            <button type="button" className={pillAccent} onClick={() => go('call')}>
              Ask for a call
            </button>
            <button type="button" className={pillNeutral} onClick={() => go('bug')}>
              Report a problem
            </button>
            <button type="button" className={pillNeutral} onClick={() => go('feature')}>
              Suggest an idea
            </button>
          </div>
        </section>
      </div>
    </SheetDialog>
  );
}
