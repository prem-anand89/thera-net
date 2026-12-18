-- Attendance decisions 12–14 (2026-12-18):
--   * a therapist or staff member with their own login clocks in and out themselves (replaces the automatic
--     mark-in: record_self_presence becomes a no-op so devices on the old app stop marking people in);
--   * clocking in works on any day; a session with no scheduled shift is an off day (future comp-off credit);
--   * a forgotten clock-out gets one phone reminder per snooze, then is closed and marked for a check;
--   * an admin can make a person "PIN at the desk only", and can clock in or out anyone on the team.

-- ---------- columns ----------
-- Set only through set_desk_pin_only; the app's row mappers never send it, so a sync upsert leaves it alone.
alter table public.therapists   add column if not exists desk_pin_only boolean not null default false;
alter table public.clinic_staff add column if not exists desk_pin_only boolean not null default false;

alter table public.attendance_sessions
  add column if not exists off_day boolean not null default false,
  add column if not exists reminded_at timestamptz;

-- A session with no scheduled shift is an off day (Sunday, holiday, closed day, day off). One place for
-- every source (desk PIN, own login, admin). attendance_sessions is written only by RPCs, never synced.
create or replace function public.attendance_sessions_set_off_day()
returns trigger language plpgsql set search_path = public as $$
begin
  new.off_day := new.scheduled_start_at is null and new.scheduled_end_at is null;
  return new;
end $$;
drop trigger if exists attendance_sessions_off_day on public.attendance_sessions;
create trigger attendance_sessions_off_day before insert on public.attendance_sessions
  for each row execute function public.attendance_sessions_set_off_day();

-- ---------- push category ----------
alter table public.user_push_preferences drop constraint if exists user_push_preferences_category_check;
alter table public.user_push_preferences add constraint user_push_preferences_category_check
  check (category = any (array['booking_request','appointment_changes','low_rating_feedback','hide_patient_names','hep_high_pain','payslip','leave','attendance']));

