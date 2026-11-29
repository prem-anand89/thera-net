import { lazy, Suspense } from 'react';
import { useParams } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '@/services';
import { SessionNoteEditorPage } from './SessionNoteEditorPage';

const AssessmentEditorPage = lazy(() =>
  import('./assessment/AssessmentEditorPage').then((m) => ({ default: m.AssessmentEditorPage })),
);

const LOADING = Symbol('loading');

/**
 * Dispatches `/patients/$patientId/notes/new` and `/patients/$patientId/notes/$noteId`:
 * - a session note (`noteMode === 'session'`) -> `SessionNoteEditorPage`
 * - everything else (a new assessment, or any existing assessment) -> `AssessmentEditorPage`.
 *   An older v1.3 note is converted by `upcastToV14` when it opens there; the legacy editor is gone.
 */
export function NoteEditorDispatch() {
  const { noteId } = useParams({ strict: false }) as { patientId: string; noteId?: string };

  const note = useLiveQuery(
    () => (noteId ? repos.consultationNotes.get(noteId) : Promise.resolve(undefined)),
    [noteId],
    LOADING,
  );

  if (noteId && note === LOADING) return null;
  if (noteId && note !== LOADING && note?.noteMode === 'session') return <SessionNoteEditorPage />;
  return (
    <Suspense fallback={null}>
      <AssessmentEditorPage />
    </Suspense>
  );
}
