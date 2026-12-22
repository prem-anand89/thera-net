-- A support-staff login reads its own staff record (hours included), so My leave
-- works for people who cannot read the Team page. clinic_staff stays readable only
-- by hr_can_manage; this returns the caller's own row and nothing else.
create or replace function public.my_staff_record(p_clinic uuid)
returns table(
  id uuid,
  clinic_id uuid,
  user_id uuid,
  name text,
  role_kind text,
  shift_schedule jsonb,
  active boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then
    raise exception 'Not authorized.' using errcode = '42501';
  end if;
  return query
    select s.id, s.clinic_id, s.user_id, s.name, s.role_kind, s.shift_schedule, s.active
    from public.clinic_staff s
    where s.clinic_id = p_clinic
      and s.user_id = auth.uid()
      and s.active
      and not s.deleted
    limit 1;
end $$;

revoke all on function public.my_staff_record(uuid) from public, anon;
grant execute on function public.my_staff_record(uuid) to authenticated;
