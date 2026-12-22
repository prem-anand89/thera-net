import type { UUID } from '@/domain/types';
import { call, needOnline, unwrap, who, type DeskShift, type DeskWho } from './deskService';

/**
 * A person with their own login clocks themselves in and out (the server works out who they are from the login). Status
 * is a plain read; clock in, clock out and "still here" are online-only. A refused clock-in comes back as
 * `{ error }` and is thrown as a `DeskError`, like the desk calls.
 */
export interface SelfOpenSession {
  sessionId: UUID;
  source: string;
  startedAt: string;
  scheduledEndAt: string | null;
  snoozedUntil: string | null;
  offDay: boolean;
}

export interface SelfLastToday {
  startedAt: string;
  endedAt: string | null;
  endKind: string | null;
}

export interface SelfAttendanceStatus {
  eligible: boolean;
  deskPinOnly: boolean;
  open: SelfOpenSession | null;
  lastToday: SelfLastToday | null;
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export const selfClockService = {
  async status(clinicId: UUID): Promise<SelfAttendanceStatus> {
    const r = ((await call('self_attendance', { p_clinic: clinicId })) ?? {}) as Row;
    const o = r.open as Row | null | undefined;
    const l = r.last_today as Row | null | undefined;
    return {
      eligible: Boolean(r.eligible),
      deskPinOnly: Boolean(r.desk_pin_only),
      open: o
        ? {
            sessionId: o.session_id as UUID,
            source: String(o.source ?? ''),
            startedAt: String(o.started_at),
            scheduledEndAt: str(o.scheduled_end_at),
            snoozedUntil: str(o.snoozed_until),
            offDay: Boolean(o.off_day),
          }
        : null,
      lastToday: l ? { startedAt: String(l.started_at), endedAt: str(l.ended_at), endKind: str(l.end_kind) } : null,
    };
  },

  /** Pass null/null on a day off or closed day: the server records an off-day session. */
  async clockIn(clinicId: UUID, shift: DeskShift): Promise<UUID> {
    needOnline('Clocking in needs a connection.');
    const r = unwrap<{ session_id?: UUID }>(
      await call('self_clock_in', { p_clinic: clinicId, p_scheduled_start: shift.start, p_scheduled_end: shift.end })
    );
    if (!r.session_id) throw new Error('Could not clock in.');
    return r.session_id;
  },

  async clockOut(clinicId: UUID, at: 'now' | 'scheduled_end'): Promise<void> {
    needOnline('Clocking out needs a connection.');
    unwrap(await call('self_clock_out', { p_clinic: clinicId, p_at: at }));
  },

  async stillHere(clinicId: UUID): Promise<void> {
    needOnline('Staying clocked in needs a connection.');
    await call('self_still_here', { p_clinic: clinicId });
  },

  /** Admin only: makes someone clock in at the desk with their PIN rather than from their own login. */
  async setDeskPinOnly(clinicId: UUID, person: DeskWho, on: boolean): Promise<void> {
    needOnline('Changing this needs a connection.');
    const w = who(person);
    await call('set_desk_pin_only', { p_clinic: clinicId, p_therapist: w.p_therapist, p_staff: w.p_staff, p_on: on });
  },
};
