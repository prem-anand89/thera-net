-- Checks for clinics nobody uses (migration 20270202100000). Rolled back: the last statement raises, with the results.
begin;
create temp table u (n int primary key, id uuid default gen_random_uuid());
insert into u (n) values (1), (2), (3);  -- 1 TheraNet's owner, 2 a clinic's admin, 3 one whose email is not confirmed
insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'quiet-' || n || '@example.com', 'authenticated', 'authenticated', now(), case when n < 3 then now() end from u;
insert into platform_admin.owners (user_id) select id from u where n = 1;
create temp table cl (n int primary key, id uuid default gen_random_uuid());
insert into cl (n) select generate_series(1, 6);
-- Each has its own creator but 2, which is that person's second; 5 has none recorded.
insert into public.clinics (id, name, timezone, onboarding_completed_at) select id, 'Quiet ' || n, 'Asia/Kolkata', now() + n * interval '1 minute' from cl;
-- The app stamps the creator from the login, so it is set here.
update public.clinics k set created_by = x.by from (select id, case n when 1 then (select id from u where u.n = 2) when 2 then (select id from u where u.n = 2) when 3 then (select id from u where u.n = 1) when 4 then (select id from u where u.n = 3) end as by from cl) x where x.id = k.id;
insert into public.clinic_members (clinic_id, user_id, role) select cl.id, (select id from u where u.n = case when cl.n = 4 then 3 else 2 end), 'admin' from cl;
create temp table res (n serial, name text, ok boolean, got text);
create function pg_temp.c(p_n int) returns uuid language sql as $$ select id from cl where n = p_n $$;
create function pg_temp.today() returns date language sql as $$ select platform_admin.today() $$;
select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = 1), 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint)))::text, true);
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
create function pg_temp.is(p_name text, p_got anyelement, p_want anyelement) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got::text, 'null') || ' <> ' || coalesce(p_want::text, 'null')) $$;
create function pg_temp.q(p_n int, p_tier text, p_period text, p_key text) returns text language sql as $$ select platform_admin.quote(pg_temp.c(p_n), p_tier, p_period) ->> p_key $$;
-- Pays what the panel would ask.
create function pg_temp.pay(p_n int, p_tier text, p_period text) returns void language plpgsql as $$
declare q jsonb := platform_admin.quote(pg_temp.c(p_n), p_tier, p_period); v_due bigint := greatest((q ->> 'pricePaise')::bigint - (q ->> 'creditPaise')::bigint, 0);
begin
  perform public.admin_record_payment(gen_random_uuid(), pg_temp.c(p_n), p_tier, p_period, (q ->> 'pricePaise')::bigint, v_due, (q ->> 'creditPaise')::bigint, case when v_due = 0 then 'credit' else 'upi' end, platform_admin.clinic_today(pg_temp.c(p_n)));
  -- created_at is the transaction's time; keep the order.
  update platform_admin.subscription_payments set created_at = clock_timestamp() where clinic_id = pg_temp.c(p_n) and created_at = now();
end $$;
-- Moves a clinic's payments back in time.
create function pg_temp.pass(p_n int, p_days int) returns void language sql as $$
  update platform_admin.subscription_payments set paid_on = paid_on - p_days, starts_on = starts_on - p_days, valid_until = valid_until - p_days, bought_until = bought_until - p_days, created_at = created_at - p_days * interval '1 day' where clinic_id = pg_temp.c(p_n);
  update platform_admin.agreed_prices set since = since - p_days where clinic_id = pg_temp.c(p_n);
  update platform_admin.price_notices set created_at = created_at - p_days * interval '1 day', effective_from = effective_from - p_days where clinic_id = pg_temp.c(p_n); $$;
create function pg_temp.until(p_n int) returns int language sql as $$ select max(valid_until) - pg_temp.today() from platform_admin.subscription_payments where clinic_id = pg_temp.c(p_n) and voided_at is null and ended_at is null $$;
-- Clinic 1 to 4: joined 100 days ago and empty. 2 pays, 3 is a test clinic, 4 has no confirmed email. 5 joined yesterday.
-- Clinic 6 has a patient.
update public.clinics set onboarding_completed_at = now() - interval '100 days' where id in (select id from cl where n <> 5);
update public.clinics set onboarding_completed_at = now() - interval '1 day' where id = pg_temp.c(5);
select platform_admin.set_clinic_tier(id, 'lite') from cl;
select platform_admin.set_clinic_tier(pg_temp.c(2), 'solo');
insert into platform_admin.clinic_flags (clinic_id, billing_mark) values (pg_temp.c(3), 'test');
insert into public.patients (id, clinic_id, name, mrno) values (gen_random_uuid(), pg_temp.c(6), 'P', 'Q1');
create function pg_temp.quiet(p_n int) returns text language sql as $$
  select concat_ws(' ', case when (x ->> 'canWarn')::boolean then 'warn' end, case when (x ->> 'warningWaiting')::boolean then 'waiting' end, case when x ->> 'warnedAt' is not null then 'warned' end,
    case when x ->> 'deleteFrom' is not null then 'delete ' || ((x ->> 'deleteFrom')::date - pg_temp.today()) end, case when (x ->> 'canArchive')::boolean then 'archive' end, case when (x ->> 'archived')::boolean then 'archived' end)
    from jsonb_array_elements(public.admin_quiet()) x where (x ->> 'id')::uuid = pg_temp.c(p_n) $$;
