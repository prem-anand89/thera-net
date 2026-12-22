import { useState } from 'react';
import { cellSub, pillSmDanger, pillSmNeutral } from '@/components/ui';
import { compOffDate, compOffDays } from '@/features/compOff/compOffText';
import type { CompOffReview } from '@/services/compOffService';
import { clockLabel, serverMessage } from './attendanceTime';

const ASK_AN_ADMIN = 'Ask an admin';

/**
 * "Comp-off to review": an approved credit whose session was changed after it was approved. Keep clears the flag; Revoke
 * takes the credit back, and is offered only while none of it is used on leave (the server refuses otherwise and its
 * message shows on that card). Disabled with "Ask an admin" on a manager's own row.
 */
export function CompOffReviewCards({
  items,
  zone,
  isOwn,
  nameOf,
  onKeep,
  onRevoke,
}: {
  items: readonly CompOffReview[];
  zone: string;
  isOwn: (c: CompOffReview) => boolean;
  nameOf: (c: CompOffReview) => React.ReactNode;
  onKeep: (c: CompOffReview) => Promise<void>;
  onRevoke: (c: CompOffReview) => Promise<void>;
}) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (items.length === 0) return null;

  async function act(c: CompOffReview, fn: (c: CompOffReview) => Promise<void>) {
    setBusy((b) => new Set(b).add(c.creditId));
    setErrors((e) => ({ ...e, [c.creditId]: '' }));
    try {
      await fn(c);
    } catch (e) {
      setErrors((cur) => ({ ...cur, [c.creditId]: serverMessage(e) }));
    } finally {
      setBusy((b) => {
        const next = new Set(b);
        next.delete(c.creditId);
        return next;
      });
    }
  }

  return (
    <section aria-label="Comp-off to review" className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <h2 className="font-display text-base font-semibold text-[var(--ink)]">Comp-off to review ({items.length})</h2>
      <ul className="space-y-2">
        {items.map((c) => {
          const own = isOwn(c);
          const off = own || busy.has(c.creditId);
          const used = c.remaining < c.amount;
          return (
            <li key={c.creditId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3">
              <div className="min-w-0">
                <p className="text-sm text-[var(--ink)]">
                  {nameOf(c)} · {compOffDays(c.amount)} for {compOffDate(c.workDate)}
                </p>
                <p className={cellSub}>
                  The day was changed after you approved it{c.startedAt ? ` (now ${clockLabel(c.startedAt, zone)} to ${c.endedAt ? clockLabel(c.endedAt, zone) : 'still in'})` : ''}.
                  {used ? ' Part of it is already used on leave.' : ''}
                </p>
                {errors[c.creditId] && <p role="alert" className="text-xs text-[var(--rust)]">{errors[c.creditId]}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={pillSmNeutral} disabled={off} title={own ? ASK_AN_ADMIN : undefined} onClick={() => void act(c, onKeep)}>
                  Keep
                </button>
                <button type="button" className={pillSmDanger} disabled={off || used} title={own ? ASK_AN_ADMIN : used ? 'Already used on leave' : undefined} onClick={() => void act(c, onRevoke)}>
                  Revoke
                </button>
                {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
