// "Import exercises": brings exercises from the patient's current home program, from a clinic template, or from
// the clinic's exercise library into the Intervention exercise lines. Program exercises arrive marked for the home
// program (they already are); template and library exercises arrive unmarked. Reads only.
import { useMemo, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { Button } from '@/components/Button';
import { SheetDialog, btnPrimary, btnSecondary } from '@/components/ui';
import {
  exerciseLineFromItem,
  exerciseLineFromLibrary,
  listedExerciseKeys,
  type ImportedExerciseLine,
} from '@/domain/assessment/hepImport';
import { normalizeExerciseName } from '@/domain/assessment/exerciseName';
import type { ExerciseLineV14 } from '@/domain/assessment/payload';
import { addDaysISO, type Exercise, type ExerciseTemplate } from '@/domain/hep';
import { clinicToday, useOnline } from '@/features/hep/useHepData';
import { hepService } from '@/services/hepService';
import { revealChipCls } from './AssessmentControls';

type ImportTab = 'program' | 'templates' | 'library';

interface Candidate extends ImportedExerciseLine {
  key: string;
  listed: boolean;
  subtitle?: string;
  searchText?: string;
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
  const [tab, setTab] = useState<ImportTab>('program');
  const [templates, setTemplates] = useState<ExerciseTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [programCandidates, setProgramCandidates] = useState<Candidate[]>([]);
  const [hasProgram, setHasProgram] = useState(false);
  const [library, setLibrary] = useState<Exercise[]>([]);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  const templateCandidates = useMemo(() => {
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (!tpl) return [];
    const { ids, names } = listedExerciseKeys(existing);
    const out: Candidate[] = [];
    tpl.items.forEach((it, i) => {
      const c = exerciseLineFromItem(it, false);
      if (!c) return;
      const listed =
        (c.line.exerciseId ? ids.has(c.line.exerciseId) : false) ||
        names.has(normalizeExerciseName(c.line.name));
      out.push({ ...c, key: `tpl:${tpl.id}:${i}:${c.line.name}`, listed });
    });
    return out;
  }, [templates, selectedTemplateId, existing]);

  const libraryCandidates = useMemo(() => {
    const { ids, names } = listedExerciseKeys(existing);
    const out: Candidate[] = [];
    for (const ex of library) {
      const c = exerciseLineFromLibrary(ex);
      if (!c) continue;
      const listed =
        (c.line.exerciseId ? ids.has(c.line.exerciseId) : false) ||
        names.has(normalizeExerciseName(c.line.name));
      const searchText = [ex.title, ex.bodyRegion, ...(ex.otherNames ?? [])]
        .join(' ')
        .toLowerCase();
      out.push({
        ...c,
        key: `lib:${ex.id}`,
        listed,
        subtitle: ex.bodyRegion || c.type,
        searchText,
      });
    }
    return out;
  }, [library, existing]);

  const filteredLibrary = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    if (!q) return libraryCandidates;
    return libraryCandidates.filter((c) => c.searchText?.includes(q));
  }, [libraryCandidates, libraryQuery]);

  if (!canUseExercises || !online) return null;

  function toProgramCandidates(
    items: Array<Parameters<typeof exerciseLineFromItem>[0]>
  ): Candidate[] {
    const { ids, names } = listedExerciseKeys(existing);
    const out: Candidate[] = [];
    items.forEach((it, i) => {
      const c = exerciseLineFromItem(it, true);
      if (!c) return;
      const listed =
        (c.line.exerciseId ? ids.has(c.line.exerciseId) : false) ||
        names.has(normalizeExerciseName(c.line.name));
      out.push({ ...c, key: `prog:${i}:${c.line.name}`, listed });
    });
    return out;
  }

  function applyTab(
    nextTab: ImportTab,
    opts?: {
      progList?: Candidate[];
      tplList?: ExerciseTemplate[];
      tplId?: string;
    }
  ) {
    setTab(nextTab);
    setMessage(null);
    if (nextTab === 'program') {
      const list = opts?.progList ?? programCandidates;
      setTicked(new Set(list.filter((c) => !c.listed).map((c) => c.key)));
      if (!(opts?.progList ? opts.progList.length > 0 || hasProgram : hasProgram)) {
        setMessage('This patient has no current home program.');
      }
    } else if (nextTab === 'templates') {
      const tpls = opts?.tplList ?? templates;
      const id = opts?.tplId ?? (selectedTemplateId || tpls[0]?.id || '');
      if (id !== selectedTemplateId) setSelectedTemplateId(id);
      const tpl = tpls.find((t) => t.id === id);
      if (!tpl) {
        setTicked(new Set());
        setMessage('No clinic templates saved yet.');
      } else {
        const { ids, names } = listedExerciseKeys(existing);
        const keys = new Set<string>();
        tpl.items.forEach((it, i) => {
          const c = exerciseLineFromItem(it, false);
          if (!c) return;
          const listed =
            (c.line.exerciseId ? ids.has(c.line.exerciseId) : false) ||
            names.has(normalizeExerciseName(c.line.name));
          if (!listed) keys.add(`tpl:${tpl.id}:${i}:${c.line.name}`);
        });
        setTicked(keys);
      }
    } else {
      setLibraryQuery('');
      setTicked(new Set());
    }
  }

  async function start() {
    setBusy(true);
    setMessage(null);
    try {
      const [bundles, tplList, libList] = await Promise.all([
        hepService.listPatientPrograms(patientId, addDaysISO(clinicToday(clinic), -14)),
        hepService.listTemplates(clinic.id),
        hepService.listCachedExercises
          ? hepService.listCachedExercises(clinic.id)
          : Promise.resolve([]),
      ]);
      const current = bundles.find((b) => b.program.status !== 'completed');
      const progItems = (current?.program.items ?? [])
        .filter((i) => i.removedOn == null)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const progList = toProgramCandidates(progItems);
      setHasProgram(Boolean(current));
      setProgramCandidates(progList);
      setTemplates(tplList);
      setLibrary(libList);
      const firstTplId = tplList[0]?.id ?? '';
      setSelectedTemplateId(firstTplId);

      // Default to Current program when present, else Templates, else Exercise library
      const defaultTab: ImportTab = current
        ? 'program'
        : tplList.length > 0
          ? 'templates'
          : 'library';
      applyTab(defaultTab, { progList, tplList, tplId: firstTplId });
      setOpen(true);
    } catch {
      setMessage('Could not read the home programs. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const visibleCandidates =
    tab === 'program'
      ? programCandidates
      : tab === 'templates'
        ? templateCandidates
        : filteredLibrary;
  const allCandidates =
    tab === 'program'
      ? programCandidates
      : tab === 'templates'
        ? templateCandidates
        : libraryCandidates;
  const chosen = allCandidates.filter((c) => ticked.has(c.key));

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
          <div
            role="tablist"
            aria-label="Import source"
            className="grid grid-cols-3 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--paper)]"
          >
            {(
              [
                ['program', 'Current program'],
                ['templates', 'Templates'],
                ['library', 'Exercise library'],
              ] as const
            ).map(([key, label], idx) => {
              const active = tab === key;
              return (
                <Button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => applyTab(key)}
                  className={`px-2 py-1.5 text-xs font-medium transition-colors ${
                    idx > 0 ? 'border-l border-[var(--border)]' : ''
                  } ${
                    active
                      ? 'bg-[var(--teal)] text-white'
                      : 'text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </Button>
              );
            })}
          </div>

          {tab === 'templates' && templates.length > 0 && (
            <label className="block text-xs font-medium text-[var(--muted)]">
              Template
              <select
                aria-label="Template"
                value={selectedTemplateId}
                onChange={(e) => applyTab('templates', { tplId: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--ink)]"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          {tab === 'library' && (
            <input
              type="search"
              aria-label="Search exercise library"
              value={libraryQuery}
              onChange={(e) => setLibraryQuery(e.target.value)}
              placeholder="Search exercises by name or region…"
              className="block w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]/75"
            />
          )}

          {message && <p className="text-xs text-[var(--muted)]">{message}</p>}

          <ul className="max-h-64 space-y-1.5 overflow-y-auto" data-testid="import-candidates">
            {visibleCandidates.map((c) => (
              <li key={c.key}>
                <label className="flex items-center gap-2 py-0.5">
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
                  <span className="min-w-0 flex-1 truncate">{c.line.name}</span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">
                    {c.listed ? 'already listed' : (c.subtitle ?? c.type)}
                  </span>
                </label>
              </li>
            ))}
            {tab === 'library' && filteredLibrary.length === 0 && (
              <li className="py-2 text-xs text-[var(--muted)]">
                {library.length === 0 ? 'No exercises in the library yet.' : 'No matching exercises.'}
              </li>
            )}
          </ul>
        </div>
      </SheetDialog>
    </div>
  );
}
