import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { approvedLeaveDays, type LeaveRequest } from '@/domain/leave';
import { pastHoursState } from '@/domain/hoursHistory';
import type { Absence } from '@/domain/leaveCalendar';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import type { AttendanceSession, TrackingEntry } from '@/services/attendanceService';
import { buildRegister, type RegisterPerson } from './monthRegister';

export const leavePersonKeyOf = (r: Pick<LeaveRequest, 'therapistId' | 'staffId'>) => (r.therapistId ? `t:${r.therapistId}` : `s:${r.staffId}`);

/** Who was absent on which of `days`: the attendance Month register's "A", for the leave calendar and loss of pay alike.
 * Nobody while the hours of past days are not known (`pastHoursState`): a day would be judged by today's hours. */
export function absencesFor(i: {
  clinic: Clinic;
  days: readonly string[];
  people: readonly LeavePerson[];
  sessions: readonly AttendanceSession[];
  tracking: readonly TrackingEntry[];
  leave: readonly LeaveRequest[];
}): Absence[] {
  const { clinic, days, people, sessions, tracking, leave } = i;
  if (people.length === 0 || days.length === 0 || pastHoursState(people) !== 'ready') return [];
  const info = new Map(tracking.map((t) => [`${t.kind}:${t.personId}`, t]));
  const regPeople: RegisterPerson[] = people.map((p) => {
    const personId = (p.therapistId ?? p.staffId) as string;
    const t = info.get(`${p.kind}:${personId}`);
    return { key: p.key, name: p.label, kind: p.kind, personId, tracked: t?.tracked ?? false, firstSessionDay: t?.firstSessionDay ?? null, workingOn: p.workingOn, closedOn: p.closedOn };
  });
  const tracked = regPeople.filter((p) => p.tracked);
  const visible = new Set(days);
  const out: Absence[] = [];
  const leaveMap = approvedLeaveDays(leave);
  for (const ym of new Set(days.map((d) => d.slice(0, 7)))) {
    const [y, m] = ym.split('-').map(Number);
    const closedDates = new Set<string>();
    if (tracked.length > 0) {
      for (const d of days.filter((x) => x.startsWith(ym))) if (tracked.every((p) => p.closedOn(d))) closedDates.add(d);
    }
    const reg = buildRegister({ year: y, month: m, zone: clinicTimezone(clinic), people: regPeople, sessions, leaveDaysByPerson: leaveMap, closedDates, today: clinicToday(clinic) });
    for (const row of reg.rows) for (const c of row.cells) if (c.code === 'A' && visible.has(c.date)) out.push({ personKey: row.key, date: c.date });
  }
  return out;
}
