-- Checks for one email to many clinics (migration 20270204100000). Rolled back: the last statement raises, with the results.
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

update platform_admin.clinic_flags set billing_mark = 'normal' where false;
insert into platform_admin.clinic_flags (clinic_id, billing_mark) values (pg_temp.c(5), 'test') on conflict (clinic_id) do update set billing_mark = 'test';
insert into platform_admin.clinic_flags (clinic_id, archived_at) values (pg_temp.c(6), now()) on conflict (clinic_id) do update set archived_at = now();
update auth.users set raw_user_meta_data = '{"display_name": "Asha"}' where id = (select id from u where n = 2);
create function pg_temp.all() returns uuid[] language sql as $$ select array_agg(id) from cl $$;
create function pg_temp.bulk(p_id int, p_subject text, p_body text, p_kind text, p_clinics uuid[]) returns text language sql as $$
  select format('select public.admin_send_broadcast(%L, %L, %L, %L, %L)', ('00000000-0000-4000-9000-' || lpad(p_id::text, 12, '0'))::uuid, p_subject, p_body, p_kind, p_clinics) $$;
select pg_temp.is('one person, once, however many clinics; no unconfirmed, test or archived', public.admin_audience(pg_temp.all(), 'notice') -> 'people' @> '[{"email": "message-2@example.com", "name": "Asha"}]'::jsonb and jsonb_array_length(public.admin_audience(pg_temp.all(), 'notice') -> 'people') = 1, true);
select pg_temp.is('nobody from a test or archived clinic alone', jsonb_array_length(public.admin_audience(array[pg_temp.c(5), pg_temp.c(6)], 'notice') -> 'people'), 0);
select pg_temp.attempt('a kind is needed', 'Choose the kind', pg_temp.bulk(1, 'Hello', 'x', 'other', pg_temp.all()));
select pg_temp.attempt('a subject too', 'Write a subject', pg_temp.bulk(1, ' ', 'x', 'news', pg_temp.all()));
select pg_temp.attempt('somebody must get it', 'nobody to send it to', pg_temp.bulk(1, 'Hello', 'x', 'news', array[pg_temp.c(5)]));
select pg_temp.is('a refused one leaves nothing', (select count(*)::int from platform_admin.broadcasts), 0);
select pg_temp.attempt('news goes', 'ok', pg_temp.bulk(2, 'News for {clinic}', 'Hi {name}, about {clinic}.', 'news', pg_temp.all()));
select pg_temp.attempt('pressed twice', 'ok', pg_temp.bulk(2, 'News for {clinic}', 'Hi {name}, about {clinic}.', 'news', pg_temp.all()));
select pg_temp.is('one email, filled in', (select count(*) || ' ' || min(body) ~ '^1 Hi Asha, about Message [12]\.$' from platform_admin.messages), true);
select pg_temp.is('a job title is not a name', platform_admin.fill('Hi {name} of {clinic}', 'Therapist', null), 'Hi there of your clinic');
create temp table m as select * from public.claim_owner_messages();
select pg_temp.is('news carries the key to stop it', (select bool_and(unsubscribe = message_id) from m), true);
select pg_temp.is('an unknown key does nothing', public.set_product_news(gen_random_uuid()), false);
select pg_temp.is('stopping works', public.set_product_news((select message_id from m)), true);
select pg_temp.is('and drops what was waiting', (select count(*)::int from platform_admin.messages where emailed_at is null), 0);
select pg_temp.is('they get no more news', public.admin_audience(pg_temp.all(), 'news') ->> 'stopped', '1');
select pg_temp.is('but still notices', jsonb_array_length(public.admin_audience(pg_temp.all(), 'notice') -> 'people'), 1);
select pg_temp.attempt('a notice reaches them', 'ok', pg_temp.bulk(3, 'Terms', 'x', 'notice', pg_temp.all()));
create temp table m2 as select * from public.claim_owner_messages();
select pg_temp.is('with no way to stop it', (select count(*) || ' ' || count(unsubscribe) from m2), '1 0');
select pg_temp.is('nor by its key', public.set_product_news((select message_id from m2)), false);
select public.mark_owner_message_emailed(message_id) from m2;
select pg_temp.is('the list counts it', (select x ->> 'total' || ' ' || (x ->> 'sent') from jsonb_array_elements(public.admin_broadcasts()) x where x ->> 'subject' = 'Terms'), '1 1');
select pg_temp.attempt('a test to myself', 'ok', 'select public.admin_send_test(gen_random_uuid(), ''Hi {name}'', ''About {clinic}'', ''notice'')');
select pg_temp.is('goes to the owner', (select to_email || ' ' || body from platform_admin.messages where to_email = 'message-1@example.com'), 'message-1@example.com About your clinic');
-- The day's room: 200 bulk emails have gone, so another waits, while one to a single clinic still goes.
update platform_admin.messages set emailed_at = now() where emailed_at is null;
insert into platform_admin.messages (id, broadcast_id, to_email, subject, body, emailed_at) select gen_random_uuid(), '00000000-0000-4000-9000-000000000003', 'x@example.com', 's', 'b', now() from generate_series(1, 200);
insert into platform_admin.messages (id, broadcast_id, to_email, subject, body) values (gen_random_uuid(), '00000000-0000-4000-9000-000000000003', 'bulk@example.com', 's', 'b');
insert into platform_admin.messages (id, to_email, subject, body) values (gen_random_uuid(), 'single@example.com', 's', 'b');
select pg_temp.is('no more than 200 bulk emails a day', (select string_agg(to_email, ',') from public.claim_owner_messages()), 'single@example.com');
select pg_temp.is('the public may only stop news', has_function_privilege('anon', 'public.admin_send_broadcast(uuid, text, text, text, uuid[])', 'execute') or has_function_privilege('anon', 'public.admin_audience(uuid[], text)', 'execute') or has_function_privilege('authenticated', 'public.claim_owner_messages()', 'execute'), false);
select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = 2), 'role', 'authenticated')::text, true);
select pg_temp.attempt('only the owner sends', 'Not allowed', pg_temp.bulk(4, 'Hello', 'x', 'notice', pg_temp.all()));

do $$
declare v text;
begin
  select format('RESULTS %s of %s ok. Failed: %s', count(*) filter (where ok), count(*), coalesce(json_agg(json_build_object('name', name, 'got', got)) filter (where not ok), '[]')) into v from res;
  raise exception '%', v;
end $$;
