-- Checks for upgrade requests (migrations 20270110100000 and 20270111100000). Rolled back: nothing is kept. It makes its own clinics and
-- borrows existing logins. The last statement raises on purpose, so the results come back as the error text.
begin;

create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 3;
create temp table cl (n int primary key, id uuid default gen_random_uuid());
insert into cl (n) values (1), (2);
insert into public.clinics (id, name) select id, 'Request check ' || n from cl;
insert into public.clinic_members (clinic_id, user_id, role) select cl.id, u.id, 'admin' from cl join u on u.n = cl.n;
select platform_admin.set_clinic_tier(id, 'clinic') from cl where n = 1;
insert into public.clinic_members (clinic_id, user_id, role) select cl.id, u.id, 'therapist' from cl, u where cl.n = 1 and u.n = 3;
select platform_admin.set_clinic_tier(id, 'lite') from cl where n = 1;

create temp table res (n serial, name text, ok boolean, got text);
grant all on res, u, cl to authenticated, anon;
grant usage on sequence res_n_seq to authenticated, anon;
create function pg_temp.clinic(p_n int) returns uuid language sql as $$ select id from cl where n = p_n $$;
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
create function pg_temp.be(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = p_n), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select id::text from u where n = p_n), true) $$;
create function pg_temp.ask(p_clinic int, p_tier text, p_source text, p_feature text) returns text language sql as $$
  select format('select public.request_plan(%L, %L, %L, %L)', pg_temp.clinic(p_clinic), p_tier, p_source, p_feature) $$;
create function pg_temp.ask_billing(p_clinic int, p_tier text, p_billing text) returns text language sql as $$
  select format('select public.request_plan(p_clinic => %L, p_tier => %L, p_source => ''signup'', p_billing => %L)', pg_temp.clinic(p_clinic), p_tier, p_billing) $$;

set local role authenticated;
select pg_temp.be(3);
select pg_temp.attempt('a therapist cannot ask', 'Only a clinic admin', pg_temp.ask(1, 'solo', 'locked', 'booking'));
select pg_temp.be(2);
select pg_temp.attempt('another clinic''s admin cannot ask', 'Only a clinic admin', pg_temp.ask(1, 'solo', 'locked', 'booking'));
select pg_temp.be(1);
select pg_temp.attempt('an admin can ask', 'ok', pg_temp.ask(1, 'solo', 'locked', 'booking'));
select pg_temp.attempt('and ask again', 'ok', pg_temp.ask(1, 'solo', 'limit', 'visitsPerMonth'));
insert into res (name, ok, got)
  select 'asking again keeps one request, with the latest thing tapped', count(*) = 1 and max(feature) = 'visitsPerMonth' and max(source) = 'limit', count(*)::text
    from public.plan_requests where clinic_id = pg_temp.clinic(1);
select pg_temp.attempt('a second plan is a second request', 'ok', pg_temp.ask(1, 'clinic_plus', 'locked', 'hr'));
select pg_temp.attempt('not the plan they have', 'already has that plan', pg_temp.ask(1, 'lite', 'locked', null));
select pg_temp.attempt('an unknown plan', 'Unknown plan', pg_temp.ask(1, 'gold', 'locked', null));
select pg_temp.attempt('an unknown source', 'plan_requests_source_check', pg_temp.ask(1, 'clinic', 'x', null));
select pg_temp.attempt('nobody writes the table directly', 'permission denied',
  format('insert into public.plan_requests (clinic_id, requested_tier, source) values (%L, ''clinic'', ''locked'')', pg_temp.clinic(1)));
select pg_temp.attempt('or closes one', 'permission denied', 'update public.plan_requests set handled_at = now()');
select pg_temp.attempt('yearly billing is saved', 'ok', pg_temp.ask_billing(1, 'clinic', 'yearly'));
select pg_temp.attempt('asking again without saying keeps it', 'ok', pg_temp.ask(1, 'clinic', 'account', null));
insert into res (name, ok, got) select 'billing kept, and null when never said', string_agg(requested_tier || ':' || coalesce(billing, '-'), ',' order by requested_tier) = 'clinic:yearly,clinic_plus:-,solo:-',
         string_agg(requested_tier || ':' || coalesce(billing, '-'), ',' order by requested_tier) from public.plan_requests;
select pg_temp.attempt('a newer answer replaces it', 'ok', pg_temp.ask_billing(1, 'clinic', 'monthly'));
select pg_temp.attempt('an unknown billing', 'plan_requests_billing_check', pg_temp.ask_billing(1, 'clinic', 'weekly'));
select pg_temp.be(3);
insert into res (name, ok, got) select 'a therapist reads none', count(*) = 0, count(*)::text from public.plan_requests;
select pg_temp.be(2);
insert into res (name, ok, got) select 'another clinic''s admin reads none', count(*) = 0, count(*)::text from public.plan_requests;
set local role anon;
select pg_temp.attempt('signed out: cannot ask', 'permission denied', pg_temp.ask(1, 'solo', 'locked', null));
select pg_temp.attempt('signed out: cannot read', 'permission denied', 'select * from public.plan_requests');
reset role;

insert into res (name, ok, got) select 'the owner''s list shows billing', max(billing) = 'monthly', max(billing)
    from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1) and wants_plan = 'Practice';
delete from public.plan_requests where clinic_id = pg_temp.clinic(1) and requested_tier = 'clinic';
insert into res (name, ok, got)
  select 'the owner''s list names both plans and what was tapped',
         count(*) = 2 and bool_and(current_plan = 'Starter') and string_agg(wants_plan || ':' || tapped, ',' order by wants_plan) = 'Practice Pro:hr,Solo:visitsPerMonth',
         string_agg(wants_plan || ':' || tapped, ',' order by wants_plan)
    from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1);
select platform_admin.set_clinic_tier(pg_temp.clinic(1), 'solo');
insert into res (name, ok, got)
  select 'reaching a plan closes its request and leaves the bigger one', string_agg(wants_plan, ',') = 'Practice Pro', string_agg(wants_plan, ',')
    from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1);
select platform_admin.close_plan_request(request_id, 'Called') from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1);
insert into res (name, ok, got)
  select 'one can be closed by hand', count(*) = 0, count(*)::text from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1);
select pg_temp.be(1);
select pg_temp.attempt('and asked for again later', 'ok', pg_temp.ask(1, 'clinic_plus', 'account', null));
insert into res (name, ok, got)
  select 'the app''s logins cannot reach the owner''s list',
         not has_schema_privilege('authenticated', 'platform_admin', 'usage') and not has_table_privilege('authenticated', 'platform_admin.open_plan_requests', 'select'), '';

do $$ begin raise exception 'RESULTS % of % ok. Failed: %', (select count(*) filter (where ok) from res), (select count(*) from res),
  (select coalesce(json_agg(json_build_object('name', name, 'got', got) order by n), '[]') from res where ok is not true); end $$;
rollback;
