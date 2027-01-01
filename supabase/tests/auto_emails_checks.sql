-- Checks for automatic emails (migration 20270205100000). Rolled back: the last statement raises, with the results.
begin;
create temp table u (n int primary key, id uuid default gen_random_uuid());
insert into u (n) values (1), (2), (3);  -- 1 TheraNet's owner, 2 a clinic's admin, 3 one whose email is not confirmed
insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'message-' || n || '@example.com', 'authenticated', 'authenticated', now(), case when n < 3 then now() end from u;
insert into platform_admin.owners (user_id) select id from u where n = 1;
create temp table cl (n int primary key, id uuid default gen_random_uuid());
insert into cl (n) select generate_series(1, 6);
-- Each has its own creator but 2, which is that person's second; 5 has none recorded.
insert into public.clinics (id, name, timezone, onboarding_completed_at) select id, 'Message ' || n, 'Asia/Kolkata', now() + n * interval '1 minute' from cl;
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
insert into u (n) values (4); insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'message-4@example.com', 'authenticated', 'authenticated', now(), now() from u where n = 4;
create function pg_temp.send(p_id int, p_subject text, p_body text, p_clinic int, p_user int) returns text language sql as $$
  select format('select public.admin_send_message(%L, %L, %L, %L, %L)', ('00000000-0000-4000-8000-' || lpad(p_id::text, 12, '0'))::uuid, p_subject, p_body,
    case when p_clinic is not null then pg_temp.c(p_clinic) end, (select id from u where n = p_user)) $$;

-- Only these clinics: any others in the database are set aside.
insert into platform_admin.clinic_flags (clinic_id, billing_mark) select id, 'test' from public.clinics where id not in (select id from cl) on conflict (clinic_id) do update set billing_mark = 'test';
-- 1 and 2: the same admin. 3: the owner is its admin. 6: test.
update public.clinic_members set user_id = (select id from u where n = 4) where clinic_id = pg_temp.c(2);
insert into platform_admin.clinic_flags (clinic_id, billing_mark) values (pg_temp.c(6), 'test');
update public.clinics set onboarding_completed_at = now() - interval '10 days' where id in (select id from cl);
create function pg_temp.q_at(p interval) returns int language sql as $$ select platform_admin.queue_auto_emails(now() + p) $$;
create function pg_temp.save(p_kind text, p_on boolean, p_body text default 'Hi {name} at {clinic} {paylink}') returns text language sql as $$
  select format('select public.admin_save_auto_email(%L, %L, %L, %L)', p_kind, p_on, 'About {clinic}', p_body) $$;
