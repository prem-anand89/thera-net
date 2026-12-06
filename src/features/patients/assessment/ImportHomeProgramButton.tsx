// "Import from home program": copies the patient's current digital home program into the assessment's Home exercises
// lines (with each line's library id, so the Visit Summary finds the picture exactly). Reads the program, never changes it.
import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { Button } from '@/components/Button';
import { importProgramItems } from '@/domain/assessment/hepImport';
import type { HepLineV14 } from '@/domain/assessment/payload';
import { addDaysISO } from '@/domain/hep';
import { clinicToday, useOnline } from '@/features/hep/useHepData';
import { hepService } from '@/services/hepService';
import { revealChipCls } from './AssessmentControls';

export function ImportHomeProgramButton({
  patientId,
  existing,
  onImport,
}: {
  patientId: string;
  existing: readonly HepLineV14[];
  /** The full new list of lines (existing ones untouched, imported ones added). */
  onImport: (lines: HepLineV14[]) => void;
}) {
  const clinic = useClinic();
  const { canUseExercises } = usePermissions();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!canUseExercises || !online) return null;

  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const today = clinicToday(clinic);
      const list = await hepService.listPatientPrograms(patientId, addDaysISO(today, -14));
      const current = list.find((b) => b.program.status !== 'completed');
      if (!current) {
        setMessage('This patient has no current home program.');
        return;
      }
      const r = importProgramItems(current.program.items, existing);
      if (r.added === 0) {
        setMessage(r.skipped > 0 ? 'Everything in the home program is already listed here.' : 'The home program has no exercises.');
        return;
      }
      onImport(r.lines);
      setMessage(`Added ${r.added} exercise${r.added === 1 ? '' : 's'}${r.skipped ? `, ${r.skipped} already listed` : ''}.`);
    } catch {
      setMessage('Could not read the home program. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" className={revealChipCls} disabled={busy} onClick={() => void run()}>
        {busy ? 'Importing…' : 'Import from home program'}
      </Button>
      {message && (
        <span role="status" className="text-xs text-[var(--muted)]">
          {message}
        </span>
      )}
    </div>
  );
}
