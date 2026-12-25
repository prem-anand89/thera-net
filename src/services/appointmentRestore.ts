import { getSupabase } from '@/lib/supabase';
import { toFriendlyMessage } from '@/lib/errors';
import { domainToRow } from '@/repositories/rowMapping';
import type { Appointment, UUID } from '@/domain/types';
import type { AppointmentRestoreResult } from './backupService';

/** `restore_appointments` takes at most this many at a time. */
export const RESTORE_CHUNK = 500;

/**
 * Puts a backup's appointments back on the server (admins only). Waits for the restored patients, therapists and visits
 * to be sent first, since the server refuses an appointment whose patient it does not have. Rows it cannot add are
 * reported, not thrown: the rest of the restore has already happened, and importing the same file again is safe.
 */
export async function restoreAppointmentsOnServer(clinicId: UUID, rows: Appointment[]): Promise<AppointmentRestoreResult> {
  const total: AppointmentRestoreResult = { restored: 0, existing: 0, failed: [] };
  const supabase = getSupabase();
  if (!supabase || !navigator.onLine) {
    return { ...total, error: 'Appointments need a connection. Import this file again when you are online.' };
  }
  const { syncEngine } = await import('@/sync/engine');
  await syncEngine.syncAndWait();
  for (let i = 0; i < rows.length; i += RESTORE_CHUNK) {
    const chunk = rows.slice(i, i + RESTORE_CHUNK).map((a) => domainToRow(a as unknown as Record<string, unknown>));
    const { data, error } = await supabase.rpc('restore_appointments', { p_clinic_id: clinicId, p_rows: chunk });
    if (error) return { ...total, error: toFriendlyMessage(error) };
    const result = data as AppointmentRestoreResult;
    total.restored += result.restored;
    total.existing += result.existing;
    total.failed.push(...result.failed);
  }
  // Brings the restored rows onto this device, and resends any note that was waiting for its appointment.
  syncEngine.schedule(0);
  return total;
}
