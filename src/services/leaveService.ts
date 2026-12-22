import { getSupabase } from '@/lib/supabase';
import { DeskError } from './deskService';
import { rowToDomain } from '@/repositories/rowMapping';
import type { LeaveBalance, LeaveDay, LeaveLimits, LeaveRequest, LeaveType } from '@/domain/leave';
import type { UUID } from '@/domain/types';

/**
 * Leave requests are server-only (never on a device) and every write is an online RPC. The caller counts the days with
 * the shared domain helper (leaveDaysFor) and sends them as `days`; the server checks them against the dates.
 */
function supabaseOrThrow() {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured');
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('This needs a connection — reconnect and try again.');
  }
  return supabase;
}

export interface LeaveInput {
  type: LeaveType;
  start: string;
  end: string;
  days: LeaveDay[];
  reason?: string | null;
}

/** Leave rows with the person's name joined, so leave of someone no longer on the roster still shows who it was. */
const WITH_NAME = '*, therapist:therapists!leave_requests_therapist_id_fkey(name), staff:clinic_staff!leave_requests_staff_id_fkey(name)';

function mapRow(row: Record<string, unknown>): LeaveRequest {
  const { therapist, staff, ...rest } = row as Record<string, unknown> & { therapist?: { name?: string } | null; staff?: { name?: string } | null };
  const r = rowToDomain<LeaveRequest>(rest);
  return { ...r, days: Number(r.days), dayList: Array.isArray(r.dayList) ? r.dayList : [], personName: therapist?.name ?? staff?.name ?? null };
}

