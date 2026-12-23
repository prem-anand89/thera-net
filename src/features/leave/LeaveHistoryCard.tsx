import { useState } from 'react';
import { leaveDaysLabel, leaveRangeLabel, leaveTypeShortLabel, type LeaveRequest } from '@/domain/leave';
import { LoadingRows, SectionCard, pillAccent, pillSmNeutral } from '@/components/ui';
import { PersonAvatar } from '@/features/team/PersonAvatar';
import { PersonLink } from '@/features/team/people/PersonLink';
import { LeaveStatusPill } from './LeaveStatusPill';
import { isPastLeave } from './leaveChange';

const FIRST = 5;
const STEP = 20;

/** Under the calendar: leave that is over or was not approved, latest first, with the reason and the approver's note; and Export (all leave). */
export function LeaveHistoryCard({
  rows,
  today,
  india,
  nameOf,
  colorOf,
  onExport,
}: {
  rows: readonly LeaveRequest[] | undefined;
  today: string;
  india: boolean;
  nameOf: (r: LeaveRequest) => string;
  colorOf: (r: LeaveRequest) => string | undefined;
  onExport: () => void;
}) {
  const [shown, setShown] = useState(FIRST);
  const past = (rows ?? []).filter((r) => isPastLeave(r, today)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    <SectionCard
      title="Leave history"
      plain
      collapsible
      storageKey="thera.leave.history"
      action={
        rows && rows.length > 0 ? (
          <button type="button" className={pillAccent} title="All leave as a spreadsheet file" onClick={onExport}>
            Export
          </button>
        ) : undefined
      }
    >
      {rows === undefined && <LoadingRows rows={3} label="Loading leave" />}
      {rows && past.length === 0 && <p className="py-2 text-sm text-[var(--muted)]">No past leave yet.</p>}
      {past.length > 0 && (
        <ul aria-label="Past leave" className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
          {past.slice(0, shown).map((r) => (
            <li key={r.id} className="grid grid-cols-[40%_minmax(0,1fr)_auto] items-center py-2">
              <div className="flex min-w-0 items-center gap-3 pr-2">
                <PersonAvatar name={nameOf(r)} color={colorOf(r)} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--ink)]">
                    <PersonLink therapistId={r.therapistId} staffId={r.staffId}>{nameOf(r)}</PersonLink>
                  </p>
                  <p className="text-label text-[var(--muted)]">
                    {leaveRangeLabel(r.startDate, r.endDate)}
                    {r.endDate.slice(0, 4) === today.slice(0, 4) ? '' : ` ${r.endDate.slice(0, 4)}`}, {leaveDaysLabel(r.days, r.dayList.length === 1 ? r.dayList[0].part : undefined)}
                  </p>
                </div>
              </div>
              <div className="min-w-0 pr-3">
                <p className="text-sm text-[var(--ink)]">{leaveTypeShortLabel(r.leaveType, india)}</p>
                {r.reason && <p className="break-words text-label text-[var(--muted)]">{r.reason}</p>}
                {r.status === 'rejected' && r.decisionNote && <p className="break-words text-label text-[var(--muted)]">Note: {r.decisionNote}</p>}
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
    </SectionCard>
  );
}
