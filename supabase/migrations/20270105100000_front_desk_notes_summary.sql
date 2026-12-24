-- front_desk_notes_for_print removed psychosocial notes from the form but still sent `notes_text`, the one-line summary
-- saved with an assessment, which can name them ("psychosocial: fear avoidance"). Prints read the form; the summary is
-- only used for a note that has none, so it is now sent only then. Everything else is unchanged from 20270103100000
-- (create or replace keeps the grants).
create or replace function public.front_desk_notes_for_print(p_note_id uuid default null, p_enrollment_id uuid default null)
returns setof jsonb
language sql stable security definer set search_path = pg_catalog, public as $$
  select jsonb_build_object(
           'id', n.id, 'clinic_id', n.clinic_id, 'patient_id', n.patient_id, 'therapist_id', n.therapist_id,
           'visit_id', n.visit_id, 'enrollment_id', n.enrollment_id,
           'authorized_session_count', n.authorized_session_count,
           'notes_text', case when jsonb_typeof(n.assessment_payload) = 'object' then null else n.notes_text end,
           'note_mode', n.note_mode, 'nrs_score', n.nrs_score, 'psfs_mean', n.psfs_mean,
           'red_flag_count', n.red_flag_count, 'status', n.status, 'updated_at', n.updated_at,
           'edited_after_completion_at', n.edited_after_completion_at,
           'assessment_payload',
             case when n.assessment_payload #> '{screening,yellowFlags}' is not null
                  then jsonb_set(n.assessment_payload #- '{chiefComplaint,psychosocial}', '{screening,yellowFlags}', '{}')
                  else n.assessment_payload #- '{chiefComplaint,psychosocial}' end)
    from public.consultation_notes n
   where exists (select 1 from public.clinic_members m
                  where m.clinic_id = n.clinic_id and m.user_id = auth.uid() and m.role = 'front_desk')
     and n.status = 'completed' and n.reopened_at is null
     and (   (p_note_id is not null and n.id = p_note_id and n.note_mode is distinct from 'session')
          or (p_note_id is null and n.enrollment_id = p_enrollment_id and n.note_mode = 'session'))
$$;
