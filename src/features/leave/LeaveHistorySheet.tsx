import { useState } from 'react';
import { leaveDaysLabel, leaveRangeLabel, leaveTypeShortLabel, type LeaveRequest } from '@/domain/leave';
import { LoadingRows, SheetDialog, btnSecondary, pillSmNeutral } from '@/components/ui';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { LeaveStatusPill } from './LeaveStatusPill';
import { isPastLeave } from './leaveChange';

const STEP = 20;

/** Leave that is over or was not approved, latest first, with the reason and the approver's note. */
export function LeaveHistorySheet({
  rows,
  today,
  india,
  nameOf,
  colorOf,
  onClose,
}: {
  rows: readonly LeaveRequest[] | undefined;
  today: string;
  india: boolean;
  nameOf: (r: LeaveRequest) => string;
  colorOf: (r: LeaveRequest) => string | undefined;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(STEP);
  const past = (rows ?? []).filter((r) => isPastLeave(r, today)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    <SheetDialog open wide title="Leave history" onClose={onClose} footer={<button type="button" className={btnSecondary} onClick={onClose}>Close</button>}>
      {rows === undefined && <LoadingRows rows={4} label="Loading leave" />}
      {rows && past.length === 0 && <p className="py-2 text-sm text-[var(--muted)]">No past leave yet.</p>}
      {past.length > 0 && (
        <ul aria-label="Past leave" className="divide-y divide-[var(--border)]">
          {past.slice(0, shown).map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-2.5">
              <PersonAvatar name={nameOf(r)} color={colorOf(r)} />
              <div className="grid min-w-0 flex-1 gap-x-4 tab:grid-cols-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--ink)]">{nameOf(r)}</p>
                  <p className="text-label text-[var(--muted)]">
                    {leaveRangeLabel(r.startDate, r.endDate)}
                    {r.endDate.slice(0, 4) === today.slice(0, 4) ? '' : ` ${r.endDate.slice(0, 4)}`}, {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-sm text-[var(--ink)]">{leaveTypeShortLabel(r.leaveType, india)}</p>
                  {r.reason && <p className="break-words text-label text-[var(--muted)]">{r.reason}</p>}
                  {r.status === 'rejected' && r.decisionNote && <p className="break-words text-label text-[var(--muted)]">Note: {r.decisionNote}</p>}
                </div>
              </div>
              <LeaveStatusPill status={r.status} />
            </li>
          ))}
        </ul>
      )}
      {past.length > shown && (
        <button type="button" className={`mt-2 ${pillSmNeutral}`} onClick={() => setShown((n) => n + STEP)}>
          Show more
        </button>
      )}
    </SheetDialog>
  );
}
