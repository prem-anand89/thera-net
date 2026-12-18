import { clinicTimezone, clinicToday } from '@/domain/clinicRegion';
import { shiftTimesToday, zonedInstant } from '@/domain/shiftTimes';
import type { LeavePart } from '@/domain/schedule';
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
  /** Today's first shift start, for "Late 9:35 AM (shift 9:00)". */
  shiftStart: string | null;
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
    const base = { key: p.key, kind, personId, name: p.label, tracked, shiftStart: shift.start };
    const leave = leaveOn(p.key);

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
      shift.start !== null &&
      !first.offDay &&
      Date.parse(first.startedAt) >= dayStart &&
      Date.parse(first.startedAt) - Date.parse(shift.start) > grace;
    let status: AttendanceStatus;
    if (open) status = late ? 'late' : open.atDesk ? 'at_desk' : 'in';
    else status = 'left';
    rows.push({
      ...base,
      status,
      inAt: first.startedAt,
      outAt: open ? null : latest.endedAt,
      how: howText(open ?? latest),
      session: open ?? latest,
    });
  }
  return rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.name.localeCompare(b.name));
}

export interface AttendanceCounts {
  in: number;
  late: number;
  notIn: number;
  offOrLeft: number;
}

/** The chip numbers: untracked people are left out of all of them. */
export function attendanceCounts(rows: readonly AttendanceRow[]): AttendanceCounts {
  const c: AttendanceCounts = { in: 0, late: 0, notIn: 0, offOrLeft: 0 };
  for (const r of rows) {
    if (!r.tracked && r.status === 'off') continue;
    if (r.status === 'in' || r.status === 'at_desk') c.in += 1;
    else if (r.status === 'late') {
      // Someone late is also in.
      c.in += 1;
      c.late += 1;
    }
    else if (r.status === 'not_in') c.notIn += 1;
    else c.offOrLeft += 1;
  }
  return c;
}

export type AttendanceFilter = 'in' | 'late' | 'not_in' | 'off_or_left';

/** Which rows a count chip shows. Late people are also in, so "in" includes them. */
export function matchesFilter(r: AttendanceRow, f: AttendanceFilter): boolean {
  if (f === 'in') return r.status === 'in' || r.status === 'at_desk' || r.status === 'late';
  if (f === 'late') return r.status === 'late';
  if (f === 'not_in') return r.status === 'not_in';
  return r.status === 'left' || r.status === 'on_leave' || r.status === 'off';
}
