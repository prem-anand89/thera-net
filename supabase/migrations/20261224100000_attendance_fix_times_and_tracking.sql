-- Attendance Decision 15 (2026-12-18): what an admin and an employee need beyond clocking in and out.
--   * History survives a person being deleted: sessions keep a name snapshot and the person link goes null.
--   * "Track attendance" per person (default on, off for a person whose login is a clinic admin). An untracked
--     person gets no clock pill, no desk PIN entry, never shows Late or Not in yet; an admin can still clock them.
--   * Fix times: an admin or HR manager changes a session's start or end with a reason, adds a missing session,
--     or confirms an auto-closed one. Every change is kept in attendance_edits (old and new times, who, why).
--     A manager never fixes their own sessions; an admin can, and it is logged the same way.
--   * Ask for a fix: an employee with a login asks for a change (or a missing session); an admin or HR manager
--     accepts (applied and logged) or declines with a note.
--   * Undo a clock out within 2 minutes (own login, or the shared desk for a desk clock out).
--   * attendance_day returns every session that overlaps the range (a night shift that started yesterday shows today).
--   * Comp-off rule (for the later ledger): only a closed off_day session with needs_check = false can earn credit.
-- Off days stay derived from the shift times the app sends (see the plan, Decision 15 ruling): working hours live in
-- shift templates, weekly hours, department hours and closed dates, and re-deriving them in SQL would fork that logic.
-- Comp-off credit always needs an admin's approval, so a forged off day reaches a person, not a payslip.

-- ---------- keep history when a person is deleted ----------
alter table public.attendance_sessions add column if not exists person_name text;
update public.attendance_sessions a
   set person_name = coalesce((select t.name from public.therapists t where t.id = a.therapist_id),
                              (select s.name from public.clinic_staff s where s.id = a.staff_id))
 where a.person_name is null;

alter table public.attendance_sessions drop constraint if exists attendance_sessions_check;
alter table public.attendance_sessions drop constraint if exists attendance_sessions_person_check;
alter table public.attendance_sessions add constraint attendance_sessions_person_check
  check (num_nonnulls(therapist_id, staff_id) <= 1);
alter table public.attendance_sessions drop constraint if exists attendance_sessions_therapist_id_fkey;
alter table public.attendance_sessions add constraint attendance_sessions_therapist_id_fkey
  foreign key (therapist_id) references public.therapists(id) on delete set null;
alter table public.attendance_sessions drop constraint if exists attendance_sessions_staff_id_fkey;
alter table public.attendance_sessions add constraint attendance_sessions_staff_id_fkey
  foreign key (staff_id) references public.clinic_staff(id) on delete set null;

-- A new session always names exactly one person, and keeps their name. (Sessions are written only by RPCs.)
create or replace function public.attendance_sessions_set_person()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if num_nonnulls(new.therapist_id, new.staff_id) <> 1 then raise exception 'Choose one person.'; end if;
  new.person_name := coalesce((select t.name from public.therapists t where t.id = new.therapist_id),
                              (select s.name from public.clinic_staff s where s.id = new.staff_id));
  return new;
end $$;
revoke all on function public.attendance_sessions_set_person() from public, anon, authenticated;
drop trigger if exists attendance_sessions_person on public.attendance_sessions;
create trigger attendance_sessions_person before insert on public.attendance_sessions
  for each row execute function public.attendance_sessions_set_person();

-- Deleting a person closes their open session first (never raises: these tables sync).
create or replace function public.attendance_close_on_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_table_name = 'therapists' then
      update public.attendance_sessions set ended_at = now(), end_kind = 'deactivated', at_desk = false
       where therapist_id = old.id and ended_at is null;
    else
      update public.attendance_sessions set ended_at = now(), end_kind = 'deactivated', at_desk = false
       where staff_id = old.id and ended_at is null;
    end if;
  exception when others then
    null;
  end;
  return old;
end $$;
drop trigger if exists therapists_attendance_close_delete on public.therapists;
create trigger therapists_attendance_close_delete before delete on public.therapists
  for each row execute function public.attendance_close_on_delete();
drop trigger if exists clinic_staff_attendance_close_delete on public.clinic_staff;
create trigger clinic_staff_attendance_close_delete before delete on public.clinic_staff
  for each row execute function public.attendance_close_on_delete();

-- ---------- track attendance ----------
-- null = the default: tracked, unless the person's login is a clinic admin. Set only through set_track_attendance;
-- the app's row mappers never send it, so a sync upsert leaves it alone.
alter table public.therapists   add column if not exists track_attendance boolean;
alter table public.clinic_staff add column if not exists track_attendance boolean;

