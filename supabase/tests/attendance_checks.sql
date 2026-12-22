-- Checks for attendance: the tracking switch, clocking in and out, undo, time rules, admin add/fix, and the
-- "ask for a fix" flow. Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic"
-- (HR on); change the ids in `cfg` for another (two admins, each with a therapist row). Every row's `ok` must be true.
begin;

create temp table cfg as select
  '11111111-1111-4111-8111-111111111111'::uuid as clinic_id,
  '980076f9-9be0-426c-8b47-98e4024d2877'::uuid as person_user,   -- Dr Naveen Kumar (the person being clocked)
  (select id from public.therapists where user_id = '980076f9-9be0-426c-8b47-98e4024d2877' and clinic_id = '11111111-1111-4111-8111-111111111111') as person_id,
  'a9c1320e-86b6-4e46-b518-a29a01f14665'::uuid as admin_user,    -- Prem Anand (another admin)
  (select id from auth.users where id not in (select user_id from public.clinic_members) order by id limit 1) as outsider;

create temp table res (n serial, name text, expected text, got text, ok boolean);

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

-- a clean slate for the person: no sessions, tracking on
delete from public.attendance_sessions where therapist_id = (select person_id from cfg);
update public.therapists set track_attendance = true where id = (select person_id from cfg);

-- the session the person has now (latest start)
create function pg_temp.sess() returns uuid language sql as $$
  select id from public.attendance_sessions where therapist_id = (select person_id from cfg) order by started_at desc limit 1
$$;

-- ---- the tracking switch ----
update public.therapists set track_attendance = null where id = (select person_id from cfg);
select pg_temp.check_eq('an admin login is not tracked by default', 'false',
  public.attendance_tracked((select clinic_id from cfg), (select person_id from cfg), null)::text);
update public.therapists set track_attendance = true where id = (select person_id from cfg);
select pg_temp.check_eq('switched on explicitly, the admin login is tracked', 'true',
  public.attendance_tracked((select clinic_id from cfg), (select person_id from cfg), null)::text);

select pg_temp.as_user((select person_user from cfg));
update public.therapists set track_attendance = false where id = (select person_id from cfg);
select pg_temp.check_eq('when not tracked, clocking in says so', 'Your clinic does not track your attendance.',
  (public.self_clock_in((select clinic_id from cfg), null, null))->>'error');
update public.therapists set track_attendance = true where id = (select person_id from cfg);

-- ---- clock in and out ----
select pg_temp.attempt('clocking in works', 'ok', $q$select public.self_clock_in((select clinic_id from cfg), null, null)$q$);
select pg_temp.check_eq('one open session after clocking in', '1',
  (select count(*)::text from public.attendance_sessions where therapist_id = (select person_id from cfg) and ended_at is null));
select pg_temp.attempt('clocking in again hands back the same session', 'ok', $q$select public.self_clock_in((select clinic_id from cfg), null, null)$q$);
select pg_temp.check_eq('still one open session after a second tap', '1',
  (select count(*)::text from public.attendance_sessions where therapist_id = (select person_id from cfg) and ended_at is null));
select pg_temp.attempt('clock out must be now or the scheduled end', 'Choose now or the scheduled end', $q$select public.self_clock_out((select clinic_id from cfg), 'later')$q$);
select pg_temp.attempt('clocking out works', 'ok', $q$select public.self_clock_out((select clinic_id from cfg), 'now')$q$);
select pg_temp.check_eq('no open session after clocking out', '0',
  (select count(*)::text from public.attendance_sessions where therapist_id = (select person_id from cfg) and ended_at is null));
select pg_temp.attempt('clocking out when not clocked in is harmless', 'ok', $q$select public.self_clock_out((select clinic_id from cfg), 'now')$q$);

-- ---- undo ----
select pg_temp.check_eq('undo within two minutes reopens the session', 'true',
  ((public.self_undo_clock_out((select clinic_id from cfg))) ? 'session_id')::text);
select pg_temp.check_eq('the undone session is open again', '1',
  (select count(*)::text from public.attendance_sessions where therapist_id = (select person_id from cfg) and ended_at is null));
select public.self_clock_out((select clinic_id from cfg), 'now');
update public.attendance_sessions set ended_at = now() - interval '10 minutes', started_at = now() - interval '3 hours' where id = pg_temp.sess();
select pg_temp.check_eq('undo after two minutes is too late', 'Too late to undo. Clock in again.',
  (public.self_undo_clock_out((select clinic_id from cfg)))->>'error');

