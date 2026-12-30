import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { clinicTimezone } from '@/domain/clinicRegion';
import { monthDateRange, type FyMonth } from '@/domain/fiscalYear';
import { pastHoursState } from '@/domain/hoursHistory';
import type { LeaveRequest } from '@/domain/leave';
import type { PayAdjustment } from '@/domain/payAdjustments';
import { zonedInstant } from '@/domain/shiftTimes';
import { therapistPayService } from '@/services';
import { attendanceService, type AttendanceSession, type TrackingEntry } from '@/services/attendanceService';
import { leaveService } from '@/services/leaveService';
import { useLeavePeople } from '@/features/leave/useLeavePeople';
import { LEAVE_CHANGED_EVENT } from '@/features/leave/useTeamLeaveNav';
import { absencesFor } from '@/features/team/attendance/absences';
import { monthDates } from '@/features/team/attendance/monthRegister';

export interface LossOfPay {
  /** `off` = HR is off, or the person does not manage it: nothing is read. */
  status: 'off' | 'loading' | 'ready' | 'error';
  /** False when attendance, or the hours that applied then, could not be read (leave still could). */
  absencesRead: boolean;
  /** Approved leave of the month and the month before it. */
  leave: LeaveRequest[];
  /** Null = not known: attendance could not be read, or the therapist is no longer on the roster. */
  absentDates: (therapistId: string) => string[] | null;
  /** Live loss-of-pay rows of every month. */
  taken: PayAdjustment[];
  /** The month before, when it is locked: unpaid leave added to it since is offered in this one. */
  lastMonth: { month: FyMonth; lockedAt: string } | null;
  reload: () => Promise<void>;
}

interface Loaded {
  key: string;
  failed: boolean;
  leave: LeaveRequest[];
  taken: PayAdjustment[];
  lastMonth: LossOfPay['lastMonth'];
  attendance: { sessions: AttendanceSession[]; tracking: TrackingEntry[] } | null;
}

export const previousMonth = (m: FyMonth): FyMonth => (m.month === 1 ? { year: m.year - 1, month: 12 } : { year: m.year, month: m.month - 1 });

/** What the Payouts card needs to offer unpaid leave and absences as loss of pay. Reads only; it never deducts. */
export function useLossOfPay({ year, month }: FyMonth): LossOfPay {
  const clinic = useClinic();
  const { canManageHr } = usePermissions();
  const on = Boolean(canManageHr);
  const people = useLeavePeople(clinic, false, { pastHours: on });
  const pastHours = pastHoursState(people ?? []);
  const [data, setData] = useState<Loaded | null>(null);
  const seq = useRef(0);
  const zone = clinicTimezone(clinic);
  const key = `${clinic.id}:${year}-${month}`;

  const load = useCallback(async () => {
    if (!on) return;
    const mine = ++seq.current;
    const { from, to } = monthDateRange({ year, month });
    const before = previousMonth({ year, month });
    const attendance = Promise.all([
      attendanceService.day(clinic.id, zonedInstant(from, 0, zone).toISOString(), zonedInstant(to, 24 * 60, zone).toISOString()),
      attendanceService.tracking(clinic.id),
    ]).then(([sessions, tracking]) => ({ sessions, tracking }), () => null);
    let next: Loaded;
    try {
      const [leave, taken, was] = await Promise.all([
        leaveService.listApproved(clinic.id, monthDateRange(before).from, to),
        therapistPayService.listLossOfPay(clinic.id),
        therapistPayService.monthStatus(clinic.id, before.year, before.month),
      ]);
      const lastMonth = was?.status === 'locked' && was.lockedAt ? { month: before, lockedAt: was.lockedAt } : null;
      next = { key, failed: false, leave, taken, lastMonth, attendance: await attendance };
    } catch {
      next = { key, failed: true, leave: [], taken: [], lastMonth: null, attendance: null };
    }
    if (mine === seq.current) setData(next);
  }, [on, clinic.id, year, month, zone, key]);

  // A caller may still hold the last month's `reload` (a deduction saving while the month was switched): it always
  // reads the month now shown, so an old answer can never replace the new one.
  const latest = useRef(load);
  const reload = useCallback(() => latest.current(), []);

  useEffect(() => {
    latest.current = load;
    void load();
    const again = () => void load();
    window.addEventListener(LEAVE_CHANGED_EVENT, again);
    return () => {
      seq.current += 1;
      window.removeEventListener(LEAVE_CHANGED_EVENT, again);
    };
  }, [load]);

  // A month just switched to has no answer yet, whatever the last one said.
  const now = data?.key === key ? data : null;
  const attendance = now?.attendance ?? null;
  const leave = now?.leave;
  const absent = useMemo(() => {
    if (!attendance || !people || pastHours !== 'ready') return null;
    const out = new Map<string, string[]>(people.map((p) => [p.key, []]));
    for (const a of absencesFor({ clinic, days: monthDates(year, month), people, sessions: attendance.sessions, tracking: attendance.tracking, leave: leave ?? [] })) out.get(a.personKey)?.push(a.date);
    return out;
  }, [attendance, leave, people, pastHours, clinic, year, month]);

  return {
    status: !on ? 'off' : !now || !people || pastHours === 'loading' ? 'loading' : now.failed ? 'error' : 'ready',
    absencesRead: attendance !== null && pastHours === 'ready',
    leave: leave ?? [],
    absentDates: (therapistId) => absent?.get(`t:${therapistId}`) ?? null,
    taken: now?.taken ?? [],
    lastMonth: now?.lastMonth ?? null,
    reload,
  };
}