create or replace function public.attendance_tracked(p_clinic uuid, p_therapist uuid, p_staff uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select coalesce(x.track, not exists (select 1 from public.clinic_members m
                                          where m.clinic_id = p_clinic and m.user_id = x.user_id and m.role = 'admin'))
      from (select t.track_attendance as track, t.user_id from public.therapists t
             where p_therapist is not null and t.id = p_therapist and t.clinic_id = p_clinic
            union all
            select s.track_attendance, s.user_id from public.clinic_staff s
             where p_staff is not null and s.id = p_staff and s.clinic_id = p_clinic) x
     limit 1), true)
$$;
revoke all on function public.attendance_tracked(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.set_track_attendance(p_clinic uuid, p_therapist uuid, p_staff uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_clinic_admin(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_on is null then raise exception 'Choose on or off.'; end if;
  if p_therapist is not null then
    update public.therapists set track_attendance = p_on where id = p_therapist and clinic_id = p_clinic;
  else
    update public.clinic_staff set track_attendance = p_on where id = p_staff and clinic_id = p_clinic;
  end if;
  if not found then raise exception 'That person is not on the team.'; end if;
end $$;
revoke all on function public.set_track_attendance(uuid, uuid, uuid, boolean) from public, anon;
grant execute on function public.set_track_attendance(uuid, uuid, uuid, boolean) to authenticated;

-- Who is tracked, for the Attendance tab and the person page. explicit = an admin chose it.
create or replace function public.attendance_tracking(p_clinic uuid)
returns table(kind text, person_id uuid, tracked boolean, explicit boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  return query
    select 'therapist'::text, t.id, public.attendance_tracked(p_clinic, t.id, null), t.track_attendance is not null
      from public.therapists t where t.clinic_id = p_clinic and t.active
    union all
    select 'staff'::text, s.id, public.attendance_tracked(p_clinic, null, s.id), s.track_attendance is not null
      from public.clinic_staff s where s.clinic_id = p_clinic and s.active and not s.deleted;
end $$;
revoke all on function public.attendance_tracking(uuid) from public, anon;
grant execute on function public.attendance_tracking(uuid) to authenticated;

-- ---------- edits log and fix requests (read and written only through the RPCs below) ----------
create table if not exists public.attendance_edits (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.attendance_sessions(id) on delete cascade,
  clinic_id      uuid not null references public.clinics(id) on delete cascade,
  kind           text not null check (kind in ('fix', 'confirm', 'add', 'request', 'undo')),
  edited_by      uuid references auth.users(id) on delete set null,
  edited_at      timestamptz not null default now(),
  old_started_at timestamptz,
  old_ended_at   timestamptz,
  new_started_at timestamptz,
  new_ended_at   timestamptz,
  reason         text
);
create index if not exists attendance_edits_session_idx on public.attendance_edits (session_id, edited_at);
alter table public.attendance_edits enable row level security;
revoke all on public.attendance_edits from public, anon, authenticated;

create table if not exists public.attendance_fix_requests (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null references public.clinics(id) on delete cascade,
  session_id         uuid references public.attendance_sessions(id) on delete cascade,
  therapist_id       uuid references public.therapists(id) on delete set null,
  staff_id           uuid references public.clinic_staff(id) on delete set null,
  person_name        text,
  requested_by       uuid references auth.users(id) on delete set null,
  started_at         timestamptz not null,
  ended_at           timestamptz,
  scheduled_start_at timestamptz,
  scheduled_end_at   timestamptz,
  reason             text not null,
  status             text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  decided_by         uuid references auth.users(id) on delete set null,
  decided_at         timestamptz,
  decision_note      text,
  created_at         timestamptz not null default now(),
  check (ended_at is null or ended_at > started_at),
  check (ended_at is not null or session_id is not null)
);
create unique index if not exists attendance_fix_requests_pending_session_uniq
  on public.attendance_fix_requests (session_id) where status = 'pending' and session_id is not null;
create index if not exists attendance_fix_requests_clinic_idx on public.attendance_fix_requests (clinic_id, status, created_at);
alter table public.attendance_fix_requests enable row level security;
revoke all on public.attendance_fix_requests from public, anon, authenticated;

-- ---------- helpers (internal) ----------
create or replace function public.attendance_user_name(p_clinic uuid, p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select case when p_user is not null then
    coalesce((select nullif(btrim(cm.display_name), '') from public.clinic_members cm
               where cm.clinic_id = p_clinic and cm.user_id = p_user limit 1),
             (select t.name from public.therapists t where t.clinic_id = p_clinic and t.user_id = p_user limit 1),
             (select s.name from public.clinic_staff s where s.clinic_id = p_clinic and s.user_id = p_user limit 1))
  end
$$;
revoke all on function public.attendance_user_name(uuid, uuid) from public, anon, authenticated;

-- Raises the message to show when a start and end cannot be saved. p_end null = still clocked in.
create or replace function public.attendance_check_times(p_start timestamptz, p_end timestamptz)
returns void language plpgsql stable set search_path = public as $$
begin
  if p_start is null then raise exception 'Choose a start time.'; end if;
  if p_start > now() + interval '5 minutes' then raise exception 'The start cannot be in the future.'; end if;
  if p_start < now() - interval '120 days' then raise exception 'Only the last 120 days can be changed.'; end if;
  if p_end is not null and p_end <= p_start then raise exception 'The end must be after the start.'; end if;
  if p_end is not null and p_end > now() + interval '5 minutes' then raise exception 'The end cannot be in the future.'; end if;
  if coalesce(p_end, now()) - p_start > interval '24 hours' then raise exception 'A session can be at most 24 hours.'; end if;
end $$;
revoke all on function public.attendance_check_times(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.attendance_overlaps(p_therapist uuid, p_staff uuid, p_exclude uuid,
  p_start timestamptz, p_end timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.attendance_sessions a
     where (a.therapist_id = p_therapist or a.staff_id = p_staff)
       and a.id is distinct from p_exclude
       and tstzrange(a.started_at, coalesce(a.ended_at, 'infinity'::timestamptz))
           && tstzrange(p_start, coalesce(p_end, 'infinity'::timestamptz)))
$$;
revoke all on function public.attendance_overlaps(uuid, uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.attendance_clean_reason(p_reason text)
returns text language plpgsql immutable as $$
declare v text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v is not null and length(v) > 500 then raise exception 'Keep the reason under 500 characters.'; end if;
  return v;
end $$;
revoke all on function public.attendance_clean_reason(text) from public, anon, authenticated;

-- A schedule time sent with an added session is kept only when it is within a day of the session's start.
create or replace function public.attendance_near(p_at timestamptz, p_anchor timestamptz)
returns timestamptz language sql immutable as $$
  select case when p_at between p_anchor - interval '24 hours' and p_anchor + interval '24 hours' then p_at end
$$;
revoke all on function public.attendance_near(timestamptz, timestamptz) from public, anon, authenticated;

-- The caller is an HR manager of the session's clinic and, unless an admin, not the session's own person.
create or replace function public.attendance_assert_can_fix(p_clinic uuid, p_therapist uuid, p_staff uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if not public.is_clinic_admin(p_clinic) and (
       exists (select 1 from public.therapists t where t.id = p_therapist and t.user_id = auth.uid())
    or exists (select 1 from public.clinic_staff s where s.id = p_staff and s.user_id = auth.uid())) then
    raise exception 'Ask an admin to fix your own times.';
  end if;
end $$;
revoke all on function public.attendance_assert_can_fix(uuid, uuid, uuid) from public, anon, authenticated;

-- Changes a session's times (p_end null keeps the current end; an end on an open session clocks it out),
-- clears needs_check and logs the change. Same times = a confirm, which needs no reason.
create or replace function public.attendance_apply_fix(p_session uuid, p_start timestamptz, p_end timestamptz,
  p_reason text, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype; v_end timestamptz; v_reason text; v_same boolean;
begin
  select * into r from public.attendance_sessions where id = p_session for update;
  if not found then raise exception 'That session is gone.'; end if;
  v_end := coalesce(p_end, r.ended_at);
  perform public.attendance_check_times(p_start, v_end);
  v_reason := public.attendance_clean_reason(p_reason);
  v_same := p_start = r.started_at and v_end is not distinct from r.ended_at;
  if not v_same and v_reason is null then raise exception 'Give a reason for the change.'; end if;
  if not v_same and (r.therapist_id is not null or r.staff_id is not null)
     and public.attendance_overlaps(r.therapist_id, r.staff_id, r.id, p_start, v_end) then
    raise exception 'That overlaps another session for this person.';
  end if;
  update public.attendance_sessions
     set started_at = p_start,
         ended_at = v_end,
         end_kind = case when r.ended_at is null and v_end is not null then 'clock_out' else r.end_kind end,
         ended_by = case when r.ended_at is null and v_end is not null then auth.uid() else r.ended_by end,
         at_desk = case when v_end is not null then false else r.at_desk end,
         needs_check = false
   where id = r.id;
  insert into public.attendance_edits (session_id, clinic_id, kind, edited_by, old_started_at, old_ended_at,
    new_started_at, new_ended_at, reason)
  values (r.id, r.clinic_id, case when v_same and p_kind = 'fix' then 'confirm' else p_kind end, auth.uid(),
    r.started_at, r.ended_at, p_start, v_end, v_reason);
end $$;
revoke all on function public.attendance_apply_fix(uuid, timestamptz, timestamptz, text, text) from public, anon, authenticated;

-- Inserts a closed session someone forgot to record, and logs it.
create or replace function public.attendance_insert_past(p_clinic uuid, p_therapist uuid, p_staff uuid,
  p_start timestamptz, p_end timestamptz, p_sched_start timestamptz, p_sched_end timestamptz, p_reason text, p_kind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_reason text;
begin
  if p_end is null then raise exception 'Choose an end time.'; end if;
  perform public.attendance_check_times(p_start, p_end);
  v_reason := public.attendance_clean_reason(p_reason);
  if v_reason is null then raise exception 'Give a reason for the change.'; end if;
  if public.attendance_overlaps(p_therapist, p_staff, null, p_start, p_end) then
    raise exception 'That overlaps another session for this person.';
  end if;
  insert into public.attendance_sessions (clinic_id, therapist_id, staff_id, user_id, source, clocked_by, ended_by,
    started_at, ended_at, end_kind, scheduled_start_at, scheduled_end_at)
  values (p_clinic, p_therapist, p_staff,
    coalesce((select t.user_id from public.therapists t where t.id = p_therapist),
             (select s.user_id from public.clinic_staff s where s.id = p_staff)),
    'admin', auth.uid(), auth.uid(), p_start, p_end, 'clock_out',
    public.attendance_near(p_sched_start, p_start), public.attendance_near(p_sched_end, p_start))
  returning id into v_id;
  insert into public.attendance_edits (session_id, clinic_id, kind, edited_by, new_started_at, new_ended_at, reason)
  values (v_id, p_clinic, p_kind, auth.uid(), p_start, p_end, v_reason);
  return v_id;
end $$;
revoke all on function public.attendance_insert_past(uuid, uuid, uuid, timestamptz, timestamptz, timestamptz, timestamptz, text, text)
  from public, anon, authenticated;

-- ---------- admin: fix, add, confirm ----------
create or replace function public.attendance_fix_session(p_session uuid, p_started_at timestamptz,
  p_ended_at timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype;
begin
  select * into r from public.attendance_sessions where id = p_session;
  if not found then raise exception 'Not authorized.'; end if;
  perform public.attendance_assert_can_fix(r.clinic_id, r.therapist_id, r.staff_id);
  perform public.attendance_apply_fix(p_session, p_started_at, p_ended_at, p_reason, 'fix');
end $$;
revoke all on function public.attendance_fix_session(uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.attendance_fix_session(uuid, timestamptz, timestamptz, text) to authenticated;

create or replace function public.attendance_add_session(p_clinic uuid, p_therapist uuid, p_staff uuid,
  p_started_at timestamptz, p_ended_at timestamptz, p_reason text,
  p_scheduled_start timestamptz default null, p_scheduled_end timestamptz default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_name text; v_user uuid;
begin
  perform public.attendance_assert_can_fix(p_clinic, p_therapist, p_staff);
  select o_name, o_user into v_name, v_user from public.attendance_person(p_clinic, p_therapist, p_staff);
  return public.attendance_insert_past(p_clinic, p_therapist, p_staff, p_started_at, p_ended_at,
    p_scheduled_start, p_scheduled_end, p_reason, 'add');
end $$;
revoke all on function public.attendance_add_session(uuid, uuid, uuid, timestamptz, timestamptz, text, timestamptz, timestamptz)
  from public, anon;
grant execute on function public.attendance_add_session(uuid, uuid, uuid, timestamptz, timestamptz, text, timestamptz, timestamptz)
  to authenticated;

-- ---------- employee: ask for a fix ----------
create or replace function public.self_request_fix(p_clinic uuid, p_session uuid, p_started_at timestamptz,
  p_ended_at timestamptz, p_reason text, p_scheduled_start timestamptz default null,
  p_scheduled_end timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid; r public.attendance_sessions%rowtype; v_reason text; v_id uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then raise exception 'Not authorized.'; end if;
  v_reason := public.attendance_clean_reason(p_reason);
  if v_reason is null then raise exception 'Say what happened, so an admin can check.'; end if;
  if (select count(*) from public.attendance_fix_requests
       where clinic_id = p_clinic and requested_by = auth.uid() and status = 'pending') >= 20 then
    raise exception 'You have 20 requests waiting. Wait for an admin to answer them.';
  end if;
  if p_session is not null then
    select * into r from public.attendance_sessions
     where id = p_session and clinic_id = p_clinic and (therapist_id = v_th or staff_id = v_st);
    if not found then raise exception 'Not authorized.'; end if;
    perform public.attendance_check_times(p_started_at, coalesce(p_ended_at, r.ended_at));
    if p_started_at = r.started_at and coalesce(p_ended_at, r.ended_at) is not distinct from r.ended_at then
      raise exception 'Change the start or the end first.';
    end if;
    if exists (select 1 from public.attendance_fix_requests where session_id = r.id and status = 'pending') then
      raise exception 'You have already asked for a fix to this session.';
    end if;
  else
    if p_ended_at is null then raise exception 'Choose an end time.'; end if;
    perform public.attendance_check_times(p_started_at, p_ended_at);
    if public.attendance_overlaps(v_th, v_st, null, p_started_at, p_ended_at) then
      raise exception 'That overlaps a session you already have.';
    end if;
  end if;
  insert into public.attendance_fix_requests (clinic_id, session_id, therapist_id, staff_id, person_name, requested_by,
    started_at, ended_at, scheduled_start_at, scheduled_end_at, reason)
  values (p_clinic, p_session, v_th, v_st,
    coalesce((select t.name from public.therapists t where t.id = v_th), (select s.name from public.clinic_staff s where s.id = v_st)),
    auth.uid(), p_started_at, p_ended_at,
    public.attendance_near(p_scheduled_start, p_started_at), public.attendance_near(p_scheduled_end, p_started_at), v_reason)
  returning id into v_id;
  return jsonb_build_object('request_id', v_id);
end $$;
revoke all on function public.self_request_fix(uuid, uuid, timestamptz, timestamptz, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.self_request_fix(uuid, uuid, timestamptz, timestamptz, text, timestamptz, timestamptz) to authenticated;

create or replace function public.self_withdraw_fix(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authorized.'; end if;
  update public.attendance_fix_requests set status = 'withdrawn', decided_at = now()
   where id = p_request and requested_by = auth.uid() and status = 'pending';
  if not found then raise exception 'That request has already been answered.'; end if;
end $$;
revoke all on function public.self_withdraw_fix(uuid) from public, anon;
grant execute on function public.self_withdraw_fix(uuid) to authenticated;

create or replace function public.attendance_decide_fix(p_request uuid, p_accept boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare q public.attendance_fix_requests%rowtype; v_note text;
begin
  select * into q from public.attendance_fix_requests where id = p_request for update;
  if not found then raise exception 'Not authorized.'; end if;
  perform public.attendance_assert_can_fix(q.clinic_id, q.therapist_id, q.staff_id);
  if q.status <> 'pending' then raise exception 'That request has already been answered.'; end if;
  if p_accept is null then raise exception 'Choose accept or decline.'; end if;
  v_note := public.attendance_clean_reason(p_note);
  if p_accept then
    if q.session_id is not null then
      perform public.attendance_apply_fix(q.session_id, q.started_at, q.ended_at, 'Asked: ' || q.reason, 'request');
    else
      if q.therapist_id is null and q.staff_id is null then raise exception 'That person is no longer on the team.'; end if;
      perform public.attendance_insert_past(q.clinic_id, q.therapist_id, q.staff_id, q.started_at, q.ended_at,
        q.scheduled_start_at, q.scheduled_end_at, 'Asked: ' || q.reason, 'request');
    end if;
  end if;
  update public.attendance_fix_requests
     set status = case when p_accept then 'accepted' else 'declined' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = v_note
   where id = q.id;
end $$;
revoke all on function public.attendance_decide_fix(uuid, boolean, text) from public, anon;
grant execute on function public.attendance_decide_fix(uuid, boolean, text) to authenticated;

-- ---------- undo a clock out (2 minutes) ----------
create or replace function public.attendance_reopen(r public.attendance_sessions)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.attendance_sessions a
              where a.ended_at is null and (a.therapist_id = r.therapist_id or a.staff_id = r.staff_id)) then
    raise exception 'Already clocked in again.';
  end if;
  update public.attendance_sessions set ended_at = null, end_kind = null, ended_by = null where id = r.id;
  insert into public.attendance_edits (session_id, clinic_id, kind, edited_by, old_started_at, old_ended_at,
    new_started_at, new_ended_at)
  values (r.id, r.clinic_id, 'undo', auth.uid(), r.started_at, r.ended_at, r.started_at, null);
end $$;
revoke all on function public.attendance_reopen(public.attendance_sessions) from public, anon, authenticated;

create or replace function public.self_undo_clock_out(p_clinic uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid; r public.attendance_sessions%rowtype;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then raise exception 'Not authorized.'; end if;
  select * into r from public.attendance_sessions
   where clinic_id = p_clinic and (therapist_id = v_th or staff_id = v_st)
     and end_kind = 'clock_out' and ended_by = auth.uid() and ended_at > now() - interval '2 minutes'
   order by ended_at desc limit 1
   for update;
  if not found then return jsonb_build_object('error', 'Too late to undo. Clock in again.'); end if;
  perform public.attendance_reopen(r);
  return jsonb_build_object('session_id', r.id);
end $$;
revoke all on function public.self_undo_clock_out(uuid) from public, anon;
grant execute on function public.self_undo_clock_out(uuid) to authenticated;

-- At the shared desk: undo the clock out the desk just made (desk clock outs record no ended_by).
create or replace function public.desk_undo_clock_out(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype;
begin
  r := public.attendance_session_for_caller(p_session);
  if not public.is_shared_desk(r.clinic_id) then raise exception 'Not authorized.'; end if;
  if r.end_kind is distinct from 'clock_out' or r.ended_by is not null or r.ended_at <= now() - interval '2 minutes' then
    return jsonb_build_object('error', 'Too late to undo. Clock in again.');
  end if;
  perform public.attendance_reopen(r);
  return jsonb_build_object('session_id', r.id);
end $$;
revoke all on function public.desk_undo_clock_out(uuid) from public, anon;
grant execute on function public.desk_undo_clock_out(uuid) to authenticated;

-- ---------- reads ----------
-- Every session overlapping [p_from, p_to): the Attendance tab, the register. HR managers only. Deleted people
-- keep their name (person_id and kind are null).
create or replace function public.attendance_day(p_clinic uuid, p_from timestamptz, p_to timestamptz)
returns table(session_id uuid, kind text, person_id uuid, name text, source text, at_desk boolean,
              started_at timestamptz, ended_at timestamptz, end_kind text, needs_check boolean, off_day boolean,
              scheduled_start_at timestamptz, scheduled_end_at timestamptz,
              clocked_by_name text, ended_by_name text, edited boolean, pending_request uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Choose up to 62 days.';
  end if;
  return query
    select a.id,
           case when a.therapist_id is not null then 'therapist' when a.staff_id is not null then 'staff' end,
           coalesce(a.therapist_id, a.staff_id),
           coalesce(t.name, s.name, a.person_name),
           a.source, a.at_desk, a.started_at, a.ended_at, a.end_kind, a.needs_check, a.off_day,
           a.scheduled_start_at, a.scheduled_end_at,
           public.attendance_user_name(p_clinic, a.clocked_by),
           public.attendance_user_name(p_clinic, a.ended_by),
           exists (select 1 from public.attendance_edits e where e.session_id = a.id),
           (select q.id from public.attendance_fix_requests q where q.session_id = a.id and q.status = 'pending' limit 1)
      from public.attendance_sessions a
      left join public.therapists t on t.id = a.therapist_id
      left join public.clinic_staff s on s.id = a.staff_id
     where a.clinic_id = p_clinic
       and a.started_at < p_to and coalesce(a.ended_at, 'infinity'::timestamptz) > p_from
     order by a.started_at;
end $$;
revoke all on function public.attendance_day(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.attendance_day(uuid, timestamptz, timestamptz) to authenticated;

-- Requests waiting for an answer, with the session's current times.
create or replace function public.attendance_fix_requests_open(p_clinic uuid)
returns table(request_id uuid, session_id uuid, kind text, person_id uuid, name text, requested_at timestamptz,
              started_at timestamptz, ended_at timestamptz, reason text,
              current_started_at timestamptz, current_ended_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  return query
    select q.id, q.session_id,
           case when q.therapist_id is not null then 'therapist' when q.staff_id is not null then 'staff' end,
           coalesce(q.therapist_id, q.staff_id),
           coalesce(t.name, s.name, q.person_name),
           q.created_at, q.started_at, q.ended_at, q.reason, a.started_at, a.ended_at
      from public.attendance_fix_requests q
      left join public.attendance_sessions a on a.id = q.session_id
      left join public.therapists t on t.id = q.therapist_id
      left join public.clinic_staff s on s.id = q.staff_id
     where q.clinic_id = p_clinic and q.status = 'pending'
     order by q.created_at;
end $$;
revoke all on function public.attendance_fix_requests_open(uuid) from public, anon;
grant execute on function public.attendance_fix_requests_open(uuid) to authenticated;

-- The change log of one session: HR managers, or the session's own person.
create or replace function public.attendance_session_edits(p_session uuid)
returns table(kind text, edited_at timestamptz, edited_by_name text, old_started_at timestamptz,
              old_ended_at timestamptz, new_started_at timestamptz, new_ended_at timestamptz, reason text)
language plpgsql stable security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype; v_th uuid; v_st uuid;
begin
  select * into r from public.attendance_sessions where id = p_session;
  if not found or auth.uid() is null or not public.hr_is_on(r.clinic_id) then raise exception 'Not authorized.'; end if;
  if not public.hr_can_manage(r.clinic_id) then
    select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(r.clinic_id);
    if not ((v_th is not null and r.therapist_id = v_th) or (v_st is not null and r.staff_id = v_st)) then
      raise exception 'Not authorized.';
    end if;
  end if;
  return query
    select e.kind, e.edited_at, public.attendance_user_name(r.clinic_id, e.edited_by),
           e.old_started_at, e.old_ended_at, e.new_started_at, e.new_ended_at, e.reason
      from public.attendance_edits e where e.session_id = r.id order by e.edited_at;
end $$;
revoke all on function public.attendance_session_edits(uuid) from public, anon;
grant execute on function public.attendance_session_edits(uuid) to authenticated;

-- My attendance: the caller's own sessions overlapping the range (however they were clocked).
create or replace function public.my_attendance(p_clinic uuid, p_from timestamptz, p_to timestamptz)
returns table(session_id uuid, source text, started_at timestamptz, ended_at timestamptz, end_kind text,
              needs_check boolean, off_day boolean, scheduled_start_at timestamptz, scheduled_end_at timestamptz,
              edited boolean, pending_request uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_th uuid; v_st uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Choose up to 62 days.';
  end if;
  select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then return; end if;
  return query
    select a.id, a.source, a.started_at, a.ended_at, a.end_kind, a.needs_check, a.off_day,
           a.scheduled_start_at, a.scheduled_end_at,
           exists (select 1 from public.attendance_edits e where e.session_id = a.id),
           (select q.id from public.attendance_fix_requests q where q.session_id = a.id and q.status = 'pending' limit 1)
      from public.attendance_sessions a
     where a.clinic_id = p_clinic and (a.therapist_id = v_th or a.staff_id = v_st)
       and a.started_at < p_to and coalesce(a.ended_at, 'infinity'::timestamptz) > p_from
     order by a.started_at;
end $$;
revoke all on function public.my_attendance(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.my_attendance(uuid, timestamptz, timestamptz) to authenticated;

create or replace function public.my_fix_requests(p_clinic uuid)
returns table(request_id uuid, session_id uuid, started_at timestamptz, ended_at timestamptz, reason text,
              status text, decision_note text, decided_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  return query
    select q.id, q.session_id, q.started_at, q.ended_at, q.reason, q.status, q.decision_note, q.decided_at, q.created_at
      from public.attendance_fix_requests q
     where q.clinic_id = p_clinic and q.requested_by = auth.uid()
       and (q.status = 'pending' or q.created_at > now() - interval '90 days')
     order by q.created_at desc;
end $$;
revoke all on function public.my_fix_requests(uuid) from public, anon;
grant execute on function public.my_fix_requests(uuid) to authenticated;

-- ---------- tracking applied to clocking ----------
-- Own-login clock in: refused for an untracked person.
create or replace function public.self_clock_in(p_clinic uuid, p_scheduled_start timestamptz, p_scheduled_end timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid; v_pin_only boolean; v_id uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_therapist, o_staff, o_pin_only into v_th, v_st, v_pin_only from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then raise exception 'Not authorized.'; end if;
  if not public.attendance_tracked(p_clinic, v_th, v_st) then
    return jsonb_build_object('error', 'Your clinic does not track your attendance.');
  end if;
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

-- The menu and banners: an untracked person with nothing open is not eligible (no pill). One clocked in by an
-- admin still sees their session so they can clock out.
create or replace function public.self_attendance(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_th uuid; v_st uuid; v_pin_only boolean; v_tz text; v_day_start timestamptz; v_tracked boolean;
        o public.attendance_sessions%rowtype; l public.attendance_sessions%rowtype;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    return jsonb_build_object('eligible', false);
  end if;
  select o_therapist, o_staff, o_pin_only into v_th, v_st, v_pin_only from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then return jsonb_build_object('eligible', false); end if;
  v_tracked := public.attendance_tracked(p_clinic, v_th, v_st);
  select timezone into v_tz from public.clinics where id = p_clinic;
  v_day_start := (date_trunc('day', now() at time zone v_tz)) at time zone v_tz;
  select * into o from public.attendance_sessions
   where clinic_id = p_clinic and ended_at is null and (therapist_id = v_th or staff_id = v_st);
  if o.id is null and not v_tracked then return jsonb_build_object('eligible', false, 'tracked', false); end if;
  if o.id is null then
    select * into l from public.attendance_sessions
     where clinic_id = p_clinic and ended_at is not null and started_at >= v_day_start
       and (therapist_id = v_th or staff_id = v_st)
     order by ended_at desc limit 1;
  end if;
  return jsonb_build_object(
    'eligible', true,
    'tracked', v_tracked,
    'desk_pin_only', v_pin_only,
    'open', case when o.id is null then null else jsonb_build_object(
      'session_id', o.id, 'source', o.source, 'started_at', o.started_at,
      'scheduled_end_at', o.scheduled_end_at, 'snoozed_until', o.snoozed_until, 'off_day', o.off_day) end,
    'last_today', case when l.id is null then null else jsonb_build_object(
      'started_at', l.started_at, 'ended_at', l.ended_at, 'end_kind', l.end_kind) end);
end $$;

-- The desk list leaves out untracked people; desk sign-in refuses them.
create or replace function public.desk_pin_people(p_clinic uuid)
returns table(kind text, id uuid, name text, role_kind text, is_front_desk boolean, has_pin boolean,
              pin_set_at timestamptz, code_expires_at timestamptz, shift_schedule jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic)
     or not (public.is_shared_desk(p_clinic) or public.is_clinic_admin(p_clinic)) then
    raise exception 'Not authorized.';
  end if;
  return query
    select x.kind, x.id, x.name, x.role_kind, x.is_front_desk,
           (p.pin_hash is not null), p.set_at,
           case when p.setup_expires_at > now() then p.setup_expires_at end,
           x.shift_schedule
    from (
      select 'therapist'::text as kind, t.id, t.name, null::text as role_kind, false as is_front_desk,
             null::jsonb as shift_schedule
        from public.therapists t
       where t.clinic_id = p_clinic and t.active and (t.user_id is null or t.desk_pin_only)
         and public.attendance_tracked(p_clinic, t.id, null)
      union all
      select 'staff'::text, s.id, s.name, s.role_kind, s.role_kind = 'front_desk', s.shift_schedule
        from public.clinic_staff s
       where s.clinic_id = p_clinic and s.active and not s.deleted and (s.user_id is null or s.desk_pin_only)
         and public.attendance_tracked(p_clinic, null, s.id)
    ) x
    left join public.desk_pins p
      on p.clinic_id = p_clinic
     and ((x.kind = 'therapist' and p.therapist_id = x.id) or (x.kind = 'staff' and p.staff_id = x.id))
    order by x.is_front_desk desc, x.name;
end $$;

create or replace function public.desk_sign_in(p_clinic uuid, p_therapist uuid, p_staff uuid, p_pin text,
  p_scheduled_start timestamptz, p_scheduled_end timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text; v_fd boolean; v_err text; v_open uuid; v_id uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_name, o_front_desk into v_name, v_fd from public.desk_person(p_clinic, p_therapist, p_staff);
  if not public.attendance_tracked(p_clinic, p_therapist, p_staff) then
    return jsonb_build_object('error', 'Your clinic does not track your attendance.');
  end if;
  v_err := public.desk_check_secret(p_clinic, p_therapist, p_staff, p_pin, false);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;

  select a.id into v_open from public.attendance_sessions a
   where a.clinic_id = p_clinic and a.ended_at is null
     and (a.therapist_id = p_therapist or a.staff_id = p_staff);
  if v_open is not null then
    if v_fd then
      -- Coming back to the desk: hand over from whoever is there now, and take the desk.
      update public.attendance_sessions set ended_at = now(), end_kind = 'handover'
       where clinic_id = p_clinic and ended_at is null and at_desk and id <> v_open;
      update public.attendance_sessions set at_desk = true where id = v_open;
    end if;
    return jsonb_build_object('session_id', v_open);
  end if;

  if v_fd then
    update public.attendance_sessions set ended_at = now(), end_kind = 'handover'
     where clinic_id = p_clinic and ended_at is null and at_desk;
  end if;
  insert into public.attendance_sessions (clinic_id, therapist_id, staff_id, source, at_desk,
    scheduled_start_at, scheduled_end_at)
  values (p_clinic, p_therapist, p_staff, 'desk_pin', v_fd,
    public.attendance_sane_time(p_scheduled_start), public.attendance_sane_time(p_scheduled_end))
  returning id into v_id;
  return jsonb_build_object('session_id', v_id);
end $$;
