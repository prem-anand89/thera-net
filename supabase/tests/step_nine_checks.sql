-- Checks for ended programs and the plan limit, the notice for withdrawn approved leave, and Close the day (migration
-- 20270215100000). Rolled back: nothing is kept. The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table u (who text primary key, id uuid default gen_random_uuid());
insert into u (who) values ('admin'), ('desk'), ('manager'), ('therapist'), ('outsider');
create temp table k as select gen_random_uuid() id;
create temp table pt as select gen_random_uuid() id;
insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'step-nine-' || who || '@example.com', 'authenticated', 'authenticated', now(), now() from u;
insert into public.clinics (id, name, timezone, onboarding_completed_at) select id, 'Step nine checks', 'Asia/Kolkata', now() from k;
insert into public.clinic_members (clinic_id, user_id, role) select k.id, u.id, 'admin' from k, u where u.who = 'admin';
insert into public.patients (id, clinic_id, name, mrno) select pt.id, k.id, 'Check Patient', 'SNC-1' from pt, k;
create function pg_temp.sign_in(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', (select id from u where who = p), 'role', 'authenticated')::text, true) $$;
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

-- ---- ended programs ----
select pg_temp.sign_in('admin');
create temp table p (k text primary key, id uuid);
create function pg_temp.p(x text) returns uuid language sql as $$ select id from p where k = x $$;
create function pg_temp.new_program(p_name text, p_ago int, p_days int) returns void language sql as $$
  insert into p select p_name, (public.create_program((select id from k), (select id from pt), null, 'P', '[{"title":"Squat","sessionsPerDay":1,"reps":10}]'::jsonb,
    null, null, pg_temp.today() - p_ago, jsonb_build_object('durationDays', p_days)) ->> 'programId')::uuid $$;
create temp table lim as select active_programs n from public.hep_tier_limits('lite');
select pg_temp.is('this clinic has a limit', (select (not public.clinic_has_unlimited_hep(id))::text from k), 'true');
-- As many ended ones as the limit allows, then as many running ones.
select pg_temp.new_program('e' || i, 0, 7) from lim, generate_series(1, n) i;
update public.programs set start_date = pg_temp.today() - 7 where clinic_id = (select id from k);
select pg_temp.attempt('ended programs leave room for a full set of running ones', 'ok', $q$select pg_temp.new_program('r' || i, 0, 7) from lim, generate_series(1, n) i$q$);
select pg_temp.attempt('one more running one is refused', 'active programs', $q$select pg_temp.new_program('x', 0, 7)$q$);
select pg_temp.attempt('extending an ended one needs room too', 'active programs', $q$select public.extend_program(pg_temp.p('e1'), 7)$q$);
select pg_temp.attempt('so does a later end in the editor', 'active programs', $q$select public.update_program(pg_temp.p('e1'), 'P', 'active', '[]'::jsonb, null, pg_temp.today(), '{"durationDays":30}')$q$);
select pg_temp.attempt('a title change of an ended one does not', 'ok', $q$select public.update_program(pg_temp.p('e1'), 'New title', 'active', '[]'::jsonb, null, pg_temp.today(), '{}')$q$);
select pg_temp.attempt('extending a running one is fine', 'ok', $q$select public.extend_program(pg_temp.p('r1'), 7)$q$);
select pg_temp.attempt('pausing one makes room', 'ok', $q$select public.set_program_status(pg_temp.p('r1'), 'paused')$q$);
select pg_temp.attempt('which an ended one can take', 'ok', $q$select public.extend_program(pg_temp.p('e1'), 7)$q$);
select pg_temp.attempt('then the paused one waits', 'active programs', $q$select public.set_program_status(pg_temp.p('r1'), 'active')$q$);
select pg_temp.is('the last day still counts as running', public.hep_program_live('active', current_date - 6, 7::smallint, current_date)::text, 'true');
select pg_temp.is('the day after does not', public.hep_program_live('active', current_date - 7, 7::smallint, current_date)::text, 'false');
select pg_temp.is('no end date always runs', public.hep_program_live('active', current_date - 700, null, current_date)::text, 'true');

-- ---- approved leave withdrawn (a plan with room for the rest of the team) ----
select platform_admin.set_clinic_tier((select id from k), 'clinic_plus');
insert into public.clinic_members (clinic_id, user_id, role) select k.id, u.id, case u.who when 'desk' then 'front_desk' else u.who end from k, u where u.who not in ('outsider', 'admin');
create temp table sent (kind text, row_id uuid);
grant all on sent to public;
create or replace function public.notify_push(p_kind text, p_clinic_id uuid, p_row_id uuid) returns void language sql as $$ insert into pg_temp.sent values (p_kind, p_row_id) $$;
create temp table th as select gen_random_uuid() id;
insert into public.therapists (id, clinic_id, name, user_id, active) select th.id, k.id, 'Check Therapist', (select id from u where who = 'therapist'), true from th, k;
create temp table lv (k text primary key, id uuid default gen_random_uuid());
insert into lv (k) values ('approved'), ('waiting');
insert into public.leave_requests (id, clinic_id, therapist_id, leave_type, start_date, end_date, days, day_list, status, requested_by)
  select lv.id, k.id, th.id, 'casual', pg_temp.today() + case lv.k when 'approved' then 10 else 20 end, pg_temp.today() + case lv.k when 'approved' then 10 else 20 end, 1,
         jsonb_build_array(jsonb_build_object('date', pg_temp.today() + case lv.k when 'approved' then 10 else 20 end, 'part', 'full')),
         case lv.k when 'approved' then 'approved' else 'pending' end, (select id from u where who = 'therapist') from lv, k, th;
select pg_temp.sign_in('therapist');
delete from sent;
select pg_temp.attempt('a waiting request is withdrawn', 'ok', $q$select public.end_leave((select id from lv where k = 'waiting'), 'withdraw')$q$);
select pg_temp.is('quietly', (select count(*)::text from sent), '0');
select pg_temp.attempt('approved leave is withdrawn', 'ok', $q$select public.end_leave((select id from lv where k = 'approved'), 'withdraw')$q$);
select pg_temp.is('and those who decide are told', (select string_agg(kind, ',') from sent), 'leave_request');

-- ---- close the day ----
create function pg_temp.close(p_day date, p_counted bigint, p_note text default null, p_place text default 'all') returns jsonb language sql as $$
  select public.close_day((select id from k), p_day, p_place, 500000, p_counted, p_note) $$;
select pg_temp.attempt('a therapist cannot close the day', 'Only an admin', $q$select pg_temp.close(pg_temp.today(), 1)$q$);
select pg_temp.attempt('nor read it', 'Not authorized', $q$select public.day_close((select id from k), pg_temp.today(), 'all')$q$);
select pg_temp.sign_in('outsider');
select pg_temp.attempt('someone from another clinic cannot read it', 'Not authorized', $q$select public.day_close((select id from k), pg_temp.today(), 'all')$q$);
select pg_temp.sign_in('desk');
select pg_temp.is('nothing before the first count', public.day_close((select id from k), pg_temp.today(), 'all')::text, null);
select pg_temp.attempt('not a day to come', 'has not come', $q$select pg_temp.close(pg_temp.today() + 1, 1)$q$);
select pg_temp.attempt('not less than nothing', 'Enter the cash', $q$select pg_temp.close(pg_temp.today(), -1)$q$);
select pg_temp.attempt('not an unknown place', 'Unknown place', $q$select pg_temp.close(pg_temp.today(), 1, null, 'shop')$q$);
select pg_temp.attempt('the front desk closes the day', 'ok', $q$select pg_temp.close(pg_temp.today(), 480000, '  200 for tea ')$q$);
select pg_temp.is('it reads back', (select (d ->> 'countedPaise') || '/' || (d ->> 'note') || '/' || (d ->> 'timesCounted') from public.day_close((select id from k), pg_temp.today(), 'all') d), '480000/200 for tea/1');
select pg_temp.sign_in('manager');
select pg_temp.attempt('counted again by the manager', 'ok', $q$select pg_temp.close(pg_temp.today(), 500000)$q$);
select pg_temp.is('the new count shows', (select (d ->> 'countedPaise') || '/' || (d ->> 'timesCounted') from public.day_close((select id from k), pg_temp.today(), 'all') d), '500000/2');
select pg_temp.is('and the first count is kept', (select earlier -> 0 ->> 'countedPaise' from public.cash_day_closes where clinic_id = (select id from k)), '480000');
select pg_temp.attempt('one place is its own count', 'ok', $q$select pg_temp.close(pg_temp.today(), 1, null, 'home')$q$);
select pg_temp.is('beside the whole clinic', (select count(*)::text from public.cash_day_closes where clinic_id = (select id from k)), '2');
select pg_temp.is('the table itself is closed to the app', has_table_privilege('authenticated', 'public.cash_day_closes', 'select')::text, 'false');
select pg_temp.is('and the functions to anyone signed out', (has_function_privilege('anon', 'public.close_day(uuid,date,text,bigint,bigint,text)', 'execute') or has_function_privilege('anon', 'public.day_close(uuid,date,text)', 'execute'))::text, 'false');

do $$ begin raise exception '%', (select count(*) filter (where ok) || ' of ' || count(*) || ' passed' || coalesce(string_agg(E'\n FAIL ' || name || ': ' || got, '' order by n) filter (where not ok), '') from res); end $$;
rollback;
