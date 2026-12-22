import { useEffect, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, cellSub, inputCls, pillSmNeutral } from '@/components/ui';
import type { AttendanceMismatch } from '@/services/attendanceService';
import { serverMessage } from './attendanceTime';
import { mismatchDayLabel, mismatchKey, mismatchSentence } from './mismatchCards';

const ASK_AN_ADMIN = 'Ask an admin';

/**
 * "Visits and clock-ins don't match": one card per therapist and day, read-only (nothing is changed until someone fixes
 * times or adds a session). Fix times / Add a missing session are disabled on a manager's own row, as elsewhere in the tab;
 * Dismiss hides the card for good.
 */
export function MismatchCards({
  items,
  zone,
  isOwn,
  nameOf,
  onFix,
  onAdd,
  onDismiss,
}: {
  items: readonly AttendanceMismatch[];
  zone: string;
  isOwn: (m: AttendanceMismatch) => boolean;
  nameOf: (m: AttendanceMismatch) => React.ReactNode;
  onFix: (m: AttendanceMismatch) => void;
  onAdd: (m: AttendanceMismatch) => void;
  onDismiss: (m: AttendanceMismatch, note: string) => Promise<void>;
}) {
  const [dismissing, setDismissing] = useState<AttendanceMismatch | null>(null);
  if (items.length === 0) return null;
  return (
    <section aria-label="Visits and clock-ins don't match" className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <h2 className="font-display text-base font-semibold text-[var(--ink)]">Visits and clock-ins don't match ({items.length})</h2>
      <ul className="space-y-2">
        {items.map((m) => {
          const own = isOwn(m);
          return (
            <li key={mismatchKey(m)} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
              <div className="min-w-0">
                <p className="text-sm text-[var(--ink)]">
                  {nameOf(m)}
                  <span className="text-[var(--muted)]"> · {mismatchDayLabel(m.day)}</span>
                </p>
                <p className="text-sm text-[var(--ink)]">{mismatchSentence(m, zone)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {m.kind === 'clocked_no_visit' ? (
                  <button type="button" className={pillSmNeutral} disabled={own} title={own ? ASK_AN_ADMIN : undefined} onClick={() => onFix(m)}>
                    Fix times
                  </button>
                ) : (
                  <button type="button" className={pillSmNeutral} disabled={own} title={own ? ASK_AN_ADMIN : undefined} onClick={() => onAdd(m)}>
                    Add a missing session
                  </button>
                )}
                <button type="button" className={pillSmNeutral} disabled={own} title={own ? ASK_AN_ADMIN : undefined} onClick={() => setDismissing(m)}>
                  Dismiss
                </button>
                {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <DismissSheet
        item={dismissing}
        zone={zone}
        onClose={() => setDismissing(null)}
        onDismiss={async (note) => {
          if (!dismissing) return;
          await onDismiss(dismissing, note);
          setDismissing(null);
        }}
      />
    </section>
  );
}

/** Dismissing asks for an optional note, kept with the dismissal. */
function DismissSheet({ item, zone, onClose, onDismiss }: { item: AttendanceMismatch | null; zone: string; onClose: () => void; onDismiss: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setNote('');
    setError(null);
  }, [item]);
  return (
    <SheetDialog
      open={item !== null}
      title={item ? `Dismiss this check for ${item.name}` : 'Dismiss this check'}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              onDismiss(note)
                .catch((e) => setError(serverMessage(e)))
                .finally(() => setBusy(false));
            }}
          >
            Dismiss
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {item && (
          <p className="text-sm text-[var(--muted)]">
            {mismatchDayLabel(item.day)}: {mismatchSentence(item, zone)}
          </p>
        )}
        <Field label="Note (optional)">
          <textarea className={inputCls} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </SheetDialog>
  );
}
