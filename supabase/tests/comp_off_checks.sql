-- Checks for comp-off: who may decide, the credit rules, the balance window, spending it on leave, and revoking.
-- Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic" (HR on); change the ids
-- in `cfg` for another (two admins each with a therapist row, and a front-desk login). Every row's `ok` must be true.
begin;

create temp table cfg as select
  '11111111-1111-4111-8111-111111111111'::uuid as clinic_id,
  '980076f9-9be0-426c-8b47-98e4024d2877'::uuid as person_user,   -- Dr Naveen Kumar, earns and spends the comp-off
  (select id from public.therapists where user_id = '980076f9-9be0-426c-8b47-98e4024d2877' and clinic_id = '11111111-1111-4111-8111-111111111111') as person_id,
  'a9c1320e-86b6-4e46-b518-a29a01f14665'::uuid as admin_user,    -- Prem Anand, decides
  'b5ece2ee-4269-4ec2-9df6-7c7ff75bea1e'::uuid as desk_user,     -- Reception, made a manager below
  (select id from public.therapists where user_id = 'b5ece2ee-4269-4ec2-9df6-7c7ff75bea1e' and clinic_id = '11111111-1111-4111-8111-111111111111') as desk_person_id,
  (select id from auth.users where id not in (select user_id from public.clinic_members) order by id limit 1) as outsider;

create temp table res (n serial, name text, expected text, got text, ok boolean);
create temp table ids (k text primary key, id uuid);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;

create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin
    execute p_sql;
    v_got := 'ok';
  exception when others then
    v_got := sqlerrm;
  end;
  insert into res (name, expected, got, ok)
    values (p_name, p_expected, v_got, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end);
end $$;

create function pg_temp.check_eq(p_name text, p_expected text, p_got text) returns void language sql as $$
  insert into res (name, expected, got, ok) values (p_name, p_expected, p_got, p_expected = p_got)
$$;

create function pg_temp.q(p_key text) returns uuid language sql as $$ select id from ids where k = p_key $$;

-- a finished day-off session for a therapist, started p_days_ago days ago, 4 hours long
create function pg_temp.session(p_key text, p_therapist uuid, p_days_ago int) returns void language plpgsql as $$
declare v_id uuid;
begin
  insert into public.attendance_sessions (clinic_id, therapist_id, user_id, source, clocked_by, ended_by, started_at, ended_at, end_kind)
  values ((select clinic_id from cfg), p_therapist, (select user_id from public.therapists where id = p_therapist), 'admin',
          (select admin_user from cfg), (select admin_user from cfg),
          date_trunc('hour', now()) - make_interval(days => p_days_ago), date_trunc('hour', now()) - make_interval(days => p_days_ago) + interval '4 hours', 'clock_out')
  returning id into v_id;
  update public.attendance_sessions set off_day = true, needs_check = false where id = v_id;
  insert into ids values (p_key, v_id);
end $$;

-- the first Monday and Tuesday after today, as text
create function pg_temp.d1() returns text language sql as $$ select (current_date + ((8 - extract(isodow from current_date)::int) % 7 + 7) )::text $$;
create function pg_temp.d2() returns text language sql as $$ select (pg_temp.d1()::date + 1)::text $$;
create function pg_temp.d3() returns text language sql as $$ select (pg_temp.d1()::date + 2)::text $$;

create function pg_temp.comp_off_leave(p_dates text[]) returns text language sql as $$
  select format($f$select public.request_leave((select clinic_id from cfg), 'comp_off', %L::date, %L::date,
    (select jsonb_agg(jsonb_build_object('date', d, 'part', 'full')) from unnest(%L::text[]) d))$f$, p_dates[1], p_dates[array_length(p_dates, 1)], p_dates)
$$;

-- clean slate
delete from public.leave_requests where therapist_id = (select person_id from cfg);
delete from public.comp_off_credits where therapist_id in ((select person_id from cfg), (select desk_person_id from cfg));
delete from public.attendance_sessions where therapist_id in ((select person_id from cfg), (select desk_person_id from cfg));
update public.therapists set track_attendance = true, active = true where id in ((select person_id from cfg), (select desk_person_id from cfg));

select pg_temp.session('s1', (select person_id from cfg), 4);
select pg_temp.session('s2', (select person_id from cfg), 3);
select pg_temp.session('s3', (select person_id from cfg), 2);
select pg_temp.session('own', (select desk_person_id from cfg), 5);

select pg_temp.check_eq('a finished day-off session is a candidate', 'true',
  (select public.comp_off_is_candidate(a)::text from public.attendance_sessions a where a.id = pg_temp.q('s1')));
