import type { UUID } from '@/domain/types';
import { call, needOnline, unwrap } from './deskService';
import type { SessionEdit } from './attendanceService';

/**
 * "My attendance": a person's own sessions, their requests for a fix, and the two-minute undo of a clock out. Every
 * call is an online RPC. A refused request is raised by the server as a message and reaches the caller as an `Error`
 * with that message, verbatim. An undo that is too late comes back as `{ error }` and is thrown as a `DeskError`.
 */
export interface MySession {
  sessionId: UUID;
  source: string;
  startedAt: string;
  endedAt: string | null;
  endKind: string | null;
  needsCheck: boolean;
  offDay: boolean;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  edited: boolean;
  pendingRequest: UUID | null;
}

export type FixRequestStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn' | string;

export interface MyFixRequest {
  requestId: UUID;
  sessionId: UUID | null;
  startedAt: string | null;
  endedAt: string | null;
  reason: string;
  status: FixRequestStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface RequestFixInput {
  sessionId: UUID | null;
  startedAt: string;
  endedAt: string | null;
  reason: string;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const OFFLINE = 'My attendance needs a connection.';

export const myAttendanceService = {
  async list(clinicId: UUID, from: string, to: string): Promise<MySession[]> {
    needOnline(OFFLINE);
    return rows(await call('my_attendance', { p_clinic: clinicId, p_from: from, p_to: to })).map((r) => ({
      sessionId: r.session_id as UUID,
      source: String(r.source ?? ''),
      startedAt: String(r.started_at),
      endedAt: str(r.ended_at),
      endKind: str(r.end_kind),
      needsCheck: Boolean(r.needs_check),
      offDay: Boolean(r.off_day),
      scheduledStartAt: str(r.scheduled_start_at),
      scheduledEndAt: str(r.scheduled_end_at),
      edited: Boolean(r.edited),
      pendingRequest: (str(r.pending_request) as UUID | null) ?? null,
    }));
  },

  async requests(clinicId: UUID): Promise<MyFixRequest[]> {
    needOnline(OFFLINE);
    return rows(await call('my_fix_requests', { p_clinic: clinicId })).map((r) => ({
      requestId: r.request_id as UUID,
      sessionId: (str(r.session_id) as UUID | null) ?? null,
      startedAt: str(r.started_at),
      endedAt: str(r.ended_at),
      reason: String(r.reason ?? ''),
      status: String(r.status ?? ''),
      decisionNote: str(r.decision_note),
      decidedAt: str(r.decided_at),
      createdAt: String(r.created_at),
    }));
  },

  /** `sessionId` null asks for a session nobody recorded. */
  async requestFix(clinicId: UUID, input: RequestFixInput): Promise<void> {
    needOnline(OFFLINE);
    await call('self_request_fix', {
      p_clinic: clinicId,
      p_session: input.sessionId,
      p_started_at: input.startedAt,
      p_ended_at: input.endedAt,
      p_reason: input.reason,
      p_scheduled_start: input.scheduledStart ?? null,
      p_scheduled_end: input.scheduledEnd ?? null,
    });
  },

  async withdraw(requestId: UUID): Promise<void> {
    needOnline(OFFLINE);
    await call('self_withdraw_fix', { p_request: requestId });
  },

  async edits(sessionId: UUID): Promise<SessionEdit[]> {
    needOnline(OFFLINE);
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

  /** Own login: undo the clock out made in the last two minutes. */
  async undoClockOut(clinicId: UUID): Promise<UUID> {
    needOnline('Undoing needs a connection.');
    const r = unwrap<{ session_id?: UUID }>(await call('self_undo_clock_out', { p_clinic: clinicId }));
    if (!r.session_id) throw new Error('Could not undo.');
    return r.session_id;
  },

  /** Shared desk: undo the clock out the desk just made. */
  async deskUndoClockOut(sessionId: UUID): Promise<UUID> {
    needOnline('Undoing needs a connection.');
    const r = unwrap<{ session_id?: UUID }>(await call('desk_undo_clock_out', { p_session: sessionId }));
    if (!r.session_id) throw new Error('Could not undo.');
    return r.session_id;
  },
};
