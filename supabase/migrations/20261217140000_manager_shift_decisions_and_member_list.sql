-- Two permission changes decided with the Team hub plan (2026-12-17).
-- 1. A manager (HR on) can approve or decline a therapist's shift-change request, not only an admin. Managers can already
--    see the requests, assign shifts and edit working hours (those RPCs allow front desk and manager); only the decision
--    was admin-only. hr_can_manage is true for an admin or manager on a clinic with HR on, so the guard is
--    "an admin, or a manager with HR on".
-- 2. list_clinic_members_with_email (every login's email, role, last sign-in) is limited to admins and managers. Before,
--    any member, therapists and front desk included, could read every colleague's email and sign-in times. Its callers are
--    Settings -> Team (admin) and the pay "locked by" banner (best effort, falls back to "an admin").

create or replace function public.approve_shift_assignment(p_request_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_req record;
  v_shift record;
begin
  select * into v_req from therapist_shift_assignments where id = p_request_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if not (is_clinic_admin(v_req.clinic_id) or hr_can_manage(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request has already been actioned.';
  end if;

  if v_req.shift_template_id is not null then
    select * into v_shift from shift_templates where id = v_req.shift_template_id;
    if not found or not v_shift.active then raise exception 'Shift template no longer available.'; end if;
    if v_req.break_start_minute is not null and (
      v_req.break_start_minute < v_shift.start_minute
      or v_req.break_start_minute + v_shift.break_duration_minutes > v_shift.end_minute
    ) then
      raise exception 'Break placement no longer fits the shift.';
    end if;
    perform apply_shift_hours(
      v_req.therapist_id, v_req.weekdays, v_shift.start_minute, v_shift.end_minute,
      coalesce(v_req.break_start_minute, v_shift.default_break_start_minute), v_shift.break_duration_minutes
    );
  elsif v_req.custom_hours = 'null'::jsonb then
    perform supersede_all_assignments(v_req.therapist_id);
    update therapists set working_hours = null, updated_at = now() where id = v_req.therapist_id;
  else
    perform apply_custom_hours(v_req.therapist_id, v_req.custom_hours);
  end if;

  update therapist_shift_assignments
    set status = 'approved', decided_by = auth.uid(), decided_at = now(), updated_at = now()
    where id = p_request_id;
end $$;

create or replace function public.decline_shift_assignment(p_request_id uuid, p_note text default null::text)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_req record;
begin
  select * into v_req from therapist_shift_assignments where id = p_request_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if not (is_clinic_admin(v_req.clinic_id) or hr_can_manage(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request has already been actioned.';
  end if;
  update therapist_shift_assignments
    set status = 'declined', decided_by = auth.uid(), decided_at = now(), updated_at = now(),
        decision_note = nullif(trim(both from p_note), '')
    where id = p_request_id;
end $$;

create or replace function public.list_clinic_members_with_email(p_clinic_id uuid)
returns table(user_id uuid, email text, role text, display_name text, invited_at timestamp with time zone, last_sign_in_at timestamp with time zone, email_confirmed_at timestamp with time zone, require_password_setup boolean, last_active_at timestamp with time zone)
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
      cm.last_active_at
    from public.clinic_members cm
    join auth.users u on u.id = cm.user_id
    where cm.clinic_id = p_clinic_id
    order by u.email;
end;
$$;
