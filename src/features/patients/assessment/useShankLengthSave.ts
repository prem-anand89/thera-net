import { useCallback } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { AthleteProfile } from '@/domain/athleteProfile';
import { patientService } from '@/services';

/**
 * Saves the shank length to the patient's athlete profile (the same record the Athlete block edits) and keeps the
 * note's snapshot in step. Nothing happens for a patient with no athlete profile (the profile needs a sport).
 */
export function useShankLengthSave(
  patient: { id: string; athleteProfile?: AthleteProfile | null } | null | undefined,
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void,
) {
  const profile = patient?.athleteProfile ?? null;
  const id = patient?.id;
  return useCallback(
    (cm: number | undefined) => {
      if (!id || !profile) return;
      const { shankLengthCm: _old, ...rest } = profile;
      void _old;
      const next: AthleteProfile = { ...rest, ...(cm !== undefined ? { shankLengthCm: cm } : {}) };
      void patientService
        .update(id, { athleteProfile: next })
        .then(() => onChange((prev) => ({ ...prev, athleteSnapshot: next })))
        .catch(() => undefined);
    },
    [id, profile, onChange],
  );
}
