-- The patient's Visit Summary keeps its own edits.
--
-- The therapist can reword the summary handed to the patient (and untick blocks) without touching the clinical
-- record. Those edits live in this column, not in assessment_payload, so editing a handout needs no reopen and does
-- not stamp "Edited after completion" on the note. consultation_notes_completed_lock names the clinical columns one by
-- one, and this column is not among them, so it stays editable on a completed note.
-- Shape (app side): { blocks: { [blockKey]: { text?: string, hidden?: boolean } }, showMemo?: boolean }.

alter table public.consultation_notes
  add column if not exists patient_summary jsonb;
