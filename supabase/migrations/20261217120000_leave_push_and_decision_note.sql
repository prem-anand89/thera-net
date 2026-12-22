-- Leave push notifications and the decision note.
--  * decision_note: the optional note an admin or manager types when they decline (shown to the requester on My leave).
--  * request_leave pushes 'leave_request' to admins and managers when the request waits for a decision (an admin's own
--    auto-approved request does not).
--  * decide_leave, log_leave and end_leave(cancel) push 'leave_decision' to the person the leave belongs to; the send-push
--    function skips a person with no login, and the person who made the change. The push never carries the type or reason.
alter table public.leave_requests add column if not exists decision_note text;

create or replace function public.request_leave(
  p_clinic uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_total numeric; v_id uuid; v_status text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  select id into v_th from public.therapists where clinic_id = p_clinic and user_id = auth.uid() and active limit 1;
  if v_th is null then raise exception 'Only someone on the therapist roster can ask for leave here. Ask an admin or manager to log it.'; end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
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
  insert into public.leave_requests (clinic_id, therapist_id, staff_id, leave_type, start_date, end_date, days, day_list, reason, status, requested_by, decided_by, decided_at)
  values (p_clinic, p_therapist, p_staff, p_type, p_start, p_end, v_total, p_days, nullif(trim(p_reason), ''), 'approved', auth.uid(), auth.uid(), now())
  returning id into v_id;
  perform public.leave_log_event(v_id, 'logged');
  perform public.leave_write_days(v_id);
  perform public.notify_push('leave_decision', p_clinic, v_id);
  return v_id;
end $$;

create or replace function public.decide_leave(p_request uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if auth.uid() is null or not public.hr_can_manage(r.clinic_id) then raise exception 'Not authorized.'; end if;
  if public.leave_is_own(r) and not public.is_clinic_admin(r.clinic_id) then
    raise exception 'You cannot decide your own leave. Another admin or manager has to.';
  end if;
  if r.status <> 'pending' then raise exception 'This request was already decided.'; end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), updated_at = now(), decision_note = nullif(trim(p_note), '') where id = p_request;
  perform public.leave_log_event(p_request, case when p_approve then 'approved' else 'rejected' end, nullif(trim(p_note), ''));
  perform public.leave_write_days(p_request);
  perform public.notify_push('leave_decision', r.clinic_id, p_request);
end $$;

create or replace function public.end_leave(p_request uuid, p_action text, p_new_end date default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_kept jsonb; v_total numeric;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.status not in ('pending','approved') then raise exception 'This request is already closed.'; end if;
  if p_action = 'withdraw' then
    if r.requested_by is distinct from auth.uid() then raise exception 'Not authorized.'; end if;
    if r.start_date <= (now() at time zone coalesce((select timezone from public.clinics where id = r.clinic_id), 'Asia/Kolkata'))::date then
      raise exception 'Leave that has started cannot be withdrawn. Ask an admin or manager to shorten it.';
    end if;
    update public.leave_requests set status = 'withdrawn', updated_at = now() where id = p_request;
    perform public.leave_log_event(p_request, 'withdrawn');
  elsif p_action in ('cancel','shorten') then
    if auth.uid() is null or not public.hr_can_manage(r.clinic_id) then raise exception 'Not authorized.'; end if;
    if public.leave_is_own(r) and not public.is_clinic_admin(r.clinic_id) then
      raise exception 'You cannot change your own leave. Another admin or manager has to.';
    end if;
    if p_action = 'cancel' then
      update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = p_request;
      perform public.leave_log_event(p_request, 'cancelled');
      perform public.notify_push('leave_decision', r.clinic_id, p_request);
    else
      if p_new_end is null or p_new_end < r.start_date or p_new_end >= r.end_date then
        raise exception 'Choose a new last day inside the leave.';
      end if;
      select coalesce(jsonb_agg(d), '[]'::jsonb) into v_kept
        from jsonb_array_elements(r.day_list) d where (d ->> 'date')::date <= p_new_end;
      if jsonb_array_length(v_kept) = 0 then raise exception 'No leave days would be left. Cancel the leave instead.'; end if;
      v_total := public.leave_check_days(r.start_date, p_new_end, v_kept);
      update public.leave_requests set end_date = p_new_end, day_list = v_kept, days = v_total, updated_at = now() where id = p_request;
      perform public.leave_log_event(p_request, 'shortened', 'New last day ' || p_new_end::text);
    end if;
  else
    raise exception 'Unknown action.';
  end if;
  perform public.leave_write_days(p_request);
end $$;

grant execute on function public.request_leave(uuid, text, date, date, jsonb, text) to authenticated;
grant execute on function public.log_leave(uuid, uuid, uuid, text, date, date, jsonb, text) to authenticated;
grant execute on function public.decide_leave(uuid, boolean, text) to authenticated;
grant execute on function public.end_leave(uuid, text, date) to authenticated;
