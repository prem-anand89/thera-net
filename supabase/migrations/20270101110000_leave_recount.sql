-- Leave recount: a leave stores the days it counted when it was asked for. When the person's weekly hours change later,
-- an admin or manager can recount it from today onwards. Days before the clinic's today stay exactly as stored (they were
-- already taken). Same who-may rule as decide_leave; the approver's view must still be current (updated_at).
create or replace function public.leave_recount(p_request uuid, p_days jsonb, p_expected_updated_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_today date; v_total numeric; v_old_past jsonb; v_new_past jsonb;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if auth.uid() is null or not public.hr_can_manage(r.clinic_id) then raise exception 'Not authorized.'; end if;
  if public.leave_is_own(r) and not public.is_clinic_admin(r.clinic_id) then
    raise exception 'You cannot change your own leave. Another admin or manager has to.';
  end if;
  if r.status not in ('pending','approved') then raise exception 'This request is already closed.'; end if;
  if p_expected_updated_at is not null and r.updated_at is distinct from p_expected_updated_at then
    raise exception 'This request was changed after you opened it. Reload and check it again.';
  end if;
  if p_days is null or jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) = 0 then
    raise exception 'No working days are left in this leave. Cancel it instead.';
  end if;
  v_total := public.leave_check_days(r.start_date, r.end_date, p_days);

  select (now() at time zone c.timezone)::date into v_today from public.clinics c where c.id = r.clinic_id;
  select coalesce(jsonb_agg(jsonb_build_object('date', d ->> 'date', 'part', coalesce(d ->> 'part', 'full')) order by d ->> 'date'), '[]'::jsonb)
    into v_old_past from jsonb_array_elements(r.day_list) d where (d ->> 'date')::date < v_today;
  select coalesce(jsonb_agg(jsonb_build_object('date', d ->> 'date', 'part', coalesce(d ->> 'part', 'full')) order by d ->> 'date'), '[]'::jsonb)
    into v_new_past from jsonb_array_elements(p_days) d where (d ->> 'date')::date < v_today;
  if v_old_past is distinct from v_new_past then raise exception 'Days already taken can''t change.'; end if;

  perform public.leave_check_overlap(r.clinic_id, r.therapist_id, r.staff_id, p_days, r.id);
  update public.leave_requests set day_list = p_days, days = v_total, updated_at = now() where id = p_request;
  perform public.leave_log_event(p_request, 'recounted', r.days::float8::text || ' → ' || v_total::float8::text || ' days');
  perform public.leave_write_days(p_request);
end $$;
revoke all on function public.leave_recount(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.leave_recount(uuid, jsonb, timestamptz) to authenticated;