select pg_temp.is('six, all off', (select count(*) || ' ' || bool_or((x ->> 'on')::boolean) from jsonb_array_elements(public.admin_auto_emails()) x), '6 false');
select pg_temp.is('off: nothing goes', pg_temp.q_at('1 day'), 0);
select pg_temp.attempt('switching on', 'ok', pg_temp.save('welcome', true));
select pg_temp.attempt('and the nudge', 'ok', pg_temp.save('start', true));
select pg_temp.is('nothing to clinics that qualified before', pg_temp.q_at('1 day'), 0);
-- Clinic 1 joins now.
update public.clinics set onboarding_completed_at = now() + interval '1 minute' where id = pg_temp.c(1);
select pg_temp.is('a new clinic is welcomed', pg_temp.q_at('1 hour'), 1);
select pg_temp.is('once', pg_temp.q_at('2 hours'), 0);
select pg_temp.is('filled in', (select subject || ' | ' || news from platform_admin.messages where auto_kind = 'welcome'), 'About Message 1 | false');
select pg_temp.is('three days with no visit: help, which can be stopped', (select pg_temp.q_at('3 days 2 minutes')), 1);
select pg_temp.is('as product news', (select news from platform_admin.messages where auto_kind = 'start'), true);
-- A week's room: clinic 1 asked for a plan.
insert into public.plan_requests (clinic_id, requested_tier, source, created_at) values (pg_temp.c(1), 'solo', 'account', now());
select pg_temp.attempt('upgrade needs its link', 'Keep {paylink}', pg_temp.save('upgrade', true, 'no link'));
select pg_temp.attempt('upgrade on', 'ok', pg_temp.save('upgrade', true));
select pg_temp.is('not within a week of the last nudge', pg_temp.q_at('4 days'), 0);
select pg_temp.is('after the week', pg_temp.q_at('10 days 1 hour'), 1);
select pg_temp.is('with the link to pay', (select body like '%https://thera-net-three.vercel.app/pay/' || (select id from public.plan_requests where clinic_id = pg_temp.c(1) limit 1) from platform_admin.messages where auto_kind = 'upgrade'), true);
-- Stopped product news: no nudge, but a welcome still.
insert into platform_admin.news_optouts (user_id) select id from u where n = 4;
update public.clinics set onboarding_completed_at = now() + interval '2 minutes' where id = pg_temp.c(2);
select pg_temp.is('welcome still', pg_temp.q_at('1 day'), 1);
select pg_temp.is('no nudge for someone who stopped news', pg_temp.q_at('5 days'), 0);
select pg_temp.is('a test clinic never', (select count(*)::int from platform_admin.messages where clinic_id = pg_temp.c(6)), 0);
select pg_temp.attempt('switching one off', 'ok', pg_temp.save('welcome', false));
select pg_temp.is('drops what had not gone', (select count(*)::int from platform_admin.messages where auto_kind = 'welcome'), 0);
-- Clinic 3 has just joined: an alert the next day, an email on day 3 and one on day 7, until its first visit.
update public.clinics set onboarding_completed_at = date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' + interval '1 day 12 hours', timezone = 'Asia/Kolkata' where id = pg_temp.c(3);
update public.clinics set onboarding_completed_at = now() - interval '10 days' where id in (pg_temp.c(1), pg_temp.c(2));
create function pg_temp.noon(p_days int, p_hour int default 12) returns timestamptz language sql as $$ select (date_trunc('day', now() at time zone 'Asia/Kolkata') + make_interval(days => p_days + 1, hours => p_hour, mins => 5)) at time zone 'Asia/Kolkata' $$;
create function pg_temp.queued(p_kind text) returns int language sql as $$ select count(*)::int from platform_admin.messages where auto_kind = p_kind and clinic_id = pg_temp.c(3) $$;
do $$ begin
  if to_regnamespace('net') is null then
    create schema net;
    create function net.http_post(url text, headers jsonb default null, body jsonb default null, timeout_milliseconds int default 0) returns bigint language sql as 'select 1::bigint';
  end if;
