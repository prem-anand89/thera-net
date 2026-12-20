-- Comp-off: revoke an unused credit, and flag a credit whose session was changed afterwards; plus one cheap count of
-- everything waiting on an admin / HR manager in attendance (the Team nav badge).
--
-- * status gains 'revoked' (the row stays, with who and when; the session cannot be decided again).
-- * review_needed: set by a trigger when the session behind an APPROVED credit has its times or day-off flag changed.
--   An admin then keeps the credit (clears the flag) or revokes it (only while none of it is used on leave).
-- * attendance_waiting(p_clinic): fix requests + sessions needing a check + visit mismatches (people on the roster) +
--   comp-off days to decide + credits to review. HR managers only.

alter table public.comp_off_credits add column if not exists review_needed boolean not null default false;
alter table public.comp_off_credits add column if not exists revoked_by uuid references auth.users(id) on delete set null;
alter table public.comp_off_credits add column if not exists revoked_at timestamptz;

alter table public.comp_off_credits drop constraint if exists comp_off_credits_status_check;
alter table public.comp_off_credits add constraint comp_off_credits_status_check check (status in ('approved', 'declined', 'revoked'));
alter table public.comp_off_credits drop constraint if exists comp_off_credits_check1;
alter table public.comp_off_credits add constraint comp_off_credits_check1
  check ((status in ('approved', 'revoked')) = (amount is not null and expires_on is not null));

-- ---------- flag a credit when its session changes (never raises) ----------
create or replace function public.comp_off_flag_review()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if (old.started_at, old.ended_at, old.off_day) is distinct from (new.started_at, new.ended_at, new.off_day) then
      update public.comp_off_credits k set review_needed = true
       where k.session_id = new.id and k.status = 'approved';
    end if;
  exception when others then
    null;
  end;
  return new;
end $$;
drop trigger if exists attendance_sessions_comp_off_flag on public.attendance_sessions;
create trigger attendance_sessions_comp_off_flag after update of started_at, ended_at, off_day on public.attendance_sessions
  for each row execute function public.comp_off_flag_review();

-- ---------- internal: may the caller decide / revoke / keep this credit ----------
-- Returns null when allowed, else the message to show. Same rules as comp_off_decide.
create or replace function public.comp_off_credit_gate(k public.comp_off_credits)
returns text language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(k.clinic_id) or not public.hr_can_manage(k.clinic_id) then
    raise exception 'Not authorized.';
  end if;
  if not public.is_clinic_admin(k.clinic_id) and (
       exists (select 1 from public.therapists t where t.id = k.therapist_id and t.user_id = auth.uid())
    or exists (select 1 from public.clinic_staff s where s.id = k.staff_id and s.user_id = auth.uid())) then
    return 'Ask an admin to change your own comp-off.';
  end if;
  return null;
end $$;
revoke all on function public.comp_off_credit_gate(public.comp_off_credits) from public, anon, authenticated;

