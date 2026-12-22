-- The shared desk login is an account, not a person: a staff or therapist record may not be linked to it.
-- (set_member_shared_desk already refuses to mark a login that is linked; this closes the other direction.)
create or replace function public.refuse_person_link_to_shared_desk()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null
     and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id)
     and exists (
       select 1 from public.clinic_members cm
       where cm.clinic_id = new.clinic_id and cm.user_id = new.user_id and cm.shared_desk
     ) then
    raise exception 'That login is the shared desk login, not a person. Turn off "Shared desk login" on it first.'
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.refuse_person_link_to_shared_desk() from public, anon, authenticated;

drop trigger if exists clinic_staff_refuse_shared_desk_link on public.clinic_staff;
create trigger clinic_staff_refuse_shared_desk_link
  before insert or update of user_id on public.clinic_staff
  for each row execute function public.refuse_person_link_to_shared_desk();

drop trigger if exists therapists_refuse_shared_desk_link on public.therapists;
create trigger therapists_refuse_shared_desk_link
  before insert or update of user_id on public.therapists
  for each row execute function public.refuse_person_link_to_shared_desk();
