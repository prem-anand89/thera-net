-- Hardening round after the 2026-12-19 review of enquiries, leave and attendance.
--   1. Desk PIN guessing: a person's lock now grows with every lock-out (10 minutes, then 1 hour, then 24 hours) and
--      only a correct PIN resets it; and the whole desk slows down after 15 wrong tries in 10 minutes, whoever they
--      were for. (Before, the lock reset after every 10 minutes, so a PIN could be guessed in a day or so.)
--   2. Leave that has already started can no longer be cancelled (it erased the days already taken and refunded
--      comp-off already used); it is ended early instead, and the days before today always stay. Shorten keeps working
--      for leave that has not started.
--   3. The shared desk can no longer edit or withdraw leave asked at the desk (no PIN is checked there): an admin or
--      manager cancels or shortens it.
--   4. A manager's decision on a leave request now checks the request was not edited after they opened it.
--   5. A manager cannot dismiss a visit-mismatch check about themselves, nor clock themselves in or out through the
--      admin clock (an admin can; their own login clocks them in).
--   6. attendance_needs_check: the sessions still waiting for a check from the last N days (not just the last week).

-- ---------- 1. desk PIN lock-out ----------
alter table public.desk_pins add column if not exists lock_level int not null default 0;

create table if not exists public.desk_pin_fail_log (
  id        bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  at        timestamptz not null default now()
);
create index if not exists desk_pin_fail_log_clinic_at_idx on public.desk_pin_fail_log (clinic_id, at);
alter table public.desk_pin_fail_log enable row level security;
revoke all on public.desk_pin_fail_log from public, anon, authenticated;

create or replace function public.desk_check_secret(p_clinic uuid, p_therapist uuid, p_staff uuid, p_secret text, p_is_code boolean)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare r public.desk_pins%rowtype; v_hash text; v_lock interval; v_msg text; v_mins int;
begin
  -- The whole desk slows down after many wrong tries, whoever they were for (checked before anything is touched).
  if (select count(*) from public.desk_pin_fail_log f where f.clinic_id = p_clinic and f.at > now() - interval '10 minutes') >= 15 then
    return 'Too many wrong tries at this desk. Wait a few minutes, or ask an admin.';
  end if;
  select * into r from public.desk_pins
   where clinic_id = p_clinic
     and (therapist_id = p_therapist or staff_id = p_staff)
   for update;
  if not found then
    return case when p_is_code then 'Ask an admin for a setup code first.' else 'No PIN yet. Ask an admin to set one up.' end;
  end if;
  if r.locked_until is not null and r.locked_until > now() then
    v_mins := greatest(1, ceil(extract(epoch from (r.locked_until - now())) / 60.0)::int);
    return case when v_mins >= 120 then 'Locked after repeated wrong tries. Ask an admin to reset it.'
                else 'Locked after wrong tries. Try again in ' || v_mins || ' minute' || case when v_mins = 1 then '' else 's' end || '.' end;
  end if;
  if p_is_code then
    if r.setup_code_hash is null or r.setup_expires_at is null or r.setup_expires_at <= now() then
      return 'That setup code has expired. Ask an admin for a new one.';
    end if;
    v_hash := r.setup_code_hash;
  else
    if r.pin_hash is null then return 'No PIN yet. Ask an admin to set one up.'; end if;
    v_hash := r.pin_hash;
  end if;
  if p_secret is not null and crypt(p_secret, v_hash) = v_hash then
    update public.desk_pins set failed_count = 0, locked_until = null, lock_level = 0 where id = r.id;
    return null;
  end if;
  insert into public.desk_pin_fail_log (clinic_id) values (p_clinic);
  delete from public.desk_pin_fail_log where at < now() - interval '1 day';
  if r.failed_count + 1 >= 5 then
    -- 10 minutes, then 1 hour, then 24 hours for every lock-out after that; only a correct PIN starts over.
    v_lock := case when r.lock_level = 0 then interval '10 minutes' when r.lock_level = 1 then interval '1 hour' else interval '24 hours' end;
    v_msg := case when r.lock_level = 0 then 'Locked for 10 minutes after 5 wrong tries.'
                  when r.lock_level = 1 then 'Locked for 1 hour after repeated wrong tries.'
                  else 'Locked for 24 hours after repeated wrong tries. Ask an admin if this was not you.' end;
    update public.desk_pins set failed_count = 0, locked_until = now() + v_lock, lock_level = r.lock_level + 1 where id = r.id;
    perform public.notify_push('desk_pin_locked', p_clinic, r.id);
    return v_msg;
  end if;
  update public.desk_pins set failed_count = r.failed_count + 1 where id = r.id;
  return case when p_is_code then 'Wrong code.' else 'Wrong PIN.' end;
