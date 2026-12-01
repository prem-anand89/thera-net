import { lazy, Suspense } from 'react';
import { useParams } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { usePermissions } from '@/app/usePermissions';
import { ErrorNote } from '@/components/ui';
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

  const { canViewClinicalNotes } = usePermissions();

  const note = useLiveQuery(
    () => (noteId ? repos.consultationNotes.get(noteId) : Promise.resolve(undefined)),
    [noteId],
    LOADING,
  );

  // Neither editor mounts for someone who may not read clinical notes: the editors start an enrollment (a write) on open.
  if (!canViewClinicalNotes) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <ErrorNote message="You do not have permission to view clinical assessments." />
      </div>
    );
  }

  if (noteId && note === LOADING) return null;
  if (noteId && note !== LOADING && note?.noteMode === 'session') return <SessionNoteEditorPage />;
  return (
    <Suspense fallback={null}>
      <AssessmentEditorPage />
    </Suspense>
  );
}
