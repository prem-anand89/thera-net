-- Fix for 20261218110000: the guard refused a sync UPSERT of a row that was ALREADY linked to a login now marked as the
-- shared desk (an old inactive therapist row), because an upsert reaches the trigger as an INSERT. Only a NEW link is
-- refused now: an insert that creates the link, or an update that changes user_id to the shared login.
create or replace function public.refuse_person_link_to_shared_desk()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_already boolean := false;
begin
  if new.user_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.user_id is not distinct from old.user_id then return new; end if;
  if not exists (
    select 1 from public.clinic_members cm
    where cm.clinic_id = new.clinic_id and cm.user_id = new.user_id and cm.shared_desk
  ) then
    return new;
  end if;
  -- An upsert of an existing row arrives as an INSERT: the same id with the same login is not a new link.
  if tg_op = 'INSERT' then
    if tg_table_name = 'therapists' then
      select exists (select 1 from public.therapists t where t.id = new.id and t.user_id = new.user_id) into v_already;
    else
      select exists (select 1 from public.clinic_staff s where s.id = new.id and s.user_id = new.user_id) into v_already;
    end if;
    if v_already then return new; end if;
  end if;
  raise exception 'That login is the shared desk login, not a person. Turn off "Shared desk login" on it first.'
    using errcode = '23514';
end $$;
revoke all on function public.refuse_person_link_to_shared_desk() from public, anon, authenticated;
