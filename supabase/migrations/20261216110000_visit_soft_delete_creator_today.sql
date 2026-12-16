-- Front desk handover, Phase 2: the person who logged a visit can remove their own mistaken log.
--
-- 1. guard_visit_soft_delete: besides an admin and the visit's own therapist (unchanged), the CREATOR of a visit
--    (visits.created_by, set by the server on insert) can delete it, only while ALL of these hold:
--      - the visit is dated today in the clinic's time zone,
--      - it is not on an invoice,
--      - no payment is recorded on it,
--      - no completed clinical note belongs to it (a draft does not block).
--    Managers and front desk who did not create the visit get no new power. Row-level security still decides who may
--    update a visit at all (admin, front desk, manager, the visit's therapist).
-- 2. visits_unlink_appointment: when a visit is deleted (by anyone allowed to), the appointment that was linked to it
--    loses its visit_id, so a booked or walk-in patient comes back under In progress instead of staying "Visit logged"
--    against a visit that no longer exists.

create or replace function public.guard_visit_soft_delete() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tz text;
begin
  if new.deleted and not old.deleted
     and auth.uid() is not null
     and not is_clinic_admin(old.clinic_id)
     and not is_own_therapist(old.clinic_id, old.therapist_id)
  then
    if old.created_by is not null and old.created_by = auth.uid() then
      select coalesce(timezone, 'Asia/Kolkata') into v_tz from clinics where id = old.clinic_id;
      if old.invoice_id is null
         and old.visit_date = (now() at time zone v_tz)::date
         and not exists (select 1 from payments where visit_id = old.id)
         and not exists (select 1 from consultation_notes where visit_id = old.id and status = 'completed')
      then
        return new;
      end if;
      raise exception 'You can remove a visit you logged only on the same day, before any payment, invoice or completed note.'
        using errcode = '42501';
    end if;
    raise exception 'Only an admin or the visit''s therapist can delete a visit.' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.unlink_appointment_of_deleted_visit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update appointments set visit_id = null where visit_id = new.id;
  return new;
end $$;

drop trigger if exists visits_unlink_appointment on public.visits;
create trigger visits_unlink_appointment
  after update of deleted on public.visits
  for each row
  when (new.deleted and not old.deleted)
  execute function public.unlink_appointment_of_deleted_visit();
