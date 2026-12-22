-- Leave calendar: the minimum number of treating therapists in per day (null = no warning), and each person's first
-- clock-in day on the tracking list, so nobody is shown absent on days before they ever clocked in.

alter table public.clinics
  add column if not exists min_therapists_in int
    check (min_therapists_in is null or min_therapists_in between 1 and 50);
comment on column public.clinics.min_therapists_in is
  'Leave calendar: warn when approving leave leaves fewer treating therapists in than this on a day. Null = no warning.';

-- The return columns change, so the function is dropped and made again (same checks, same grants).
drop function if exists public.attendance_tracking(uuid);
create function public.attendance_tracking(p_clinic uuid)
returns table(kind text, person_id uuid, tracked boolean, explicit boolean, first_session_day date)
language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select c.timezone into v_tz from public.clinics c where c.id = p_clinic;
  return query
    select 'therapist'::text, t.id, public.attendance_tracked(p_clinic, t.id, null), t.track_attendance is not null,
           (select (min(a.started_at) at time zone v_tz)::date
              from public.attendance_sessions a
             where a.clinic_id = p_clinic and a.therapist_id = t.id)
      from public.therapists t where t.clinic_id = p_clinic and t.active
    union all
    select 'staff'::text, s.id, public.attendance_tracked(p_clinic, null, s.id), s.track_attendance is not null,
           (select (min(a.started_at) at time zone v_tz)::date
              from public.attendance_sessions a
             where a.clinic_id = p_clinic and a.staff_id = s.id)
      from public.clinic_staff s where s.clinic_id = p_clinic and s.active and not s.deleted;
end $$;
revoke all on function public.attendance_tracking(uuid) from public, anon;
grant execute on function public.attendance_tracking(uuid) to authenticated;
