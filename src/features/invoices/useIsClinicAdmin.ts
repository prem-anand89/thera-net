import { useEffect, useState } from 'react';
import { getSupabase } from '@/lib/supabase';

/**
 * Whether the user linked to a therapist is an admin (a partner) of the clinic — used only when the clinic lets
 * partners sign their own bills (`invoiceSignatory = 'partners'`). Member roles are not stored on the device, so this
 * asks the server; offline, unlinked, or still loading counts as false, and the bill keeps the clinic's signatory.
 */
export function useIsClinicAdmin(clinicId: string, userId: string | null | undefined, enabled: boolean): boolean {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    setIsAdmin(false);
    const supabase = getSupabase();
    if (!enabled || !userId || !supabase) return;
    let cancelled = false;
    void supabase
      .from('clinic_members')
      .select('role')
      .eq('clinic_id', clinicId)
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setIsAdmin((data as { role?: string } | null)?.role === 'admin');
      });
    return () => {
      cancelled = true;
    };
  }, [clinicId, userId, enabled]);
  return isAdmin;
}
