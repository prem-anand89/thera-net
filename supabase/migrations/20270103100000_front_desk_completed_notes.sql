-- Front desk can open and print COMPLETED clinical notes (owner, 2026-12-24).
--
-- The consultation_notes policies do not change: front desk still cannot select, sync, write or cache notes, so nothing
-- is stored on a front-desk device. These two functions are the only way in, and they return completed notes only:
-- never a draft, an archived note, or a completed note that is reopened for editing (it comes back when finished).
-- The role is checked directly because is_front_desk() also counts operations managers, who are not given notes here.
-- Psychosocial notes are the therapist's own decision for each copy, so they are removed here, not just hidden on screen.

-- What the patient's Notes tab lists: no clinical content.
create or replace function public.front_desk_note_list(p_patient_id uuid)
returns table (id uuid, enrollment_id uuid, therapist_id uuid, visit_id uuid, note_mode text, updated_at timestamptz)
language sql stable security definer set search_path = pg_catalog, public as $$
  select n.id, n.enrollment_id, n.therapist_id, n.visit_id, n.note_mode, n.updated_at
    from public.consultation_notes n
   where n.patient_id = p_patient_id
     and exists (select 1 from public.clinic_members m
                  where m.clinic_id = n.clinic_id and m.user_id = auth.uid() and m.role = 'front_desk')
     and n.status = 'completed' and n.reopened_at is null
   order by n.updated_at desc
$$;

-- The notes behind one printed page: a single assessment (p_note_id), or an episode's session notes (p_enrollment_id).
create or replace function public.front_desk_notes_for_print(p_note_id uuid default null, p_enrollment_id uuid default null)
returns setof jsonb
language sql stable security definer set search_path = pg_catalog, public as $$
  select jsonb_build_object(
           'id', n.id, 'clinic_id', n.clinic_id, 'patient_id', n.patient_id, 'therapist_id', n.therapist_id,
           'visit_id', n.visit_id, 'enrollment_id', n.enrollment_id,
           'authorized_session_count', n.authorized_session_count, 'notes_text', n.notes_text,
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

revoke all on function public.front_desk_note_list(uuid) from public, anon;
revoke all on function public.front_desk_notes_for_print(uuid, uuid) from public, anon;
grant execute on function public.front_desk_note_list(uuid) to authenticated;
grant execute on function public.front_desk_notes_for_print(uuid, uuid) to authenticated;
