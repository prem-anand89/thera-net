import { getSupabase } from '@/lib/supabase';
import type { UUID } from '@/domain/types';

/**
 * The shared desk's attendance: PINs, sign-in and out, who is in. Every call is an online RPC (nothing is kept on the
 * device). A wrong PIN or code does not raise on the server: the RPC returns `{ error: "<message>" }`, which this
 * service turns into a thrown `DeskError` so callers handle one failure path.
 */
export class DeskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeskError';
  }
}

export interface DeskWho {
  therapistId?: UUID;
  staffId?: UUID;
}

export interface DeskShift {
  start: string | null;
  end: string | null;
}

export interface DeskPerson {
  kind: 'therapist' | 'staff';
  id: UUID;
  name: string;
  roleKind: string | null;
  isFrontDesk: boolean;
  hasPin: boolean;
  pinSetAt: string | null;
  codeExpiresAt: string | null;
  shiftSchedule: unknown;
}

export interface DeskSession {
  sessionId: UUID;
  staffId: UUID;
  name: string;
  startedAt: string;
  scheduledEndAt: string | null;
  snoozedUntil: string | null;
}

export interface OpenSession {
  sessionId: UUID;
  kind: 'therapist' | 'staff';
  personId: UUID;
  name: string;
  atDesk: boolean;
  source: string;
  startedAt: string;
  clockedByName: string | null;
}

type Row = Record<string, unknown>;

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured');
  return supabase;
}

/** PIN calls cannot be queued: they need the server to check the PIN. */
export function needOnline(message = 'Clocking in needs a connection.') {
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new DeskError(message);
}

export async function call(fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await client().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

/** An RPC that answers `{ ok }` or `{ error }`: a returned error becomes a DeskError. */
export function unwrap<T extends Row>(data: unknown): T {
  const row = (data ?? {}) as Row;
  if (typeof row.error === 'string' && row.error) throw new DeskError(row.error);
  return row as T;
}

export const who = (w: DeskWho) => ({ p_therapist: w.therapistId ?? null, p_staff: w.staffId ?? null });
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export const deskService = {
  async people(clinicId: UUID): Promise<DeskPerson[]> {
    const rows = (await call('desk_pin_people', { p_clinic: clinicId })) as Row[] | null;
    return (rows ?? []).map((r) => ({
      kind: r.kind as 'therapist' | 'staff',
      id: r.id as UUID,
      name: String(r.name ?? ''),
      roleKind: str(r.role_kind),
      isFrontDesk: Boolean(r.is_front_desk),
      hasPin: Boolean(r.has_pin),
      pinSetAt: str(r.pin_set_at),
      codeExpiresAt: str(r.code_expires_at),
      shiftSchedule: r.shift_schedule ?? null,
    }));
  },

  /** Starts PIN setup for someone: returns the 6-digit code they enter with their new PIN. */
  async startPin(clinicId: UUID, person: DeskWho): Promise<string> {
    needOnline();
    return String(await call('start_desk_pin', { p_clinic: clinicId, ...who(person) }));
  },

  async setPin(clinicId: UUID, person: DeskWho, code: string, pin: string): Promise<void> {
    needOnline();
    unwrap(await call('set_desk_pin', { p_clinic: clinicId, ...who(person), p_code: code, p_pin: pin }));
  },

  async removePin(clinicId: UUID, person: DeskWho): Promise<void> {
    needOnline();
    await call('remove_desk_pin', { p_clinic: clinicId, ...who(person) });
  },

  /** Signs someone in at the desk with their PIN; resolves to the new session id. */
  async signIn(clinicId: UUID, person: DeskWho, pin: string, shift: DeskShift): Promise<UUID> {
    needOnline();
    const r = unwrap<{ session_id?: UUID }>(
      await call('desk_sign_in', {
        p_clinic: clinicId,
        ...who(person),
        p_pin: pin,
        p_scheduled_start: shift.start,
        p_scheduled_end: shift.end,
      })
    );
    if (!r.session_id) throw new DeskError('Could not clock in.');
    return r.session_id;
  },

  /** `pin` is needed only when someone other than the signed-in person closes the session. */
  async clockOut(sessionId: UUID, at: 'now' | 'scheduled_end', pin?: string | null): Promise<void> {
    needOnline();
    unwrap(await call('desk_clock_out', { p_session: sessionId, p_at: at, p_pin: pin ?? null }));
  },

  async stillHere(sessionId: UUID): Promise<void> {
    await call('desk_still_here', { p_session: sessionId });
  },

  /** The front desk person at the desk now, or null. */
  async current(clinicId: UUID): Promise<DeskSession | null> {
    const rows = (await call('desk_current', { p_clinic: clinicId })) as Row[] | null;
    const r = rows?.[0];
    if (!r) return null;
    return {
      sessionId: r.session_id as UUID,
      staffId: r.staff_id as UUID,
      name: String(r.name ?? ''),
      startedAt: String(r.started_at),
      scheduledEndAt: str(r.scheduled_end_at),
      snoozedUntil: str(r.snoozed_until),
    };
  },

  /** Everyone clocked in now. */
  async openSessions(clinicId: UUID): Promise<OpenSession[]> {
    const rows = (await call('attendance_open', { p_clinic: clinicId })) as Row[] | null;
    return (rows ?? []).map((r) => ({
      sessionId: r.session_id as UUID,
      kind: r.kind as 'therapist' | 'staff',
      personId: r.person_id as UUID,
      name: String(r.name ?? ''),
      atDesk: Boolean(r.at_desk),
      source: String(r.source ?? ''),
      startedAt: String(r.started_at),
      clockedByName: str(r.clocked_by_name),
    }));
  },

  /** An admin or manager clocks someone in or out without a PIN. */
  async adminClock(clinicId: UUID, person: DeskWho, action: 'in' | 'out', shift: DeskShift): Promise<void> {
    needOnline();
    await call('attendance_admin_clock', {
      p_clinic: clinicId,
      ...who(person),
      p_action: action,
      p_scheduled_start: shift.start,
      p_scheduled_end: shift.end,
    });
  },
};
