-- HR Phase 2a-1: leave records (no balances).
--
--  * leave_requests (+ leave_request_events audit trail): server-only, written only through the RPCs below.
--  * therapist_leave_days: the approved days of TREATING therapists only (no type, no reason). Colleagues and the public
--    booking page read these; the app pulls them (pull-only, never written by a device).
--  * The caller works out which days count (scheduled working days, half days) with the shared domain helper and passes
--    them as p_days = [{"date": "2026-12-21", "part": "full"|"am"|"pm"}]; the server checks them against the range and
--    stores them, so working-day rules live in one place only.
--  * Nobody approves their own leave. An admin's own request approves itself through the same approve step and is logged.
--  * A manager's own request waits for an admin (hr_can_manage includes managers, but a manager is refused on their own row).

-- ---------- push category ----------
alter table public.user_push_preferences drop constraint if exists user_push_preferences_category_check;
alter table public.user_push_preferences add constraint user_push_preferences_category_check
  check (category = any (array['booking_request','appointment_changes','low_rating_feedback','hide_patient_names','hep_high_pain','payslip','leave']));

-- ---------- helper ----------
create or replace function public.hr_is_on(p_clinic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.clinic_has_hr_tier(p_clinic)
     and coalesce((select c.hr_enabled from public.clinics c where c.id = p_clinic), false);
$$;
grant execute on function public.hr_is_on(uuid) to authenticated;

-- ---------- tables ----------
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  therapist_id uuid references public.therapists(id) on delete cascade,
  staff_id uuid references public.clinic_staff(id) on delete cascade,
  leave_type text not null check (leave_type in ('casual','sick','earned','comp_off','unpaid')),
  start_date date not null,
  end_date date not null,
  days numeric(5,1) not null check (days > 0),
  day_list jsonb not null,
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn','cancelled')),
  requested_by uuid,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((therapist_id is not null) <> (staff_id is not null)),
  check (end_date >= start_date)
);
create index if not exists leave_requests_clinic_status_idx on public.leave_requests (clinic_id, status, start_date);
create index if not exists leave_requests_therapist_idx on public.leave_requests (therapist_id) where therapist_id is not null;
create index if not exists leave_requests_staff_idx on public.leave_requests (staff_id) where staff_id is not null;

create table if not exists public.leave_request_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.leave_requests(id) on delete cascade,
  clinic_id uuid not null,
  actor uuid,
  action text not null,
  note text,
  at timestamptz not null default now()
);
create index if not exists leave_request_events_request_idx on public.leave_request_events (request_id, at);

create table if not exists public.therapist_leave_days (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  therapist_id uuid not null references public.therapists(id) on delete cascade,
  request_id uuid references public.leave_requests(id) on delete cascade,
  leave_date date not null,
  half_day text not null default 'full' check (half_day in ('full','am','pm')),
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists therapist_leave_days_clinic_date_idx on public.therapist_leave_days (clinic_id, leave_date);
create index if not exists therapist_leave_days_updated_idx on public.therapist_leave_days (clinic_id, updated_at);

drop trigger if exists therapist_leave_days_tombstone on public.therapist_leave_days;
create trigger therapist_leave_days_tombstone after delete on public.therapist_leave_days
  for each row execute function public.record_sync_tombstone();

do $$
begin
  if not exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'therapist_leave_days'
  ) then
    alter publication supabase_realtime add table public.therapist_leave_days;
  end if;
end $$;

-- ---------- row-level security: reads only; every write goes through the RPCs ----------
alter table public.leave_requests enable row level security;
alter table public.leave_request_events enable row level security;
alter table public.therapist_leave_days enable row level security;

drop policy if exists leave_requests_select on public.leave_requests;
create policy leave_requests_select on public.leave_requests for select using (
  public.hr_can_manage(clinic_id)
  or (therapist_id is not null and public.is_own_therapist(clinic_id, therapist_id))
  or (staff_id is not null and public.is_own_staff(clinic_id, staff_id))
);

drop policy if exists leave_request_events_select on public.leave_request_events;
create policy leave_request_events_select on public.leave_request_events for select using (
  exists (select 1 from public.leave_requests r where r.id = request_id)
);

drop policy if exists therapist_leave_days_select on public.therapist_leave_days;
create policy therapist_leave_days_select on public.therapist_leave_days for select using (
  public.is_clinic_member(clinic_id)
);

