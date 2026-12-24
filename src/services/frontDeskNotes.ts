import type { ConsultationNote, UUID } from '@/domain/types';
import { rowToDomain } from '@/repositories/rowMapping';
import { getSupabase } from '@/lib/supabase';

/**
 * Completed notes for a front-desk login, straight from the server and never stored on the device (the notes table is
 * closed to front desk). Drafts and reopened notes never come back, and psychosocial notes are already removed.
 */
export type FrontDeskNoteRow = Pick<ConsultationNote, 'id' | 'enrollmentId' | 'therapistId' | 'visitId' | 'noteMode' | 'updatedAt'>;

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
  const supabase = getSupabase();
  if (!supabase || !navigator.onLine) throw new Error('Notes need an internet connection. Reconnect and try again.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error('Could not load the notes. Try again.');
  return ((data ?? []) as Record<string, unknown>[]).map((r) => rowToDomain<T>(r));
}

export const frontDeskNotes = {
  list: (patientId: UUID) => call<FrontDeskNoteRow>('front_desk_note_list', { p_patient_id: patientId }),
  /** One completed assessment, or none when it is not completed (any more). */
  forPrint: (noteId: UUID) => call<ConsultationNote>('front_desk_notes_for_print', { p_note_id: noteId, p_enrollment_id: null }),
  /** An episode's completed session notes. */
  sessionLog: (enrollmentId: UUID) =>
    call<ConsultationNote>('front_desk_notes_for_print', { p_note_id: null, p_enrollment_id: enrollmentId }),
};
