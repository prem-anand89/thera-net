-- Checks for the owner's admin page (migration 20270119100000). Rolled back: nothing is kept. It makes its own logins and
-- clinics. The last statement raises on purpose, so the results come back as the error text.
begin;

create temp table u (n int primary key, id uuid default gen_random_uuid());
insert into u (n) values (1), (2), (3), (4);  -- 1 owner of TheraNet, 2 a clinic's admin, 3 its therapist, 4 no clinic
insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'admin-page-check-' || n || '@example.com', 'authenticated', 'authenticated', now() - interval '2 days', now() from u;
create temp table cl (n int primary key, id uuid default gen_random_uuid());
insert into cl (n) values (1), (2);
insert into public.clinics (id, name, timezone, created_by) select cl.id, 'Admin page check ' || n, 'Asia/Kolkata', (select id from u where u.n = 2) from cl;
insert into public.clinic_members (clinic_id, user_id, role) select cl.id, u.id, 'admin' from cl, u where u.n = 2;
create temp table res (n serial, name text, ok boolean, got text);
grant all on res, u, cl to authenticated, anon;
grant usage on sequence res_n_seq to authenticated, anon;
create function pg_temp.c(p_n int) returns uuid language sql as $$ select id from cl where n = p_n $$;
create function pg_temp.p(p_n int) returns uuid language sql as $$ select id from u where n = p_n $$;
-- Signs in as someone: with a password only, or with a code given some hours ago.
create function pg_temp.be(p_n int, p_code_hours numeric default null) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(p_n), 'role', 'authenticated', 'aal', case when p_code_hours is null then 'aal1' else 'aal2' end,
    'amr', case when p_code_hours is null then '[{"method":"password","timestamp":1}]'::json
                else json_build_array(json_build_object('method', 'password', 'timestamp', 1), json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint - (p_code_hours * 3600)::bigint)) end)::text, true),
         set_config('request.jwt.claim.sub', pg_temp.p(p_n)::text, true) $$;
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
-- Every admin_ function, with empty arguments: how many answer with exactly this refusal.
create function pg_temp.all_refuse(p_name text, p_expected text) returns void language plpgsql as $$
declare f record; v_got text; v_bad text := ''; v_n int := 0;
begin
  for f in select p.oid::regproc::text as fn, (select string_agg('null::' || format_type(t, null), ', ') from unnest(p.proargtypes) t) as args
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%'
               -- These two are for a clinic's own admin (Settings), and check that themselves.
               and p.proname not in ('admin_wipe_clinic_data', 'admin_delete_clinic') loop
    begin execute format('select %s(%s)', f.fn, coalesce(f.args, '')); v_got := 'ok'; exception when others then v_got := sqlerrm; end;
    v_n := v_n + 1;
    if position(p_expected in v_got) = 0 then v_bad := v_bad || f.fn || ': ' || v_got || '; '; end if;
  end loop;
  insert into res (name, ok, got) values (p_name, v_bad = '' and v_n >= 8, v_n || ' functions. ' || v_bad);
end $$;

-- ---------- who may enter ----------
select pg_temp.attempt('nobody becomes the owner without an authenticator', 'Set up the authenticator', $q$ select platform_admin.make_owner('admin-page-check-1@example.com') $q$);
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) select gen_random_uuid(), id, 'x', 'totp', 'unverified', now(), now(), 'x' from u where n = 1;
select pg_temp.attempt('or with one that was never confirmed', 'Set up the authenticator', $q$ select platform_admin.make_owner('admin-page-check-1@example.com') $q$);
update auth.mfa_factors set status = 'verified' where user_id = pg_temp.p(1);
select pg_temp.attempt('with one, they do', 'ok', $q$ select platform_admin.make_owner('Admin-Page-Check-1@example.com ') $q$);

set local role authenticated;
select pg_temp.be(2, 0); select pg_temp.all_refuse('a clinic''s admin, even with a code, is refused everywhere', 'Not allowed');
select pg_temp.be(3, 0); select pg_temp.all_refuse('a therapist too', 'Not allowed');
select pg_temp.be(1); select pg_temp.all_refuse('the owner with only a password is asked for a code everywhere', 'Enter your code');
select pg_temp.be(1, 2400); select pg_temp.attempt('a code given in this sign-in still counts after 100 days', 'ok', 'select public.admin_clinics()');
select pg_temp.attempt('signed-in people cannot reach the private side', 'permission denied', 'select * from platform_admin.owners');
select pg_temp.attempt('or make themselves the owner', 'permission denied', $q$ select platform_admin.make_owner('admin-page-check-2@example.com') $q$);
set local role anon;
select pg_temp.all_refuse('signed out: refused everywhere', 'permission denied');
reset role;

