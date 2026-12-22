-- A clinical note can only point at records of its own clinic.
--
-- consultation_notes has plain foreign keys to patients, enrollments, visits, appointments and therapists, so the
-- database would accept a note saved with clinic A's id but a patient, episode or visit from clinic B. The app never
-- does this; this trigger makes the database refuse it too. It uses errcode 23514 (a permanent failure), so the app
-- reverts the local copy instead of retrying.
--
-- Only checked on insert, or on update when that link actually changes, so older rows can still be edited. A link whose
-- row does not exist yet is left to the foreign key (23503, which self-heals on retry while offline writes arrive in order).
-- Live check on 2026-12-07: 16 notes, none broke these rules.

create or replace function public.consultation_notes_same_clinic() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid;
  v_patient uuid;
begin
  if tg_op = 'INSERT' or new.patient_id is distinct from old.patient_id then
    select clinic_id into v_clinic from patients where id = new.patient_id;
    if v_clinic is not null and v_clinic <> new.clinic_id then
      raise exception 'The patient belongs to another clinic.' using errcode = '23514';
    end if;
  end if;

  if new.enrollment_id is not null and (tg_op = 'INSERT' or new.enrollment_id is distinct from old.enrollment_id) then
    select clinic_id, patient_id into v_clinic, v_patient from patient_module_enrollments where id = new.enrollment_id;
    if v_clinic is not null and v_clinic <> new.clinic_id then
      raise exception 'The episode belongs to another clinic.' using errcode = '23514';
    end if;
    if v_patient is not null and v_patient <> new.patient_id then
      raise exception 'The episode belongs to another patient.' using errcode = '23514';
    end if;
  end if;

  if new.visit_id is not null and (tg_op = 'INSERT' or new.visit_id is distinct from old.visit_id) then
    select clinic_id into v_clinic from visits where id = new.visit_id;
    if v_clinic is not null and v_clinic <> new.clinic_id then
      raise exception 'The visit belongs to another clinic.' using errcode = '23514';
    end if;
  end if;

  if new.appointment_id is not null and (tg_op = 'INSERT' or new.appointment_id is distinct from old.appointment_id) then
    select clinic_id into v_clinic from appointments where id = new.appointment_id;
    if v_clinic is not null and v_clinic <> new.clinic_id then
      raise exception 'The appointment belongs to another clinic.' using errcode = '23514';
    end if;
  end if;

  if new.therapist_id is not null and (tg_op = 'INSERT' or new.therapist_id is distinct from old.therapist_id) then
    select clinic_id into v_clinic from therapists where id = new.therapist_id;
    if v_clinic is not null and v_clinic <> new.clinic_id then
      raise exception 'The therapist belongs to another clinic.' using errcode = '23514';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists consultation_notes_same_clinic on public.consultation_notes;
create trigger consultation_notes_same_clinic
  before insert or update on public.consultation_notes
  for each row execute function public.consultation_notes_same_clinic();
