import { LEAVE_STATUS_LABELS, leaveTypeShortLabel, type LeaveRequest } from '@/domain/leave';
import { csvField } from '@/features/team/attendance/csv';

const line = (fields: ReadonlyArray<string | number | null | undefined>) => fields.map(csvField).join(',');

/** One row per leave request: who, type, status, dates, days (a half day is 0.5), reason, where it was asked. */
export function leaveCsv(rows: readonly LeaveRequest[], nameOf: (r: LeaveRequest) => string, india: boolean): string {
  const head = ['Name', 'Type', 'Status', 'First day', 'Last day', 'Days', 'Reason', 'Asked at the desk', 'Note on a decision'];
  const sorted = [...rows].sort((a, b) => a.startDate.localeCompare(b.startDate) || nameOf(a).localeCompare(nameOf(b)));
  const body = sorted.map((r) =>
    line([nameOf(r), leaveTypeShortLabel(r.leaveType, india), LEAVE_STATUS_LABELS[r.status], r.startDate, r.endDate, r.days, r.reason, r.askedAtDesk ? 'Yes' : '', r.decisionNote])
  );
  return `${[line(head), ...body].join('\r\n')}\r\n`;
}

export const leaveFilename = (today: string) => `leave-${today}.csv`;