end $$;
select pg_temp.is('the alert is off', platform_admin.send_setup_alerts(pg_temp.noon(1)), 0);
select pg_temp.attempt('alert on', 'ok', pg_temp.save('alert', true));
select pg_temp.is('its words are fixed', (select subject from platform_admin.auto_emails where kind = 'alert'), 'Ready for your first visit?');
select pg_temp.is('nobody has alerts on', platform_admin.send_setup_alerts(pg_temp.noon(1)), 0);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) select user_id, 'https://example.com/' || user_id, 'x', 'x' from public.clinic_members where clinic_id = pg_temp.c(3) and role = 'admin' limit 1;
select pg_temp.is('not before a day has passed', platform_admin.send_setup_alerts(pg_temp.noon(0, 16)), 0);
select pg_temp.is('not in the evening', platform_admin.send_setup_alerts(pg_temp.noon(1, 18)), 0);
select pg_temp.is('the next day', platform_admin.send_setup_alerts(pg_temp.noon(1)), 1);
select pg_temp.is('the alert goes once', platform_admin.send_setup_alerts(pg_temp.noon(2)), 0);
select pg_temp.attempt('day 7 on', 'ok', pg_temp.save('call', true, 'Left: {pending}'));
update platform_admin.auto_emails set body = 'Left: {pending}' where kind = 'start';
update public.clinics set address = 'Road 1', phone = '9', hours_confirmed_at = null, charges_patients = false where id = pg_temp.c(3);
delete from public.service_catalog where clinic_id = pg_temp.c(3);
select pg_temp.q_at(pg_temp.noon(3) - now());
select pg_temp.is('day 3', pg_temp.queued('start') || ' ' || pg_temp.queued('call'), '1 0');
select pg_temp.is('says what is left, and no more', (select body from platform_admin.messages where auto_kind = 'start' and clinic_id = pg_temp.c(3)), E'Left: - Add your services and prices\n- Check your clinic hours\n- Log your first visit');
select pg_temp.q_at(pg_temp.noon(6) - now());
select pg_temp.is('not on day 6', pg_temp.queued('call'), 0);
select pg_temp.q_at(pg_temp.noon(7) - now());
select pg_temp.is('day 7, though day 3 was this week', pg_temp.queued('call'), 1);
select pg_temp.is('and it can be stopped', (select news from platform_admin.messages where auto_kind = 'call' and clinic_id = pg_temp.c(3)), true);
-- The same again with a visit: nothing.
delete from platform_admin.messages where clinic_id = pg_temp.c(3); delete from platform_admin.setup_alerts;
insert into public.patients (id, clinic_id, mrno, name) values ('00000000-0000-4000-8000-0000000000a1', pg_temp.c(3), 'P1', 'Made up');
insert into public.therapists (id, clinic_id, name) values ('00000000-0000-4000-8000-0000000000b1', pg_temp.c(3), 'T');
insert into public.service_catalog (id, clinic_id, category, name, base_price_paise) values ('00000000-0000-4000-8000-0000000000c1', pg_temp.c(3), 'x', 'x', 70000);
insert into public.visits (clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise)
  values (pg_temp.c(3), '00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1', platform_admin.clinic_today(pg_temp.c(3)), '00000000-0000-4000-8000-0000000000c1', 70000, 70000, 100, 0, 'gross_bill', 70000, 70000, 0, 0);
select pg_temp.q_at(pg_temp.noon(7) - now());
select pg_temp.is('none once a visit is logged', pg_temp.queued('start') + pg_temp.queued('call') + platform_admin.send_setup_alerts(pg_temp.noon(2)), 0);
-- A private copy has no pg_net: a stand-in, rolled back with the rest.
do $$ begin
  if to_regnamespace('net') is null then
    create schema net;
    create function net.http_post(url text, headers jsonb default null, body jsonb default null, timeout_milliseconds int default 0) returns bigint language sql as 'select 1::bigint';
  end if;
end $$;
delete from platform_admin.messages; delete from platform_admin.news_optouts;
update platform_admin.auto_emails set on_at = now() - interval '30 days' where on_at is not null;
select pg_temp.attempt('the timer''s function queues and runs', 'ok', 'select public.send_plan_request_emails()');
select pg_temp.is('it queued what was due', (select count(*) > 0 from platform_admin.messages where auto_kind is not null), true);
select pg_temp.is('only the owner reaches these', has_function_privilege('anon', 'public.admin_auto_emails()', 'execute') or has_function_privilege('service_role', 'public.admin_save_auto_email(text, boolean, text, text)', 'execute'), false);
select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = 2), 'role', 'authenticated')::text, true);
select pg_temp.attempt('not another login', 'Not allowed', pg_temp.save('welcome', true));

do $$
declare v text;
begin
  select format('RESULTS %s of %s ok. Failed: %s', count(*) filter (where ok), count(*), coalesce(json_agg(json_build_object('name', name, 'got', got)) filter (where not ok), '[]')) into v from res;
  raise exception '%', v;
end $$;
