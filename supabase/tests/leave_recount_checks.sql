-- Checks for leave_recount (recounting a leave's days after the person's shift changed).
-- Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic" (HR on); change the ids
-- in `cfg` for another clinic (needs an admin with a therapist row, and a second member with a therapist row, made a
-- manager here). Future dates are in 2031 so existing leave never interferes. Every row's `ok` must be true.
begin;

create temp table cfg as select
  '11111111-1111-4111-8111-111111111111'::uuid as clinic_id,
  'd5a0dd40-9b84-4a79-87a6-d27bd9954526'::uuid as admin_user,  -- Sama, admin with a therapist row
  'b5ece2ee-4269-4ec2-9df6-7c7ff75bea1e'::uuid as mgr_user;    -- Reception, made a manager below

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

create function pg_temp.days(p_dates text[]) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', d, 'part', 'full')), '[]'::jsonb) from unnest(p_dates) d
$$;

-- the second login: active roster row, and a manager for these checks (rolled back with the rest)
update public.therapists set active = true where clinic_id = (select clinic_id from cfg) and user_id = (select mgr_user from cfg);
select pg_temp.as_user((select admin_user from cfg));  -- only an admin may change a member's role
update public.clinic_members set role = 'manager' where clinic_id = (select clinic_id from cfg) and user_id = (select mgr_user from cfg);

create temp table ids as select
  (select id from public.therapists where clinic_id = (select clinic_id from cfg) and user_id = (select admin_user from cfg)) as admin_t,
  (select id from public.therapists where clinic_id = (select clinic_id from cfg) and user_id = (select mgr_user from cfg)) as mgr_t,
  (now() at time zone (select timezone from public.clinics where id = (select clinic_id from cfg)))::date as today;

create temp table reqs (label text, id uuid);
-- A: the admin's approved future leave, Mon 5 – Fri 9 May 2031, counted 5, 6, 7, 8 (Fri was a day off then)
with ins as (insert into public.leave_requests (clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, status, updated_at)
select clinic_id, (select admin_t from ids), 'casual', '2031-05-05', '2031-05-09', 4,
       pg_temp.days(array['2031-05-05','2031-05-06','2031-05-07','2031-05-08']), 'approved', '2030-01-01'
  from cfg returning id) insert into reqs select 'A', id from ins;
-- B: the manager's own approved future leave
with ins as (insert into public.leave_requests (clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, status, updated_at)
select clinic_id, (select mgr_t from ids), 'casual', '2031-06-02', '2031-06-04', 3,
       pg_temp.days(array['2031-06-02','2031-06-03','2031-06-04']), 'approved', '2030-01-01'
  from cfg returning id) insert into reqs select 'B', id from ins;
-- C: the admin's approved leave that started two days ago and ends in two days
with ins as (insert into public.leave_requests (clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, status, updated_at)
select clinic_id, (select admin_t from ids), 'unpaid', (select today from ids) - 2, (select today from ids) + 2, 4,
       pg_temp.days(array[((select today from ids) - 2)::text, ((select today from ids) - 1)::text,
                          (select today from ids)::text, ((select today from ids) + 1)::text]), 'approved', '2030-01-01'
  from cfg returning id) insert into reqs select 'C', id from ins;
-- D: a rejected leave
with ins as (insert into public.leave_requests (clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, status, updated_at)
select clinic_id, (select admin_t from ids), 'casual', '2031-07-07', '2031-07-08', 2,
       pg_temp.days(array['2031-07-07','2031-07-08']), 'rejected', '2030-01-01'
  from cfg returning id) insert into reqs select 'D', id from ins;
select public.leave_write_days(id) from reqs;

create function pg_temp.req(p_label text) returns uuid language sql as $$ select id from reqs where label = p_label $$;

select pg_temp.as_user((select mgr_user from cfg));

select pg_temp.attempt('a stale updated_at is refused', 'changed after you opened it',
  $q$select public.leave_recount(pg_temp.req('A'), pg_temp.days(array['2031-05-05','2031-05-06','2031-05-08','2031-05-09']), '2029-01-01')$q$);
select pg_temp.attempt('an empty list is refused', 'No working days are left in this leave. Cancel it instead.',
  $q$select public.leave_recount(pg_temp.req('A'), '[]'::jsonb, '2030-01-01')$q$);
select pg_temp.attempt('a day outside the leave is refused', 'outside the dates',
  $q$select public.leave_recount(pg_temp.req('A'), pg_temp.days(array['2031-05-05','2031-05-12']), '2030-01-01')$q$);
select pg_temp.attempt('a manager recounts an approved future leave', 'ok',
  $q$select public.leave_recount(pg_temp.req('A'), pg_temp.days(array['2031-05-05','2031-05-06','2031-05-08','2031-05-09']), '2030-01-01')$q$);
select pg_temp.check_eq('day_list and days are updated', '2031-05-05,2031-05-06,2031-05-08,2031-05-09/4',
  (select string_agg(d ->> 'date', ',' order by d ->> 'date') || '/' || max(r.days)::float8::text
     from public.leave_requests r cross join lateral jsonb_array_elements(r.day_list) d where r.id = pg_temp.req('A')));
select pg_temp.check_eq('therapist_leave_days follows the new days', '2031-05-05,2031-05-06,2031-05-08,2031-05-09',
  (select string_agg(leave_date::text, ',' order by leave_date) from public.therapist_leave_days
    where request_id = pg_temp.req('A') and not deleted));
select pg_temp.check_eq('a recounted event is logged with the old and new count', 'recounted:4 → 4 days',
  (select action || ':' || note from public.leave_request_events where request_id = pg_temp.req('A') order by at desc limit 1));

select pg_temp.attempt('recounting one''s own leave as a non-admin is refused', 'You cannot change your own leave',
  $q$select public.leave_recount(pg_temp.req('B'), pg_temp.days(array['2031-06-02','2031-06-03']), '2030-01-01')$q$);
select pg_temp.attempt('a rejected leave cannot be recounted', 'already closed',
  $q$select public.leave_recount(pg_temp.req('D'), pg_temp.days(array['2031-07-07']), '2030-01-01')$q$);

select pg_temp.attempt('changing a day already taken is refused', 'Days already taken can''t change.',
  format($q$select public.leave_recount(pg_temp.req('C'), pg_temp.days(array[%L, %L, %L]), '2030-01-01')$q$,
         (select today - 2 from ids), (select today from ids), (select today + 1 from ids)));
select pg_temp.attempt('recounting only today onwards, past days kept, is allowed', 'ok',
  format($q$select public.leave_recount(pg_temp.req('C'), pg_temp.days(array[%L, %L, %L]), '2030-01-01')$q$,
         (select today - 2 from ids), (select today - 1 from ids), (select today + 2 from ids)));

select pg_temp.as_user((select admin_user from cfg));
select pg_temp.attempt('an admin may recount their own leave', 'ok',
  $q$select public.leave_recount(pg_temp.req('A'), pg_temp.days(array['2031-05-05','2031-05-06','2031-05-07']), null)$q$);
select pg_temp.check_eq('days now 3', '3', (select days::float8::text from public.leave_requests where id = pg_temp.req('A')));

do $$ begin raise exception 'RESULTS %', (select json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'got', case when ok then null else got end) order by n) from res); end $$;
rollback;