export const leaveService = {
  /** Yearly balances for this calendar year: everyone for an admin or manager, only your own for anyone else. */
  async balances(clinicId: UUID): Promise<LeaveBalance[]> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase.rpc('leave_balances', { p_clinic: clinicId });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      therapistId: (r.therapist_id as string | null) ?? null,
      staffId: (r.staff_id as string | null) ?? null,
      leaveType: r.leave_type as LeaveType,
      entitled: Number(r.entitled),
      used: Number(r.used),
      pending: Number(r.pending),
    }));
  },

  /** The clinic's yearly days for casual, sick and earned leave (0 = not tracked). */
  async limits(clinicId: UUID): Promise<LeaveLimits> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase.rpc('leave_limits_get', { p_clinic: clinicId });
    if (error) throw new Error(error.message);
    const row = ((data ?? []) as Record<string, unknown>[])[0] ?? { casual: 12, sick: 6, earned: 0 };
    return { casual: Number(row.casual), sick: Number(row.sick), earned: Number(row.earned) };
  },

  /** Admin only. */
  async setLimits(clinicId: UUID, limits: LeaveLimits): Promise<void> {
    const supabase = supabaseOrThrow();
    const { error } = await supabase.rpc('set_leave_limits', { p_clinic: clinicId, p_casual: limits.casual, p_sick: limits.sick, p_earned: limits.earned });
    if (error) throw new Error(error.message);
  },

  /** Requests the caller may read: their own, or every one for an admin / manager (row-level security decides). */
  async list(clinicId: UUID): Promise<LeaveRequest[]> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase
      .from('leave_requests')
      .select(WITH_NAME)
      .eq('clinic_id', clinicId)
      .order('start_date', { ascending: false })
      .limit(500);
    if (error) throw new Error(`Could not load leave: ${error.message}`);
    return (data ?? []).map((r) => mapRow(r as Record<string, unknown>));
  },

  /** Approved requests that touch [from, to] (clinic dates, inclusive), not capped at the newest 500. Admin / manager read. */
  async listApproved(clinicId: UUID, from: string, to: string): Promise<LeaveRequest[]> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase
      .from('leave_requests')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('status', 'approved')
      .lte('start_date', to)
      .gte('end_date', from)
      .limit(2000);
    if (error) throw new Error(`Could not load leave: ${error.message}`);
    return (data ?? []).map((r) => mapRow(r as Record<string, unknown>));
  },

  /** Approved and waiting requests that touch [from, to] (clinic dates, inclusive). Admin / manager read. */
  async listRange(clinicId: UUID, from: string, to: string): Promise<LeaveRequest[]> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase
      .from('leave_requests')
      .select(WITH_NAME)
      .eq('clinic_id', clinicId)
      .in('status', ['approved', 'pending'])
      .lte('start_date', to)
      .gte('end_date', from)
      .limit(2000);
    if (error) throw new Error(`Could not load leave: ${error.message}`);
    return (data ?? []).map((r) => mapRow(r as Record<string, unknown>));
  },

  /** Number of requests waiting for a decision (the badge). Admin / manager only. */
  async pendingCount(clinicId: UUID): Promise<number> {
    const supabase = supabaseOrThrow();
    const { count, error } = await supabase
      .from('leave_requests')
      .select('id', { count: 'exact', head: true })
      .eq('clinic_id', clinicId)
      .eq('status', 'pending');
    if (error) throw new Error(`Could not load leave: ${error.message}`);
    return count ?? 0;
  },

  /**
   * The shared desk asks for leave for someone without their own login, confirmed by that person's PIN (always waits for
   * an approver). A wrong PIN or a locked person comes back as `{ error }` and is thrown as a DeskError.
   */
  async requestFor(clinicId: UUID, person: { therapistId?: UUID; staffId?: UUID }, pin: string, input: LeaveInput): Promise<UUID> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase.rpc('desk_request_leave', {
      p_clinic: clinicId,
      p_therapist: person.therapistId ?? null,
      p_staff: person.staffId ?? null,
      p_pin: pin,
      p_type: input.type,
      p_start: input.start,
      p_end: input.end,
      p_days: input.days,
      p_reason: input.reason?.trim() || null,
    });
    if (error) throw new Error(error.message);
    const row = (data ?? {}) as { id?: UUID; error?: string };
    if (typeof row.error === 'string' && row.error) throw new DeskError(row.error);
    if (!row.id) throw new DeskError('Could not send the request.');
    return row.id;
  },

  /** Who the shared desk can ask for: active people on either roster with no login of their own. */
  async deskPeople(clinicId: UUID): Promise<{ kind: 'therapist' | 'staff'; id: UUID; name: string }[]> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase.rpc('desk_leave_people', { p_clinic: clinicId });
    if (error) throw new Error(error.message);
    return (data ?? []) as { kind: 'therapist' | 'staff'; id: UUID; name: string }[];
  },

  async request(clinicId: UUID, input: LeaveInput): Promise<UUID> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase.rpc('request_leave', {
      p_clinic: clinicId,
      p_type: input.type,
      p_start: input.start,
      p_end: input.end,
      p_days: input.days,
      p_reason: input.reason?.trim() || null,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  },

  /** An admin or manager records leave for anyone (a treating therapist or a support-staff member). */
  async log(clinicId: UUID, who: { therapistId?: UUID; staffId?: UUID }, input: LeaveInput): Promise<UUID> {
    const supabase = supabaseOrThrow();
    const { data, error } = await supabase.rpc('log_leave', {
      p_clinic: clinicId,
      p_therapist: who.therapistId ?? null,
      p_staff: who.staffId ?? null,
      p_type: input.type,
      p_start: input.start,
      p_end: input.end,
      p_days: input.days,
      p_reason: input.reason?.trim() || null,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  },

  async edit(requestId: UUID, input: LeaveInput): Promise<void> {
    const supabase = supabaseOrThrow();
    const { error } = await supabase.rpc('edit_leave', {
      p_request: requestId,
      p_type: input.type,
      p_start: input.start,
      p_end: input.end,
      p_days: input.days,
      p_reason: input.reason?.trim() || null,
    });
    if (error) throw new Error(error.message);
  },

  /** `expectedUpdatedAt` is the request's `updatedAt` as the approver loaded it; the server refuses if it changed since. */
  async decide(requestId: UUID, approve: boolean, note?: string, expectedUpdatedAt?: string | null): Promise<void> {
    const supabase = supabaseOrThrow();
    const { error } = await supabase.rpc('decide_leave', { p_request: requestId, p_approve: approve, p_note: note?.trim() || null, p_expected_updated_at: expectedUpdatedAt ?? null });
    if (error) throw new Error(error.message);
  },

  /** Recount a leave after the person's hours changed (days before today stay as stored; the server checks that). */
  async recount(requestId: UUID, days: LeaveDay[], expectedUpdatedAt?: string | null): Promise<void> {
    const supabase = supabaseOrThrow();
    const { error } = await supabase.rpc('leave_recount', { p_request: requestId, p_days: days, p_expected_updated_at: expectedUpdatedAt ?? null });
    if (error) throw new Error(error.message);
  },

  async withdraw(requestId: UUID): Promise<void> {
    await endLeave(requestId, 'withdraw');
  },
  async cancel(requestId: UUID): Promise<void> {
    await endLeave(requestId, 'cancel');
  },
  async shorten(requestId: UUID, newLastDay: string): Promise<void> {
    await endLeave(requestId, 'shorten', newLastDay);
  },
};

async function endLeave(requestId: UUID, action: 'withdraw' | 'cancel' | 'shorten', newEnd?: string): Promise<void> {
  const supabase = supabaseOrThrow();
  const { error } = await supabase.rpc('end_leave', { p_request: requestId, p_action: action, p_new_end: newEnd ?? null });
  if (error) throw new Error(error.message);
}
