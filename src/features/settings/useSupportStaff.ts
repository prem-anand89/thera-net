import { useCallback, useEffect, useState } from 'react';
import { clinicStaffService } from '@/services';
import type { ClinicStaff } from '@/domain/clinicStaff';
import { toFriendlyMessage } from '@/lib/errors';

/** The clinic's support staff, read from the server (never kept on the device) and read again when one is changed. Null until read. */
export function useSupportStaff(clinicId: string, enabled: boolean): { staff: ClinicStaff[] | null; error: string | null; reload: () => Promise<void> } {
  const [staff, setStaff] = useState<ClinicStaff[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!enabled || !clinicStaffService?.list) return;
    try {
      setStaff(await clinicStaffService.list(clinicId));
      setError(null);
    } catch (e) {
      setError(toFriendlyMessage(e));
    }
  }, [clinicId, enabled]);

  useEffect(() => {
    setStaff(null);
    void reload();
    const again = () => void reload();
    window.addEventListener('theranet:clinic-staff-changed', again);
    return () => window.removeEventListener('theranet:clinic-staff-changed', again);
  }, [reload]);

  return { staff: enabled ? staff : null, error: enabled ? error : null, reload };
}
