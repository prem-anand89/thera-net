-- Refuse overlapping leave for the same person (request, log and edit).
-- Leave that overlaps leave already waiting or approved for the same person is refused (it would count the days twice,
-- and balances in 2a-2 read these rows). A morning and an afternoon on the same day do not overlap.
create or replace function public.leave_check_overlap(p_clinic uuid, p_therapist uuid, p_staff uuid, p_days jsonb, p_exclude uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare v_day date;
begin
  select (n ->> 'date')::date into v_day
    from public.leave_requests r
    cross join lateral jsonb_array_elements(r.day_list) e
    cross join lateral jsonb_array_elements(p_days) n
   where r.clinic_id = p_clinic
     and r.status in ('pending','approved')
     and r.id is distinct from p_exclude
     and ((p_therapist is not null and r.therapist_id = p_therapist) or (p_staff is not null and r.staff_id = p_staff))
     and e ->> 'date' = n ->> 'date'
     and (coalesce(e ->> 'part','full') = 'full' or coalesce(n ->> 'part','full') = 'full' or e ->> 'part' = n ->> 'part')
   order by 1 limit 1;
  if v_day is not null then
    raise exception 'This overlaps leave already asked for or approved on %. Change or withdraw that one first.', to_char(v_day, 'FMDD Mon YYYY');
  end if;
end $$;
revoke execute on function public.leave_check_overlap(uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated;

create or replace function public.request_leave(
  p_clinic uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_total numeric; v_id uuid; v_status text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  select id into v_th from public.therapists where clinic_id = p_clinic and user_id = auth.uid() and active limit 1;
  if v_th is null then raise exception 'Only someone on the therapist roster can ask for leave here. Ask an admin or manager to log it.'; end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  perform public.leave_check_overlap(p_clinic, v_th, null, p_days, null);
  v_status := case when public.is_clinic_admin(p_clinic) then 'approved' else 'pending' end;
  insert into public.leave_requests (clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, reason, status, requested_by, decided_by, decided_at)
  values (p_clinic, v_th, p_type, p_start, p_end, v_total, p_days, nullif(trim(p_reason), ''), v_status, auth.uid(),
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

create or replace function public.log_leave(
  p_clinic uuid, p_therapist uuid, p_staff uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_total numeric; v_id uuid;
begin
  if auth.uid() is null or not public.hr_can_manage(p_clinic) then raise exception 'Not authorized.'; end if;
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null and not exists (select 1 from public.therapists where id = p_therapist and clinic_id = p_clinic) then
    raise exception 'That person is not on this clinic''s roster.';
  end if;
  if p_staff is not null and not exists (select 1 from public.clinic_staff where id = p_staff and clinic_id = p_clinic and not deleted) then
    raise exception 'That person is not on this clinic''s roster.';
  end if;
  if not public.is_clinic_admin(p_clinic) and (
       (p_therapist is not null and public.is_own_therapist(p_clinic, p_therapist))
    or (p_staff is not null and public.is_own_staff(p_clinic, p_staff))) then
    raise exception 'Only an admin can record your own leave.';
  end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  perform public.leave_check_overlap(p_clinic, p_therapist, p_staff, p_days, null);
  insert into public.leave_requests (clinic_id, therapist_id, staff_id, leave_type, start_date, end_date, days, day_list, reason, status, requested_by, decided_by, decided_at)
  values (p_clinic, p_therapist, p_staff, p_type, p_start, p_end, v_total, p_days, nullif(trim(p_reason), ''), 'approved', auth.uid(), auth.uid(), now())
  returning id into v_id;
  perform public.leave_log_event(v_id, 'logged');
  perform public.leave_write_days(v_id);
  perform public.notify_push('leave_decision', p_clinic, v_id);
  return v_id;
end $$;

create or replace function public.edit_leave(
  p_request uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_total numeric;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.requested_by is distinct from auth.uid() then raise exception 'Not authorized.'; end if;
  if r.status <> 'pending' then raise exception 'Only a pending request can be edited.'; end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  perform public.leave_check_overlap(r.clinic_id, r.therapist_id, r.staff_id, p_days, r.id);
  update public.leave_requests set leave_type = p_type, start_date = p_start, end_date = p_end, days = v_total,
    day_list = p_days, reason = nullif(trim(p_reason), ''), updated_at = now() where id = p_request;
  perform public.leave_log_event(p_request, 'edited');
end $$;

grant execute on function public.request_leave(uuid, text, date, date, jsonb, text) to authenticated;
grant execute on function public.log_leave(uuid, uuid, uuid, text, date, date, jsonb, text) to authenticated;
grant execute on function public.edit_leave(uuid, text, date, date, jsonb, text) to authenticated;