-- ---------- revoke (HR managers): only a credit none of which is used ----------
create or replace function public.comp_off_revoke(p_credit uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k public.comp_off_credits%rowtype; v_msg text; a record; i int; v_left numeric; v_note text := nullif(trim(p_note), '');
begin
  select * into k from public.comp_off_credits where id = p_credit for update;
  if not found then raise exception 'Not authorized.'; end if;
  v_msg := public.comp_off_credit_gate(k);
  if v_msg is not null then return jsonb_build_object('error', v_msg); end if;
  if k.status <> 'approved' then return jsonb_build_object('error', 'Only an approved credit can be revoked.'); end if;
  if v_note is not null and length(v_note) > 500 then return jsonb_build_object('error', 'Keep the note under 500 characters.'); end if;
  -- one comp-off change per person at a time (the same lock the leave check takes)
  perform pg_advisory_xact_lock(hashtextextended('comp_off:' || coalesce(k.therapist_id, k.staff_id)::text, 0));
  select * into a from public.comp_off_allocate(k.clinic_id, k.therapist_id, k.staff_id, null, null);
  for i in 1 .. coalesce(array_length(a.o_ids, 1), 0) loop
    if a.o_ids[i] = k.id then v_left := a.o_left[i]; end if;
  end loop;
  if coalesce(v_left, 0) < k.amount then
    return jsonb_build_object('error', 'Part of this credit is already used on leave. Keep it, or cancel that leave first.');
  end if;
  update public.comp_off_credits set status = 'revoked', review_needed = false, revoked_by = auth.uid(), revoked_at = now(),
         note = coalesce(v_note, note)
   where id = k.id;
  return jsonb_build_object('credit_id', k.id, 'status', 'revoked');
end $$;
revoke all on function public.comp_off_revoke(uuid, text) from public, anon;
grant execute on function public.comp_off_revoke(uuid, text) to authenticated;

-- ---------- keep (HR managers): clears the "session changed" flag ----------
create or replace function public.comp_off_keep(p_credit uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k public.comp_off_credits%rowtype; v_msg text;
begin
  select * into k from public.comp_off_credits where id = p_credit for update;
  if not found then raise exception 'Not authorized.'; end if;
  v_msg := public.comp_off_credit_gate(k);
  if v_msg is not null then return jsonb_build_object('error', v_msg); end if;
  update public.comp_off_credits set review_needed = false where id = k.id;
  return jsonb_build_object('credit_id', k.id);
end $$;
revoke all on function public.comp_off_keep(uuid) from public, anon;
grant execute on function public.comp_off_keep(uuid) to authenticated;

-- ---------- the credits to review (HR managers) ----------
create or replace function public.comp_off_review_list(p_clinic uuid)
returns table(credit_id uuid, kind text, person_id uuid, name text, work_date date, amount numeric, remaining numeric,
              started_at timestamptz, ended_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare k record; a record; i int; v_left numeric;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  for k in
    select c.*, s.started_at as s_start, s.ended_at as s_end
      from public.comp_off_credits c
      left join public.attendance_sessions s on s.id = c.session_id
     where c.clinic_id = p_clinic and c.status = 'approved' and c.review_needed
     order by c.work_date desc
  loop
    select * into a from public.comp_off_allocate(p_clinic, k.therapist_id, k.staff_id, null, null);
    v_left := 0;
    for i in 1 .. coalesce(array_length(a.o_ids, 1), 0) loop
      if a.o_ids[i] = k.id then v_left := a.o_left[i]; end if;
    end loop;
    credit_id := k.id;
    kind := case when k.therapist_id is not null then 'therapist' else 'staff' end;
    person_id := coalesce(k.therapist_id, k.staff_id);
    name := coalesce((select t.name from public.therapists t where t.id = k.therapist_id),
                     (select st.name from public.clinic_staff st where st.id = k.staff_id), k.person_name);
    work_date := k.work_date; amount := k.amount; remaining := v_left; started_at := k.s_start; ended_at := k.s_end;
    return next;
  end loop;
end $$;
revoke all on function public.comp_off_review_list(uuid) from public, anon;
grant execute on function public.comp_off_review_list(uuid) to authenticated;

-- ---------- the person's credits now carry review_needed (and show a revoked one) ----------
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
           'review_needed', k.review_needed,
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

-- ---------- one count of everything waiting (HR managers) ----------
create or replace function public.attendance_waiting(p_clinic uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_fix int; v_check int; v_mm int; v_comp int; v_review int;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  select count(*) into v_fix from public.attendance_fix_requests_open(p_clinic);
  select count(*) into v_check from public.attendance_needs_check(p_clinic, 60);
  select count(*) into v_mm from public.attendance_mismatches(p_clinic, null, null) m
    join public.therapists t on t.id = m.therapist_id and t.active;
  select count(*) into v_comp from public.comp_off_candidates(p_clinic);
  select count(*) into v_review from public.comp_off_credits k
   where k.clinic_id = p_clinic and k.status = 'approved' and k.review_needed;
  return jsonb_build_object('fix_requests', v_fix, 'needs_check', v_check, 'mismatches', v_mm,
                            'comp_off', v_comp, 'comp_off_review', v_review,
                            'total', v_fix + v_check + v_mm + v_comp + v_review);
end $$;
revoke all on function public.attendance_waiting(uuid) from public, anon;
grant execute on function public.attendance_waiting(uuid) to authenticated;