-- ---------- reading ----------
select platform_admin.set_clinic_tier(pg_temp.c(1), 'clinic');
insert into public.clinic_members (clinic_id, user_id, role) values (pg_temp.c(1), pg_temp.p(3), 'therapist');
select platform_admin.set_clinic_tier(pg_temp.c(1), 'lite');
insert into public.patients (id, clinic_id, name, mrno) values (gen_random_uuid(), pg_temp.c(1), 'Secret Patient', 'SP-1');
set local role authenticated;
select pg_temp.be(1, 1);
create temp table seen as select x from jsonb_array_elements(public.admin_clinics()) x where x ->> 'name' like 'Admin page check%';
insert into res (name, ok, got) select 'the owner sees clinics with their counts and who to write to',
  count(*) = 2 and bool_and(x ->> 'contactEmail' = 'admin-page-check-2@example.com' and x ->> 'tier' = 'lite' and x ->> 'mark' = 'normal') and max((x ->> 'patients')::int) = 1, coalesce(string_agg(x ->> 'contactEmail', ','), 'none') from seen;
insert into res (name, ok, got) select 'each login counts once: an admin and a therapist without an active therapist entry are office logins', (x ->> 'officeLogins')::int = 2 and (x ->> 'maxOfficeLogins')::int = 1 and (x ->> 'therapistsWithoutLogin')::int = 0, x::text from seen where x ->> 'id' = pg_temp.c(1)::text;
insert into res (name, ok, got) select 'no patient''s name in any answer',
  position('Secret Patient' in public.admin_clinics()::text || public.admin_clinic(pg_temp.c(1))::text || public.admin_people_without_clinic()::text || public.admin_clinic_people(pg_temp.c(1))::text) = 0, '';
insert into res (name, ok, got) select 'a clinic''s people: its logins by role, admins first, and nobody from elsewhere',
  jsonb_path_query_array(x, '$[*].role') = '["admin", "therapist"]' and jsonb_path_query_array(x, '$[*].email') = '["admin-page-check-2@example.com", "admin-page-check-3@example.com"]' and (x -> 1 ->> 'neverSignedIn')::boolean, x::text
  from public.admin_clinic_people(pg_temp.c(1)) x;
insert into res (name, ok, got) select 'the last 30 days are counted', (public.admin_clinic(pg_temp.c(1)) -> 'used' ->> 'patients')::int = 1, public.admin_clinic(pg_temp.c(1)) ->> 'used';
insert into res (name, ok, got) select 'a login with no clinic is listed, one with a clinic is not', count(*) filter (where x ->> 'email' = 'admin-page-check-4@example.com') = 1 and count(*) filter (where x ->> 'email' = 'admin-page-check-3@example.com') = 0, ''
  from jsonb_array_elements(public.admin_people_without_clinic()) x;

-- ---------- changing a plan ----------
select pg_temp.attempt('the owner changes a plan', 'ok', format('select public.admin_change_plan(%L, ''clinic_plus'')', pg_temp.c(1)));
select pg_temp.attempt('not to the same one', 'already on that plan', format('select public.admin_change_plan(%L, ''clinic_plus'')', pg_temp.c(1)));
select pg_temp.attempt('or to one that does not exist', 'Unknown plan', format('select public.admin_change_plan(%L, ''gold'')', pg_temp.c(1)));
reset role;
insert into public.therapists (id, clinic_id, name, active) select gen_random_uuid(), pg_temp.c(1), 'T' || g, true from generate_series(1, 4) g;
create temp table before as select (select count(*) from public.therapists where clinic_id = pg_temp.c(1) and active) t, (select count(*) from public.clinic_members where clinic_id = pg_temp.c(1)) m;
set local role authenticated;
select pg_temp.attempt('to a smaller plan, with too many people', 'ok', format('select public.admin_change_plan(%L, ''lite'', null, ''Asked for it'')', pg_temp.c(1)));
reset role;
insert into res (name, ok, got) select 'removes and switches off nobody', b.t = (select count(*) from public.therapists where clinic_id = pg_temp.c(1) and active) and b.m = (select count(*) from public.clinic_members where clinic_id = pg_temp.c(1)) and b.t >= 4, b.t || ' therapists' from before b;
insert into res (name, ok, got) select 'and is in the log with its reason', count(*) = 1, count(*)::text from platform_admin.actions where clinic_id = pg_temp.c(1) and action = 'change_plan' and note = 'Asked for it' and actor = pg_temp.p(1);