select pg_temp.is('only the free, empty, three month old one with an email', (select string_agg(cl.n || ':' || pg_temp.quiet(cl.n), ',' order by cl.n) from cl where pg_temp.quiet(cl.n) is not null), '1:warn');
select pg_temp.attempt('not a new one', 'three months old', format('select public.admin_warn_empty_clinic(%L)', pg_temp.c(5)));
select pg_temp.attempt('not a paid one', 'three months old', format('select public.admin_warn_empty_clinic(%L)', pg_temp.c(2)));
select pg_temp.attempt('not one with a patient', 'without any record', format('select public.admin_warn_empty_clinic(%L)', pg_temp.c(6)));
insert into public.plan_requests (clinic_id, requested_tier, source, created_by, emailed_at) values (pg_temp.c(1), 'solo', 'signup', (select id from u where n = 2), now());
select pg_temp.is('not one that is waiting for a paid plan', pg_temp.quiet(1), null::text);
delete from public.plan_requests where clinic_id = pg_temp.c(1);
select pg_temp.attempt('warned', 'ok', format('select public.admin_warn_empty_clinic(%L)', pg_temp.c(1)));
select pg_temp.attempt('once', 'sent already', format('select public.admin_warn_empty_clinic(%L)', pg_temp.c(1)));
select pg_temp.is('it waits to go out, and no day is offered yet', pg_temp.quiet(1) || platform_admin.has_empty_warnings_due(), 'waitingtrue');
create temp table w as select * from public.claim_empty_warnings();
select pg_temp.is('the mailer gets it, with 30 days', (select clinic_name || ' ' || contact_email || ' ' || (delete_from - pg_temp.today()) from w), 'Quiet 1 quiet-2@example.com 30');
select pg_temp.is('not again within the 10 minutes', (select count(*)::int from public.claim_empty_warnings()), 0);
select public.mark_empty_warning_emailed(clinic_id) from w;
select pg_temp.is('the panel shows the day', pg_temp.quiet(1), 'warned delete 30');
insert into public.patients (id, clinic_id, name, mrno) values (gen_random_uuid(), pg_temp.c(1), 'P', 'Q2');
select pg_temp.is('a patient added: no longer to be deleted', pg_temp.quiet(1), 'warned');
select pg_temp.attempt('and the server refuses', 'has records', format('select public.admin_remove_empty_clinic(%L, ''Quiet 1'')', pg_temp.c(1)));
-- A warning for a clinic that has used it since is never sent.
select platform_admin.set_clinic_tier(pg_temp.c(2), 'lite');
select public.admin_warn_empty_clinic(pg_temp.c(2));
insert into public.patients (id, clinic_id, name, mrno) values (gen_random_uuid(), pg_temp.c(2), 'P', 'Q3');
select pg_temp.is('used before it went: nothing is sent', (select count(*)::int from public.claim_empty_warnings())::text || platform_admin.has_empty_warnings_due(), '0false');
-- Archive
select pg_temp.attempt('not after 100 days', 'six months', format('select public.admin_set_archived(%L, true)', pg_temp.c(6)));
update public.clinics set onboarding_completed_at = now() - interval '200 days' where id = pg_temp.c(6);
select pg_temp.is('after six months it may be', pg_temp.quiet(6), 'archive');
select pg_temp.attempt('archived', 'ok', format('select public.admin_set_archived(%L, true)', pg_temp.c(6)));
select pg_temp.is('it shows so', pg_temp.quiet(6), 'archived');
select pg_temp.is('nothing of it is gone', (select count(*)::int from public.patients where clinic_id = pg_temp.c(6)), 1);
update public.clinic_members set last_active_at = now() + interval '1 minute' where clinic_id = pg_temp.c(6);
select pg_temp.is('somebody opens it: back by itself', coalesce(pg_temp.quiet(6), '-'), '-');
update public.clinic_members set last_active_at = null where clinic_id = pg_temp.c(6);
select public.admin_set_archived(pg_temp.c(6), false);
select pg_temp.is('brought back by hand', pg_temp.quiet(6), 'archive');
select pg_temp.is('nobody else may call the mailer''s part', has_function_privilege('authenticated', 'public.claim_empty_warnings()', 'execute') or has_function_privilege('anon', 'public.admin_quiet()', 'execute'), false);
select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = 2), 'role', 'authenticated')::text, true);
select pg_temp.attempt('only the owner', 'Not allowed', 'select public.admin_quiet()');

do $$
declare v text;
begin
  select format('RESULTS %s of %s ok. Failed: %s', count(*) filter (where ok), count(*), coalesce(json_agg(json_build_object('name', name, 'got', got)) filter (where not ok), '[]')) into v from res;
  raise exception '%', v;
end $$;
