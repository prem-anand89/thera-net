-- Attendance Decision 16 (2026-12-19): visit-mismatch cards ("Needs a check" in the Attendance tab).
-- Read-only on visits and appointments; admins and HR managers only. Three kinds, keyed by (kind, therapist, clinic day):
--   * visit_no_clock: a tracked therapist has a non-deleted visit (own or shared) on a past clinic day and no session
--     overlapping that day.
--   * appt_outside_clock: they have at least one session that day, and an attended (status 'arrived') appointment of
--     theirs whose scheduled_at falls outside every session. Only counts and the first time are returned, never
--     patient names.
--   * clocked_no_visit: a closed, not needs-check, not off-day session of 4 hours or more, on a clinic day (of its
--     start) with no visit and no attended appointment. Therapists only: staff are never flagged.
-- Days are clinic days in the clinic's time zone; today and later are never flagged (the day is not over). A
-- therapist on approved leave covering the day, or not tracked (attendance_tracked), is skipped. A dismissal
-- (attendance_dismiss_mismatch, optional note, who and when) hides a card for good. No notification to the therapist.

create table if not exists public.attendance_mismatch_dismissals (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics(id) on delete cascade,
  kind         text not null check (kind in ('visit_no_clock', 'appt_outside_clock', 'clocked_no_visit')),
  therapist_id uuid not null references public.therapists(id) on delete cascade,
  day          date not null,
  note         text check (note is null or length(note) <= 500),
  dismissed_by uuid references auth.users(id) on delete set null,
  dismissed_at timestamptz not null default now(),
  unique (clinic_id, kind, therapist_id, day)
);
alter table public.attendance_mismatch_dismissals enable row level security;
revoke all on public.attendance_mismatch_dismissals from public, anon, authenticated;

-- p_from / p_to are clinic dates, both inclusive (null p_from = the last 7 days, null p_to = yesterday).
create or replace function public.attendance_mismatches(p_clinic uuid, p_from date, p_to date)
returns table(kind text, therapist_id uuid, name text, day date, detail jsonb)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  c_min_hours   constant numeric := 4;   -- clocked_no_visit: a session at least this long
  c_window_days constant int := 7;       -- the cards' window (yesterday back 7 days) when no range is given
  c_max_days    constant int := 31;
  v_tz    text;
  v_today date;
  v_from  date;
  v_to    date;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select coalesce(c.timezone, 'Asia/Kolkata') into v_tz from public.clinics c where c.id = p_clinic;
  v_today := (now() at time zone v_tz)::date;
  v_from := coalesce(p_from, v_today - c_window_days);
  v_to := coalesce(p_to, v_today - 1);
  if v_to < v_from or v_to - v_from + 1 > c_max_days then
    raise exception 'Choose up to 31 days.';
  end if;
  v_to := least(v_to, v_today - 1);
  if v_to < v_from then return; end if;

  return query
  with days as (
    select g::date as d,
           (g::date::timestamp at time zone v_tz) as d_start,
           ((g::date + 1)::timestamp at time zone v_tz) as d_end
      from generate_series(v_from, v_to, interval '1 day') g
  ),
  people as (
    select t.id as tid, t.name as tname
      from public.therapists t
     where t.clinic_id = p_clinic and public.attendance_tracked(p_clinic, t.id, null)
  ),
  grid as (
    select p.tid, p.tname, dd.d, dd.d_start, dd.d_end,
           (select count(*) from public.visits v
             where v.clinic_id = p_clinic and not v.deleted and v.visit_date = dd.d
               and (v.therapist_id = p.tid or v.shared_therapist_id = p.tid)) as visits,
           exists (select 1 from public.attendance_sessions a
                    where a.clinic_id = p_clinic and a.therapist_id = p.tid
                      and a.started_at < dd.d_end and coalesce(a.ended_at, now()) > dd.d_start) as has_session,
           exists (select 1 from public.appointments ap
                    where ap.clinic_id = p_clinic and ap.therapist_id = p.tid and ap.status = 'arrived'
                      and ap.scheduled_at >= dd.d_start and ap.scheduled_at < dd.d_end) as has_attended
      from people p cross join days dd
     where not exists (select 1 from public.leave_requests l
                        where l.clinic_id = p_clinic and l.therapist_id = p.tid and l.status = 'approved'
                          and dd.d between l.start_date and l.end_date)
  ),
  found as (
    -- visit_no_clock
    select 'visit_no_clock'::text as k, g.tid, g.tname, g.d, jsonb_build_object('visits', g.visits) as det
      from grid g
     where g.visits > 0 and not g.has_session
    union all
    -- appt_outside_clock
    select 'appt_outside_clock', g.tid, g.tname, g.d,
           jsonb_build_object('appointments', x.n, 'first_at', x.first_at)
      from grid g
      cross join lateral (
        select count(*) as n, min(ap.scheduled_at) as first_at
          from public.appointments ap
         where ap.clinic_id = p_clinic and ap.therapist_id = g.tid and ap.status = 'arrived'
           and ap.scheduled_at >= g.d_start and ap.scheduled_at < g.d_end
           and not exists (select 1 from public.attendance_sessions a
                            where a.clinic_id = p_clinic and a.therapist_id = g.tid
                              and a.started_at <= ap.scheduled_at
                              and coalesce(a.ended_at, now()) > ap.scheduled_at)
      ) x
     where g.has_session and x.n > 0
    union all
    -- clocked_no_visit (one card per day: the first such session)
    select 'clocked_no_visit', g.tid, g.tname, g.d,
           jsonb_build_object('session_id', s.id, 'started_at', s.started_at, 'ended_at', s.ended_at,
                              'hours', round(extract(epoch from (s.ended_at - s.started_at)) / 3600.0, 2))
      from grid g
      cross join lateral (
        select a.id, a.started_at, a.ended_at
          from public.attendance_sessions a
         where a.clinic_id = p_clinic and a.therapist_id = g.tid
           and a.started_at >= g.d_start and a.started_at < g.d_end
           and a.ended_at is not null and not a.needs_check and not a.off_day
           and a.ended_at - a.started_at >= make_interval(hours => c_min_hours::int)
         order by a.started_at
         limit 1
      ) s
     where g.visits = 0 and not g.has_attended
  )
  select f.k, f.tid, f.tname, f.d, f.det
    from found f
   where not exists (select 1 from public.attendance_mismatch_dismissals m
                      where m.clinic_id = p_clinic and m.kind = f.k and m.therapist_id = f.tid and m.day = f.d)
   order by f.d desc, f.tname, f.k;
