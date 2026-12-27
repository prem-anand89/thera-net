-- The owner's admin page: who has a login in a clinic, so a stray one can be noticed. To look at only; adding and removing
-- people stays with the clinic's own admin. Also the active therapists without a login. No patient, device or place.
create function public.admin_clinic_people(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  if not exists (select 1 from public.clinics where id = p_clinic) then raise exception 'No such clinic'; end if;
  return (
    select coalesce(jsonb_agg(x.person order by x.rank, x.person ->> 'name', x.person ->> 'email'), '[]') from (
      select case m.role when 'admin' then 1 when 'manager' then 2 when 'therapist' then 3 else 4 end as rank, jsonb_build_object(
        'id', m.user_id, 'email', u.email, 'role', m.role, 'sharedDesk', m.shared_desk, 'lastActiveAt', m.last_active_at,
        'treats', coalesce(t.active, false), 'neverSignedIn', u.last_sign_in_at is null,
        'name', coalesce(nullif(trim(m.display_name), ''), nullif(trim(t.name), ''), nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''))) as person
        from public.clinic_members m
        join auth.users u on u.id = m.user_id
        left join lateral (select th.name, th.active from public.therapists th where th.clinic_id = m.clinic_id and th.user_id = m.user_id order by th.active desc limit 1) t on true
       where m.clinic_id = p_clinic
      union all
      select 5, jsonb_build_object('id', th.id, 'email', null, 'role', null, 'sharedDesk', false, 'lastActiveAt', null, 'treats', true, 'neverSignedIn', false, 'name', th.name)
        from public.therapists th
       where th.clinic_id = p_clinic and th.active
         and not exists (select 1 from public.clinic_members m where m.clinic_id = p_clinic and m.user_id = th.user_id)) x
  );
end $$;
revoke all on function public.admin_clinic_people(uuid) from public, anon, service_role;
grant execute on function public.admin_clinic_people(uuid) to authenticated;
