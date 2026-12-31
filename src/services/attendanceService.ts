import type { UUID } from '@/domain/types';
import { call, needOnline, who, type DeskWho } from './deskService';

/**
 * The Attendance tab's server calls (HR managers; `attendance_day`, tracking, fix times, requests). Every one is online
 * only. A refused change is raised by the server as a message and reaches the caller as an `Error` with that message,
 * verbatim ("The end must be after the start.", "Ask an admin to fix your own times.").
 */
export interface AttendanceSession {
  sessionId: UUID;
  kind: 'therapist' | 'staff' | null;
  personId: UUID | null;
  name: string;
  source: 'desk_pin' | 'login' | 'admin' | string;
  atDesk: boolean;
  startedAt: string;
  endedAt: string | null;
  endKind: string | null;
  needsCheck: boolean;
  offDay: boolean;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  clockedByName: string | null;
  endedByName: string | null;
  edited: boolean;
  pendingRequest: UUID | null;
}

export interface TrackingEntry {
  kind: 'therapist' | 'staff';
  personId: UUID;
  tracked: boolean;
  /** True when an admin chose it; false means the default (tracked, except for a clinic admin). */
  explicit: boolean;
  /** The clinic day of their first clock-in ever (YYYY-MM-DD); null = never clocked in, so never shown absent. */
  firstSessionDay: string | null;
}

export interface FixRequest {
  requestId: UUID;
  sessionId: UUID | null;
  kind: 'therapist' | 'staff' | null;
  personId: UUID | null;
  name: string;
  requestedAt: string;
  startedAt: string | null;
  endedAt: string | null;
  reason: string;
  currentStartedAt: string | null;
  currentEndedAt: string | null;
}

export interface SessionEdit {
  kind: 'fix' | 'confirm' | 'add' | 'request' | 'undo' | string;
  editedAt: string;
  editedByName: string | null;
  oldStartedAt: string | null;
  oldEndedAt: string | null;
  newStartedAt: string | null;
  newEndedAt: string | null;
  reason: string | null;
}

export type MismatchKind = 'visit_no_clock' | 'appt_outside_clock' | 'clocked_no_visit';

