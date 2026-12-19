-- Attendance Decision 18 (2026-12-19): comp-off credits, balance and the Comp-off leave type.
--   * Earning: an admin or HR manager approves a credit of 0.5 or 1 day for ONE closed off_day session with
--     needs_check = false, of a tracked person, started in the last 120 days. Candidates are derived from
--     attendance_sessions, never stored; a decision (approved or declined) is one row per session.
--   * A manager cannot decide their own session; an admin can (same rule as Fix times).
--   * Expiry: clinics.comp_off_expiry_days (default 90) after the work day, fixed when the credit is approved.
--     Expired credits stay in the history.
--   * Using it: a normal leave request with leave_type 'comp_off' (already in the leave_requests check). Every
--     create or change of a comp-off request (request_leave, request_leave_for, desk_request_leave, log_leave,
--     edit_leave) goes through the trigger leave_requests_comp_off, which calls ONE helper, comp_off_check. A
--     pending or approved comp-off request holds the balance; rejected / withdrawn / cancelled frees it.
--     leave_requests is server-only (never synced), so this trigger may raise.
--   * Balance: credits are matched to comp-off leave days in date order, each day taking the credit that expires
--     first among those valid on it (work_date <= day <= expires_on); half days count 0.5.
--   * Time off only: no payout, no money.
--   * Dates are clinic days in the clinic's time zone. Reads never show one person's credits to another
--     non-manager.

-- ---------- clinic setting ----------
alter table public.clinics
  add column if not exists comp_off_expiry_days int not null default 90
    check (comp_off_expiry_days between 1 and 365);

-- ---------- credits ----------
create table if not exists public.comp_off_credits (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics(id) on delete cascade,
  therapist_id uuid references public.therapists(id) on delete set null,
  staff_id     uuid references public.clinic_staff(id) on delete set null,
  person_name  text,
  session_id   uuid unique references public.attendance_sessions(id) on delete set null,
  work_date    date not null,
  amount       numeric(3,1) check (amount is null or amount in (0.5, 1.0)),
  status       text not null check (status in ('approved', 'declined')),
  note         text check (note is null or length(note) <= 500),
  decided_by   uuid references auth.users(id) on delete set null,
  decided_at   timestamptz not null default now(),
  expires_on   date,
  check (num_nonnulls(therapist_id, staff_id) <= 1),
  check ((status = 'approved') = (amount is not null and expires_on is not null))
);
create index if not exists comp_off_credits_therapist_idx on public.comp_off_credits (therapist_id) where therapist_id is not null;
create index if not exists comp_off_credits_staff_idx on public.comp_off_credits (staff_id) where staff_id is not null;
create index if not exists comp_off_credits_clinic_idx on public.comp_off_credits (clinic_id, work_date);
alter table public.comp_off_credits enable row level security;
revoke all on public.comp_off_credits from public, anon, authenticated;

-- ---------- internal: the clinic day of an instant ----------
create or replace function public.comp_off_today(p_clinic uuid)
returns date language sql stable security definer set search_path = public as $$
  select (now() at time zone c.timezone)::date from public.clinics c where c.id = p_clinic;
$$;
revoke all on function public.comp_off_today(uuid) from public, anon, authenticated;

-- ---------- internal: match credits to comp-off leave days ----------
-- Uses = the person's pending/approved comp-off leave days (other than p_exclude) plus p_extra (a day_list).
-- Days in date order; each takes from the valid credit that expires first. o_short > 0 means not enough.
create or replace function public.comp_off_allocate(p_clinic uuid, p_therapist uuid, p_staff uuid,
                                                    p_exclude uuid, p_extra jsonb,
                                                    out o_ids uuid[], out o_work date[], out o_exp date[],
                                                    out o_left numeric[], out o_short numeric)
returns record language plpgsql stable security definer set search_path = public as $$
declare
  u record; i int; v_need numeric; v_take numeric;
