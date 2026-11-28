import { lazy, Suspense } from 'react';
import { useParams } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { PAYLOAD_VERSION_V14 } from '@/domain/assessment/payload';
import { repos } from '@/services';
import { NoteEditorPage } from './NoteEditorPage';
import { SessionNoteEditorPage } from './SessionNoteEditorPage';

const AssessmentEditorPage = lazy(() =>
  import('./assessment/AssessmentEditorPage').then((m) => ({ default: m.AssessmentEditorPage })),
);

const LOADING = Symbol('loading');

/**
 * Dispatches `/patients/$patientId/notes/new` and `/patients/$patientId/notes/$noteId`:
 * - `noteMode === 'session'` -> `SessionNoteEditorPage`
 * - An existing v1.4 note -> `AssessmentEditorPage` (lazy-loaded)
 * - An existing legacy v1.3 note -> `NoteEditorPage`
 * - `/notes/new`: if the patient already has an open legacy v1.3 draft -> `NoteEditorPage`
 *   (opens that draft without creating a second note beside it); otherwise -> `AssessmentEditorPage`
 */
export function NoteEditorDispatch() {
  const clinic = useClinic();
  const { patientId, noteId } = useParams({ strict: false }) as {
    patientId: string;
    noteId?: string;
  };

  const note = useLiveQuery(
    () => (noteId ? repos.consultationNotes.get(noteId) : Promise.resolve(undefined)),
    [noteId],
    LOADING,
  );

  // When opening /notes/new: if the patient already has an open legacy v1.3 draft,
  // stay on NoteEditorPage so it opens cleanly without creating a second note beside it.
  const openHeavyDraft = useLiveQuery(
    () =>
      !noteId
        ? repos.consultationNotes.getOpenDraft(clinic.id, patientId, ['initial', 'followup'])
        : Promise.resolve(undefined),
    [noteId, clinic.id, patientId],
    LOADING,
  );

  if (noteId) {
    if (note === LOADING) return null;
    if (note?.noteMode === 'session') {
      return <SessionNoteEditorPage />;
    }
    if (note?.assessmentPayload?.version === PAYLOAD_VERSION_V14) {
      return (
        <Suspense fallback={null}>
          <AssessmentEditorPage />
        </Suspense>
      );
    }
    return <NoteEditorPage />;
  }

  // /notes/new
  if (openHeavyDraft === LOADING) return null;
  if (openHeavyDraft && openHeavyDraft.assessmentPayload?.version !== PAYLOAD_VERSION_V14) {
    return <NoteEditorPage />;
  }
  return (
    <Suspense fallback={null}>
      <AssessmentEditorPage />
    </Suspense>
  );
}
