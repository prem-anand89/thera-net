import { useCallback, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useDialogBehavior } from '@/components/dialogBehavior';
import { LoadingRows } from '@/components/ui';
import type { Clinic } from '@/domain/types';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { PendingShiftRequestsStrip } from '@/features/settings/PendingShiftRequestsStrip';
import { repos } from '@/services';
import { AttendanceApprovals } from './AttendanceApprovals';
import { LeaveApprovals } from './LeaveApprovals';

const countBadge = 'font-num min-w-[1.375rem] rounded-full bg-[var(--teal)] px-1.5 py-0.5 text-center text-xs font-semibold text-white';

/** The one button for everything waiting on an admin or manager, at the same place on every Team tab. */
export function ApprovalsButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={count > 0 ? `Approvals, ${count} waiting` : 'Approvals'}
      onClick={onClick}
      className="inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pl-2.5 pr-1.5 sm:pl-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--paper)] sm:text-label"
    >
      Approvals
      {count > 0 ? <span className={countBadge}>{count}</span> : <span className="w-1" />}
    </button>
  );
}

/** What is waiting, as groups. Leave, clock times and comp-off need HR; shift requests do not. Each thing is listed once. */
function ApprovalsList({ clinic, hr, onEmpty }: { clinic: Clinic; hr: boolean; onEmpty?: () => void }) {
  const people = useLeavePeople(clinic, hr);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const templates = useLiveQuery(() => repos.shiftTemplates.list(clinic.id, true), [clinic.id]);
  const assignments = useLiveQuery(() => repos.therapistShiftAssignments.listByClinic(clinic.id), [clinic.id]);
  const shifts = (assignments ?? []).filter((a) => a.status === 'pending');
  // null until that part has been read, and "failed" when it could not be, so "nothing waiting" is only said when it is true.
  const [leaveCount, setLeaveCount] = useState<number | 'failed' | null>(hr ? null : 0);
  const [attendanceCount, setAttendanceCount] = useState<number | 'failed' | null>(hr ? null : 0);
  const onLeave = useCallback((n: number | 'failed') => setLeaveCount(n), []);
  const onAttendance = useCallback((n: number | 'failed') => setAttendanceCount(n), []);
  const loading = leaveCount === null || attendanceCount === null || !assignments;
  const empty = !loading && leaveCount === 0 && attendanceCount === 0 && shifts.length === 0;
  useEffect(() => {
    if (empty) onEmpty?.();
  }, [empty, onEmpty]);

  return (
    <>
      {empty && (
        <div className="py-6 text-sm">
          <p className="font-medium text-[var(--ink)]">Nothing is waiting for you.</p>
          <p className="mt-1 text-[var(--muted)]">New {hr ? 'leave, clock-time and shift' : 'shift'} requests show here.</p>
        </div>
      )}
      {hr && people && <LeaveApprovals clinic={clinic} people={people} onCount={onLeave} />}
      {hr && people && <AttendanceApprovals clinic={clinic} people={people} onCount={onAttendance} />}
      <PendingShiftRequestsStrip requests={shifts} therapists={(therapists ?? []).filter((t) => t.active !== false)} templates={templates ?? []} />
      {loading && <LoadingRows rows={3} label="Loading approvals" />}
    </>
  );
}

const closeBtn = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]';

/**
 * Approvals kept open beside the page, on a wide screen while something is waiting. It is part of the page, not a dialog:
 * it takes no focus and covers nothing. Its title sits on the page, level with the tab's own title row (36px), so its box
 * starts level with the tab's first box; `boxed` puts the title inside the box, for a tab that starts with a box.
 * `onEmpty` fires once everything has been read and nothing waits.
 */
export function ApprovalsSide({ clinic, hr, count, boxed = false, onHide, onEmpty }: { clinic: Clinic; hr: boolean; count: number; boxed?: boolean; onHide: () => void; onEmpty: () => void }) {
  const titleId = useId();
  const box = 'rounded-2xl bg-[var(--surface)]';
  return (
    <aside aria-labelledby={titleId} className={`sticky top-[calc(var(--app-header-h,3.5rem)+1rem)] flex max-h-[calc(100dvh-var(--app-header-h,3.5rem)-2rem)] flex-col ${boxed ? box : 'gap-4'}`}>
      <div className={`flex shrink-0 items-center gap-2 pl-4 ${boxed ? 'pr-2 pt-2' : 'h-9'}`}>
        <h2 id={titleId} className="font-display text-base font-semibold text-[var(--ink)]">
          Approvals
        </h2>
        <span className={countBadge}>{count}</span>
        <button type="button" aria-label="Hide approvals" title="Hide" className={`ml-auto ${closeBtn}`} onClick={onHide}>
          ✕
        </button>
      </div>
      <div className={`min-h-0 space-y-5 overflow-y-auto px-4 pb-3 ${boxed ? 'pt-1' : `pt-4 ${box}`}`}>
        <ApprovalsList clinic={clinic} hr={hr} onEmpty={onEmpty} />
      </div>
    </aside>
  );
}

/** The same list over the page, from the Approvals button: at the right from tablet up, the whole screen on phones. */
export function ApprovalsPanel({ clinic, hr, onClose }: { clinic: Clinic; hr: boolean; onClose: () => void }) {
  const panelRef = useDialogBehavior<HTMLDivElement>(true, onClose);
  const titleId = useId();

  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-end bg-[var(--ink)]/30" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-full w-full flex-col bg-[var(--surface)] shadow-xl tab:max-w-[27rem]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-4">
          <h2 id={titleId} className="font-display text-lg font-semibold text-[var(--ink)]">
            Approvals
          </h2>
          <button type="button" aria-label="Close" className={closeBtn} onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <ApprovalsList clinic={clinic} hr={hr} />
        </div>
      </div>
    </div>,
    document.body
  );
}