begin
  o_short := 0;
  select coalesce(array_agg(c.id order by c.expires_on, c.work_date, c.id), '{}'),
         coalesce(array_agg(c.work_date order by c.expires_on, c.work_date, c.id), '{}'),
         coalesce(array_agg(c.expires_on order by c.expires_on, c.work_date, c.id), '{}'),
         coalesce(array_agg(c.amount order by c.expires_on, c.work_date, c.id), '{}')
    into o_ids, o_work, o_exp, o_left
    from public.comp_off_credits c
   where c.clinic_id = p_clinic and c.status = 'approved'
     and ((p_therapist is not null and c.therapist_id = p_therapist) or (p_staff is not null and c.staff_id = p_staff));

  for u in
    select x.d, x.amt from (
      select (e ->> 'date')::date as d, case when coalesce(e ->> 'part', 'full') = 'full' then 1.0 else 0.5 end as amt
        from public.leave_requests r cross join lateral jsonb_array_elements(r.day_list) e
       where r.clinic_id = p_clinic and r.leave_type = 'comp_off' and r.status in ('pending', 'approved')
         and r.id is distinct from p_exclude
         and ((p_therapist is not null and r.therapist_id = p_therapist) or (p_staff is not null and r.staff_id = p_staff))
      union all
      select (e ->> 'date')::date, case when coalesce(e ->> 'part', 'full') = 'full' then 1.0 else 0.5 end
        from jsonb_array_elements(case when jsonb_typeof(p_extra) = 'array' then p_extra else '[]'::jsonb end) e
    ) x order by x.d
  loop
    v_need := u.amt;
    for i in 1 .. coalesce(array_length(o_ids, 1), 0) loop
      exit when v_need <= 0;
      if o_left[i] > 0 and o_work[i] <= u.d and u.d <= o_exp[i] then
        v_take := least(o_left[i], v_need);
        o_left[i] := o_left[i] - v_take;
        v_need := v_need - v_take;
      end if;
    end loop;
    o_short := o_short + v_need;
  end loop;