-- ---- the time rules ----
select pg_temp.attempt('a start in the future is refused', 'cannot be in the future', $q$select public.attendance_check_times(now() + interval '1 hour', null)$q$);
select pg_temp.attempt('an end before the start is refused', 'must be after the start', $q$select public.attendance_check_times(now() - interval '2 hours', now() - interval '3 hours')$q$);
select pg_temp.attempt('a session over 24 hours is refused', 'at most 24 hours', $q$select public.attendance_check_times(now() - interval '40 hours', now() - interval '1 hour')$q$);
select pg_temp.attempt('anything over 120 days old is refused', 'last 120 days', $q$select public.attendance_check_times(now() - interval '130 days', now() - interval '130 days' + interval '2 hours')$q$);
select pg_temp.attempt('a normal past session passes', 'ok', $q$select public.attendance_check_times(now() - interval '5 hours', now() - interval '4 hours')$q$);

-- ---- an admin adds and fixes someone else's times ----
delete from public.attendance_sessions where therapist_id = (select person_id from cfg);
select pg_temp.as_user((select admin_user from cfg));
select pg_temp.attempt('adding a past session needs a reason', 'Give a reason', $q$select public.attendance_add_session((select clinic_id from cfg), (select person_id from cfg), null, now() - interval '30 hours', now() - interval '26 hours', '')$q$);
select pg_temp.attempt('an admin can add a past session with a reason', 'ok', $q$select public.attendance_add_session((select clinic_id from cfg), (select person_id from cfg), null, now() - interval '30 hours', now() - interval '26 hours', 'forgot to clock in')$q$);
select pg_temp.attempt('a session that overlaps another is refused', 'overlaps another session', $q$select public.attendance_add_session((select clinic_id from cfg), (select person_id from cfg), null, now() - interval '28 hours', now() - interval '25 hours', 'again')$q$);
select pg_temp.check_eq('the added session is recorded as an admin add', 'admin',
  (select source from public.attendance_sessions where id = pg_temp.sess()));
select pg_temp.attempt('fixing a time needs a reason', 'Give a reason', $q$select public.attendance_fix_session(pg_temp.sess(), now() - interval '30 hours', now() - interval '25 hours', '')$q$);
select pg_temp.attempt('an admin can fix the end time with a reason', 'ok', $q$select public.attendance_fix_session(pg_temp.sess(), now() - interval '30 hours', now() - interval '25 hours', 'left later')$q$);
select pg_temp.check_eq('every change leaves an edit record', '2', (select count(*)::text from public.attendance_edits where session_id = pg_temp.sess()));

-- ---- the person asks for a fix; an admin answers ----
select pg_temp.as_user((select person_user from cfg));
select pg_temp.attempt('asking for a fix with nothing changed is refused', 'Change the start or the end first',
  $q$select public.self_request_fix((select clinic_id from cfg), pg_temp.sess(), (select started_at from public.attendance_sessions where id = pg_temp.sess()), (select ended_at from public.attendance_sessions where id = pg_temp.sess()), 'x')$q$);
select pg_temp.attempt('asking for a fix needs a reason', 'Say what happened',
  $q$select public.self_request_fix((select clinic_id from cfg), pg_temp.sess(), now() - interval '30 hours', now() - interval '24 hours', '')$q$);
select pg_temp.attempt('asking for a fix works', 'ok',
  $q$select public.self_request_fix((select clinic_id from cfg), pg_temp.sess(), now() - interval '30 hours', now() - interval '24 hours', 'I stayed on')$q$);
select pg_temp.attempt('a second request for the same session is refused', 'already asked for a fix',
  $q$select public.self_request_fix((select clinic_id from cfg), pg_temp.sess(), now() - interval '30 hours', now() - interval '23 hours', 'again')$q$);

select pg_temp.as_user((select outsider from cfg));
select pg_temp.attempt('someone outside the clinic cannot answer a fix request', 'Not authorized',
  $q$select public.attendance_decide_fix((select id from public.attendance_fix_requests where session_id = pg_temp.sess() limit 1), true)$q$);

select pg_temp.as_user((select admin_user from cfg));
select pg_temp.attempt('an admin accepting applies the change', 'ok',
  $q$select public.attendance_decide_fix((select id from public.attendance_fix_requests where session_id = pg_temp.sess() limit 1), true)$q$);
select pg_temp.attempt('answering twice is refused', 'already been answered',
  $q$select public.attendance_decide_fix((select id from public.attendance_fix_requests where session_id = pg_temp.sess() limit 1), true)$q$);

-- ---- not on the team ----
select pg_temp.as_user((select outsider from cfg));
select pg_temp.attempt('someone outside the clinic cannot clock in', 'Not authorized', $q$select public.self_clock_in((select clinic_id from cfg), null, null)$q$);

do $$ begin raise exception 'RESULTS %', (select json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'got', case when ok then null else got end) order by n) from res); end $$;
rollback;
