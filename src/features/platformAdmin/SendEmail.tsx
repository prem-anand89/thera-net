import { useRef, useState } from 'react';
import { btnPrimary, btnSecondary, Field, inputCls, SheetDialog } from '@/components/ui';
import { platformAdminService } from '@/services/platformAdminService';

/** An email written here and sent by the server as TheraNet. Replies go to the support inbox. */
export function SendEmail({ to, subject, text, clinicId, userId, onClose, onSent }: { to: string; subject: string; text: string; clinicId?: string; userId?: string; onClose: () => void; onSent: () => void }) {
  const [title, setTitle] = useState(subject);
  const [body, setBody] = useState(text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One per form, so pressing twice sends one.
  const id = useRef(crypto.randomUUID());

  async function send() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await platformAdminService.sendMessage({ id: id.current, subject: title.trim(), body: body.trim(), clinicId: clinicId ?? null, userId: userId ?? null });
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      wide
      title="Send email"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !title.trim() || !body.trim()} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm break-words text-[var(--muted)]">
          To <span className="font-medium text-[var(--ink)]">{to}</span>. Sent by TheraNet; replies come to your support inbox.
        </p>
        <Field label="Subject">
          <input type="text" className={inputCls} maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Message">
          <textarea className={`${inputCls} min-h-56 leading-relaxed`} rows={10} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
      </div>
    </SheetDialog>
  );
}