end $$;
revoke all on function public.comp_off_allocate(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;

-- The comp-off a person has free on p_day (credits valid that day, after every other comp-off leave day).
create or replace function public.comp_off_available(p_clinic uuid, p_therapist uuid, p_staff uuid,
                                                     p_day date, p_exclude_request uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare a record; v numeric := 0; i int;
begin
  select * into a from public.comp_off_allocate(p_clinic, p_therapist, p_staff, p_exclude_request, null);
  for i in 1 .. coalesce(array_length(a.o_ids, 1), 0) loop
    if a.o_work[i] <= p_day and p_day <= a.o_exp[i] then v := v + a.o_left[i]; end if;
  end loop;
  return v;
end $$;
revoke all on function public.comp_off_available(uuid, uuid, uuid, date, uuid) from public, anon, authenticated;

-- THE balance check for a comp-off request (one place). Raises the message to show.
create or replace function public.comp_off_check(p_clinic uuid, p_therapist uuid, p_staff uuid,
                                                 p_days jsonb, p_exclude_request uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_short numeric; v_first date; v_avail numeric;
begin
  -- one comp-off change per person at a time, so two requests cannot both take the last day
  perform pg_advisory_xact_lock(hashtextextended('comp_off:' || coalesce(p_therapist, p_staff)::text, 0));
  select o_short into v_short from public.comp_off_allocate(p_clinic, p_therapist, p_staff, p_exclude_request, p_days);
  if v_short > 0 then
    select min((e ->> 'date')::date) into v_first from jsonb_array_elements(p_days) e;
    v_avail := public.comp_off_available(p_clinic, p_therapist, p_staff, v_first, p_exclude_request);
    raise exception 'Not enough comp-off. You have % day(s) available.', trim_scale(v_avail);
  end if;
end $$;
revoke all on function public.comp_off_check(uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated;

create or replace function public.leave_requests_comp_off()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.leave_type = 'comp_off' and new.status in ('pending', 'approved') then
    if tg_op = 'INSERT'
       or old.leave_type is distinct from 'comp_off'
       or old.status not in ('pending', 'approved')
       or exists (select 1 from jsonb_array_elements(new.day_list) n       -- shortening never needs a check
                   where not exists (select 1 from jsonb_array_elements(old.day_list) o
                                      where o ->> 'date' = n ->> 'date'
                                        and coalesce(o ->> 'part', 'full') = coalesce(n ->> 'part', 'full'))) then
      perform public.comp_off_check(new.clinic_id, new.therapist_id, new.staff_id, new.day_list, new.id);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.leave_requests_comp_off() from public, anon, authenticated;
drop trigger if exists leave_requests_comp_off on public.leave_requests;
create trigger leave_requests_comp_off before insert or update of leave_type, day_list, status
  on public.leave_requests for each row execute function public.leave_requests_comp_off();

-- ---------- internal: is this session a candidate now ----------
create or replace function public.comp_off_is_candidate(a public.attendance_sessions)
returns boolean language sql stable security definer set search_path = public as $$
  select a.ended_at is not null and a.off_day and not a.needs_check
     and num_nonnulls(a.therapist_id, a.staff_id) = 1
     and public.attendance_tracked(a.clinic_id, a.therapist_id, a.staff_id)
     and (a.started_at at time zone c.timezone)::date >= (now() at time zone c.timezone)::date - 120
     and not exists (select 1 from public.comp_off_credits k where k.session_id = a.id)
    from public.clinics c where c.id = a.clinic_id;
$$;
revoke all on function public.comp_off_is_candidate(public.attendance_sessions) from public, anon, authenticated;

-- ---------- candidates (HR managers) ----------
create or replace function public.comp_off_candidates(p_clinic uuid)
returns table(session_id uuid, kind text, person_id uuid, name text, work_date date, hours numeric,
              started_at timestamptz, ended_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_tz text;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select c.timezone into v_tz from public.clinics c where c.id = p_clinic;
  return query
    select a.id,
           case when a.therapist_id is not null then 'therapist' else 'staff' end,
           coalesce(a.therapist_id, a.staff_id),
           coalesce(t.name, s.name, a.person_name),
           (a.started_at at time zone v_tz)::date,
           round(extract(epoch from (a.ended_at - a.started_at)) / 3600.0, 2),
           a.started_at, a.ended_at
      from public.attendance_sessions a
      left join public.therapists t on t.id = a.therapist_id
      left join public.clinic_staff s on s.id = a.staff_id
     where a.clinic_id = p_clinic
       and a.off_day and a.ended_at is not null and not a.needs_check
       and a.started_at >= now() - interval '122 days'
       and public.comp_off_is_candidate(a)
     order by a.started_at desc;
end $$;
revoke all on function public.comp_off_candidates(uuid) from public, anon;
grant execute on function public.comp_off_candidates(uuid) to authenticated;

-- ---------- decide (HR managers) ----------
-- Returns {credit_id, status, expires_on} or {error}. Only a wrong caller is raised ('Not authorized.').
create or replace function public.comp_off_decide(p_session uuid, p_approve boolean, p_amount numeric, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.attendance_sessions%rowtype; v_tz text; v_days int; v_work date; v_note text := nullif(trim(p_note), '');
  v_id uuid; v_exp date;
begin
  select * into a from public.attendance_sessions where id = p_session for update;
  if not found then raise exception 'Not authorized.'; end if;
  if auth.uid() is null or not public.hr_is_on(a.clinic_id) or not public.hr_can_manage(a.clinic_id) then
    raise exception 'Not authorized.';
  end if;
  if exists (select 1 from public.comp_off_credits k where k.session_id = a.id) then
    return jsonb_build_object('error', 'This day has already been decided.');
  end if;
  if not public.is_clinic_admin(a.clinic_id) and (
       a.user_id = auth.uid()
    or exists (select 1 from public.therapists t where t.id = a.therapist_id and t.user_id = auth.uid())
    or exists (select 1 from public.clinic_staff s where s.id = a.staff_id and s.user_id = auth.uid())) then
    return jsonb_build_object('error', 'Ask an admin to decide your own comp-off.');
  end if;
  if not public.comp_off_is_candidate(a) then
    return jsonb_build_object('error', 'This session cannot earn comp-off.');
  end if;
  if p_approve is null then return jsonb_build_object('error', 'Choose approve or decline.'); end if;
  if p_approve and (p_amount is null or p_amount not in (0.5, 1.0)) then
    return jsonb_build_object('error', 'Choose half a day or a full day.');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('error', 'Keep the note under 500 characters.');
  end if;
  select c.timezone, c.comp_off_expiry_days into v_tz, v_days from public.clinics c where c.id = a.clinic_id;
  v_work := (a.started_at at time zone v_tz)::date;
  v_exp := case when p_approve then v_work + v_days end;
  insert into public.comp_off_credits (clinic_id, therapist_id, staff_id, person_name, session_id, work_date,
                                       amount, status, note, decided_by, expires_on)
  values (a.clinic_id, a.therapist_id, a.staff_id,
          coalesce((select t.name from public.therapists t where t.id = a.therapist_id),
                   (select s.name from public.clinic_staff s where s.id = a.staff_id), a.person_name),
          a.id, v_work, case when p_approve then p_amount end,
          case when p_approve then 'approved' else 'declined' end, v_note, auth.uid(), v_exp)
  on conflict (session_id) do nothing
  returning id into v_id;
  if v_id is null then return jsonb_build_object('error', 'This day has already been decided.'); end if;
  return jsonb_build_object('credit_id', v_id, 'status', case when p_approve then 'approved' else 'declined' end,
                            'expires_on', v_exp);
end $$;
revoke all on function public.comp_off_decide(uuid, boolean, numeric, text) from public, anon;
grant execute on function public.comp_off_decide(uuid, boolean, numeric, text) to authenticated;

-- ---------- internal: one person's balance + ledger ----------
-- {available, expiring_next: {date, amount} | null, credits: [...], uses: [...]}; p_since null = all history.
create or replace function public.comp_off_person_summary(p_clinic uuid, p_therapist uuid, p_staff uuid, p_since date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare a record; v_today date := public.comp_off_today(p_clinic); v_avail numeric := 0; v_next date; v_next_amt numeric := 0;
        i int; v_credits jsonb; v_uses jsonb; v_left jsonb := '{}';
begin
  select * into a from public.comp_off_allocate(p_clinic, p_therapist, p_staff, null, null);
  for i in 1 .. coalesce(array_length(a.o_ids, 1), 0) loop
    v_left := v_left || jsonb_build_object(a.o_ids[i]::text, a.o_left[i]);
    if a.o_left[i] > 0 and a.o_work[i] <= v_today and v_today <= a.o_exp[i] then
      v_avail := v_avail + a.o_left[i];
      if v_next is null or a.o_exp[i] < v_next then v_next := a.o_exp[i]; v_next_amt := 0; end if;
      if a.o_exp[i] = v_next then v_next_amt := v_next_amt + a.o_left[i]; end if;
    end if;
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', k.id, 'session_id', k.session_id, 'work_date', k.work_date, 'status', k.status,
           'amount', k.amount, 'remaining', coalesce((v_left ->> k.id::text)::numeric, 0),
           'expires_on', k.expires_on, 'expired', k.status = 'approved' and k.expires_on < v_today,
           'note', k.note, 'decided_by_name', public.attendance_user_name(p_clinic, k.decided_by),
           'decided_at', k.decided_at) order by k.work_date desc, k.decided_at desc), '[]')
    into v_credits
    from public.comp_off_credits k
   where k.clinic_id = p_clinic
     and ((p_therapist is not null and k.therapist_id = p_therapist) or (p_staff is not null and k.staff_id = p_staff))
     and (p_since is null or k.work_date >= p_since);

  select coalesce(jsonb_agg(jsonb_build_object(
           'request_id', r.id, 'status', r.status, 'start_date', r.start_date, 'end_date', r.end_date,
           'days', r.days, 'day_list', r.day_list, 'created_at', r.created_at) order by r.start_date desc), '[]')
    into v_uses
    from public.leave_requests r
   where r.clinic_id = p_clinic and r.leave_type = 'comp_off'
     and ((p_therapist is not null and r.therapist_id = p_therapist) or (p_staff is not null and r.staff_id = p_staff))
     and (p_since is null or r.end_date >= p_since);

  return jsonb_build_object(
    'available', v_avail,
    'expiring_next', case when v_next is null then null else jsonb_build_object('date', v_next, 'amount', v_next_amt) end,
    'credits', v_credits, 'uses', v_uses);
end $$;
revoke all on function public.comp_off_person_summary(uuid, uuid, uuid, date) from public, anon, authenticated;

-- ---------- balances (HR managers): everyone with an approved credit ----------
create or replace function public.comp_off_balances(p_clinic uuid)
returns table(kind text, person_id uuid, name text, available numeric, expiring_on date, expiring_amount numeric)
language plpgsql stable security definer set search_path = public as $$
declare p record; j jsonb;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  for p in
    select distinct k.therapist_id as th, k.staff_id as st, coalesce(t.name, s.name) as nm
      from public.comp_off_credits k
      left join public.therapists t on t.id = k.therapist_id
      left join public.clinic_staff s on s.id = k.staff_id
     where k.clinic_id = p_clinic and k.status = 'approved' and num_nonnulls(k.therapist_id, k.staff_id) = 1
  loop
    j := public.comp_off_person_summary(p_clinic, p.th, p.st, 'infinity'::date);  -- empty lists; only the balance is used
    kind := case when p.th is not null then 'therapist' else 'staff' end;
    person_id := coalesce(p.th, p.st);
    name := p.nm;
    available := (j ->> 'available')::numeric;
    expiring_on := (j -> 'expiring_next' ->> 'date')::date;
    expiring_amount := (j -> 'expiring_next' ->> 'amount')::numeric;
    return next;
  end loop;
end $$;
revoke all on function public.comp_off_balances(uuid) from public, anon;
grant execute on function public.comp_off_balances(uuid) to authenticated;

-- ---------- my comp-off (own login): balance + the last 12 months ----------
create or replace function public.my_comp_off(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_th uuid; v_st uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then
    return jsonb_build_object('available', 0, 'expiring_next', null, 'credits', '[]'::jsonb, 'uses', '[]'::jsonb);
  end if;
  return public.comp_off_person_summary(p_clinic, v_th, v_st, public.comp_off_today(p_clinic) - 365);
end $$;
revoke all on function public.my_comp_off(uuid) from public, anon;
grant execute on function public.my_comp_off(uuid) to authenticated;

-- ---------- one person's ledger (HR managers, or that person) ----------
create or replace function public.comp_off_ledger(p_clinic uuid, p_therapist uuid, p_staff uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) then raise exception 'Not authorized.'; end if;
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if not public.hr_can_manage(p_clinic)
     and not (p_therapist is not null and public.is_own_therapist(p_clinic, p_therapist))
     and not (p_staff is not null and public.is_own_staff(p_clinic, p_staff)) then
    raise exception 'Not authorized.';
  end if;
  return public.comp_off_person_summary(p_clinic, p_therapist, p_staff, null);
end $$;
revoke all on function public.comp_off_ledger(uuid, uuid, uuid) from public, anon;
grant execute on function public.comp_off_ledger(uuid, uuid, uuid) to authenticated;
