import { getSupabase } from '@/lib/supabase';

/**
 * Whether the clinic has a front desk login (or a manager who does not treat). It only decides whether Check in is
 * shown; the server allows Check in for admins, front desk and managers either way.
 */
export function deskPresentFor(input: {
  isFrontDesk: boolean;
  isManager: boolean;
  /** This user's own therapist row, if any (a manager who treats is not "the desk"). */
  myTherapistId: string | undefined;
  /** The last answer from `clinic_has_desk`, for people who can't read the member list. */
  clinicHasDesk: boolean | null;
}): boolean {
  // Front desk, and a manager who does not treat, are the desk themselves: no lookup needed.
  if (input.isFrontDesk) return true;
  if (input.isManager && !input.myTherapistId) return true;
  // Admin, or a manager who treats: the desk may be someone else.
  return input.clinicHasDesk === true;
}

const key = (clinicId: string) => `theranet:has-desk:${clinicId}`;

export function readCachedClinicHasDesk(clinicId: string): boolean | null {
  try {
    const v = localStorage.getItem(key(clinicId));
    return v === 'yes' ? true : v === 'no' ? false : null;
  } catch {
    return null;
  }
}

/** Asks the server (online only) and remembers the answer on this device; null when it cannot be asked. */
export async function refreshClinicHasDesk(clinicId: string): Promise<boolean | null> {
  const supabase = getSupabase();
  if (!supabase || !navigator.onLine) return null;
  const { data, error } = await supabase.rpc('clinic_has_desk', { p_clinic: clinicId });
  if (error || typeof data !== 'boolean') return null;
  try {
    localStorage.setItem(key(clinicId), data ? 'yes' : 'no');
  } catch {
    /* not remembered */
  }
  return data;
}
