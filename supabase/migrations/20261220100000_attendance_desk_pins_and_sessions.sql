-- Attendance round 1: desk PINs and attendance sessions.
--
-- desk_pins is server-only (RLS on, no policies, no grants): PIN hashes never reach a device.
-- attendance_sessions is read by managers (and a login reads its own), written only by these RPCs.
-- A wrong PIN is RETURNED as {error}, never raised, so the failed-try count and the lock persist.

-- ---------- clinic settings ----------
alter table public.clinics
  add column if not exists attendance_buffer_min int not null default 30 check (attendance_buffer_min between 0 and 720),
  add column if not exists attendance_last_chance_min int not null default 120 check (attendance_last_chance_min between 0 and 720),
  add column if not exists attendance_late_grace_min int not null default 10 check (attendance_late_grace_min between 0 and 60);

-- ---------- desk_pins ----------
create table if not exists public.desk_pins (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references public.clinics(id) on delete cascade,
  therapist_id     uuid references public.therapists(id) on delete cascade,
  staff_id         uuid references public.clinic_staff(id) on delete cascade,
  pin_hash         text,
  setup_code_hash  text,
  setup_expires_at timestamptz,
  failed_count     int not null default 0,
  locked_until     timestamptz,
  set_at           timestamptz,
  created_at       timestamptz not null default now(),
  check (num_nonnulls(therapist_id, staff_id) = 1)
);
create unique index if not exists desk_pins_therapist_uniq on public.desk_pins (therapist_id) where therapist_id is not null;
create unique index if not exists desk_pins_staff_uniq on public.desk_pins (staff_id) where staff_id is not null;
alter table public.desk_pins enable row level security;
revoke all on public.desk_pins from public, anon, authenticated;

-- ---------- attendance_sessions ----------
create table if not exists public.attendance_sessions (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null references public.clinics(id) on delete cascade,
  therapist_id       uuid references public.therapists(id) on delete cascade,
  staff_id           uuid references public.clinic_staff(id) on delete cascade,
  user_id            uuid references auth.users(id) on delete set null,
  source             text not null check (source in ('desk_pin', 'login', 'admin')),
  clocked_by         uuid references auth.users(id) on delete set null,
  ended_by           uuid references auth.users(id) on delete set null,
  at_desk            boolean not null default false,
  started_at         timestamptz not null default now(),
  scheduled_start_at timestamptz,
  scheduled_end_at   timestamptz,
  snoozed_until      timestamptz,
  ended_at           timestamptz,
  end_kind           text check (end_kind in ('clock_out', 'handover', 'scheduled_end', 'auto', 'deactivated')),
  needs_check        boolean not null default false,
  check (num_nonnulls(therapist_id, staff_id) = 1)
);
create unique index if not exists attendance_open_therapist_uniq on public.attendance_sessions (therapist_id) where ended_at is null and therapist_id is not null;
create unique index if not exists attendance_open_staff_uniq on public.attendance_sessions (staff_id) where ended_at is null and staff_id is not null;
create unique index if not exists attendance_open_desk_uniq on public.attendance_sessions (clinic_id) where ended_at is null and at_desk;
create index if not exists attendance_clinic_started_idx on public.attendance_sessions (clinic_id, started_at);
alter table public.attendance_sessions enable row level security;
revoke all on public.attendance_sessions from public, anon, authenticated;
grant select on public.attendance_sessions to authenticated;
drop policy if exists attendance_sessions_select on public.attendance_sessions;
create policy attendance_sessions_select on public.attendance_sessions for select to authenticated
  using (public.hr_can_manage(clinic_id) or user_id = auth.uid());

-- ---------- helpers (internal, not callable by clients) ----------

