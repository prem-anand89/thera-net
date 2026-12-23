import { useEffect, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, cellSub, inputCls, pillNeutral } from '@/components/ui';
import { ASK_AN_ADMIN, ApprovalRow, type ApprovalPerson } from '@/features/team/approvals/ApprovalRow';
import type { AttendanceMismatch } from '@/services/attendanceService';
import { serverMessage } from './attendanceTime';
import { mismatchDayLabel, mismatchKey, mismatchSentence } from './mismatchCards';

/**
 * "Visits and clock-ins don't match": one row (in Approvals) per therapist and day, read-only (nothing is changed until someone fixes
 * times, adds a session or records leave). The actions are disabled on a manager's own row, as elsewhere in the tab;
 * Dismiss hides the card for good.
 */
export function MismatchCards({
  items,
  zone,
  isOwn,
  personOf,
  onFix,
  onAdd,
  onRecordLeave,
  onDismiss,
}: {
  items: readonly AttendanceMismatch[];
  zone: string;
  isOwn: (m: AttendanceMismatch) => boolean;
  personOf: (m: AttendanceMismatch) => ApprovalPerson;
  onFix: (m: AttendanceMismatch) => void;
  onAdd: (m: AttendanceMismatch) => void;
  onRecordLeave: (m: AttendanceMismatch) => void;
  onDismiss: (m: AttendanceMismatch, note: string) => Promise<void>;
}) {
  const [dismissing, setDismissing] = useState<AttendanceMismatch | null>(null);
  if (items.length === 0) return null;
  return (
    <section aria-label="Visits and clock-ins don't match">
      <ul>
        {items.map((m) => {
          const own = isOwn(m);
          const title = own ? ASK_AN_ADMIN : undefined;
          return (
            <ApprovalRow
              key={mismatchKey(m)}
              person={personOf(m)}
              when={mismatchDayLabel(m.day)}
              actions={
                <>
                  {m.kind === 'clocked_no_visit' ? (
                    <button type="button" className={pillNeutral} disabled={own} title={title} onClick={() => onFix(m)}>
                      Fix times
                    </button>
                  ) : (
                    <button type="button" className={pillNeutral} disabled={own} title={title} onClick={() => onAdd(m)}>
                      Add time
                    </button>
                  )}
                  {m.kind === 'visit_no_clock' && (
                    <button type="button" className={pillNeutral} disabled={own} title={title} onClick={() => onRecordLeave(m)}>
                      Record leave
                    </button>
                  )}
                  <button type="button" className={pillNeutral} disabled={own} title={title} onClick={() => setDismissing(m)}>
                    Dismiss
                  </button>
                  {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
                </>
              }
            >
              {mismatchSentence(m, zone)}
            </ApprovalRow>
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