end $$;
revoke all on function public.attendance_mismatches(uuid, date, date) from public, anon;
grant execute on function public.attendance_mismatches(uuid, date, date) to authenticated;

-- Hide a card for good, with an optional note. Idempotent: dismissing again updates the note, who and when.
create or replace function public.attendance_dismiss_mismatch(p_clinic uuid, p_kind text, p_therapist uuid,
                                                              p_day date, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare v_tz text; v_note text := nullif(trim(p_note), '');
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_kind is null or p_kind not in ('visit_no_clock', 'appt_outside_clock', 'clocked_no_visit') then
    raise exception 'Unknown check.';
  end if;
  select coalesce(c.timezone, 'Asia/Kolkata') into v_tz from public.clinics c where c.id = p_clinic;
  if p_day is null or p_day > (now() at time zone v_tz)::date then
    raise exception 'That day has not happened yet.';
  end if;
  if v_note is not null and length(v_note) > 500 then raise exception 'Keep the note under 500 characters.'; end if;
  if p_therapist is null or not exists (select 1 from public.therapists t where t.id = p_therapist and t.clinic_id = p_clinic) then
    raise exception 'That person is not on the team.';
  end if;
  insert into public.attendance_mismatch_dismissals (clinic_id, kind, therapist_id, day, note, dismissed_by)
  values (p_clinic, p_kind, p_therapist, p_day, v_note, auth.uid())
  on conflict (clinic_id, kind, therapist_id, day)
  do update set note = excluded.note, dismissed_by = excluded.dismissed_by, dismissed_at = now();
end $$;
revoke all on function public.attendance_dismiss_mismatch(uuid, text, uuid, date, text) from public, anon;
grant execute on function public.attendance_dismiss_mismatch(uuid, text, uuid, date, text) to authenticated;
