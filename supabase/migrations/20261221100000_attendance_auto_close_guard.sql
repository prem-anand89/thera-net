-- A desk or admin session started after its scheduled end (someone covering late) must not be auto-closed
-- with an end time before its start. Same guard the login branch already had.
create or replace function public.attendance_auto_close()
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.attendance_sessions a
     set ended_at = greatest(a.scheduled_end_at, a.started_at), end_kind = 'auto', needs_check = true, at_desk = false
    from public.clinics c
   where c.id = a.clinic_id and a.ended_at is null and a.source in ('desk_pin', 'admin')
     and a.scheduled_end_at is not null
     and now() > a.scheduled_end_at + make_interval(mins => c.attendance_last_chance_min)
     and now() > coalesce(a.snoozed_until, '-infinity'::timestamptz);
  update public.attendance_sessions a
     set ended_at = greatest(a.scheduled_end_at, a.started_at), end_kind = 'scheduled_end', at_desk = false
   where a.ended_at is null and a.source = 'login'
     and a.scheduled_end_at is not null and now() > a.scheduled_end_at;
  update public.attendance_sessions a
     set ended_at = a.started_at + interval '12 hours', end_kind = 'auto',
         needs_check = (a.source <> 'login'), at_desk = false
   where a.ended_at is null and a.scheduled_end_at is null
     and now() > a.started_at + interval '12 hours';
end $$;
revoke all on function public.attendance_auto_close() from public, anon, authenticated;
