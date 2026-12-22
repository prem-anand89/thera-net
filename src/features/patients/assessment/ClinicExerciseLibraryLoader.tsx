// Loads the clinic's exercise library from the offline cache for the assessment's exercise-name suggestions (and the dose
// a picked library exercise brings). Mounted only inside ClinicContext, and only when the user has HEP access; otherwise,
// or when the cache cannot be read, it reports an empty list.
import { useEffect } from 'react';
import { usePermissions } from '@/app/usePermissions';
import type { Exercise } from '@/domain/hep';
import { hepService } from '@/services/hepService';

export function ClinicExerciseLibraryLoader({
  clinicId,
  onLoaded,
}: {
  clinicId: string;
  onLoaded: (list: Exercise[]) => void;
}) {
  const { canUseExercises } = usePermissions();

  useEffect(() => {
    if (!canUseExercises) {
      onLoaded([]);
      return;
    }
    let live = true;
    // Wrapped so a missing or failing cache read can never break the editor.
    Promise.resolve()
      .then(() => hepService.listCachedExercises(clinicId))
      .then((list) => {
        if (live) onLoaded(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (live) onLoaded([]);
      });
    return () => {
      live = false;
    };
  }, [clinicId, canUseExercises, onLoaded]);

  return null;
}
