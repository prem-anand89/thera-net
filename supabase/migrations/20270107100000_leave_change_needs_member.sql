-- Leave: tighten changing and withdrawing a request before leave opens to every Clinic+ clinic.
-- edit_leave and end_leave('withdraw') compared requested_by with auth.uid() only. With an empty requested_by a signed-out
-- caller would have matched (null is not distinct from null); no such row exists. Someone removed from the clinic could also
-- still change their waiting request. Both now need a signed-in member of the clinic. Signed-out callers lose execute on
-- every leave action (they were already refused inside). Behaviour for the team is unchanged.

create or replace function public.edit_leave(
  p_request uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_total numeric;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if auth.uid() is null or r.requested_by is distinct from auth.uid() or not public.is_clinic_member(r.clinic_id) then
    raise exception 'Not authorized.';
  end if;
  if r.asked_at_desk then
    raise exception 'Leave asked at the desk is changed by an admin or manager. Ask them.';
  end if;
  if r.status <> 'pending' then raise exception 'Only a pending request can be edited.'; end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  perform public.leave_enforce_balance(r.clinic_id, r.therapist_id, r.staff_id, p_type, p_days, r.id);
  perform public.leave_check_overlap(r.clinic_id, r.therapist_id, r.staff_id, p_days, r.id);
  update public.leave_requests set leave_type = p_type, start_date = p_start, end_date = p_end, days = v_total,
    day_list = p_days, reason = nullif(trim(p_reason), ''), updated_at = now() where id = p_request;
  perform public.leave_log_event(p_request, 'edited');
end $$;

create or replace function public.end_leave(p_request uuid, p_action text, p_new_end date default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_kept jsonb; v_total numeric; v_today date; v_floor date;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.status not in ('pending','approved') then raise exception 'This request is already closed.'; end if;
  v_today := (now() at time zone coalesce((select timezone from public.clinics where id = r.clinic_id), 'Asia/Kolkata'))::date;
  if p_action = 'withdraw' then
    if auth.uid() is null or r.requested_by is distinct from auth.uid() or not public.is_clinic_member(r.clinic_id) then
      raise exception 'Not authorized.';
    end if;
    if r.asked_at_desk then
      raise exception 'Leave asked at the desk is changed by an admin or manager. Ask them.';
    end if;
    if r.start_date <= v_today then
      raise exception 'Leave that has started cannot be withdrawn. Ask an admin or manager to end it early.';
    end if;
    update public.leave_requests set status = 'withdrawn', updated_at = now() where id = p_request;
    perform public.leave_log_event(p_request, 'withdrawn');
  elsif p_action in ('cancel','shorten') then
    if auth.uid() is null or not public.hr_can_manage(r.clinic_id) then raise exception 'Not authorized.'; end if;
    if public.leave_is_own(r) and not public.is_clinic_admin(r.clinic_id) then
      raise exception 'You cannot change your own leave. Another admin or manager has to.';
    end if;
    if p_action = 'cancel' then
      -- Days before today were already taken: cancelling would erase them (and hand back comp-off already used).
      if r.start_date < v_today then
        raise exception 'Part of this leave has already been taken. End it early instead.';
      end if;
      update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = p_request;
      perform public.leave_log_event(p_request, 'cancelled');
      perform public.notify_push('leave_decision', r.clinic_id, p_request);
    else
      if p_new_end is null or p_new_end < r.start_date or p_new_end >= r.end_date then
        raise exception 'Choose a new last day inside the leave.';
      end if;
      -- The last day away may be yesterday (back today) but never earlier than that: the days already taken stay.
      v_floor := v_today - 1;
      if r.start_date < v_today and p_new_end < v_floor then
        raise exception 'Days already taken stay on the record. Choose yesterday or a later day.';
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

revoke execute on function public.request_leave(uuid, text, date, date, jsonb, text) from public, anon;
grant execute on function public.request_leave(uuid, text, date, date, jsonb, text) to authenticated;
revoke execute on function public.edit_leave(uuid, text, date, date, jsonb, text) from public, anon;
grant execute on function public.edit_leave(uuid, text, date, date, jsonb, text) to authenticated;
revoke execute on function public.decide_leave(uuid, boolean, text, timestamptz) from public, anon;
grant execute on function public.decide_leave(uuid, boolean, text, timestamptz) to authenticated;
revoke execute on function public.end_leave(uuid, text, date) from public, anon;
grant execute on function public.end_leave(uuid, text, date) to authenticated;
revoke execute on function public.log_leave(uuid, uuid, uuid, text, date, date, jsonb, text) from public, anon;
grant execute on function public.log_leave(uuid, uuid, uuid, text, date, date, jsonb, text) to authenticated;
