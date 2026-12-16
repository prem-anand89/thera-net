-- Approved leave reaches the public booking page.
-- get_booking_availability gains 'therapistLeave': one entry per approved leave day of an ACTIVE therapist inside the asked
-- dates: {therapistId, date, part}. No type, no reason, no request id: the public page only learns that the therapist is
-- away (or away for the morning / afternoon). Pending, rejected and withdrawn leave never appears (only approved leave
-- has rows in therapist_leave_days).
create or replace function public.get_booking_availability(p_slug text, p_start_date date, p_end_date date)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_clinic_id uuid;
  v_enabled boolean;
  v_closed_weekdays integer[];
  v_closed_dates json;
  v_booked_slots json;
  v_hours json;
  v_leave json;
begin
  perform public.check_public_rpc_rate_limit('get_booking_availability', 60, 60);

  select c.id, c.online_booking_enabled, c.closed_weekdays
    into v_clinic_id, v_enabled, v_closed_weekdays
    from public.clinics c
    where c.booking_slug = p_slug;

  if not found or v_enabled is not true then
    raise exception 'This booking page is not available.';
  end if;

  select coalesce(json_agg(json_build_object('date', d.closed_date, 'label', d.label)), '[]'::json)
    into v_closed_dates
    from public.clinic_closed_dates d
    where d.clinic_id = v_clinic_id
      and d.removed_at is null
      and d.closed_date between p_start_date and p_end_date
      and (d.departments is null or 'clinic' = any(d.departments));

  select coalesce(json_agg(json_build_object(
      'scheduled_at', a.scheduled_at,
      'therapist_id', a.therapist_id,
      'duration_minutes', a.duration_minutes
    )), '[]'::json)
    into v_booked_slots
    from public.appointments a
    where a.clinic_id = v_clinic_id
      and a.status <> 'cancelled'
      and a.scheduled_at >= p_start_date::timestamp
      and a.scheduled_at < (p_end_date + interval '1 day')::timestamp;

  select coalesce(json_object_agg(t.id, t.working_hours), '{}'::json)
    into v_hours
    from public.therapists t
    where t.clinic_id = v_clinic_id and t.active and t.working_hours is not null;

  select coalesce(json_agg(json_build_object(
      'therapistId', l.therapist_id,
      'date', l.leave_date,
      'part', l.half_day
    )), '[]'::json)
    into v_leave
    from public.therapist_leave_days l
    join public.therapists t on t.id = l.therapist_id and t.active
    where l.clinic_id = v_clinic_id
      and not l.deleted
      and l.leave_date between p_start_date and p_end_date;

  return json_build_object(
    'closedWeekdays', v_closed_weekdays,
    'closedDates', v_closed_dates,
    'appointments', v_booked_slots,
    'therapistHours', v_hours,
    'therapistLeave', v_leave
  );
end $function$;

revoke execute on function public.get_booking_availability(text, date, date) from public;
grant execute on function public.get_booking_availability(text, date, date) to anon, authenticated;
