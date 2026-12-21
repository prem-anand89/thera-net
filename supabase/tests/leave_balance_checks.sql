-- Checks for yearly leave limits and balances (request_leave, edit_leave, log_leave, set_leave_limits, leave_balances).
-- Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic" (HR on); change the ids
-- in `cfg` for another clinic (needs an admin with a therapist row, and a non-admin member such as front desk).
-- Dates are in 2031 (a Monday to Friday week each) so existing leave never interferes. Every row's `ok` must be true.
begin;

create temp table cfg as select
  '11111111-1111-4111-8111-111111111111'::uuid as clinic_id,
  'd5a0dd40-9b84-4a79-87a6-d27bd9954526'::uuid as admin_user,  -- Sama, admin with a therapist row
  'b5ece2ee-4269-4ec2-9df6-7c7ff75bea1e'::uuid as desk_user;   -- Reception, front desk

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
  select jsonb_agg(jsonb_build_object('date', d, 'part', 'full')) from unnest(p_dates) d
$$;

-- request SQL for the admin's own leave
create function pg_temp.own(p_type text, p_dates text[]) returns text language sql as $$
  select format($f$select public.request_leave((select clinic_id from cfg), %L, %L::date, %L::date, pg_temp.days(%L::text[]))$f$,
                p_type, p_dates[1], p_dates[array_length(p_dates, 1)], p_dates)
$$;

-- the front-desk login's roster row is inactive in the test clinic; make it active here (rolled back with the rest)
update public.therapists set active = true where clinic_id = (select clinic_id from cfg) and user_id = (select desk_user from cfg);

select pg_temp.as_user((select admin_user from cfg));

-- limits: defaults, then a small casual limit so the tests are short
select pg_temp.check_eq('default limits are 12 / 6 / 0', '12/6/0',
  (select casual::numeric(5,1)::float8::text || '/' || sick::float8::text || '/' || earned::float8::text from public.leave_limits_get((select clinic_id from cfg))));
select pg_temp.attempt('a limit above 366 days is refused', '0 to 366', 'select public.set_leave_limits((select clinic_id from cfg), 400, 6, 0)');
select public.set_leave_limits((select clinic_id from cfg), 2, 6, 0);
select pg_temp.check_eq('an admin can change the limits', '2', (select casual::float8::text from public.leave_limits_get((select clinic_id from cfg))));

-- own request
select pg_temp.attempt('3 casual days against a limit of 2 is refused with the Unpaid hint', 'Ask for the rest as Unpaid',
  pg_temp.own('casual', array['2031-03-03', '2031-03-04', '2031-03-05']));
select pg_temp.attempt('2 casual days is allowed', 'ok', pg_temp.own('casual', array['2031-03-03', '2031-03-04']));
select pg_temp.attempt('one more casual day is refused (the 2 already taken count)', 'Only 0 day',
  pg_temp.own('casual', array['2031-03-05']));
select pg_temp.attempt('unpaid leave is never limited', 'ok',
  pg_temp.own('unpaid', array['2031-03-10', '2031-03-11', '2031-03-12', '2031-03-13', '2031-03-14']));
select pg_temp.attempt('earned leave is not tracked while its limit is 0', 'ok', pg_temp.own('earned', array['2031-03-17']));

-- an admin or manager recording leave is not held to the limit
select pg_temp.attempt('log_leave is not limited', 'ok',
  format($f$select public.log_leave((select clinic_id from cfg), (select id from public.therapists where user_id = (select admin_user from cfg) and clinic_id = (select clinic_id from cfg)), null, 'casual', %L::date, %L::date, pg_temp.days(%L::text[]))$f$,
         '2031-03-18', '2031-03-18', array['2031-03-18']));

-- balances
select pg_temp.check_eq('admin sees casual 2 entitled, 3 used (2 requested + 1 logged)', '2/3',
  (select entitled::float8::text || '/' || used::float8::text from public.leave_balances((select clinic_id from cfg), 2031)
    where leave_type = 'casual' and therapist_id = (select id from public.therapists where user_id = (select admin_user from cfg) and clinic_id = (select clinic_id from cfg))));
select pg_temp.check_eq('earned has no row while its limit is 0', '0',
  (select count(*)::text from public.leave_balances((select clinic_id from cfg), 2031) where leave_type = 'earned'));
select pg_temp.check_eq('everyone on the roster is listed for an admin', 'true',
  (select (count(distinct coalesce(therapist_id, staff_id)) > 1)::text from public.leave_balances((select clinic_id from cfg), 2031)));

-- someone who is not an admin (their own request waits for approval, so it can still be edited)
select pg_temp.as_user((select desk_user from cfg));
select pg_temp.attempt('a non-admin cannot change the limits', 'Not authorized', 'select public.set_leave_limits((select clinic_id from cfg), 30, 30, 30)');
select pg_temp.attempt('a non-admin asking for more than the limit is refused', 'Ask for the rest as Unpaid',
  pg_temp.own('casual', array['2031-04-07', '2031-04-08', '2031-04-09']));
select pg_temp.check_eq('a non-admin sees only their own balances', '1',
  (select count(distinct coalesce(therapist_id, staff_id))::text from public.leave_balances((select clinic_id from cfg), 2031)));
select pg_temp.attempt('a non-admin asking within the limit is allowed (waits for approval)', 'ok',
  pg_temp.own('casual', array['2031-04-07', '2031-04-08']));
select pg_temp.attempt('editing a waiting casual request to more days than the limit is refused', 'Ask for the rest as Unpaid',
  $q$select public.edit_leave((select id from public.leave_requests where clinic_id = (select clinic_id from cfg) and start_date = '2031-04-07' and status = 'pending' limit 1),
       'casual', '2031-04-07'::date, '2031-04-09'::date, pg_temp.days(array['2031-04-07','2031-04-08','2031-04-09']))$q$);

do $$ begin raise exception 'RESULTS %', (select json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'got', case when ok then null else got end) order by n) from res); end $$;
rollback;
