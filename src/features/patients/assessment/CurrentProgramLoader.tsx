// Headless: reads the patient's current (not completed) home program once, when online and the user has exercise access,
// and hands it up so exercise lines can say "In program". Reads only. Mounted only when there is a patient and a clinic
// (the permission hook needs the clinic context), never renders anything.
import { useEffect } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { addDaysISO } from '@/domain/hep';
import { clinicToday, useOnline } from '@/features/hep/useHepData';
import { hepService, type ProgramBundle } from '@/services/hepService';

export function CurrentProgramLoader({
  patientId,
  refreshKey,
  onLoaded,
}: {
  patientId: string;
  refreshKey: number;
  onLoaded: (bundle: ProgramBundle | null) => void;
}) {
  const clinic = useClinic();
  const { canUseExercises } = usePermissions();
  const online = useOnline();

  useEffect(() => {
    if (!canUseExercises || !online) return;
    let live = true;
    Promise.resolve()
      .then(() => hepService.listPatientPrograms(patientId, addDaysISO(clinicToday(clinic), -14)))
      .then((list) => {
        if (live) onLoaded(list.find((b) => b.program.status !== 'completed') ?? null);
      })
      .catch(() => {
        if (live) onLoaded(null);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, clinic, canUseExercises, online, refreshKey]);

  return null;
}
