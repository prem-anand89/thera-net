import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { ErrorNote, SectionCard } from '@/components/ui';
import { isAclPathwayEnabled, setAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { toFriendlyMessage } from '@/lib/errors';
import { repos } from '@/services';
import { SAVED_NOTE_MS, SwitchRow } from './settingsShared';

const HINT = 'Offers the ACL pathway and sport tests in notes. Turning it off stops new pathways; patients already on one keep it.';

/** Sports for the whole clinic (`clinics.sports_enabled`). Until the database has that column, it is a switch for this device. */
export function SportsCard() {
  const clinic = useClinic();
  const wholeClinic = clinic.sportsEnabled !== undefined && clinic.sportsEnabled !== null;
  const [onDevice, setOnDevice] = useState(() => isAclPathwayEnabled());
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), SAVED_NOTE_MS);
    return () => clearTimeout(t);
  }, [saved]);

  async function change(next: boolean) {
    if (!wholeClinic) {
      setOnDevice(next);
      setAclPathwayEnabled(next);
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      // The latest row, so another card's change is not overwritten.
      const current = await repos.clinics.get(clinic.id);
      if (!current) throw new Error('Clinic not found');
      await repos.clinics.put({ ...current, sportsEnabled: next, updatedAt: new Date().toISOString() });
      setSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard id="settings-card-account-sports" title="Sports">
      <SwitchRow
        label="Sports pathway"
        hint={wholeClinic ? `${HINT} Applies to everyone in the clinic.` : `${HINT} Remembered on this device only.`}
        checked={wholeClinic ? Boolean(clinic.sportsEnabled) : onDevice}
        disabled={busy}
        saved={saved}
        onChange={(next) => void change(next)}
      />
      <ErrorNote message={error} />
    </SectionCard>
  );
}
