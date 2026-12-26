import { lazy, Suspense, useCallback, useRef, useState } from 'react';
import { useChildMatches, useParams } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { usePermissions } from '@/app/usePermissions';
import { ErrorNote } from '@/components/ui';
import { repos } from '@/services';
import { SessionNoteEditorPage } from './SessionNoteEditorPage';

const AssessmentEditorPage = lazy(() =>
  import('./assessment/AssessmentEditorPage').then((m) => ({ default: m.AssessmentEditorPage })),
);

type EditorKind = 'assessment' | 'session';

/** An open editor. `kind` is null for a note opened by its address, until the note says which editor it needs. */
interface OpenEditor { key: number; address: string; kind: EditorKind | null }

const noteAddress = (patientId: string, noteId: string) => `${patientId}/${noteId}`;

/**
 * The page behind `/patients/$patientId/notes/new`, `/notes/new-session` and `/notes/$noteId`:
 * - a session note (`noteMode === 'session'`, or `/new-session`) -> `SessionNoteEditorPage`
 * - everything else (a new assessment, or any existing assessment) -> `AssessmentEditorPage`.
 *   An older v1.3 note is converted by `upcastToV14` when it opens there; the legacy editor is gone.
 *
 * The three share this one page so that a new note's first save, which moves the address to `/notes/<id>`, keeps the
 * editor that is open: an open form, a half-typed line and the scroll position stay. The editor says which note it became
 * (`onNoteIdTaken`); any other change of address (another note, New again, another patient) opens a fresh editor.
 */
export function NoteEditorDispatch() {
  const { patientId, noteId } = useParams({ strict: false }) as { patientId: string; noteId?: string };
  const newSession = useChildMatches({ select: (m) => String(m[0]?.routeId ?? '').endsWith('/notes/new-session') });
  const { canViewClinicalNotes } = usePermissions();

  const address = noteId ? noteAddress(patientId, noteId) : `${patientId}/${newSession ? '(new session)' : '(new)'}`;
  const kindAtStart: EditorKind | null = noteId ? null : newSession ? 'session' : 'assessment';
  const [open, setOpen] = useState<OpenEditor>({ key: 0, address, kind: kindAtStart });
  /**
   * The note the open editor has just become; the address follows. A ref, not state: React renders the router's new address
   * before a state update made in the same moment, and the editor would be taken for another note's and start again.
   */
  const taken = useRef<{ key: number; address: string } | null>(null);

  let editor = open;
  if (open.address !== address) {
    editor = taken.current?.key === open.key && taken.current.address === address
      ? { ...open, address }
      : { key: open.key + 1, address, kind: kindAtStart };
    setOpen(editor);
  }

  const { key } = editor;
  // Stable while the editor is open: its loading effects depend on it.
  const onNoteIdTaken = useCallback((id: string) => {
    taken.current = { key, address: noteAddress(patientId, id) };
  }, [key, patientId]);

  // The answer carries its id: on a change of note the previous answer stands until the new one arrives.
  const found = useLiveQuery(
    async () => (noteId && !editor.kind && canViewClinicalNotes ? { id: noteId, note: await repos.consultationNotes.get(noteId) } : undefined),
    [noteId, editor.kind, canViewClinicalNotes],
  );

  // Neither editor mounts for someone who may not read clinical notes: the editors start an enrollment (a write) on open.
  // The new session note says so itself.
  if (!canViewClinicalNotes && !newSession) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <ErrorNote message="You do not have permission to view clinical assessments." />
      </div>
    );
  }

  if (!editor.kind && found?.id !== noteId) return null;
  const kind = editor.kind ?? (found?.note?.noteMode === 'session' ? 'session' : 'assessment');

  if (kind === 'session') return <SessionNoteEditorPage key={key} onNoteIdTaken={onNoteIdTaken} />;
  return (
    <Suspense fallback={null}>
      <AssessmentEditorPage key={key} onNoteIdTaken={onNoteIdTaken} />
    </Suspense>
  );
}
