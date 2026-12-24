-- Who may change or withdraw a waiting leave request (migration 20270107100000_leave_change_needs_member).
-- Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic" (HR on).
-- Dates are in 2031 so existing leave never interferes. Every row's `ok` must be true.
begin;

create temp table cfg as
  select t.clinic_id, t.id as therapist, t.user_id as person
    from public.therapists t join public.clinic_members m on m.clinic_id = t.clinic_id and m.user_id = t.user_id
   where t.clinic_id = '11111111-1111-4111-8111-111111111111' and t.active
   order by (m.role = 'admin') limit 1;
create temp table res (n serial, name text, expected text, got text, ok boolean);
create temp table req as select gen_random_uuid() as id, gen_random_uuid() as blank_id;

insert into public.leave_requests (id, clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, status, requested_by)
  select req.id, clinic_id, therapist, 'unpaid', date '2031-03-03', date '2031-03-03', 1, jsonb '[{"date":"2031-03-03","part":"full"}]', 'pending', person from cfg, req
  union all
  select req.blank_id, clinic_id, therapist, 'unpaid', date '2031-03-10', date '2031-03-10', 1, jsonb '[{"date":"2031-03-10","part":"full"}]', 'pending', null from cfg, req;

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_user is null then '' else json_build_object('sub', p_user, 'role', 'authenticated')::text end, true)
$$;
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, expected, got, ok) values (p_name, p_expected, v_got, position(p_expected in v_got) > 0);
end $$;
create function pg_temp.edit(p_id uuid, p_type text, p_days int) returns text language sql as $$
  select format('select public.edit_leave(%L, %L, ''2031-03-03'', %L::date, %L::jsonb)', p_id, p_type, date '2031-03-02' + p_days,
    (select jsonb_agg(jsonb_build_object('date', date '2031-03-02' + g, 'part', 'full')) from generate_series(1, p_days) g))
$$;

select pg_temp.as_user(null);
select pg_temp.attempt('signed out: change a request with no requester', 'Not authorized.', pg_temp.edit((select blank_id from req), 'unpaid', 1));
select pg_temp.attempt('signed out: withdraw a request with no requester', 'Not authorized.', format('select public.end_leave(%L, ''withdraw'')', (select blank_id from req)));
select pg_temp.as_user(gen_random_uuid());
select pg_temp.attempt('someone else: change', 'Not authorized.', pg_temp.edit((select id from req), 'unpaid', 1));
select pg_temp.as_user((select person from cfg));
select pg_temp.attempt('the requester: change', 'ok', pg_temp.edit((select id from req), 'unpaid', 2));
select pg_temp.attempt('the requester: the yearly balance still holds', 'Ask for the rest as Unpaid leave', pg_temp.edit((select id from req), 'casual', 200));

-- Someone who asked and then left the clinic: a requester with no membership.
create temp table gone as select gen_random_uuid() as person;
update public.leave_requests set requested_by = (select person from gone) where id = (select id from req);
select pg_temp.as_user((select person from gone));
select pg_temp.attempt('left the clinic: change', 'Not authorized.', pg_temp.edit((select id from req), 'unpaid', 1));
select pg_temp.attempt('left the clinic: withdraw', 'Not authorized.', format('select public.end_leave(%L, ''withdraw'')', (select id from req)));

update public.leave_requests set requested_by = (select person from cfg) where id = (select id from req);
select pg_temp.as_user((select person from cfg));
select pg_temp.attempt('the requester: withdraw', 'ok', format('select public.end_leave(%L, ''withdraw'')', (select id from req)));

insert into res (name, expected, got, ok)
  select 'signed-out callers cannot run ' || p.proname, 'false', has_function_privilege('anon', p.oid, 'execute')::text,
         not has_function_privilege('anon', p.oid, 'execute') and has_function_privilege('authenticated', p.oid, 'execute')
    from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('request_leave', 'edit_leave', 'decide_leave', 'end_leave', 'log_leave');

do $$ begin raise exception 'RESULTS %', (select json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'got', case when ok then null else got end) order by n) from res); end $$;
rollback;