-- ---------- helpers (internal) ----------
-- Any active person on the team in this clinic, with or without a login. Used by the admin clock.
create or replace function public.attendance_person(p_clinic uuid, p_therapist uuid, p_staff uuid,
  out o_name text, out o_user uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null then
    select t.name, t.user_id into o_name, o_user from public.therapists t
     where t.id = p_therapist and t.clinic_id = p_clinic and t.active;
  else
    select s.name, s.user_id into o_name, o_user from public.clinic_staff s
     where s.id = p_staff and s.clinic_id = p_clinic and s.active and not s.deleted;
  end if;
  if o_name is null then raise exception 'That person is not on the team.'; end if;
end $$;
revoke all on function public.attendance_person(uuid, uuid, uuid) from public, anon, authenticated;

-- The caller's own active therapist row (preferred) or staff row in this clinic, and their PIN-only flag.
create or replace function public.attendance_self_person(p_clinic uuid,
  out o_therapist uuid, out o_staff uuid, out o_pin_only boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  select t.id, t.desk_pin_only into o_therapist, o_pin_only from public.therapists t
   where t.clinic_id = p_clinic and t.user_id = auth.uid() and t.active limit 1;
  if o_therapist is null then
    select s.id, s.desk_pin_only into o_staff, o_pin_only from public.clinic_staff s
     where s.clinic_id = p_clinic and s.user_id = auth.uid() and s.active and not s.deleted limit 1;
  end if;
end $$;
revoke all on function public.attendance_self_person(uuid) from public, anon, authenticated;

-- ---------- admin: PIN at the desk only ----------
create or replace function public.set_desk_pin_only(p_clinic uuid, p_therapist uuid, p_staff uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_clinic_admin(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null then
    update public.therapists set desk_pin_only = coalesce(p_on, false) where id = p_therapist and clinic_id = p_clinic;
  else
    update public.clinic_staff set desk_pin_only = coalesce(p_on, false) where id = p_staff and clinic_id = p_clinic;
  end if;
  if not found then raise exception 'That person is not on the team.'; end if;
end $$;
revoke all on function public.set_desk_pin_only(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.set_desk_pin_only(uuid, uuid, uuid, boolean) to authenticated;

-- ---------- own login: clock in, clock out, still here, status ----------
create or replace function public.self_clock_in(p_clinic uuid, p_scheduled_start timestamptz, p_scheduled_end timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid; v_pin_only boolean; v_id uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_therapist, o_staff, o_pin_only into v_th, v_st, v_pin_only from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then raise exception 'Not authorized.'; end if;
  if v_pin_only then
    return jsonb_build_object('error', 'Your clinic asks you to clock in with your PIN at the desk.');
  end if;
  select id into v_id from public.attendance_sessions
   where clinic_id = p_clinic and ended_at is null and (therapist_id = v_th or staff_id = v_st);
  if v_id is not null then return jsonb_build_object('session_id', v_id); end if;
  begin
    insert into public.attendance_sessions (clinic_id, therapist_id, staff_id, user_id, source, clocked_by,
      scheduled_start_at, scheduled_end_at)
    values (p_clinic, v_th, v_st, auth.uid(), 'login', auth.uid(),
      public.attendance_sane_time(p_scheduled_start), public.attendance_sane_time(p_scheduled_end))
    returning id into v_id;
  exception when unique_violation then
    -- A second tap raced the first: hand back the session that won.
    select id into v_id from public.attendance_sessions
     where clinic_id = p_clinic and ended_at is null and (therapist_id = v_th or staff_id = v_st);
  end;
  return jsonb_build_object('session_id', v_id);
end $$;
revoke all on function public.self_clock_in(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.self_clock_in(uuid, timestamptz, timestamptz) to authenticated;

-- Ends the caller's own open session, however it was started (desk, admin or own login).
create or replace function public.self_clock_out(p_clinic uuid, p_at text default 'now')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid; r public.attendance_sessions%rowtype;
begin
  if p_at not in ('now', 'scheduled_end') then raise exception 'Choose now or the scheduled end.'; end if;
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then raise exception 'Not authorized.'; end if;
  select * into r from public.attendance_sessions
   where clinic_id = p_clinic and ended_at is null and (therapist_id = v_th or staff_id = v_st)
   for update;
  if not found then return jsonb_build_object('ok', true); end if;
  if p_at = 'scheduled_end' and r.scheduled_end_at is not null and r.scheduled_end_at between r.started_at and now() then
    update public.attendance_sessions set ended_at = r.scheduled_end_at, end_kind = 'scheduled_end',
      ended_by = auth.uid(), at_desk = false where id = r.id;
  else
    update public.attendance_sessions set ended_at = now(), end_kind = 'clock_out',
      ended_by = auth.uid(), at_desk = false where id = r.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.self_clock_out(uuid, text) from public, anon;
grant execute on function public.self_clock_out(uuid, text) to authenticated;

create or replace function public.self_still_here(p_clinic uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then raise exception 'Not authorized.'; end if;
  update public.attendance_sessions set snoozed_until = now() + interval '30 minutes', reminded_at = null
   where clinic_id = p_clinic and ended_at is null and (therapist_id = v_th or staff_id = v_st);
end $$;
revoke all on function public.self_still_here(uuid) from public, anon;
grant execute on function public.self_still_here(uuid) to authenticated;

-- What the menu and the Workspace banners need. Never raises: {eligible:false} when the pill should not show.
create or replace function public.self_attendance(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_th uuid; v_st uuid; v_pin_only boolean; v_tz text; v_day_start timestamptz;
        o public.attendance_sessions%rowtype; l public.attendance_sessions%rowtype;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    return jsonb_build_object('eligible', false);
  end if;
  select o_therapist, o_staff, o_pin_only into v_th, v_st, v_pin_only from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then return jsonb_build_object('eligible', false); end if;
  select timezone into v_tz from public.clinics where id = p_clinic;
  v_day_start := (date_trunc('day', now() at time zone v_tz)) at time zone v_tz;
  select * into o from public.attendance_sessions
   where clinic_id = p_clinic and ended_at is null and (therapist_id = v_th or staff_id = v_st);
  if o.id is null then
    select * into l from public.attendance_sessions
     where clinic_id = p_clinic and ended_at is not null and started_at >= v_day_start
       and (therapist_id = v_th or staff_id = v_st)
     order by ended_at desc limit 1;
  end if;
  return jsonb_build_object(
    'eligible', true,
    'desk_pin_only', v_pin_only,
    'open', case when o.id is null then null else jsonb_build_object(
      'session_id', o.id, 'source', o.source, 'started_at', o.started_at,
      'scheduled_end_at', o.scheduled_end_at, 'snoozed_until', o.snoozed_until, 'off_day', o.off_day) end,
    'last_today', case when l.id is null then null else jsonb_build_object(
      'started_at', l.started_at, 'ended_at', l.ended_at, 'end_kind', l.end_kind) end);
end $$;
revoke all on function public.self_attendance(uuid) from public, anon;
grant execute on function public.self_attendance(uuid) to authenticated;

-- The automatic mark-in is retired. Kept as a no-op until every device runs the app that stopped calling it.
create or replace function public.record_self_presence(p_clinic uuid, p_scheduled_start timestamptz, p_scheduled_end timestamptz)
returns void language plpgsql security definer set search_path = public as $$
begin
  return;
end $$;

-- ---------- admin clock: anyone on the team, login or not ----------
create or replace function public.attendance_admin_clock(p_clinic uuid, p_therapist uuid, p_staff uuid, p_action text,
  p_scheduled_start timestamptz default null, p_scheduled_end timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text; v_user uuid; v_open uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_action not in ('in', 'out') then raise exception 'Choose in or out.'; end if;
  select o_name, o_user into v_name, v_user from public.attendance_person(p_clinic, p_therapist, p_staff);
  select a.id into v_open from public.attendance_sessions a
   where a.clinic_id = p_clinic and a.ended_at is null
     and (a.therapist_id = p_therapist or a.staff_id = p_staff)
   for update;
  if p_action = 'in' then
    if v_open is not null then return; end if;
    insert into public.attendance_sessions (clinic_id, therapist_id, staff_id, user_id, source, clocked_by,
      scheduled_start_at, scheduled_end_at)
    values (p_clinic, p_therapist, p_staff, v_user, 'admin', auth.uid(),
      public.attendance_sane_time(p_scheduled_start), public.attendance_sane_time(p_scheduled_end));
  else
    if v_open is null then raise exception 'Not clocked in.'; end if;
    update public.attendance_sessions set ended_at = now(), end_kind = 'clock_out', ended_by = auth.uid(), at_desk = false
     where id = v_open;
  end if;
end $$;

-- "Still here" at the desk also re-arms the phone reminder.
create or replace function public.desk_still_here(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype;
begin
  r := public.attendance_session_for_caller(p_session);
  if r.ended_at is not null then return; end if;
  update public.attendance_sessions set snoozed_until = now() + interval '30 minutes', reminded_at = null where id = r.id;
end $$;

-- ---------- forgotten clock-outs: remind, then close ----------
-- Every source now closes the same way: at the scheduled end once the last-chance window has passed, or
-- 12 hours after the start with no scheduled end; always marked for a check. Before that, a person with a
-- login gets one push ("clock_out_reminder") once the shift end plus the clinic's buffer has passed, or
-- 9 hours after the start on an off day; "Still here" re-arms it. A push failure never stops the job.
create or replace function public.attendance_auto_close()
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  update public.attendance_sessions a
     set ended_at = greatest(a.scheduled_end_at, a.started_at), end_kind = 'auto', needs_check = true, at_desk = false
    from public.clinics c
   where c.id = a.clinic_id and a.ended_at is null
     and a.scheduled_end_at is not null
     and now() > a.scheduled_end_at + make_interval(mins => c.attendance_last_chance_min)
     and now() > coalesce(a.snoozed_until, '-infinity'::timestamptz);
  update public.attendance_sessions a
     set ended_at = a.started_at + interval '12 hours', end_kind = 'auto', needs_check = true, at_desk = false
   where a.ended_at is null and a.scheduled_end_at is null
     and now() > a.started_at + interval '12 hours';

  for r in
    select a.id, a.clinic_id
      from public.attendance_sessions a
      join public.clinics c on c.id = a.clinic_id
      left join public.therapists t on t.id = a.therapist_id
      left join public.clinic_staff s on s.id = a.staff_id
     where a.ended_at is null and a.reminded_at is null
       and coalesce(a.user_id, t.user_id, s.user_id) is not null
       and now() > coalesce(a.snoozed_until, '-infinity'::timestamptz)
       and now() > case when a.scheduled_end_at is not null
                        then a.scheduled_end_at + make_interval(mins => c.attendance_buffer_min)
                        else a.started_at + interval '9 hours' end
     for update of a skip locked
  loop
    update public.attendance_sessions set reminded_at = now() where id = r.id;
    begin
      perform public.notify_push('clock_out_reminder', r.clinic_id, r.id);
    exception when others then null;
    end;
  end loop;
end $$;
revoke all on function public.attendance_auto_close() from public, anon, authenticated;