set local role authenticated;
select pg_temp.attempt('a later change needs a later day', 'Choose a later day', format('select public.admin_change_plan(%L, ''solo'', (now() at time zone ''Asia/Kolkata'')::date)', pg_temp.c(1)));
select pg_temp.attempt('one can be planned', 'ok', format('select public.admin_change_plan(%L, ''solo'', (now() at time zone ''Asia/Kolkata'')::date + 5)', pg_temp.c(1)));
select pg_temp.attempt('and replaced by another', 'ok', format('select public.admin_change_plan(%L, ''clinic'', (now() at time zone ''Asia/Kolkata'')::date + 9)', pg_temp.c(1)));
select pg_temp.attempt('for a second clinic too', 'ok', format('select public.admin_change_plan(%L, ''solo'', (now() at time zone ''Asia/Kolkata'')::date + 9)', pg_temp.c(2)));
reset role;
insert into res (name, ok, got) select 'only the newest one is open', count(*) = 1 and max(to_tier) = 'clinic', count(*)::text from platform_admin.scheduled_plan_changes where clinic_id = pg_temp.c(1) and done_at is null and cancelled_at is null;
select platform_admin.run_planned_changes();
insert into res (name, ok, got) select 'nothing happens before the day', plan_tier = 'lite', plan_tier from public.clinic_plans where clinic_id = pg_temp.c(1);
update platform_admin.scheduled_plan_changes set on_date = (now() at time zone 'Asia/Kolkata')::date where clinic_id in (pg_temp.c(1), pg_temp.c(2));
select platform_admin.set_clinic_tier(pg_temp.c(2), 'clinic_plus');
select platform_admin.run_planned_changes();
select platform_admin.run_planned_changes();
insert into res (name, ok, got) select 'on the day it is done, once', p.plan_tier = 'clinic' and (select count(*) from platform_admin.actions where clinic_id = pg_temp.c(1) and details ->> 'planned' = 'true') = 1, p.plan_tier from public.clinic_plans p where clinic_id = pg_temp.c(1);
insert into res (name, ok, got) select 'a plan changed in the meantime is left alone', p.plan_tier = 'clinic_plus' and (select bool_and(done_at is null and cancelled_at is not null) from platform_admin.scheduled_plan_changes where clinic_id = pg_temp.c(2)), p.plan_tier from public.clinic_plans p where clinic_id = pg_temp.c(2);

-- ---------- marks, notes, requests ----------
set local role authenticated;
select pg_temp.attempt('a clinic can be marked free', 'ok', format('select public.admin_set_clinic_flags(%L, ''free'', %L)', pg_temp.c(1), pg_temp.p(2)));
select pg_temp.attempt('not with an unknown mark', 'billing_mark', format('select public.admin_set_clinic_flags(%L, ''x'')', pg_temp.c(1)));
select pg_temp.attempt('the person to write to must be its admin', 'not an admin', format('select public.admin_set_clinic_flags(%L, ''free'', %L)', pg_temp.c(1), pg_temp.p(3)));
select pg_temp.attempt('a note is kept', 'ok', format('select public.admin_add_note(%L, ''Called, will pay Monday'')', pg_temp.c(1)));
select pg_temp.attempt('an empty one is not', 'Write something', format('select public.admin_add_note(%L, '' '')', pg_temp.c(1)));
insert into res (name, ok, got) select 'the history shows both', public.admin_clinic(pg_temp.c(1)) ->> 'history' like '%Called, will pay Monday%' and public.admin_clinic(pg_temp.c(1)) ->> 'history' like '%"plan"%', '';
reset role;
insert into public.plan_requests (clinic_id, requested_tier, source, emailed_at) values (pg_temp.c(1), 'clinic_plus', 'account', now());
set local role authenticated;
select pg_temp.attempt('a request can be closed', 'ok', (select format('select public.admin_close_request(%L, ''Changed their mind'')', x -> 'requests' -> 0 ->> 'id') from jsonb_array_elements(public.admin_clinics()) x where x ->> 'id' = pg_temp.c(1)::text));
reset role;
insert into res (name, ok, got) select 'and it stays closed with the reason', count(*) = 1, count(*)::text from public.plan_requests where clinic_id = pg_temp.c(1) and handled_at is not null and note = 'Changed their mind';

