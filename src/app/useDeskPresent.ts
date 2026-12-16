import { useEffect, useState } from 'react';
import { deskPresentFor, readCachedClinicHasDesk, refreshClinicHasDesk } from '@/services/deskPresence';
import { useClinic } from './clinicContext';
import { useWorkspaceScope } from './useWorkspaceScope';

/** Whether to offer Check in: the clinic has a front desk login. Admins and treating managers ask once (online) and keep the answer. */
export function useDeskPresent(): boolean {
  const clinic = useClinic();
  const { isFrontDesk, isManager, myTherapistId } = useWorkspaceScope();
  const needsLookup = !isFrontDesk && !(isManager && !myTherapistId);
  const [clinicHasDesk, setClinicHasDesk] = useState<boolean | null>(() => readCachedClinicHasDesk(clinic.id));
  useEffect(() => {
    if (!needsLookup) return;
    let live = true;
    void refreshClinicHasDesk(clinic.id).then((answer) => {
      if (live && answer !== null) setClinicHasDesk(answer);
    });
    return () => {
      live = false;
    };
  }, [clinic.id, needsLookup]);
  return deskPresentFor({ isFrontDesk, isManager, myTherapistId, clinicHasDesk });
}
