import { useCallback, useEffect, useState } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { AthleteProfile } from '@/domain/athleteProfile';
import { toFriendlyMessage } from '@/lib/errors';
import { commitAthleteProfile, syncAthleteLatest } from './athleteProfileSave';

/**
 * Saves the shank length to the patient's athlete profile (the same record the Athlete block edits) and keeps the
 * note's snapshot in step. The save goes through the same serialized latest-profile queue as the Athlete block, so
 * a shank save and an Athlete edit made close together both persist. Nothing happens for a patient with no athlete
 * profile (the profile needs a sport). A failed save comes back as `error` for the field to show.
 */
export function useShankLengthSave(
  patient: { id: string; athleteProfile?: AthleteProfile | null } | null | undefined,
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void,
): { save: (cm: number | undefined) => void; error: string | null } {
  const profile = patient?.athleteProfile ?? null;
  const id = patient?.id;
  const [error, setError] = useState<string | null>(null);
  const profileKey = JSON.stringify(profile);
  useEffect(() => {
    if (id) syncAthleteLatest(id, profile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, profileKey]);
  const save = useCallback(
    (cm: number | undefined) => {
      if (!id || !profile) return;
      commitAthleteProfile(
        id,
        profile,
        (cur) => {
          const { shankLengthCm: _old, ...rest } = cur;
          void _old;
          return { ...rest, ...(cm !== undefined ? { shankLengthCm: cm } : {}) };
        },
        {
          onStart: () => setError(null),
          onSaved: (clean) => onChange((prev) => ({ ...prev, athleteSnapshot: clean })),
          onError: (e) => setError(toFriendlyMessage(e)),
        },
      );
    },
    [id, profile, onChange],
  );
  return { save, error };
}
