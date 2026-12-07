// "Import exercises": brings exercises from the patient's current home program, or from a template, into the
// Intervention exercise lines. The therapist ticks what to bring (all ticked, those already listed are left out).
// Program exercises arrive marked for the home program (they already are); template exercises arrive unmarked.
// Reads only: neither the program nor the template is changed.
import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { Button } from '@/components/Button';
import { SheetDialog, btnPrimary, btnSecondary } from '@/components/ui';
import { exerciseLineFromItem, listedExerciseKeys, type ImportedExerciseLine } from '@/domain/assessment/hepImport';
import { normalizeExerciseName } from '@/domain/assessment/exerciseName';
import type { ExerciseLineV14 } from '@/domain/assessment/payload';
import { addDaysISO, type ExerciseTemplate } from '@/domain/hep';
import { clinicToday, useOnline } from '@/features/hep/useHepData';
import { hepService } from '@/services/hepService';
import { revealChipCls } from './AssessmentControls';

interface Candidate extends ImportedExerciseLine {
  key: string;
  listed: boolean;
}

export function ImportExercisesButton({
  patientId,
  existing,
  onImport,
}: {
  patientId: string;
  /** The exercise lines already in the note (any treatment). */
  existing: readonly ExerciseLineV14[];
  onImport: (lines: ImportedExerciseLine[]) => void;
}) {
  const clinic = useClinic();
  const { canUseExercises } = usePermissions();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [templates, setTemplates] = useState<ExerciseTemplate[]>([]);
  const [source, setSource] = useState<'program' | string>('program');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  if (!canUseExercises || !online) return null;

  function toCandidates(items: Array<Parameters<typeof exerciseLineFromItem>[0]>, marked: boolean): Candidate[] {
    const { ids, names } = listedExerciseKeys(existing);
    const out: Candidate[] = [];
    items.forEach((it, i) => {
      const c = exerciseLineFromItem(it, marked);
      if (!c) return;
      const listed = (c.line.exerciseId ? ids.has(c.line.exerciseId) : false) || names.has(normalizeExerciseName(c.line.name));
      out.push({ ...c, key: `${i}:${c.line.name}`, listed });
    });
    return out;
  }

  function show(list: Candidate[]) {
    setCandidates(list);
    setTicked(new Set(list.filter((c) => !c.listed).map((c) => c.key)));
  }

  async function loadProgram() {
    const list = await hepService.listPatientPrograms(patientId, addDaysISO(clinicToday(clinic), -14));
    const current = list.find((b) => b.program.status !== 'completed');
    const items = (current?.program.items ?? []).filter((i) => i.removedOn == null).sort((a, b) => a.sortOrder - b.sortOrder);
    show(toCandidates(items, true));
    setMessage(current ? null : 'This patient has no current home program.');
  }

  async function start() {
    setBusy(true);
    setMessage(null);
    try {
      setTemplates(await hepService.listTemplates(clinic.id));
      setSource('program');
      await loadProgram();
      setOpen(true);
    } catch {
      setMessage('Could not read the home programs. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function pick(next: string) {
    setSource(next);
    setMessage(null);
    try {
      if (next === 'program') await loadProgram();
      else show(toCandidates(templates.find((t) => t.id === next)?.items ?? [], false));
    } catch {
      setMessage('Could not read that list. Try again.');
    }
  }

  const chosen = candidates.filter((c) => ticked.has(c.key));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" className={revealChipCls} disabled={busy} onClick={() => void start()}>
        {busy ? 'Opening…' : 'Import exercises'}
      </Button>
      {message && !open && (
        <span role="status" className="text-xs text-[var(--muted)]">
          {message}
        </span>
      )}

      <SheetDialog
        open={open}
        title="Import exercises"
        onClose={() => setOpen(false)}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button type="button" className={btnSecondary} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              className={btnPrimary}
              disabled={chosen.length === 0}
              onClick={() => {
                onImport(chosen.map(({ type, line }) => ({ type, line })));
                setOpen(false);
              }}
            >
              {`Add ${chosen.length} exercise${chosen.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm text-[var(--ink)]">
          <label className="block text-xs font-medium text-[var(--muted)]">
            From
            <select
              aria-label="Import from"
              value={source}
              onChange={(e) => void pick(e.target.value)}
              className="mt-1 block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm"
            >
              <option value="program">This patient's current home program</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  Template: {t.title}
                </option>
              ))}
            </select>
          </label>
          {message && <p className="text-xs text-[var(--muted)]">{message}</p>}
          <ul className="space-y-1.5" data-testid="import-candidates">
            {candidates.map((c) => (
              <li key={c.key}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={ticked.has(c.key)}
                    disabled={c.listed}
                    onChange={(e) =>
                      setTicked((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(c.key);
                        else next.delete(c.key);
                        return next;
                      })
                    }
                  />
                  <span className="min-w-0 truncate">{c.line.name}</span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">{c.listed ? 'already listed' : c.type}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      </SheetDialog>
    </div>
  );
}
