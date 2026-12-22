import { useEffect, useState } from 'react';
import { Field, SheetDialog, btnPrimary, btnSecondary, cellSub, inputCls, pillSmDanger, pillSmPrimary } from '@/components/ui';
import { formatHours } from '@/features/me/myAttendanceTime';
import type { CompOffCandidate } from '@/services/compOffService';
import { clockLabel, serverMessage } from './attendanceTime';
import { mismatchDayLabel } from './mismatchCards';

const ASK_AN_ADMIN = 'Ask an admin';

/**
 * "Comp-off waiting": one card per closed day worked on an off day with no decision yet. Half day / Full day approve in
 * one tap (no note); Decline asks an optional note. On a manager's own row the pills are disabled ("Ask an admin"), as
 * the server refuses it. A refusal from the server is shown on that card only.
 */
export function CompOffCards({
  items,
  zone,
  isOwn,
  nameOf,
  onDecide,
}: {
  items: readonly CompOffCandidate[];
  zone: string;
  isOwn: (c: CompOffCandidate) => boolean;
  nameOf: (c: CompOffCandidate) => React.ReactNode;
  onDecide: (c: CompOffCandidate, approve: boolean, amount: 0.5 | 1 | null, note: string) => Promise<void>;
}) {
  const [declining, setDeclining] = useState<CompOffCandidate | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (items.length === 0) return null;

  async function approve(c: CompOffCandidate, amount: 0.5 | 1) {
    setBusy((b) => new Set(b).add(c.sessionId));
    setErrors((e) => ({ ...e, [c.sessionId]: '' }));
    try {
      await onDecide(c, true, amount, '');
    } catch (e) {
      setErrors((cur) => ({ ...cur, [c.sessionId]: serverMessage(e) }));
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(c.sessionId);
        return next;
      });
    }
  }

  return (
    <section aria-label="Comp-off waiting" className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <h2 className="font-display text-base font-semibold text-[var(--ink)]">Comp-off waiting ({items.length})</h2>
      <ul className="space-y-2">
        {items.map((c) => {
          const own = isOwn(c);
          const off = own || busy.has(c.sessionId);
          return (
            <li key={c.sessionId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
              <div className="min-w-0">
                <p className="text-sm text-[var(--ink)]">
                  {nameOf(c)}
                  <span className="text-[var(--muted)]"> · {mismatchDayLabel(c.workDate)}</span>
                </p>
                <p className="text-sm text-[var(--ink)]">
                  Worked {formatHours(c.hours * 3_600_000)} ({clockLabel(c.startedAt, zone)}-{clockLabel(c.endedAt, zone)}) on a day off.
                </p>
                {errors[c.sessionId] && (
                  <p role="alert" className="text-sm text-[var(--rust)]">
                    {errors[c.sessionId]}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={pillSmPrimary} disabled={off} title={own ? ASK_AN_ADMIN : undefined} onClick={() => void approve(c, 0.5)}>
                  Half day
                </button>
                <button type="button" className={pillSmPrimary} disabled={off} title={own ? ASK_AN_ADMIN : undefined} onClick={() => void approve(c, 1)}>
                  Full day
                </button>
                <button type="button" className={pillSmDanger} disabled={off} title={own ? ASK_AN_ADMIN : undefined} onClick={() => setDeclining(c)}>
                  Decline
                </button>
                {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      <DeclineSheet
        item={declining}
        onClose={() => setDeclining(null)}
        onDecline={async (note) => {
          if (!declining) return;
          await onDecide(declining, false, null, note);
          setDeclining(null);
        }}
      />
    </section>
  );
}

/** Declining asks for an optional note, kept with the decision. */
function DeclineSheet({ item, onClose, onDecline }: { item: CompOffCandidate | null; onClose: () => void; onDecline: (note: string) => Promise<void> }) {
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
      title={item ? `Decline ${item.name}'s comp-off` : 'Decline comp-off'}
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
              onDecline(note)
                .catch((e) => setError(serverMessage(e)))
                .finally(() => setBusy(false));
            }}
          >
            Decline
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {item && <p className="text-sm text-[var(--muted)]">{mismatchDayLabel(item.workDate)}, no comp-off for this day.</p>}
        <Field label="Note (optional)">
          <textarea className={inputCls} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </SheetDialog>
  );
}