end $$;
revoke all on function public.desk_check_secret(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;

-- A new PIN or setup code (admin reset) starts the lock-out count over.
create or replace function public.desk_pins_reset_lock()
returns trigger language plpgsql as $$
begin
  if new.pin_hash is distinct from old.pin_hash or new.setup_code_hash is distinct from old.setup_code_hash then
    new.lock_level := 0;
  end if;
  return new;
end $$;
drop trigger if exists desk_pins_reset_lock on public.desk_pins;
create trigger desk_pins_reset_lock before update on public.desk_pins
  for each row execute function public.desk_pins_reset_lock();

-- ---------- 2. + 3. end_leave and edit_leave ----------
create or replace function public.end_leave(p_request uuid, p_action text, p_new_end date default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_kept jsonb; v_total numeric; v_today date; v_floor date;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.status not in ('pending','approved') then raise exception 'This request is already closed.'; end if;
  v_today := (now() at time zone coalesce((select timezone from public.clinics where id = r.clinic_id), 'Asia/Kolkata'))::date;
  if p_action = 'withdraw' then
    if r.requested_by is distinct from auth.uid() then raise exception 'Not authorized.'; end if;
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
grant execute on function public.end_leave(uuid, text, date) to authenticated;

create or replace function public.edit_leave(
  p_request uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_total numeric;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.requested_by is distinct from auth.uid() then raise exception 'Not authorized.'; end if;
  if r.asked_at_desk then
    raise exception 'Leave asked at the desk is changed by an admin or manager. Ask them.';
  end if;
  if r.status <> 'pending' then raise exception 'Only a pending request can be edited.'; end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  perform public.leave_check_overlap(r.clinic_id, r.therapist_id, r.staff_id, p_days, r.id);
  update public.leave_requests set leave_type = p_type, start_date = p_start, end_date = p_end, days = v_total,
    day_list = p_days, reason = nullif(trim(p_reason), ''), updated_at = now() where id = p_request;
  perform public.leave_log_event(p_request, 'edited');
end $$;
grant execute on function public.edit_leave(uuid, text, date, date, jsonb, text) to authenticated;

-- ---------- 4. decide_leave checks the request was not edited meanwhile ----------
drop function if exists public.decide_leave(uuid, boolean, text);
create or replace function public.decide_leave(p_request uuid, p_approve boolean, p_note text default null,
                                               p_expected_updated_at timestamptz default null)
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
  -- What the approver read is what they approve: if the person changed it since, ask them to look again.
  if p_expected_updated_at is not null and r.updated_at is distinct from p_expected_updated_at then
    raise exception 'This request was changed after you opened it. Reload and check it again.';
  end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), updated_at = now(), decision_note = nullif(trim(p_note), '') where id = p_request;
  perform public.leave_log_event(p_request, case when p_approve then 'approved' else 'rejected' end, nullif(trim(p_note), ''));
  perform public.leave_write_days(p_request);
  perform public.notify_push('leave_decision', r.clinic_id, p_request);
end $$;
grant execute on function public.decide_leave(uuid, boolean, text, timestamptz) to authenticated;

-- ---------- 5. a manager's own records ----------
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
  if not public.is_clinic_admin(p_clinic) and public.is_own_therapist(p_clinic, p_therapist) then
    raise exception 'Ask an admin to dismiss a check about you.';
  end if;
  insert into public.attendance_mismatch_dismissals (clinic_id, kind, therapist_id, day, note, dismissed_by)
  values (p_clinic, p_kind, p_therapist, p_day, v_note, auth.uid())
  on conflict (clinic_id, kind, therapist_id, day)
  do update set note = excluded.note, dismissed_by = excluded.dismissed_by, dismissed_at = now();
end $$;
revoke all on function public.attendance_dismiss_mismatch(uuid, text, uuid, date, text) from public, anon;
grant execute on function public.attendance_dismiss_mismatch(uuid, text, uuid, date, text) to authenticated;

create or replace function public.attendance_admin_clock(p_clinic uuid, p_therapist uuid, p_staff uuid, p_action text,
  p_scheduled_start timestamptz default null, p_scheduled_end timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text; v_user uuid; v_open uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_action not in ('in', 'out') then raise exception 'Choose in or out.'; end if;
  if not public.is_clinic_admin(p_clinic) and (
       (p_therapist is not null and public.is_own_therapist(p_clinic, p_therapist))
    or (p_staff is not null and public.is_own_staff(p_clinic, p_staff))) then
    raise exception 'Clock yourself in or out from your own menu, or ask an admin.';
  end if;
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

-- ---------- 6. checks older than a week ----------
-- The sessions still waiting for a check that started in the last p_days days (1 to 120), same columns as attendance_day.
create or replace function public.attendance_needs_check(p_clinic uuid, p_days int default 60)
returns table(session_id uuid, kind text, person_id uuid, name text, source text, at_desk boolean,
              started_at timestamptz, ended_at timestamptz, end_kind text, needs_check boolean, off_day boolean,
              scheduled_start_at timestamptz, scheduled_end_at timestamptz,
              clocked_by_name text, ended_by_name text, edited boolean, pending_request uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_days int := least(greatest(coalesce(p_days, 60), 1), 120); v_from timestamptz; v_to timestamptz := now();
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  v_from := now() - make_interval(days => v_days);
  -- attendance_day reads at most 62 days at a time: go through the range in two steps (a session spanning the join is listed once).
  return query
    select d.* from public.attendance_day(p_clinic, greatest(v_from, v_to - interval '61 days'), v_to) d where d.needs_check
    union
    select d.* from public.attendance_day(p_clinic, least(v_from, v_to - interval '61 days'), greatest(v_from, v_to - interval '61 days') + interval '1 minute') d
     where d.needs_check and v_from < v_to - interval '61 days';
end $$;
revoke all on function public.attendance_needs_check(uuid, int) from public, anon;
grant execute on function public.attendance_needs_check(uuid, int) to authenticated;
