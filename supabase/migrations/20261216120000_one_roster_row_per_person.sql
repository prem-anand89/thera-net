-- HR Phase 2c (B1): one roster row per person.
--
-- A login (user_id) must not be on the active therapist roster and the active support-staff roster of the same clinic
-- at once, or leave and attendance would count that person twice. A therapist who manages stays on the therapist
-- roster only.
--
-- This migration guards the support-staff side (clinic_staff is server-only, written online, so a refusal reaches the
-- person saving it at once). The therapist side is NOT a trigger on therapists: those writes go through the device's
-- sync queue, and a refused write would fail on every retry. It is checked where the link is made instead: the
-- invite-therapist edge function, and Settings -> Team before it saves a therapist row for a login.

create or replace function public.clinic_staff_one_roster_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and new.active and not new.deleted
     and (
       tg_op = 'INSERT'
       or new.user_id is distinct from old.user_id
       or not old.active
       or old.deleted
     )
     and exists (
       select 1 from public.therapists t
       where t.clinic_id = new.clinic_id and t.user_id = new.user_id and t.active
     )
  then
    raise exception 'This person is on the therapist roster. Someone who treats patients stays on that roster only.'
      using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists clinic_staff_one_roster_row on public.clinic_staff;
create trigger clinic_staff_one_roster_row
  before insert or update of user_id, active, deleted on public.clinic_staff
  for each row execute function public.clinic_staff_one_roster_row();
