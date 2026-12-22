-- Reopen a completed note.
--
-- A completed note stays `status = 'completed'` (the clinical picture, carry-forward, FM, bills and
-- session logs all read that status), but its author or an admin can reopen it for editing:
-- `reopened_at` set means "open for editing right now"; null means locked. Who may reopen is not
-- decided here: `consultation_notes_update` (own therapist or an admin) already limits every update.
--
-- While reopened, clinical content may change. The database stamps `edited_after_completion_at`
-- whenever content of a completed note really changes (a client value is ignored); printed notes show it.
-- Never changeable, reopened or not: the status (apart from archiving), mode, patient, episode and clinic.
-- Errors use SQLSTATE 42501, which the app treats as permanent and reverts the local copy.

alter table public.consultation_notes
  add column if not exists reopened_at timestamptz,
  add column if not exists edited_after_completion_at timestamptz;

create or replace function public.consultation_notes_completed_lock() returns trigger
language plpgsql as $$
begin
  if old.status = 'completed' then
    if new.status not in ('completed', 'archived')
       or new.note_mode is distinct from old.note_mode
       or new.patient_id is distinct from old.patient_id
       or new.enrollment_id is distinct from old.enrollment_id
       or new.clinic_id is distinct from old.clinic_id then
      raise exception 'This note is completed and can no longer be changed.' using errcode = '42501';
    end if;

    -- Only the database writes this column.
    new.edited_after_completion_at := old.edited_after_completion_at;

    if new.notes_text is distinct from old.notes_text
       or new.assessment_payload is distinct from old.assessment_payload
       or new.nrs_score is distinct from old.nrs_score
       or new.psfs_mean is distinct from old.psfs_mean
       or new.red_flag_count is distinct from old.red_flag_count
       or new.authorized_session_count is distinct from old.authorized_session_count then
      if old.reopened_at is null then
        raise exception 'This note is completed. Choose Edit to reopen it.' using errcode = '42501';
      end if;
      new.edited_after_completion_at := now();
    end if;
  end if;
  return new;
end $$;
