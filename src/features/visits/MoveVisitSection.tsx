import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ReferringPatientPicker } from '@/features/patients/ReferringPatientPicker';
import { askConfirm } from '@/lib/notify';
import { patientService, repos } from '@/services';
import { toFriendlyMessage } from '@/lib/errors';
import { ErrorNote } from '@/components/ui';
import { useInFlight } from '@/features/reports/useInFlight';

/**
 * "Logged on the wrong patient?" for an uninvoiced visit: pick the right patient and the visit moves, with its payments and
 * services. The server refuses a package or inpatient visit, one paid from an advance, or one with a note attached, and a
 * visit that is on an invoice has to have the invoice voided first (the editor does not offer this for those).
 */
export function MoveVisitSection({
  clinicId,
  visitId,
  patientId,
  onMoved,
}: {
  clinicId: string;
  visitId: string;
  patientId: string;
  onMoved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState('');
  const [error, setError] = useState<string | null>(null);
  const moving = useInFlight();
  const targetPatient = useLiveQuery(() => (target ? repos.patients.list(clinicId).then((l) => l.find((p) => p.id === target)) : undefined), [clinicId, target]);

  if (!open) {
    return (
      <button type="button" className="min-h-11 text-left text-xs font-medium text-[var(--teal)] hover:underline" onClick={() => setOpen(true)}>
        Logged on the wrong patient? Move this visit
      </button>
    );
  }

  const move = () =>
    moving.run(async () => {
      if (!target || !targetPatient) return;
      const ok = await askConfirm({
        title: `Move this visit to ${targetPatient.name}?`,
        message: 'The visit, its payments and services move with it. It will no longer show under the current patient.',
        confirmLabel: 'Move visit',
      });
      if (!ok) return;
      setError(null);
      try {
        await patientService.moveVisit(visitId, target);
        onMoved();
      } catch (e) {
        setError(toFriendlyMessage(e));
      }
    });

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" data-testid="move-visit">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Move to the right patient</h3>
      <ReferringPatientPicker clinicId={clinicId} selectedId={target} excludeId={patientId} onChange={setTarget} />
      <ErrorNote message={error} />
      <div className="flex gap-2">
        <button type="button" className="min-h-11 rounded-lg border border-[var(--border)] px-3 text-sm" onClick={() => { setOpen(false); setTarget(''); setError(null); }}>
          Cancel
        </button>
        <button type="button" className="min-h-11 rounded-lg bg-[var(--teal)] px-3 text-sm font-medium text-white disabled:opacity-50" disabled={!target || !targetPatient || moving.busy} onClick={() => void move()}>
          {moving.busy ? 'Moving…' : 'Move visit'}
        </button>
      </div>
    </div>
  );
}
