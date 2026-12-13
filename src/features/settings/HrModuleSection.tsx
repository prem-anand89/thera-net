import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { useEntitlements } from '@/app/useEntitlements';
import { repos } from '@/services';
import { minimumTierFor, PLAN_TIER_LABELS } from '@/domain/plans';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote, Pill, SectionCard } from '@/components/ui';

/**
 * Opt-in toggle for the Clinic+ HR & Expenses module (`clinics.hr_enabled`).
 * Auto-saves immediately on change; turning it off hides HR/Expenses UI and blocks HR RLS server-side without deleting data.
 */
export function HrModuleSection() {
  const clinic = useClinic();
  const entitlements = useEntitlements(clinic.id);
  const allowed = entitlements.can('hr');
  const enabled = Boolean(clinic.hrEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      await repos.clinics.put({
        ...clinic,
        hrEnabled: next,
        updatedAt: new Date().toISOString(),
      });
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
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-[var(--ink)]">
            Enable Operations Manager access, clinic expenses and monthly P&amp;L.
          </p>
          <p className="text-xs text-[var(--muted)]">
            {allowed
              ? 'Turning this off hides Expenses & P&L and pauses Manager HR access without deleting any saved records.'
              : `Included on ${PLAN_TIER_LABELS[minimumTierFor('hr')]}. Therapist pay stays available under Numbers › Payouts.`}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Enable HR & Expenses module"
          disabled={busy || (!allowed && !enabled)}
          onClick={() => void toggle(!enabled)}
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
            enabled ? 'bg-[var(--teal)]' : 'bg-[var(--border)]'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-[var(--surface)] transition-transform ${
              enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>
      <ErrorNote message={error} />
    </SectionCard>
  );
}
