import { useState } from 'react';
import { cellSub, pillNeutral } from '@/components/ui';
import { compOffDate, compOffDays } from '@/features/compOff/compOffText';
import { ASK_AN_ADMIN, ApprovalRow, type ApprovalPerson } from '@/features/team/approvals/ApprovalRow';
import type { CompOffReview } from '@/services/compOffService';
import { clockLabel, serverMessage } from './attendanceTime';

/**
 * "Comp-off to review": an approved credit whose session was changed after it was approved. Keep clears the flag; Revoke
 * takes the credit back, and is offered only while none of it is used on leave (the server refuses otherwise and its
 * message shows on that card). Disabled with "Ask an admin" on a manager's own row.
 */
export function CompOffReviewCards({
  items,
  zone,
  isOwn,
  personOf,
  onKeep,
  onRevoke,
}: {
  items: readonly CompOffReview[];
  zone: string;
  isOwn: (c: CompOffReview) => boolean;
  personOf: (c: CompOffReview) => ApprovalPerson;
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
    <section aria-label="Comp-off to review">
      <ul>
        {items.map((c) => {
          const own = isOwn(c);
          const off = own || busy.has(c.creditId);
          const used = c.remaining < c.amount;
          return (
            <ApprovalRow
              key={c.creditId}
              person={personOf(c)}
              when={compOffDate(c.workDate)}
              error={errors[c.creditId]}
              actions={
                <>
                  <button type="button" className={pillNeutral} disabled={off} title={own ? ASK_AN_ADMIN : undefined} onClick={() => void act(c, onKeep)}>
                    Keep
                  </button>
                  <button type="button" className={pillNeutral} disabled={off || used} title={own ? ASK_AN_ADMIN : used ? 'Already used on leave' : undefined} onClick={() => void act(c, onRevoke)}>
                    Revoke
                  </button>
                  {own && <span className={cellSub}>{ASK_AN_ADMIN}</span>}
                </>
              }
            >
              {compOffDays(c.amount)} approved, then the day was changed{c.startedAt ? ` (now ${clockLabel(c.startedAt, zone)} to ${c.endedAt ? clockLabel(c.endedAt, zone) : 'still in'})` : ''}.
              {used ? ' Part of it is already used on leave.' : ''}
            </ApprovalRow>
          );
        })}
      </ul>
    </section>
  );
}
