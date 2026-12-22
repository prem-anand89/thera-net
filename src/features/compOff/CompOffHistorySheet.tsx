import { SheetDialog, btnSecondary, pillSmDanger } from '@/components/ui';
import { LEAVE_STATUS_LABELS, leaveRangeLabel, type LeaveStatus } from '@/domain/leave';
import type { CompOffCredit, CompOffSummary } from '@/services/compOffService';
import { compOffDate, compOffDays, expiringLine } from './compOffText';

const tag = 'rounded-full border px-2 py-0.5 text-[11px] font-medium';

/** Comp-off credits (work date, amount, status, expiry) and the leave that used them. Read only. */
export function CompOffHistorySheet({
  open,
  onClose,
  summary,
  title = 'Comp-off',
  onRevoke,
}: {
  open: boolean;
  onClose: () => void;
  summary: CompOffSummary | null;
  title?: string;
  /** Given to an admin or HR manager: shows Revoke on an approved credit none of which is used. */
  onRevoke?: (credit: CompOffCredit) => void;
}) {
  const expiring = summary ? expiringLine(summary) : null;
  return (
    <SheetDialog
      open={open}
      title={title}
      onClose={onClose}
      footer={
        <button type="button" className={btnSecondary} onClick={onClose}>
          Close
        </button>
      }
    >
      {!summary ? (
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      ) : (
        <div className="space-y-4">
          <div>
            <p className="font-display text-lg font-semibold text-[var(--ink)]">{compOffDays(summary.available)}</p>
            {expiring && <p className="text-sm text-[var(--muted)]">{expiring}</p>}
          </div>

          <div>
            <p className="mb-1 text-label font-medium text-[var(--muted)]">Credits</p>
            {summary.credits.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">No comp-off yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]" data-testid="comp-off-credits">
                {summary.credits.map((c) => (
                  <li key={c.id} className="space-y-1 py-2.5 text-sm text-[var(--ink)]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">Worked {compOffDate(c.workDate)}</span>
                      {c.status === 'revoked' ? (
                        <>
                          <span>{c.amount !== null ? compOffDays(c.amount) : ''}</span>
                          <span className={`${tag} border-[var(--border)] text-[var(--muted)]`}>Revoked</span>
                        </>
                      ) : c.status === 'approved' ? (
                        <>
                          <span>{c.amount !== null ? compOffDays(c.amount) : ''}</span>
                          {c.expired ? (
                            <span className={`${tag} border-[var(--border)] text-[var(--muted)]`}>Expired</span>
                          ) : (
                            c.expiresOn && <span className="text-xs text-[var(--muted)]">Expires {compOffDate(c.expiresOn)}</span>
                          )}
                          {!c.expired && c.remaining !== null && c.amount !== null && c.remaining < c.amount && (
                            <span className="text-xs text-[var(--muted)]">{c.remaining} left</span>
                          )}
                        </>
                      ) : (
                        <span className={`${tag} border-[var(--rust)] text-[var(--rust)]`}>Declined</span>
                      )}
                    </div>
                    {c.reviewNeeded && <p className="text-xs text-[var(--rust)]">The day was changed after it was approved. Review it in Attendance.</p>}
                    {onRevoke && c.status === 'approved' && !c.expired && c.amount !== null && c.remaining === c.amount && (
                      <button type="button" className={pillSmDanger} onClick={() => onRevoke(c)}>
                        Revoke
                      </button>
                    )}
                    {c.note && <p className="text-xs text-[var(--muted)]">“{c.note}”</p>}
                    {c.decidedByName && <p className="text-xs text-[var(--muted)]">Decided by {c.decidedByName}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1 text-label font-medium text-[var(--muted)]">Time off taken</p>
            {summary.uses.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">None yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]" data-testid="comp-off-uses">
                {summary.uses.map((u) => (
                  <li key={u.requestId} className="flex flex-wrap items-center justify-between gap-x-3 py-2 text-sm text-[var(--ink)]">
                    <span>
                      {leaveRangeLabel(u.startDate, u.endDate)} · {compOffDays(u.days)}
                    </span>
                    <span className="text-xs text-[var(--muted)]">{LEAVE_STATUS_LABELS[u.status as LeaveStatus] ?? u.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </SheetDialog>
  );
}
