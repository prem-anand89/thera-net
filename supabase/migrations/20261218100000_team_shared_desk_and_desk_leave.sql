-- Team C1c: a front desk login can be marked as the clinic's SHARED DESK (an account, not a person), and that desk can
-- ask for leave on behalf of people who have no login of their own. Support staff with their own login can ask for
-- their own leave (request_leave used to accept only the caller's therapist row).

-- 1. The shared-desk switch on a login. Only a front desk login can carry it; an admin sets it.
alter table public.clinic_members add column if not exists shared_desk boolean not null default false;
alter table public.clinic_members drop constraint if exists clinic_members_shared_desk_front_desk;
alter table public.clinic_members add constraint clinic_members_shared_desk_front_desk check (not shared_desk or role = 'front_desk');

-- The role guard (BEFORE UPDATE) also guards the switch, and a role change away from front desk clears it.
create or replace function public.guard_clinic_members_role_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role and not is_clinic_admin(old.clinic_id) then
    raise exception 'Only a clinic admin can change a member''s role';
  end if;
  if new.departments is distinct from old.departments and not is_clinic_admin(old.clinic_id) then
    raise exception 'Only a clinic admin can change a member''s departments';
  end if;
  if new.shared_desk is distinct from old.shared_desk and not is_clinic_admin(old.clinic_id) then
    raise exception 'Only a clinic admin can mark a login as the shared desk';
  end if;
  if new.role <> 'front_desk' then
    new.shared_desk := false;
  end if;
  return new;
end;
$$;

-- An admin turns the switch on or off. A login that is a person (linked to a staff record or an active therapist row)
-- cannot be the shared desk: unlink it first, or add the person's own record instead.
create or replace function public.set_member_shared_desk(p_clinic uuid, p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  if auth.uid() is null or not public.is_clinic_admin(p_clinic) then raise exception 'Not authorized.'; end if;
  select role into v_role from public.clinic_members where clinic_id = p_clinic and user_id = p_user;
  if v_role is null then raise exception 'That login is not in this clinic.'; end if;
  if p_on and v_role <> 'front_desk' then raise exception 'Only a front desk login can be the shared desk.'; end if;
  if p_on and (
       exists (select 1 from public.clinic_staff where clinic_id = p_clinic and user_id = p_user and not deleted)
    or exists (select 1 from public.therapists where clinic_id = p_clinic and user_id = p_user and active)
  ) then
    raise exception 'This login belongs to a person on the team. Unlink it from their record first.';
  end if;
  update public.clinic_members set shared_desk = p_on where clinic_id = p_clinic and user_id = p_user;
end $$;
revoke all on function public.set_member_shared_desk(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_shared_desk(uuid, uuid, boolean) to authenticated;

-- Whether the caller is this clinic's shared desk login.
create or replace function public.is_shared_desk(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_members
    where clinic_id = p_clinic and user_id = auth.uid() and role = 'front_desk' and shared_desk
  );
$$;
revoke all on function public.is_shared_desk(uuid) from public, anon;
grant execute on function public.is_shared_desk(uuid) to authenticated;

-- 2. The member list carries the switch (return type changes, so drop and recreate).
drop function if exists public.list_clinic_members_with_email(uuid);
create function public.list_clinic_members_with_email(p_clinic_id uuid)
returns table(user_id uuid, email text, role text, display_name text, invited_at timestamp with time zone, last_sign_in_at timestamp with time zone, email_confirmed_at timestamp with time zone, require_password_setup boolean, last_active_at timestamp with time zone, shared_desk boolean)
language plpgsql security definer set search_path to 'public' as $$
begin
  if not (is_clinic_admin(p_clinic_id) or is_manager(p_clinic_id)) then
    raise exception 'only an admin or manager can see the clinic''s logins';
  end if;

  return query
    select
      cm.user_id,
      u.email::text,
      cm.role,
      cm.display_name,
      u.invited_at,
      u.last_sign_in_at,
      u.email_confirmed_at,
      coalesce((u.raw_user_meta_data->>'require_password_setup')::boolean, false),
      cm.last_active_at,
      cm.shared_desk
    from public.clinic_members cm
    join auth.users u on u.id = cm.user_id
    where cm.clinic_id = p_clinic_id
    order by u.email;
end;
$$;
revoke all on function public.list_clinic_members_with_email(uuid) from public, anon;
grant execute on function public.list_clinic_members_with_email(uuid) to authenticated;

-- 3. A leave request asked for at the shared desk says so.
alter table public.leave_requests add column if not exists asked_at_desk boolean not null default false;

-- 4. Anyone on either roster with their own login asks for their own leave: the therapist row first, else the staff row.
create or replace function public.request_leave(
  p_clinic uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid; v_total numeric; v_id uuid; v_status text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  select id into v_th from public.therapists where clinic_id = p_clinic and user_id = auth.uid() and active limit 1;
  if v_th is null then
    select id into v_st from public.clinic_staff where clinic_id = p_clinic and user_id = auth.uid() and active and not deleted limit 1;
  end if;
  if v_th is null and v_st is null then
    raise exception 'Only someone on the team roster can ask for leave here. Ask an admin or manager to log it.';
  end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  perform public.leave_check_overlap(p_clinic, v_th, v_st, p_days, null);
  v_status := case when public.is_clinic_admin(p_clinic) then 'approved' else 'pending' end;
  insert into public.leave_requests (clinic_id, therapist_id, staff_id, leave_type, start_date, end_date, days, day_list, reason, status, requested_by, decided_by, decided_at)
  values (p_clinic, v_th, v_st, p_type, p_start, p_end, v_total, p_days, nullif(trim(p_reason), ''), v_status, auth.uid(),
          case when v_status = 'approved' then auth.uid() end, case when v_status = 'approved' then now() end)
  returning id into v_id;
  perform public.leave_log_event(v_id, 'requested');
  if v_status = 'approved' then
    perform public.leave_log_event(v_id, 'approved', 'Admin''s own leave, approved automatically');
    perform public.leave_write_days(v_id);
  end if;
  if v_status = 'pending' then perform public.notify_push('leave_request', p_clinic, v_id); end if;
  return v_id;
end $$;
grant execute on function public.request_leave(uuid, text, date, date, jsonb, text) to authenticated;

-- 5. The shared desk asks for leave for someone who has no login of their own. Always waits for an approver.
create or replace function public.request_leave_for(
  p_clinic uuid, p_therapist uuid, p_staff uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_total numeric; v_id uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null and not exists (
    select 1 from public.therapists where id = p_therapist and clinic_id = p_clinic and active and user_id is null
  ) then
    raise exception 'The desk can ask only for someone without their own login. They can use My leave.';
  end if;
  if p_staff is not null and not exists (
    select 1 from public.clinic_staff where id = p_staff and clinic_id = p_clinic and active and not deleted and user_id is null
  ) then
    raise exception 'The desk can ask only for someone without their own login. They can use My leave.';
  end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  perform public.leave_check_overlap(p_clinic, p_therapist, p_staff, p_days, null);
  insert into public.leave_requests (clinic_id, therapist_id, staff_id, leave_type, start_date, end_date, days, day_list, reason, status, requested_by, asked_at_desk)
  values (p_clinic, p_therapist, p_staff, p_type, p_start, p_end, v_total, p_days, nullif(trim(p_reason), ''), 'pending', auth.uid(), true)
  returning id into v_id;
  perform public.leave_log_event(v_id, 'requested', 'Asked at the desk');
  perform public.notify_push('leave_request', p_clinic, v_id);
  return v_id;
end $$;
revoke all on function public.request_leave_for(uuid, uuid, uuid, text, date, date, jsonb, text) from public, anon;
grant execute on function public.request_leave_for(uuid, uuid, uuid, text, date, date, jsonb, text) to authenticated;

-- 6. Who the desk can ask for: active people on either roster with no login of their own. Names only.
create or replace function public.desk_leave_people(p_clinic uuid)
returns table(kind text, id uuid, name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  return query
    select 'therapist'::text, t.id, t.name from public.therapists t
     where t.clinic_id = p_clinic and t.active and t.user_id is null
    union all
    select 'staff'::text, s.id, s.name from public.clinic_staff s
     where s.clinic_id = p_clinic and s.active and not s.deleted and s.user_id is null
    order by 3;
end $$;
revoke all on function public.desk_leave_people(uuid) from public, anon;
grant execute on function public.desk_leave_people(uuid) to authenticated;