-- The person exists in this clinic, is active and has no login of their own. Returns their name and
-- whether they are front desk (support staff with job front_desk), or raises.
create or replace function public.desk_person(p_clinic uuid, p_therapist uuid, p_staff uuid,
  out o_name text, out o_front_desk boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null then
    select t.name, false into o_name, o_front_desk from public.therapists t
     where t.id = p_therapist and t.clinic_id = p_clinic and t.active and t.user_id is null;
  else
    select s.name, s.role_kind = 'front_desk' into o_name, o_front_desk from public.clinic_staff s
     where s.id = p_staff and s.clinic_id = p_clinic and s.active and not s.deleted and s.user_id is null;
  end if;
  if o_name is null then
    raise exception 'That person is not on the team without a login of their own.';
  end if;
end $$;
revoke all on function public.desk_person(uuid, uuid, uuid) from public, anon, authenticated;

-- Checks a secret (the PIN, or the one-time setup code) against the person's desk_pins row.
-- Returns null when it matches, else the message to show. Counts wrong tries; 5 lock for 10 minutes
-- and tell the admins. Never raises for a wrong secret, so the count survives.
create or replace function public.desk_check_secret(p_clinic uuid, p_therapist uuid, p_staff uuid, p_secret text, p_is_code boolean)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare r public.desk_pins%rowtype; v_hash text;
begin
  select * into r from public.desk_pins
   where clinic_id = p_clinic
     and (therapist_id = p_therapist or staff_id = p_staff)
   for update;
  if not found then
    return case when p_is_code then 'Ask an admin for a setup code first.' else 'No PIN yet. Ask an admin to set one up.' end;
  end if;
  if r.locked_until is not null and r.locked_until > now() then
    return 'Locked for 10 minutes after 5 wrong tries.';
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
    update public.desk_pins set failed_count = 0, locked_until = null where id = r.id;
    return null;
  end if;
  if r.failed_count + 1 >= 5 then
    update public.desk_pins set failed_count = 0, locked_until = now() + interval '10 minutes' where id = r.id;
    perform public.notify_push('desk_pin_locked', p_clinic, r.id);
    return 'Locked for 10 minutes after 5 wrong tries.';
  end if;
  update public.desk_pins set failed_count = r.failed_count + 1 where id = r.id;
  return case when p_is_code then 'Wrong code.' else 'Wrong PIN.' end;
end $$;
revoke all on function public.desk_check_secret(uuid, uuid, uuid, text, boolean) from public, anon, authenticated;

-- A client-supplied shift time is kept only when it is plausible (within a day of now).
create or replace function public.attendance_sane_time(p_at timestamptz)
returns timestamptz language sql stable as $$
  select case when p_at between now() - interval '24 hours' and now() + interval '24 hours' then p_at end
$$;
revoke all on function public.attendance_sane_time(timestamptz) from public, anon;
grant execute on function public.attendance_sane_time(timestamptz) to authenticated;

-- ---------- admin: PIN setup ----------
create or replace function public.start_desk_pin(p_clinic uuid, p_therapist uuid, p_staff uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_name text; v_fd boolean; v_code text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_clinic_admin(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_name, o_front_desk into v_name, v_fd from public.desk_person(p_clinic, p_therapist, p_staff);
  v_code := lpad(((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0');
  delete from public.desk_pins where clinic_id = p_clinic and (therapist_id = p_therapist or staff_id = p_staff);
  insert into public.desk_pins (clinic_id, therapist_id, staff_id, setup_code_hash, setup_expires_at)
  values (p_clinic, p_therapist, p_staff, crypt(v_code, gen_salt('bf')), now() + interval '24 hours');
  return v_code;
end $$;
revoke all on function public.start_desk_pin(uuid, uuid, uuid) from public, anon;
grant execute on function public.start_desk_pin(uuid, uuid, uuid) to authenticated;

create or replace function public.remove_desk_pin(p_clinic uuid, p_therapist uuid, p_staff uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_clinic_admin(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  delete from public.desk_pins where clinic_id = p_clinic and (therapist_id = p_therapist or staff_id = p_staff);
end $$;
revoke all on function public.remove_desk_pin(uuid, uuid, uuid) from public, anon;
grant execute on function public.remove_desk_pin(uuid, uuid, uuid) to authenticated;

-- ---------- desk: choose a PIN with the one-time code ----------
create or replace function public.set_desk_pin(p_clinic uuid, p_therapist uuid, p_staff uuid, p_code text, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_name text; v_fd boolean; v_err text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_name, o_front_desk into v_name, v_fd from public.desk_person(p_clinic, p_therapist, p_staff);
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('error', 'The PIN must be 4 digits.');
  end if;
  v_err := public.desk_check_secret(p_clinic, p_therapist, p_staff, p_code, true);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  update public.desk_pins
     set pin_hash = crypt(p_pin, gen_salt('bf')), setup_code_hash = null, setup_expires_at = null,
         set_at = now(), failed_count = 0, locked_until = null
   where clinic_id = p_clinic and (therapist_id = p_therapist or staff_id = p_staff);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.set_desk_pin(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.set_desk_pin(uuid, uuid, uuid, text, text) to authenticated;

-- ---------- desk: who can sign in here ----------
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
       where t.clinic_id = p_clinic and t.active and t.user_id is null
      union all
      select 'staff'::text, s.id, s.name, s.role_kind, s.role_kind = 'front_desk', s.shift_schedule
        from public.clinic_staff s
       where s.clinic_id = p_clinic and s.active and not s.deleted and s.user_id is null
    ) x
    left join public.desk_pins p
      on p.clinic_id = p_clinic
     and ((x.kind = 'therapist' and p.therapist_id = x.id) or (x.kind = 'staff' and p.staff_id = x.id))
    order by x.is_front_desk desc, x.name;
end $$;
revoke all on function public.desk_pin_people(uuid) from public, anon;
grant execute on function public.desk_pin_people(uuid) to authenticated;

-- ---------- desk: sign in (clock in) ----------
create or replace function public.desk_sign_in(p_clinic uuid, p_therapist uuid, p_staff uuid, p_pin text,
  p_scheduled_start timestamptz, p_scheduled_end timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text; v_fd boolean; v_err text; v_open uuid; v_id uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_name, o_front_desk into v_name, v_fd from public.desk_person(p_clinic, p_therapist, p_staff);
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
revoke all on function public.desk_sign_in(uuid, uuid, uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.desk_sign_in(uuid, uuid, uuid, text, timestamptz, timestamptz) to authenticated;

-- The caller may act on this open session: the clinic's shared desk, or the session's own login.
create or replace function public.attendance_session_for_caller(p_session uuid)
returns public.attendance_sessions language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype;
begin
  select * into r from public.attendance_sessions where id = p_session for update;
  if not found or auth.uid() is null or not public.hr_is_on(r.clinic_id)
     or not (public.is_shared_desk(r.clinic_id) or r.user_id = auth.uid()) then
    raise exception 'Not authorized.';
  end if;
  return r;
end $$;
revoke all on function public.attendance_session_for_caller(uuid) from public, anon, authenticated;

-- The person at the desk clocks out with one tap (she has just used her PIN); anyone else at the
-- desk needs their own PIN, so nobody clocks someone else out. A login clocks itself out freely.
create or replace function public.desk_clock_out(p_session uuid, p_at text, p_pin text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype; v_err text;
begin
  if p_at not in ('now', 'scheduled_end') then raise exception 'Choose now or the scheduled end.'; end if;
  r := public.attendance_session_for_caller(p_session);
  if r.ended_at is not null then return jsonb_build_object('ok', true); end if;
  if r.user_id is distinct from auth.uid() and not r.at_desk then
    v_err := public.desk_check_secret(r.clinic_id, r.therapist_id, r.staff_id, p_pin, false);
    if v_err is not null then return jsonb_build_object('error', v_err); end if;
  end if;
  if p_at = 'scheduled_end' and r.scheduled_end_at is not null and r.scheduled_end_at between r.started_at and now() then
    update public.attendance_sessions set ended_at = r.scheduled_end_at, end_kind = 'scheduled_end', at_desk = false where id = r.id;
  else
    update public.attendance_sessions set ended_at = now(), end_kind = 'clock_out', at_desk = false where id = r.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.desk_clock_out(uuid, text, text) from public, anon;
grant execute on function public.desk_clock_out(uuid, text, text) to authenticated;

-- An admin, or a manager with HR, clocks a person without a login in or out (front desk away,
-- forgotten clock-out, locked PIN). No PIN; the row says who did it.
create or replace function public.attendance_admin_clock(p_clinic uuid, p_therapist uuid, p_staff uuid, p_action text,
  p_scheduled_start timestamptz default null, p_scheduled_end timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text; v_fd boolean; v_open uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_action not in ('in', 'out') then raise exception 'Choose in or out.'; end if;
  select o_name, o_front_desk into v_name, v_fd from public.desk_person(p_clinic, p_therapist, p_staff);
  select a.id into v_open from public.attendance_sessions a
   where a.clinic_id = p_clinic and a.ended_at is null
     and (a.therapist_id = p_therapist or a.staff_id = p_staff)
   for update;
  if p_action = 'in' then
    if v_open is not null then return; end if;
    insert into public.attendance_sessions (clinic_id, therapist_id, staff_id, source, clocked_by,
      scheduled_start_at, scheduled_end_at)
    values (p_clinic, p_therapist, p_staff, 'admin', auth.uid(),
      public.attendance_sane_time(p_scheduled_start), public.attendance_sane_time(p_scheduled_end));
  else
    if v_open is null then raise exception 'Not clocked in.'; end if;
    update public.attendance_sessions set ended_at = now(), end_kind = 'clock_out', ended_by = auth.uid(), at_desk = false
     where id = v_open;
  end if;
end $$;
revoke all on function public.attendance_admin_clock(uuid, uuid, uuid, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.attendance_admin_clock(uuid, uuid, uuid, text, timestamptz, timestamptz) to authenticated;

-- Everyone clocked in now: the desk bar's "also in", the shared login's page, the person page.
create or replace function public.attendance_open(p_clinic uuid)
returns table(session_id uuid, kind text, person_id uuid, name text, at_desk boolean, source text,
              started_at timestamptz, clocked_by_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic)
     or not (public.is_shared_desk(p_clinic) or public.hr_can_manage(p_clinic)) then
    raise exception 'Not authorized.';
  end if;
  return query
    select a.id,
           case when a.therapist_id is not null then 'therapist' else 'staff' end,
           coalesce(a.therapist_id, a.staff_id),
           coalesce(t.name, s.name),
           a.at_desk, a.source, a.started_at,
           case when a.clocked_by is not null then
             coalesce(nullif(btrim(cm.display_name), ''), (select ct.name from public.therapists ct
                where ct.clinic_id = p_clinic and ct.user_id = a.clocked_by limit 1))
           end
      from public.attendance_sessions a
      left join public.therapists t on t.id = a.therapist_id
      left join public.clinic_staff s on s.id = a.staff_id
      left join public.clinic_members cm on cm.clinic_id = p_clinic and cm.user_id = a.clocked_by
     where a.clinic_id = p_clinic and a.ended_at is null
     order by a.at_desk desc, a.started_at;
end $$;
revoke all on function public.attendance_open(uuid) from public, anon;
grant execute on function public.attendance_open(uuid) to authenticated;

create or replace function public.desk_still_here(p_session uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype;
begin
  r := public.attendance_session_for_caller(p_session);
  if r.ended_at is not null then return; end if;
  update public.attendance_sessions set snoozed_until = now() + interval '30 minutes' where id = r.id;
end $$;
revoke all on function public.desk_still_here(uuid) from public, anon;
grant execute on function public.desk_still_here(uuid) to authenticated;

create or replace function public.desk_current(p_clinic uuid)
returns table(session_id uuid, staff_id uuid, name text, started_at timestamptz,
              scheduled_end_at timestamptz, snoozed_until timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  return query
    select a.id, a.staff_id, s.name, a.started_at, a.scheduled_end_at, a.snoozed_until
      from public.attendance_sessions a
      join public.clinic_staff s on s.id = a.staff_id
     where a.clinic_id = p_clinic and a.ended_at is null and a.at_desk
     limit 1;
end $$;
revoke all on function public.desk_current(uuid) from public, anon;
grant execute on function public.desk_current(uuid) to authenticated;

-- ---------- own login: marked in when the app opens during the day ----------
create or replace function public.record_self_presence(p_clinic uuid, p_scheduled_start timestamptz, p_scheduled_end timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_st uuid; v_tz text; v_day_start timestamptz;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then return; end if;
  select id into v_th from public.therapists where clinic_id = p_clinic and user_id = auth.uid() and active limit 1;
  if v_th is null then
    select id into v_st from public.clinic_staff where clinic_id = p_clinic and user_id = auth.uid() and active and not deleted limit 1;
  end if;
  if v_th is null and v_st is null then return; end if;
  select coalesce(timezone, 'Asia/Kolkata') into v_tz from public.clinics where id = p_clinic;
  v_day_start := (date_trunc('day', now() at time zone v_tz)) at time zone v_tz;
  if exists (select 1 from public.attendance_sessions a
              where a.clinic_id = p_clinic
                and (a.therapist_id = v_th or a.staff_id = v_st)
                and (a.ended_at is null or a.started_at >= v_day_start)) then
    return;
  end if;
  insert into public.attendance_sessions (clinic_id, therapist_id, staff_id, user_id, source,
    scheduled_start_at, scheduled_end_at)
  values (p_clinic, v_th, v_st, auth.uid(), 'login',
    public.attendance_sane_time(p_scheduled_start), public.attendance_sane_time(p_scheduled_end));
end $$;
revoke all on function public.record_self_presence(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.record_self_presence(uuid, timestamptz, timestamptz) to authenticated;

-- ---------- desk: ask for leave for someone, with their PIN ----------
-- The PIN-less request_leave_for stays until every device runs the app that calls this one.
create or replace function public.desk_request_leave(p_clinic uuid, p_therapist uuid, p_staff uuid, p_pin text,
  p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text; v_fd boolean; v_err text; v_id uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select o_name, o_front_desk into v_name, v_fd from public.desk_person(p_clinic, p_therapist, p_staff);
  v_err := public.desk_check_secret(p_clinic, p_therapist, p_staff, p_pin, false);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  v_id := public.request_leave_for(p_clinic, p_therapist, p_staff, p_type, p_start, p_end, p_days, p_reason);
  return jsonb_build_object('id', v_id);
end $$;
revoke all on function public.desk_request_leave(uuid, uuid, uuid, text, text, date, date, jsonb, text) from public, anon;
grant execute on function public.desk_request_leave(uuid, uuid, uuid, text, text, date, date, jsonb, text) to authenticated;

-- ---------- forgotten clock-outs ----------
-- Desk sessions past their last chance close at the scheduled end, marked for a check. Own-login
-- presence closes quietly at the scheduled end (nobody clocks out of an app). With no scheduled end,
-- either closes 12 hours after it started.
create or replace function public.attendance_auto_close()
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.attendance_sessions a
     set ended_at = a.scheduled_end_at, end_kind = 'auto', needs_check = true, at_desk = false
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

do $$ begin perform cron.unschedule('attendance-auto-close'); exception when others then null; end $$;
select cron.schedule('attendance-auto-close', '*/15 * * * *', 'select public.attendance_auto_close()');

-- ---------- deactivating a person closes their session (never raises: these tables sync) ----------
create or replace function public.attendance_close_on_deactivate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_table_name = 'therapists' then
      if old.active and not new.active then
        update public.attendance_sessions set ended_at = now(), end_kind = 'deactivated', at_desk = false
         where therapist_id = new.id and ended_at is null;
      end if;
    else
      if (old.active and not old.deleted) and (not new.active or new.deleted) then
        update public.attendance_sessions set ended_at = now(), end_kind = 'deactivated', at_desk = false
         where staff_id = new.id and ended_at is null;
      end if;
    end if;
  exception when others then
    null;
  end;
  return new;
end $$;
drop trigger if exists therapists_attendance_close on public.therapists;
create trigger therapists_attendance_close after update of active on public.therapists
  for each row execute function public.attendance_close_on_deactivate();
drop trigger if exists clinic_staff_attendance_close on public.clinic_staff;
create trigger clinic_staff_attendance_close after update of active, deleted on public.clinic_staff
  for each row execute function public.attendance_close_on_deactivate();
