import { useState } from 'react';
import { repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote } from '@/components/ui';
import { SwitchRow } from '@/features/settings/settingsShared';

/**
 * "Therapists can see their own pay": the clinic's switch for My pay. On by default (a locked month is what releases a
 * slip); off hides My pay from therapists and makes `list_my_pay` return nothing for them. Saves as soon as it is flipped.
 */
export function MyPaySwitch() {
  const clinic = useClinic();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const on = clinic.therapistsSeeOwnPay !== false;

  async function change(next: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const current = await repos.clinics.get(clinic.id);
      if (!current) throw new Error('Clinic not found');
      await repos.clinics.put({ ...current, therapistsSeeOwnPay: next, updatedAt: new Date().toISOString() });
      setSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <SwitchRow
        label="Therapists can see their own pay"
        hint={on ? 'Each therapist sees only their own locked months under My pay.' : 'My pay is hidden from therapists. Use Payslip to send a slip yourself.'}
        checked={on}
        disabled={busy}
        saved={saved}
        onChange={(next) => void change(next)}
      />
      <ErrorNote message={error} />
    </div>
  );
}