-- ---------- prices (20270126100000) ----------
-- From the first numbers, whatever is in force now.
alter table platform_admin.plan_versions disable trigger keep_started; delete from platform_admin.plan_versions where starts_on > '2026-01-01'; alter table platform_admin.plan_versions enable trigger keep_started;
delete from platform_admin.website_rebuilds;
create function pg_temp.solo(p_change jsonb) returns text language sql as $$ select (jsonb_build_object('solo', '{"monthlyPaise":39900,"yearlyPerMonthPaise":29900,"therapists":1,"frontDesk":2,"otherLogins":1,"visitsPerMonth":null,"exercises":null,"activePrograms":null}'::jsonb || p_change))::text $$;
create function pg_temp.save(p_days int, p_change jsonb, p_terms text default 'null') returns text language sql as $$ select format('select public.admin_save_prices((now() at time zone ''Asia/Kolkata'')::date + %s, %L::jsonb, %s, ''Why'')', p_days, pg_temp.solo(p_change), p_terms) $$;
create function pg_temp.solo_now() returns platform_admin.plan_versions language sql as $$ select platform_admin.plan_version('solo') $$;
select platform_admin.set_clinic_tier(pg_temp.c(1), 'solo');
select platform_admin.set_clinic_tier(pg_temp.c(2), 'solo');
update public.clinic_plans set max_front_desk = 7 where clinic_id = pg_temp.c(2);
set local role authenticated;
select pg_temp.attempt('a price needs a day from today', 'today or a later day', pg_temp.save(-1, '{}'));
select pg_temp.attempt('yearly is never dearer than monthly', 'cannot be more than', pg_temp.save(3, '{"yearlyPerMonthPaise":50000}'));
select pg_temp.attempt('a paid plan needs a price', 'needs a monthly price', pg_temp.save(3, '{"monthlyPaise":null}'));
select pg_temp.attempt('whole rupees only', 'whole rupees', pg_temp.save(3, '{"monthlyPaise":39950}'));
select pg_temp.attempt('nothing to save', 'Nothing has changed', 'select public.admin_save_prices((now() at time zone ''Asia/Kolkata'')::date + 3, ''{}'')');
select pg_temp.attempt('a change can be scheduled, with the offers', 'ok', pg_temp.save(3, '{"monthlyPaise":44900,"therapists":2,"otherLogins":4,"frontDesk":1}', '''{"launchUntil":null,"extraClinicPercent":60}''::jsonb'));
select pg_temp.attempt('one at a time', 'already scheduled', pg_temp.save(9, '{}'));
insert into res (name, ok, got) select 'the screen shows today''s and the scheduled one, with the note', jsonb_array_length(x -> 'versions') = 5 and x -> 'notes' ->> (((now() at time zone 'Asia/Kolkata')::date + 3)::text) = 'Why' and (x ->> 'paying')::int >= 0, (x -> 'notes')::text from public.admin_prices() x;
reset role;
insert into res (name, ok, got) select 'nothing happens before the day', platform_admin.start_numbers() = 0 and (pg_temp.solo_now()).monthly_paise = 39900 and (select count(*) from platform_admin.website_rebuilds) = 0, '';
update platform_admin.plan_versions set starts_on = platform_admin.today() where starts_on > platform_admin.today();
update platform_admin.plan_terms set starts_on = platform_admin.today() where starts_on > platform_admin.today();
insert into res (name, ok, got) select 'on the day both start, once, and the website is asked', platform_admin.start_numbers() = 2 and platform_admin.start_numbers() = 0, '';
insert into res (name, ok, got) select 'the new price and offers are in force', public.plan_numbers() -> 'plans' -> 'solo' ->> 'monthlyPaise' = '44900' and public.plan_numbers() ->> 'extraClinicPercent' = '60' and (select count(*) from platform_admin.website_rebuilds) = 1, public.plan_numbers()::text;
insert into res (name, ok, got) select 'a clinic on the standard numbers gets the higher limits and keeps the one that went down', (max_therapists, max_members, max_front_desk) = (2, 4, 2), concat_ws(',', max_therapists, max_members, max_front_desk) from public.clinic_plans where clinic_id = pg_temp.c(1);
insert into res (name, ok, got) select 'a limit set by hand stays', (max_therapists, max_front_desk) = (2, 7), concat_ws(',', max_therapists, max_front_desk) from public.clinic_plans where clinic_id = pg_temp.c(2);
set local role authenticated;
select pg_temp.attempt('not twice on one day', 'already changed today', pg_temp.save(0, '{"monthlyPaise":45900}'));
select pg_temp.attempt('what has started cannot be cancelled', 'Nothing is scheduled', 'select public.admin_cancel_prices()');
select pg_temp.attempt('the next change', 'ok', pg_temp.save(5, '{"monthlyPaise":45900}'));
select pg_temp.attempt('can be cancelled', 'ok', 'select public.admin_cancel_prices()');
select pg_temp.attempt('and made again', 'ok', pg_temp.save(6, '{"monthlyPaise":45900}'));
select pg_temp.attempt('the website is not asked over and over', 'wait a minute', 'select public.admin_rebuild_website()');
select pg_temp.attempt('nobody but the server reports on the website', 'permission denied', 'select public.mark_website_rebuild(1, true, ''x'')');
reset role;
select platform_admin.set_clinic_tier(pg_temp.c(1), 'clinic_plus');

-- ---------- home, and deleting an unused clinic (20270124100000) ----------
set local role authenticated;
create temp table home as select public.admin_home() x;
insert into res (name, ok, got) select 'home has eight weeks, and this one counts the new logins and the clinic that added a patient',
  jsonb_array_length(x -> 'weeks') = 8 and (x -> 'weeks' -> 7 ->> 'signUps')::int >= 4 and (x -> 'weeks' -> 7 ->> 'inUse')::int >= 1, (x -> 'weeks' -> 7)::text from home;
insert into res (name, ok, got) select 'what happened: the first patient, the request and the plan, by clinic, with no patient''s name',
  array['firstPatient', 'asked', 'plan'] <@ array(select e ->> 'kind' from jsonb_array_elements(x -> 'events') e where e ->> 'clinicId' = pg_temp.c(1)::text) and position('Secret Patient' in x::text) = 0, (x -> 'events')::text from home;
select pg_temp.attempt('marked as a test', 'ok', format('select public.admin_set_clinic_flags(%L, ''test'', null)', pg_temp.c(1)));
insert into res (name, ok, got) select 'a test clinic is left out', position(pg_temp.c(1)::text in public.admin_home()::text) = 0, '';
select pg_temp.attempt('a clinic with records cannot be deleted', 'has records', format('select public.admin_remove_empty_clinic(%L, ''Admin page check 1'')', pg_temp.c(1)));
select pg_temp.attempt('nor an unused one without its name', 'not this clinic', format('select public.admin_remove_empty_clinic(%L, ''Admin page check'')', pg_temp.c(2)));
select pg_temp.attempt('with its name it can', 'ok', format('select public.admin_remove_empty_clinic(%L, '' admin page check 2'')', pg_temp.c(2)));
reset role;
insert into res (name, ok, got) select 'it is gone, its people keep their logins, and it is written down',
  not exists (select 1 from public.clinics where id = pg_temp.c(2)) and exists (select 1 from auth.users where id = pg_temp.p(2)) and exists (select 1 from platform_admin.actions where action = 'clinic_deleted' and details ->> 'name' = 'Admin page check 2' and actor = pg_temp.p(1)), '';
delete from public.clinics where id = pg_temp.c(1);
insert into res (name, ok, got) select 'a deleted clinic leaves nothing here', (select count(*) from platform_admin.actions where clinic_id = pg_temp.c(1)) + (select count(*) from platform_admin.clinic_flags where clinic_id = pg_temp.c(1)) + (select count(*) from platform_admin.scheduled_plan_changes where clinic_id = pg_temp.c(1)) = 0, '';

do $$ begin raise exception 'RESULTS % of % ok. Failed: %', (select count(*) filter (where ok) from res), (select count(*) from res),
  (select coalesce(json_agg(json_build_object('name', name, 'got', got) order by n), '[]') from res where ok is not true); end $$;
rollback;
