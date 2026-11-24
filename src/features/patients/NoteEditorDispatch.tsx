import { lazy, Suspense } from 'react';
import { useParams } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useClinic } from '@/app/clinicContext';
import { assessmentAvailableForClinic } from '@/domain/assessment/gate';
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
 * - An existing v1.4 note -> `AssessmentEditorPage` (always, so pulling the gate never strands one)
 * - A new note in a pilot clinic (`assessmentAvailableForClinic`) without an open v1.3 draft
 *   -> `AssessmentEditorPage` (lazy-loaded)
 * - Everything else (all non-pilot clinics and all legacy v1.3 notes/drafts) -> `NoteEditorPage`
 *
 * Defaults to heavy (`NoteEditorPage`) whenever a note is not literally `'session'` or v1.4,
 * protecting legacy rows from ever being overwritten by a newer or lighter editor.
 */
export function NoteEditorDispatch() {
  const clinic = useClinic();
  const { patientId, noteId } = useParams({ strict: false }) as {
    patientId: string;
    noteId?: string;
  };
  const v14Allowed = assessmentAvailableForClinic(clinic);

  const note = useLiveQuery(
    () => (noteId ? repos.consultationNotes.get(noteId) : Promise.resolve(undefined)),
    [noteId],
    LOADING,
  );

  // Only needed when opening /notes/new in a pilot clinic: if the patient already has
  // an open legacy v1.3 draft, stay on NoteEditorPage so it opens cleanly without loss.
  const openHeavyDraft = useLiveQuery(
    () =>
      !noteId && v14Allowed
        ? repos.consultationNotes.getOpenDraft(clinic.id, patientId, ['initial', 'followup'])
        : Promise.resolve(undefined),
    [noteId, v14Allowed, clinic.id, patientId],
    LOADING,
  );

  if (noteId) {
    if (note === LOADING) return null;
    if (note?.noteMode === 'session') {
      return <SessionNoteEditorPage />;
    }
    // A v1.4 note always opens in the v1.4 editor, gate or not: the legacy editor would save it
    // back in the v1.3 shape. The gate only decides where NEW notes start.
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
  if (!v14Allowed) {
    return <NoteEditorPage />;
  }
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
