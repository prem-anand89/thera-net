import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { shiftTimesToday, zonedInstant } from '@/domain/shiftTimes';
import { subtractLeave, type LeavePart } from '@/domain/schedule';
import type { Clinic } from '@/domain/types';
import type { LeavePerson } from '@/features/leave/useLeavePeople';
import type { AttendanceSession, TrackingEntry } from '@/services/attendanceService';

export type AttendanceStatus = 'in' | 'late' | 'at_desk' | 'left' | 'on_leave' | 'not_in' | 'off';

export interface AttendanceRow {
  key: string;
  kind: 'therapist' | 'staff';
  personId: string;
  name: string;
  status: AttendanceStatus;
  /** False when the clinic does not track this person: never late or not in yet, listed apart. */
  tracked: boolean;
  /** First start today, and last end (null while still clocked in or when nothing was recorded). */
  inAt: string | null;
  outAt: string | null;
  shiftStart: string | null;
  /** When they are expected and until when: the shift, less an approved half day (its half of the working minutes, as Schedule counts it). */
  dueAt: string | null;
  dueEnd: string | null;
  /** Minutes past `dueAt` they came in, when that is more than the clinic's grace; else 0. Kept after they leave. */
  lateMin: number;
  /** Approved half-day leave today ("Morning off"), if any. */
  leaveNote: string | null;
  /** Each time in and out today, for the timeline (end null while still in). */
  spans: { start: string; end: string | null }[];
  how: string;
  /** The session to fix from this row (the latest one today), if any. */
  session: AttendanceSession | null;
}

export interface LeaveToday {
  part: LeavePart;
  /** The type as shown ("Casual (CL)"). */
  label: string;
}

const ORDER: Record<AttendanceStatus, number> = { not_in: 0, late: 1, in: 2, at_desk: 2, left: 3, on_leave: 4, off: 5 };

const clock = (iso: string, zone: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: zone });

/** How the latest session started or ended, in words. */
function howText(s: AttendanceSession): string {
  if (s.needsCheck) return 'Auto-closed, please check';
  if (s.endKind === 'handover') return 'Handed over';
  if (s.offDay) return 'Day off, extra';
  if (s.source === 'login') return 'Clocked in on their phone';
  if (s.source === 'admin') return `Clocked in by ${s.clockedByName ?? 'an admin'}`;
  return 'PIN at the desk';
}

/**
 * Today's attendance, one row per person on the roster. "Today" and every time of day are read in the clinic's own
 * zone, never the device's. A session counts if it overlaps today (a night shift from yesterday is still in).
 * Untracked people are never late or not in yet.
 */
export function attendanceRows(input: {
  people: readonly LeavePerson[];
  tracking: readonly TrackingEntry[];
  sessions: readonly AttendanceSession[];
  leaveOn: (key: string) => LeaveToday | null;
  now: Date;
  clinic: Clinic;
}): AttendanceRow[] {
  const { people, tracking, sessions, leaveOn, now, clinic } = input;
  const zone = clinicTimezone(clinic);
  const today = clinicToday(clinic, now);
  const dayStart = zonedInstant(today, 0, zone).getTime();
  const dayEnd = zonedInstant(today, 24 * 60, zone).getTime();
  const grace = (clinic.attendanceLateGraceMin ?? 10) * 60_000;

  const trackedBy = new Map(tracking.map((t) => [`${t.kind}:${t.personId}`, t.tracked]));
  const rows: AttendanceRow[] = [];
  for (const p of people) {
    const kind: 'therapist' | 'staff' = p.therapistId ? 'therapist' : 'staff';
    const personId = (p.therapistId ?? p.staffId) as string;
    const tracked = trackedBy.get(`${kind}:${personId}`) ?? true;
    const mine = sessions
      .filter((s) => s.kind === kind && s.personId === personId)
      .filter((s) => Date.parse(s.startedAt) < dayEnd && (s.endedAt === null || Date.parse(s.endedAt) > dayStart))
      .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    const shift = shiftTimesToday(p, clinic, now);
    const leave = leaveOn(p.key);
    const left = shift.start && (leave?.part === 'am' || leave?.part === 'pm') ? subtractLeave(p.workingOn(today), [leave.part]) : [];
    const dueAt = left.length > 0 ? zonedInstant(today, Math.min(...left.map((i) => i.start)), zone).toISOString() : shift.start;
    const dueEnd = left.length > 0 ? zonedInstant(today, Math.max(...left.map((i) => i.end)), zone).toISOString() : shift.end;
    const base = {
      key: p.key, kind, personId, name: p.label, tracked, shiftStart: shift.start, dueAt, dueEnd, lateMin: 0,
      leaveNote: leave?.part === 'am' ? 'Morning off' : leave?.part === 'pm' ? 'Afternoon off' : null,
      spans: mine.map((x) => ({ start: x.startedAt, end: x.endedAt })),
    };

    if (mine.length === 0) {
      if (!tracked) rows.push({ ...base, status: 'off', inAt: null, outAt: null, how: 'Not tracked', session: null });
      else if (leave?.part === 'full') rows.push({ ...base, status: 'on_leave', inAt: null, outAt: null, how: `${leave.label} approved`, session: null });
      else if (shift.start) rows.push({ ...base, status: 'not_in', inAt: null, outAt: null, how: `Shift starts ${clock(shift.start, zone)}`, session: null });
      else rows.push({ ...base, status: 'off', inAt: null, outAt: null, how: 'Day off', session: null });
      continue;
    }

    const first = mine[0];
    const latest = mine[mine.length - 1];
    const open = mine.find((s) => s.endedAt === null) ?? null;
    // Late: the first start of today came well after the shift began. A night shift from yesterday is never late.
    const late =
      tracked &&
      dueAt !== null &&
      !first.offDay &&
      Date.parse(first.startedAt) >= dayStart &&
      Date.parse(first.startedAt) - Date.parse(dueAt) > grace;
    let status: AttendanceStatus;
    if (open) status = late ? 'late' : open.atDesk ? 'at_desk' : 'in';
    else status = 'left';
    rows.push({
      ...base,
      status,
      lateMin: late && dueAt ? Math.round((Date.parse(first.startedAt) - Date.parse(dueAt)) / 60_000) : 0,
      inAt: first.startedAt,
      outAt: open ? null : latest.endedAt,
      how: howText(open ?? latest),
      session: open ?? latest,
    });
  }
  return rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));
}

export type DayGroup = 'missing' | 'here' | 'soon' | 'left' | 'away';

/** The day view's groups, in the order shown. */
export const DAY_GROUPS: { id: DayGroup; title: string }[] = [
  { id: 'missing', title: 'Not in yet' },
  { id: 'here', title: 'Here now' },
  { id: 'soon', title: 'Still to come' },
  { id: 'left', title: 'Left' },
  { id: 'away', title: 'Not working today' },
];

/** Which group a person is in. Someone whose shift has not started (or is within the grace) is still to come, never missing. */
export function dayGroup(r: AttendanceRow, now: Date, graceMin: number): DayGroup {
  if (r.status === 'in' || r.status === 'late' || r.status === 'at_desk') return 'here';
  if (r.status === 'left') return 'left';
  if (r.status === 'not_in') return r.dueAt && now.getTime() - Date.parse(r.dueAt) > graceMin * 60_000 ? 'missing' : 'soon';
  return 'away';
}