-- ---------- internal helpers (not granted to clients) ----------
create or replace function public.leave_check_days(p_start date, p_end date, p_days jsonb)
returns numeric language plpgsql immutable as $$
declare
  d jsonb; total numeric := 0; dt date; part text; seen date[] := '{}';
begin
  if p_days is null or jsonb_typeof(p_days) <> 'array' or jsonb_array_length(p_days) = 0 then
    raise exception 'No leave days to record. Pick at least one working day.';
  end if;
  for d in select * from jsonb_array_elements(p_days) loop
    dt := (d ->> 'date')::date;
    part := coalesce(d ->> 'part', 'full');
    if dt is null or dt < p_start or dt > p_end then
      raise exception 'A leave day falls outside the dates asked for.';
    end if;
    if part not in ('full','am','pm') then raise exception 'Unknown part of day.'; end if;
    if part <> 'full' and p_start <> p_end then
      raise exception 'A half day is only for a single-day request.';
    end if;
    if dt = any (seen) then raise exception 'The same day is listed twice.'; end if;
    seen := seen || dt;
    total := total + case when part = 'full' then 1 else 0.5 end;
  end loop;
  return total;
end $$;

create or replace function public.leave_log_event(p_request uuid, p_action text, p_note text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.leave_request_events (request_id, clinic_id, actor, action, note)
  select id, clinic_id, auth.uid(), p_action, p_note from public.leave_requests where id = p_request;
$$;

create or replace function public.leave_write_days(p_request uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; d jsonb;
begin
  select * into r from public.leave_requests where id = p_request;
  if r.therapist_id is null then return; end if;
  update public.therapist_leave_days set deleted = true, updated_at = now() where request_id = p_request and not deleted;
  if r.status = 'approved' then
    for d in select * from jsonb_array_elements(r.day_list) loop
      insert into public.therapist_leave_days (clinic_id, therapist_id, request_id, leave_date, half_day)
      values (r.clinic_id, r.therapist_id, r.id, (d ->> 'date')::date, coalesce(d ->> 'part', 'full'));
    end loop;
  end if;
end $$;

create or replace function public.leave_is_own(p_request public.leave_requests)
returns boolean language sql stable security definer set search_path = public as $$
  select (p_request.therapist_id is not null and public.is_own_therapist(p_request.clinic_id, p_request.therapist_id))
      or (p_request.staff_id is not null and public.is_own_staff(p_request.clinic_id, p_request.staff_id));
$$;

-- ---------- RPCs ----------
-- A therapist asks for their own leave. An admin's own request approves itself (logged).
create or replace function public.request_leave(
  p_clinic uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_th uuid; v_total numeric; v_id uuid; v_status text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  select id into v_th from public.therapists where clinic_id = p_clinic and user_id = auth.uid() and active limit 1;
  if v_th is null then raise exception 'Only someone on the therapist roster can ask for leave here. Ask an admin or manager to log it.'; end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  v_status := case when public.is_clinic_admin(p_clinic) then 'approved' else 'pending' end;
  insert into public.leave_requests (clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, reason, status, requested_by, decided_by, decided_at)
  values (p_clinic, v_th, p_type, p_start, p_end, v_total, p_days, nullif(trim(p_reason), ''), v_status, auth.uid(),
          case when v_status = 'approved' then auth.uid() end, case when v_status = 'approved' then now() end)
  returning id into v_id;
  perform public.leave_log_event(v_id, 'requested');
  if v_status = 'approved' then
    perform public.leave_log_event(v_id, 'approved', 'Admin''s own leave, approved automatically');
    perform public.leave_write_days(v_id);
  end if;
  return v_id;
end $$;

-- An admin or manager logs leave for anyone (including people with no login). It is recorded as approved.
-- A manager cannot log leave for themselves (only an admin can approve it).
create or replace function public.log_leave(
  p_clinic uuid, p_therapist uuid, p_staff uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_total numeric; v_id uuid;
begin
  if auth.uid() is null or not public.hr_can_manage(p_clinic) then raise exception 'Not authorized.'; end if;
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null and not exists (select 1 from public.therapists where id = p_therapist and clinic_id = p_clinic) then
    raise exception 'That person is not on this clinic''s roster.';
  end if;
  if p_staff is not null and not exists (select 1 from public.clinic_staff where id = p_staff and clinic_id = p_clinic and not deleted) then
    raise exception 'That person is not on this clinic''s roster.';
  end if;
  if not public.is_clinic_admin(p_clinic) and (
       (p_therapist is not null and public.is_own_therapist(p_clinic, p_therapist))
    or (p_staff is not null and public.is_own_staff(p_clinic, p_staff))) then
    raise exception 'Only an admin can record your own leave.';
  end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  insert into public.leave_requests (clinic_id, therapist_id, staff_id, leave_type, start_date, end_date, days, day_list, reason, status, requested_by, decided_by, decided_at)
  values (p_clinic, p_therapist, p_staff, p_type, p_start, p_end, v_total, p_days, nullif(trim(p_reason), ''), 'approved', auth.uid(), auth.uid(), now())
  returning id into v_id;
  perform public.leave_log_event(v_id, 'logged');
  perform public.leave_write_days(v_id);
  return v_id;
end $$;

-- The requester changes a request that is still pending.
create or replace function public.edit_leave(
  p_request uuid, p_type text, p_start date, p_end date, p_days jsonb, p_reason text default null
) returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_total numeric;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.requested_by is distinct from auth.uid() then raise exception 'Not authorized.'; end if;
  if r.status <> 'pending' then raise exception 'Only a pending request can be edited.'; end if;
  v_total := public.leave_check_days(p_start, p_end, p_days);
  update public.leave_requests set leave_type = p_type, start_date = p_start, end_date = p_end, days = v_total,
    day_list = p_days, reason = nullif(trim(p_reason), ''), updated_at = now() where id = p_request;
  perform public.leave_log_event(p_request, 'edited');
end $$;

-- Approve or reject a pending request. Nobody decides their own (an admin's own approves itself when asked for).
create or replace function public.decide_leave(p_request uuid, p_approve boolean, p_note text default null)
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
  update public.leave_requests set status = case when p_approve then 'approved' else 'rejected' end,
    decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = p_request;
  perform public.leave_log_event(p_request, case when p_approve then 'approved' else 'rejected' end, nullif(trim(p_note), ''));
  perform public.leave_write_days(p_request);
end $$;

-- Withdraw (the requester, before the start date), cancel (admin/manager, not their own unless admin) or shorten
-- (admin/manager: keep the days up to p_new_end, which must be inside the range).
create or replace function public.end_leave(p_request uuid, p_action text, p_new_end date default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_requests%rowtype; v_kept jsonb; v_total numeric;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.status not in ('pending','approved') then raise exception 'This request is already closed.'; end if;
  if p_action = 'withdraw' then
    if r.requested_by is distinct from auth.uid() then raise exception 'Not authorized.'; end if;
    if r.start_date <= (now() at time zone coalesce((select timezone from public.clinics where id = r.clinic_id), 'Asia/Kolkata'))::date then
      raise exception 'Leave that has started cannot be withdrawn. Ask an admin or manager to shorten it.';
    end if;
    update public.leave_requests set status = 'withdrawn', updated_at = now() where id = p_request;
    perform public.leave_log_event(p_request, 'withdrawn');
  elsif p_action in ('cancel','shorten') then
    if auth.uid() is null or not public.hr_can_manage(r.clinic_id) then raise exception 'Not authorized.'; end if;
    if public.leave_is_own(r) and not public.is_clinic_admin(r.clinic_id) then
      raise exception 'You cannot change your own leave. Another admin or manager has to.';
    end if;
    if p_action = 'cancel' then
      update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = p_request;
      perform public.leave_log_event(p_request, 'cancelled');
    else
      if p_new_end is null or p_new_end < r.start_date or p_new_end >= r.end_date then
        raise exception 'Choose a new last day inside the leave.';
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

grant execute on function public.request_leave(uuid, text, date, date, jsonb, text) to authenticated;
grant execute on function public.log_leave(uuid, uuid, uuid, text, date, date, jsonb, text) to authenticated;
grant execute on function public.edit_leave(uuid, text, date, date, jsonb, text) to authenticated;
grant execute on function public.decide_leave(uuid, boolean, text) to authenticated;
grant execute on function public.end_leave(uuid, text, date) to authenticated;
revoke execute on function public.leave_log_event(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.leave_write_days(uuid) from public, anon, authenticated;
revoke execute on function public.leave_is_own(public.leave_requests) from public, anon, authenticated;
revoke execute on function public.leave_check_days(date, date, jsonb) from public, anon, authenticated;
