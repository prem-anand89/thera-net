import { useState } from 'react';
import { btnPrimary, btnSecondary, Field, filterChip, inputCls, SheetDialog } from '@/components/ui';
import { addDays, toLocalDateStr } from '@/domain/schedule';
import { platformAdminService, type AdminClinic } from '@/services/platformAdminService';

const SOON: [string, number][] = [['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7], ['In a month', 30]];

/** The day a clinic comes back to the owner's to-do list, with a note for that day. */
export function FollowUpSheet({ clinic: c, now, onClose, onSaved }: { clinic: AdminClinic; now: number; onClose: () => void; onSaved: () => void }) {
  const today = toLocalDateStr(new Date(now));
  const set = c.activity?.followUpOn ?? null;
  const [on, setOn] = useState(set && set > today ? set : addDays(today, 7));
  const [note, setNote] = useState(c.activity?.followUpNote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(day: string | null) {
    setBusy(true);
    setError(null);
    try {
      await platformAdminService.setFollowUp(c.id, day, day ? note.trim() || null : null);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return (
    <SheetDialog
      open
      title={`Follow up with ${c.name}`}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !on} onClick={() => void save(on)}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {SOON.map(([label, days]) => (
            <button key={days} type="button" aria-pressed={on === addDays(today, days)} className={filterChip(on === addDays(today, days))} onClick={() => setOn(addDays(today, days))}>
              {label}
            </button>
          ))}
        </div>
        <Field label="Follow up on">
          <input type="date" className={inputCls} min={today} value={on} onChange={(e) => setOn(e.target.value)} />
        </Field>
        <Field label="Note">
          <input type="text" className={inputCls} maxLength={500} placeholder="Optional" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-[var(--muted)]">It comes back to your to-do list on that day.</p>
        {set && (
          <button type="button" className="min-h-9 text-sm font-medium text-[var(--teal)]" disabled={busy} onClick={() => void save(null)}>
            Remove the date
          </button>
        )}
      </div>
    </SheetDialog>
  );
}
