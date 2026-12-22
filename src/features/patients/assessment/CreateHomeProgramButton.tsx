// "Create home program": turns the assessment's Home exercises into the patient's digital home program. It opens the
// normal program sheet already filled in, so the therapist reviews and saves there (caps, PIN hand-over and the offline
// message all come from the sheet). Lines that are not library exercises are listed first, each with "Add to library".
// An existing current program gets the new exercises added; otherwise a new program is made. The assessment is never changed here
// except for saving each matched line's library id (when the note is editable).
import { useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { Button } from '@/components/Button';
import { SheetDialog, btnPrimary, btnSecondary } from '@/components/ui';
import { normalizeExerciseName } from '@/domain/assessment/patientSummary';
import type { HepLineV14 } from '@/domain/assessment/payload';
import { addDaysISO, type Exercise } from '@/domain/hep';
import { ExerciseForm } from '@/features/hep/ExerciseForm';
import { ProgramSheet } from '@/features/hep/ProgramSheet';
import { clinicToday, useOnline } from '@/features/hep/useHepData';
import { hepService, type HepItemInput, type ProgramBundle } from '@/services/hepService';
import { revealChipCls } from './AssessmentControls';
import { itemFromLine, programItemsFromHepLines } from './hepProgramMapping';

export function CreateHomeProgramButton({
  patientId,
  lines,
  startDate,
  canLink,
  label = 'Create home program',
  accent = false,
  onLink,
}: {
  patientId: string;
  lines: readonly HepLineV14[];
  /** The visit's date (YYYY-MM-DD): a new program starts that day. */
  startDate?: string | null;
  /** The note can be edited, so matched lines may get their library id saved on them. */
  canLink: boolean;
  /** Button text. */
  label?: string;
  /** Subtle teal accent when lines are ready to save to HEP. */
  accent?: boolean;
  /** Normalized line name -> library exercise id. */
  onLink: (linked: Record<string, string>) => void;
}) {
  const clinic = useClinic();
  const { canUseExercises } = usePermissions();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [library, setLibrary] = useState<Exercise[]>([]);
  const [current, setCurrent] = useState<ProgramBundle | null>(null);
  const [items, setItems] = useState<HepItemInput[]>([]);
  const [unmatched, setUnmatched] = useState<HepLineV14[]>([]);
  const [linked, setLinked] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState<HepLineV14 | null>(null);

  if (!canUseExercises || !online) return null;

  async function start() {
    setBusy(true);
    setMessage(null);
    try {
      const lib = await hepService.listCachedExercises(clinic.id);
      const list = await hepService.listPatientPrograms(patientId, addDaysISO(clinicToday(clinic), -14));
      const cur = list.find((b) => b.program.status !== 'completed') ?? null;
      const m = programItemsFromHepLines(lines, lib);
      if (m.items.length === 0 && m.unmatched.length === 0) {
        setMessage('Add home exercises first.');
        return;
      }
      setLibrary(lib);
      setCurrent(cur);
      setItems(m.items);
      setUnmatched(m.unmatched);
      setLinked(m.linked);
      setDialog(true);
    } catch {
      setMessage('Could not read the home program. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const onProgram = new Set(
    (current?.program.items ?? []).filter((i) => i.removedOn == null).map((i) => i.sourceExerciseId).filter(Boolean) as string[],
  );
  const toAdd = items.filter((i) => !i.sourceExerciseId || !onProgram.has(i.sourceExerciseId));
  const already = items.length - toAdd.length;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        className={
          accent
            ? 'inline-flex min-h-8 items-center gap-1 rounded-full border border-[var(--teal)] bg-[var(--teal-mist)] px-3 py-1 text-xs font-semibold text-[var(--teal-strong)] transition-colors hover:bg-[var(--teal-light)] disabled:opacity-50'
            : revealChipCls
        }
        disabled={busy}
        onClick={() => void start()}
      >
        {busy ? 'Opening…' : label}
      </Button>
      {message && (
        <span role="status" className="text-xs text-[var(--muted)]">
          {message}
        </span>
      )}

      <SheetDialog
        open={dialog}
        title="Create home program"
        onClose={() => setDialog(false)}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button type="button" className={btnSecondary} onClick={() => setDialog(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              className={btnPrimary}
              disabled={toAdd.length === 0}
              onClick={() => {
                setDialog(false);
                setSheet(true);
              }}
            >
              Continue
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-sm text-[var(--ink)]">
          <p data-testid="home-program-summary">
            {toAdd.length === 0
              ? 'Nothing new to add.'
              : `${toAdd.length} exercise${toAdd.length === 1 ? '' : 's'} will be ${current ? 'added to the current home program' : 'put in a new home program'}.`}
            {already > 0 ? ` ${already} already on it.` : ''}
          </p>
          {unmatched.length > 0 && (
            <div className="space-y-2">
              <p className="font-medium">Not in your exercise library ({unmatched.length}). They are left out unless you add them.</p>
              <ul className="space-y-1.5">
                {unmatched.map((l) => (
                  <li key={l.name} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">{l.name}</span>
                    <Button type="button" className={revealChipCls} onClick={() => setAdding(l)}>
                      Add to library
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </SheetDialog>

      <ExerciseForm
        open={adding !== null}
        clinicId={clinic.id}
        allExercises={library}
        initialTitle={adding?.name ?? ''}
        saveLabel="Save to library"
        onClose={() => setAdding(null)}
        onSaved={(id, saved) => {
          if (adding) {
            setItems((prev) => [...prev, itemFromLine(adding, saved)]);
            setLinked((prev) => ({ ...prev, [normalizeExerciseName(adding.name)]: id }));
            setUnmatched((prev) => prev.filter((l) => l !== adding));
            setLibrary((prev) => [...prev, saved]);
          }
          setAdding(null);
        }}
      />

      {current ? (
        <ProgramSheet
          open={sheet}
          mode="edit"
          bundle={current}
          startDate={startDate ?? undefined}
          addItems={toAdd}
          onClose={() => setSheet(false)}
          onSaved={() => {
            setSheet(false);
            if (canLink && Object.keys(linked).length > 0) onLink(linked);
            setMessage('Home program updated.');
          }}
        />
      ) : (
        <ProgramSheet
          open={sheet}
          mode="new"
          patientId={patientId}
          startDate={startDate ?? undefined}
          addItems={toAdd}
          onClose={() => setSheet(false)}
          onSaved={() => {
            setSheet(false);
            if (canLink && Object.keys(linked).length > 0) onLink(linked);
            setMessage('Home program created.');
          }}
        />
      )}
    </div>
  );
}
