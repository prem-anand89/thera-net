-- Checks for extending and copying home programs, and the 0 to 100 partner rates (migration 20270208100000). Rolled back:
-- nothing is kept. The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table u as select gen_random_uuid() id;
create temp table k as select gen_random_uuid() id;
create temp table pt as select gen_random_uuid() id;
insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'home-program-checks@example.com', 'authenticated', 'authenticated', now(), now() from u;
insert into public.clinics (id, name, timezone, onboarding_completed_at) select id, 'Home program checks', 'Asia/Kolkata', now() from k;
insert into public.clinic_members (clinic_id, user_id, role) select k.id, u.id, 'admin' from k, u;
insert into public.patients (id, clinic_id, name, mrno) select pt.id, k.id, 'Check Patient', 'HPC-1' from pt, k;
select set_config('request.jwt.claims', json_build_object('sub', (select id from u), 'role', 'authenticated')::text, true);

create temp table res (n serial, name text, ok boolean, got text);
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null') || ' <> ' || coalesce(p_want, 'null')) $$;
create function pg_temp.today() returns date language sql as $$ select platform_admin.clinic_today((select id from k)) $$;
-- A program that began p_ago days ago and runs p_days. Paused at once, so the free plan's cap on active programs is never reached.
create function pg_temp.prog(p_ago int, p_days int) returns uuid language plpgsql as $$
declare v uuid;
begin
  v := (public.create_program((select id from k), (select id from pt), null, 'P', '[{"title":"Squat","sessionsPerDay":1,"reps":10,"specialInstructions":"Go slowly"}]'::jsonb,
    null, null, pg_temp.today() - p_ago, jsonb_build_object('durationDays', p_days, 'sessionsPerDay', 1)) ->> 'programId')::uuid;
  update public.programs set status = 'paused' where id = v;
  return v;
end $$;
create function pg_temp.last_day(p uuid) returns int language sql as $$ select start_date + duration_days - 1 - pg_temp.today() from public.programs where id = p $$;
create temp table p (k text primary key, id uuid);
create function pg_temp.p(x text) returns uuid language sql as $$ select id from p where k = x $$;
insert into p values ('running', pg_temp.prog(3, 14)), ('ended', pg_temp.prog(60, 28)), ('today', pg_temp.prog(13, 14)), ('full', pg_temp.prog(89, 90)), ('near', pg_temp.prog(10, 80)), ('old', pg_temp.prog(200, 28)), ('open', pg_temp.prog(5, null)), ('freq', pg_temp.prog(10, 28));

select pg_temp.attempt('a running program extends', 'ok', $q$select public.extend_program(pg_temp.p('running'), 7)$q$);
select pg_temp.is('its days follow its last day', pg_temp.last_day(pg_temp.p('running'))::text, '17');
select pg_temp.attempt('an ended program extends', 'ok', $q$select public.extend_program(pg_temp.p('ended'), 14)$q$);
select pg_temp.is('it runs again, 14 days counting today', pg_temp.last_day(pg_temp.p('ended'))::text, '13');
select pg_temp.attempt('on its last day', 'ok', $q$select public.extend_program(pg_temp.p('today'), 7)$q$);
select pg_temp.is('it is not counted as ended', pg_temp.last_day(pg_temp.p('today'))::text, '7');
select pg_temp.attempt('at 90 days it says so', 'Prescribe the next program instead', $q$select public.extend_program(pg_temp.p('full'), 7)$q$);
select pg_temp.attempt('close to 90 it says how much room is left', 'room for 10 more days', $q$select public.extend_program(pg_temp.p('near'), 14)$q$);
select pg_temp.is('and leaves the length alone', (select duration_days::text from public.programs where id = pg_temp.p('near')), '80');
select pg_temp.attempt('begun too long ago', 'Prescribe the next program instead', $q$select public.extend_program(pg_temp.p('old'), 7)$q$);
select pg_temp.attempt('no end date', 'ok', $q$select public.extend_program(pg_temp.p('open'), 7)$q$);
select pg_temp.is('stays without one', (select duration_days::text from public.programs where id = pg_temp.p('open')), null);

-- 1 to 3 times a day, changed today: starts tomorrow.
select public.update_program(pg_temp.p('freq'), 'P', 'active', (select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'sessionsPerDay', 3, 'reps', 10)) from public.program_items where program_id = pg_temp.p('freq')), null, pg_temp.today(), '{"sessionsPerDay":3}');
select pg_temp.is('the row keeps the number from before', (select sessions_per_day::text from public.program_items where program_id = pg_temp.p('freq')), '1');
insert into p select 'copy', (public.duplicate_program(pg_temp.p('freq')) ->> 'programId')::uuid;
select pg_temp.is('a duplicate has the chosen frequency', (select sessions_per_day::text from public.program_items where program_id = pg_temp.p('copy')), '3');
select pg_temp.is('and the note to the patient', (select special_instructions from public.program_items where program_id = pg_temp.p('copy')), 'Go slowly');
insert into p select 'tpl', public.save_program_as_template(pg_temp.p('freq'), 'T');
select pg_temp.is('a template has it too', (select sessions_per_day::text from public.exercise_template_items where template_id = pg_temp.p('tpl')), '3');

select pg_temp.attempt('a share over 100 is refused', 'clinics_clinic_split_pct_range', $q$update public.clinics set clinic_split_pct = 150 where id = (select id from k)$q$);
select pg_temp.attempt('a tax below 0 is refused', 'clinics_tax_pct_range', $q$update public.clinics set tax_pct = -1 where id = (select id from k)$q$);
select pg_temp.attempt('0 and 100 are fine', 'ok', $q$update public.clinics set clinic_split_pct = 100, tax_pct = 0 where id = (select id from k)$q$);

do $$ begin raise exception '%', (select count(*) filter (where ok) || ' of ' || count(*) || ' passed' || coalesce(string_agg(E'\n FAIL ' || name || ': ' || got, '' order by n) filter (where not ok), '') from res); end $$;
rollback;