/** One "visits and clock-ins don't match" card: a therapist and a clinic day, with the numbers behind it. */
export interface AttendanceMismatch {
  kind: MismatchKind;
  therapistId: UUID;
  name: string;
  /** The clinic day, YYYY-MM-DD. */
  day: string;
  detail: {
    visits: number | null;
    appointments: number | null;
    firstAt: string | null;
    sessionId: UUID | null;
    startedAt: string | null;
    endedAt: string | null;
    hours: number | null;
  };
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const kindOf = (v: unknown): 'therapist' | 'staff' | null => (v === 'therapist' || v === 'staff' ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const mismatchKindOf = (v: unknown): MismatchKind | null => (v === 'visit_no_clock' || v === 'appt_outside_clock' || v === 'clocked_no_visit' ? v : null);
/** A long span is asked for in weeks (see `day`). */
const WEEK_MS = 7 * 86_400_000;
const rows = (data: unknown): Row[] => (Array.isArray(data) ? (data as Row[]) : []);

const toSession = (r: Row): AttendanceSession => ({
  sessionId: r.session_id as UUID,
  kind: kindOf(r.kind),
  personId: (r.person_id as UUID | null) ?? null,
  name: String(r.name ?? ''),
  source: String(r.source ?? ''),
  atDesk: Boolean(r.at_desk),
  startedAt: String(r.started_at),
  endedAt: str(r.ended_at),
  endKind: str(r.end_kind),
  needsCheck: Boolean(r.needs_check),
  offDay: Boolean(r.off_day),
  scheduledStartAt: str(r.scheduled_start_at),
  scheduledEndAt: str(r.scheduled_end_at),
  clockedByName: str(r.clocked_by_name),
  endedByName: str(r.ended_by_name),
  edited: Boolean(r.edited),
  pendingRequest: (r.pending_request as UUID | null) ?? null,
});

export const attendanceService = {
  /** Every session overlapping [from, to) (at most 62 days); a night shift that began yesterday is included. */
  async day(clinicId: UUID, from: string, to: string): Promise<AttendanceSession[]> {
    needOnline('Attendance needs a connection.');
    // The server answers at most 1,000 rows, so a long span is read a week at a time. A session across two weeks comes twice.
    const found = new Map<string, AttendanceSession>();
    const end = Date.parse(to);
    const spans: [string, string][] = [];
    for (let at = Date.parse(from); at < end; at += WEEK_MS) spans.push([new Date(at).toISOString(), at + WEEK_MS >= end ? to : new Date(at + WEEK_MS).toISOString()]);
    if (spans.length <= 2) return rows(await call('attendance_day', { p_clinic: clinicId, p_from: from, p_to: to })).map(toSession);
    const parts = await Promise.all(spans.map(([a, b]) => call('attendance_day', { p_clinic: clinicId, p_from: a, p_to: b })));
    for (const s of parts.flatMap((p) => rows(p)).map(toSession)) found.set(s.sessionId, s);
    return [...found.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  },

  /** Sessions still marked "needs a check" in the last `days` days (default 60, at most 120), however old. */
  async needsCheck(clinicId: UUID, days = 60): Promise<AttendanceSession[]> {
    needOnline('Attendance needs a connection.');
    return rows(await call('attendance_needs_check', { p_clinic: clinicId, p_days: days })).map(toSession);
  },

  /** How many things wait on an admin / HR manager: fix requests, checks, visit mismatches, comp-off to decide or review. */
  async waiting(clinicId: UUID): Promise<number> {
    needOnline('Attendance needs a connection.');
    const d = (await call('attendance_waiting', { p_clinic: clinicId })) as Row | null;
    return num(d?.total) ?? 0;
  },

  /** Who is tracked (admin or manager read). */
  async tracking(clinicId: UUID): Promise<TrackingEntry[]> {
    needOnline('Attendance needs a connection.');
    return rows(await call('attendance_tracking', { p_clinic: clinicId })).flatMap((r) => {
      const kind = kindOf(r.kind);
      return kind ? [{ kind, personId: r.person_id as UUID, tracked: Boolean(r.tracked), explicit: Boolean(r.explicit), firstSessionDay: str(r.first_session_day) }] : [];
    });
  },

  /** Admin only. */
  async setTrack(clinicId: UUID, person: DeskWho, on: boolean): Promise<void> {
    needOnline('Changing this needs a connection.');
    await call('set_track_attendance', { p_clinic: clinicId, ...who(person), p_on: on });
  },

  /** Same start and end as recorded is a confirm (no reason needed); an end on an open session clocks it out. */
  async fixSession(sessionId: UUID, startedAt: string, endedAt: string | null, reason: string): Promise<void> {
    needOnline('Fixing times needs a connection.');
    await call('attendance_fix_session', { p_session: sessionId, p_started_at: startedAt, p_ended_at: endedAt, p_reason: reason });
  },

  /** A session nobody recorded. `sched` keeps the day's shift times (used to tell an off day). */
  async addSession(
    clinicId: UUID,
    person: DeskWho,
    startedAt: string,
    endedAt: string,
    reason: string,
    sched?: { start: string | null; end: string | null }
  ): Promise<UUID> {
    needOnline('Adding a session needs a connection.');
    return (await call('attendance_add_session', {
      p_clinic: clinicId,
      ...who(person),
      p_started_at: startedAt,
      p_ended_at: endedAt,
      p_reason: reason,
      p_scheduled_start: sched?.start ?? null,
      p_scheduled_end: sched?.end ?? null,
    })) as UUID;
  },

  async requestsOpen(clinicId: UUID): Promise<FixRequest[]> {
    needOnline('Attendance needs a connection.');
    return rows(await call('attendance_fix_requests_open', { p_clinic: clinicId })).map((r) => ({
      requestId: r.request_id as UUID,
      sessionId: (r.session_id as UUID | null) ?? null,
      kind: kindOf(r.kind),
      personId: (r.person_id as UUID | null) ?? null,
      name: String(r.name ?? ''),
      requestedAt: String(r.requested_at),
      startedAt: str(r.started_at),
      endedAt: str(r.ended_at),
      reason: String(r.reason ?? ''),
      currentStartedAt: str(r.current_started_at),
      currentEndedAt: str(r.current_ended_at),
    }));
  },

  async decide(requestId: UUID, accept: boolean, note?: string): Promise<void> {
    needOnline('Answering needs a connection.');
    await call('attendance_decide_fix', { p_request: requestId, p_accept: accept, p_note: note?.trim() ? note.trim() : null });
  },

  async sessionEdits(sessionId: UUID): Promise<SessionEdit[]> {
    needOnline('Attendance needs a connection.');
    return rows(await call('attendance_session_edits', { p_session: sessionId })).map((r) => ({
      kind: String(r.kind ?? ''),
      editedAt: String(r.edited_at),
      editedByName: str(r.edited_by_name),
      oldStartedAt: str(r.old_started_at),
      oldEndedAt: str(r.old_ended_at),
      newStartedAt: str(r.new_started_at),
      newEndedAt: str(r.new_ended_at),
      reason: str(r.reason),
    }));
  },

  /** Visit and clock-in mismatches (HR managers). No dates = the last 7 days up to yesterday; dates are clinic days, inclusive. */
  async mismatches(clinicId: UUID, from?: string, to?: string): Promise<AttendanceMismatch[]> {
    needOnline('Attendance needs a connection.');
    return rows(await call('attendance_mismatches', { p_clinic: clinicId, p_from: from ?? null, p_to: to ?? null })).flatMap((r) => {
      const kind = mismatchKindOf(r.kind);
      if (!kind) return [];
      const d = (r.detail && typeof r.detail === 'object' ? r.detail : {}) as Row;
      return [
        {
          kind,
          therapistId: r.therapist_id as UUID,
          name: String(r.name ?? ''),
          day: String(r.day),
          detail: {
            visits: num(d.visits),
            appointments: num(d.appointments),
            firstAt: str(d.first_at),
            sessionId: (d.session_id as UUID | null) ?? null,
            startedAt: str(d.started_at),
            endedAt: str(d.ended_at),
            hours: num(d.hours),
          },
        },
      ];
    });
  },

  /** Hide a card for good, with an optional note (HR managers, a manager's own row included). */
  async dismissMismatch(clinicId: UUID, m: { kind: MismatchKind; therapistId: UUID; day: string; note?: string }): Promise<void> {
    needOnline('Dismissing needs a connection.');
    await call('attendance_dismiss_mismatch', {
      p_clinic: clinicId,
      p_kind: m.kind,
      p_therapist: m.therapistId,
      p_day: m.day,
      p_note: m.note?.trim() ? m.note.trim() : null,
    });
  },
};
