import type { ClinicStaff, StaffShiftSchedule } from '@/domain/clinicStaff';
import { getSupabase } from '@/lib/supabase';
import { domainToRow, rowToDomain } from './rowMapping';

/**
 * Non-clinical staff roster is server-only (Practice Pro HR, Invariant P1):
 * never cached in Dexie, queued in the outbox, or written to backup files.
 */
export const STAFF_OFFLINE_MESSAGE = 'Support staff roster needs an internet connection.';

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error(STAFF_OFFLINE_MESSAGE);
  return supabase;
}

function fail(error: { message: string } | null): never {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  throw new Error(offline ? STAFF_OFFLINE_MESSAGE : (error?.message ?? 'Could not reach the server.'));
}

/** A staff record without its shifts, which are only ever written by `updateShifts`. */
export type StaffDetails = Omit<ClinicStaff, 'shiftSchedule'>;

export interface ClinicStaffRepo {
  list(clinicId: string): Promise<ClinicStaff[]>;
  /** The caller's own staff row (admins/managers read the whole roster; this is for any login). Null when none. */
  mine(clinicId: string): Promise<ClinicStaff | null>;
  put(staff: StaffDetails): Promise<void>;
  updateShifts(id: string, shiftSchedule: StaffShiftSchedule): Promise<void>;
  remove(id: string): Promise<void>;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    Boolean(error.message?.includes('schema cache'))
  );
}

export const remoteClinicStaff: ClinicStaffRepo = {
  async list(clinicId) {
    const { data, error } = await client()
      .from('clinic_staff')
      .select('*')
      .eq('clinic_id', clinicId)
      .eq('deleted', false)
      .order('name', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) return [];
      fail(error);
    }
    return (data ?? []).map((r) => {
      const mapped = rowToDomain<ClinicStaff>(r);
      return {
        ...mapped,
        shiftSchedule: mapped.shiftSchedule ?? {},
      };
    });
  },
  async mine(clinicId) {
    const { data, error } = await client().rpc('my_staff_record', { p_clinic: clinicId });
    if (error) fail(error);
    const row = (data as Record<string, unknown>[] | null)?.[0];
    if (!row) return null;
    const mapped = rowToDomain<ClinicStaff>(row);
    return {
      ...mapped,
      phone: null,
      joinedDate: null,
      deleted: false,
      updatedAt: '',
      shiftSchedule: mapped.shiftSchedule ?? {},
    };
  },
  async put(staff) {
    const { error } = await client().from('clinic_staff').upsert(domainToRow({ ...staff }));
    if (error) fail(error);
  },
  async updateShifts(id, shiftSchedule) {
    const { data, error } = await client()
      .from('clinic_staff')
      .update({ shift_schedule: shiftSchedule })
      .eq('id', id)
      .select('id');
    if (error) fail(error);
    // The server skips a row it will not let this login change (a manager's own) without calling it an error.
    if ((data ?? []).length === 0) throw new Error("These shifts weren't changed. A manager's own shifts are set by an admin.");
  },
  async remove(id) {
    const { error } = await client().from('clinic_staff').update({ deleted: true, active: false }).eq('id', id);
    if (error) fail(error);
  },
};

