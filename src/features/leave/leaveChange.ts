import { leaveDaysLabel, leaveRangeLabel, type LeaveRequest, type LeaveType } from '@/domain/leave';
import { addDays } from '@/domain/schedule';
import { askConfirm, notify } from '@/lib/notify';

/** The types with yearly days. */
export const TRACKED_LEAVE = ['casual', 'sick', 'earned'] as const satisfies readonly LeaveType[];

/** Leave that has started is ended early with a date (the server refuses cancelling days already taken). */
export const leaveStarted = (r: Pick<LeaveRequest, 'startDate'>, today: string) => r.startDate < today;

/** The last day kept may be yesterday at the earliest (days already taken stay on the record) and must cut the leave short. */
export const endEarlyBounds = (r: Pick<LeaveRequest, 'endDate'>, today: string) => ({ min: addDays(today, -1), max: addDays(r.endDate, -1) });

/** What an approver can still do to approved leave: end it early once it has started, else shorten or cancel it. */
export function leaveChanges(r: LeaveRequest, today: string): { endEarly: boolean; shorten: boolean; cancel: boolean } {
  if (r.status !== 'approved') return { endEarly: false, shorten: false, cancel: false };
  if (leaveStarted(r, today)) {
    const { min, max } = endEarlyBounds(r, today);
    return { endEarly: min <= max, shorten: false, cancel: false };
  }
  return { endEarly: false, shorten: r.dayList.length > 1, cancel: true };
}

/** The roster key of a leave's person, the same as `LeavePerson.key`. */
export const leavePersonKey = (r: Pick<LeaveRequest, 'therapistId' | 'staffId'>) => (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`);

/** Leave that is over, or was turned down, withdrawn or cancelled. */
export const isPastLeave = (r: Pick<LeaveRequest, 'status' | 'endDate'>, today: string) =>
  (r.status === 'approved' && r.endDate < today) || r.status === 'rejected' || r.status === 'withdrawn' || r.status === 'cancelled';

export function askCancelLeave(r: LeaveRequest, name: string): Promise<boolean> {
  return askConfirm({
    title: `Cancel ${name}'s leave?`,
    message: `${leaveRangeLabel(r.startDate, r.endDate)} · ${leaveDaysLabel(r.days)}. Their days become working days again.`,
    confirmLabel: 'Cancel leave',
    cancelLabel: 'Keep',
    destructive: true,
  });
}

/** Takes the last day off the leave: the new last day, or null when they chose not to. */
export async function askShortenLeave(r: LeaveRequest, name: string): Promise<string | null> {
  const days = r.dayList.map((d) => d.date).sort();
  if (days.length < 2) {
    notify.info('That leave is a single day. Cancel it instead.');
    return null;
  }
  const lastKept = days[days.length - 2];
  const ok = await askConfirm({
    title: `Shorten ${name}'s leave?`,
    message: `The last leave day becomes ${leaveRangeLabel(lastKept, lastKept)}; the days after it become working days again.`,
    confirmLabel: 'Shorten',
  });
  return ok ? lastKept : null;
}
