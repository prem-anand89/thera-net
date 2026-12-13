import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { repos } from '@/services';
import { minimumTierFor, PLAN_TIER_LABELS } from '@/domain/plans';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote, Pill, SectionCard } from '@/components/ui';
import { SAVED_NOTE_MS, SwitchRow } from './settingsShared';

/**
 * Opt-in toggle for the Clinic+ HR & Expenses module (`clinics.hr_enabled`).
 * Re-fetches the latest clinic row before saving so concurrent edits in other Settings cards aren't clobbered.
 * Turning it off hides HR/Expenses UI and blocks HR RLS server-side without deleting data.
 */
export function HrModuleSection() {
  const clinic = useClinic();
  const entitlements = useEntitlements(clinic.id);
  const allowed = entitlements.can('hr');
  const enabled = Boolean(clinic.hrEnabled);
  const [busy, setBusy] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), SAVED_NOTE_MS);
    return () => clearTimeout(t);
  }, [justSaved]);

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    setJustSaved(false);
    try {
      const current = await repos.clinics.get(clinic.id);
      if (!current) throw new Error('Clinic not found');
      await repos.clinics.put({
        ...current,
        hrEnabled: next,
        updatedAt: new Date().toISOString(),
      });
      setJustSaved(true);
    } catch (e) {
      setError(toFriendlyMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      id="settings-card-hr-module"
      title="HR & Expenses"
      action={!allowed ? <Pill tone="slate">{PLAN_TIER_LABELS[minimumTierFor('hr')]}</Pill> : undefined}
    >
      <SwitchRow
        label="Enable HR & Expenses module"
        hint={
          allowed
            ? 'Enables Operations Manager HR access, clinic expenses and monthly P&L. Turning this off pauses HR access without deleting saved records.'
            : `Included on ${PLAN_TIER_LABELS[minimumTierFor('hr')]}. Therapist pay stays available under Numbers › Payouts.`
        }
        checked={enabled}
        disabled={busy || (!allowed && !enabled)}
        saved={justSaved}
        onChange={(next) => void toggle(next)}
      />
      <ErrorNote message={error} />
    </SectionCard>
  );
}