update public.attendance_sessions set off_day = false where id = pg_temp.q('s2');
select pg_temp.check_eq('a session on a normal working day is not a candidate', 'false',
  (select public.comp_off_is_candidate(a)::text from public.attendance_sessions a where a.id = pg_temp.q('s2')));
update public.attendance_sessions set off_day = true where id = pg_temp.q('s2');

-- ---- deciding ----
select pg_temp.as_user((select outsider from cfg));
select pg_temp.attempt('someone outside the clinic cannot decide', 'Not authorized', $q$select public.comp_off_decide(pg_temp.q('s1'), true, 1.0, null)$q$);

select pg_temp.as_user((select admin_user from cfg));
select pg_temp.check_eq('an amount other than half or full is refused', 'Choose half a day or a full day.',
  (public.comp_off_decide(pg_temp.q('s1'), true, 0.75, null))->>'error');
select pg_temp.check_eq('approving gives an approved credit', 'approved', (public.comp_off_decide(pg_temp.q('s1'), true, 1.0, 'covered the camp'))->>'status');
select pg_temp.check_eq('the credit expires after the clinic''s expiry days', 'true',
  (select (k.expires_on = k.work_date + c.comp_off_expiry_days)::text from public.comp_off_credits k join public.clinics c on c.id = k.clinic_id where k.session_id = pg_temp.q('s1')));
select pg_temp.check_eq('a day cannot be decided twice', 'This day has already been decided.', (public.comp_off_decide(pg_temp.q('s1'), true, 1.0, null))->>'error');
select pg_temp.check_eq('declining answers declined', 'declined', (public.comp_off_decide(pg_temp.q('s2'), false, null, 'not eligible'))->>'status');
select pg_temp.check_eq('a declined credit has no amount', 'true',
  (select (k.amount is null)::text from public.comp_off_credits k where k.session_id = pg_temp.q('s2')));
select pg_temp.check_eq('a half-day credit is allowed', 'approved', (public.comp_off_decide(pg_temp.q('s3'), true, 0.5, null))->>'status');

-- a manager cannot decide their own
select pg_temp.as_user((select admin_user from cfg));
update public.clinic_members set role = 'manager' where user_id = (select desk_user from cfg) and clinic_id = (select clinic_id from cfg);
select pg_temp.as_user((select desk_user from cfg));
select pg_temp.check_eq('a manager cannot decide their own comp-off', 'Ask an admin to decide your own comp-off.',
  (public.comp_off_decide(pg_temp.q('own'), true, 1.0, null))->>'error');

-- ---- the balance ----
select pg_temp.as_user((select person_user from cfg));
select pg_temp.check_eq('1.5 days are available today (1 + 0.5)', '1.5',
  (select public.comp_off_available((select clinic_id from cfg), (select person_id from cfg), null, current_date, null)::float8::text));
select pg_temp.check_eq('nothing is available before the work day', '0',
  (select public.comp_off_available((select clinic_id from cfg), (select person_id from cfg), null, current_date - 30, null)::float8::text));

-- ---- spending it on leave ----
select pg_temp.attempt('asking for more days than are available is refused', 'You have 1.5 day',
  pg_temp.comp_off_leave(array[pg_temp.d1(), pg_temp.d2()]));
select pg_temp.attempt('one comp-off day is allowed', 'ok', pg_temp.comp_off_leave(array[pg_temp.d1()]));
select pg_temp.check_eq('after taking one day, 0.5 is left', '0.5',
  (select public.comp_off_available((select clinic_id from cfg), (select person_id from cfg), null, current_date, null)::float8::text));
select pg_temp.attempt('a second full day is refused with half a day left', 'You have 0.5 day', pg_temp.comp_off_leave(array[pg_temp.d2()]));

-- ---- revoking ----
select pg_temp.as_user((select admin_user from cfg));
select pg_temp.check_eq('a credit already spent on leave cannot be revoked', 'Part of this credit is already used on leave. Keep it, or cancel that leave first.',
  (public.comp_off_revoke((select id from public.comp_off_credits where session_id = pg_temp.q('s1')), null))->>'error');
select pg_temp.check_eq('an unused credit can be revoked', 'revoked',
  (public.comp_off_revoke((select id from public.comp_off_credits where session_id = pg_temp.q('s3')), 'a mistake'))->>'status');
select pg_temp.check_eq('revoking twice is refused', 'Only an approved credit can be revoked.',
  (public.comp_off_revoke((select id from public.comp_off_credits where session_id = pg_temp.q('s3')), null))->>'error');
select pg_temp.check_eq('a declined credit cannot be revoked', 'Only an approved credit can be revoked.',
  (public.comp_off_revoke((select id from public.comp_off_credits where session_id = pg_temp.q('s2')), null))->>'error');

do $$ begin raise exception 'RESULTS %', (select json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'got', case when ok then null else got end) order by n) from res); end $$;
rollback;
