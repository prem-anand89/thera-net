-- Checks for what the admin panel shows (migration 20270222100000). Rolled back: the last statement raises, with the results.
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

-- Two admins at clinic 1, patients and visits of its own.
insert into u (n) values (4); insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'message-4@example.com', 'authenticated', 'authenticated', now(), now() from u where n = 4;
insert into public.clinic_members (clinic_id, user_id, role, display_name) select pg_temp.c(1), id, 'admin', 'Meena' from u where n = 4;
create temp table v (n int primary key, id uuid default gen_random_uuid());
insert into v (n) values (1), (2), (3);
insert into public.patients (id, clinic_id, mrno, name) values ('00000000-0000-4000-8000-0000000000aa', pg_temp.c(1), 'P1', 'Made up');
insert into public.therapists (id, clinic_id, name) values ('00000000-0000-4000-8000-0000000000bb', pg_temp.c(1), 'T');
insert into public.service_catalog (id, clinic_id, category, name, base_price_paise) values ('00000000-0000-4000-8000-0000000000cc', pg_temp.c(1), 'x', 'x', 70000);
insert into public.visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise)
  select id, pg_temp.c(1), '00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000bb', date_trunc('month', now() at time zone 'Asia/Kolkata')::date - n, '00000000-0000-4000-8000-0000000000cc', 70000, 70000, 100, 0, 'gross_bill', 70000, 70000, 0, 0 from v;
update public.audit_log a set changed_at = now() - case v.n when 1 then 20 when 2 then 10 else 5 end * interval '1 day' from v where a.row_id = v.id and a.action = 'insert';
create function pg_temp.k(p_n int) returns jsonb language sql as $$ select x from jsonb_array_elements(public.admin_clinics()) x where x ->> 'id' = pg_temp.c(p_n)::text $$;
select pg_temp.is('last month is counted', (pg_temp.k(1) ->> 'visitsLastMonth')::int, 3);
select pg_temp.is('this month is not mixed in', (pg_temp.k(1) ->> 'visitsThisMonth')::int, 0);
update public.visits set updated_at = now() where id = (select id from v where n = 1);
select pg_temp.is('the last visit is the last one added, not edited', (pg_temp.k(1) ->> 'lastVisitSavedAt')::timestamptz, now() - interval '5 days');
-- As its own day's removal would; the rule on which day is not what is checked here.
set local session_replication_role = replica;
update public.visits set deleted = true where id = (select id from v where n = 3);
set local session_replication_role = origin;
select pg_temp.is('and not one deleted since', (pg_temp.k(1) ->> 'lastVisitSavedAt')::timestamptz, now() - interval '10 days');
select pg_temp.is('added in 30 days leaves it out too', (public.admin_clinic(pg_temp.c(1)) -> 'used' ->> 'visits')::int, 2);
select pg_temp.is('a clinic without a visit has none', pg_temp.k(2) ->> 'lastVisitSavedAt', null);
select pg_temp.is('the email about not being seen waits 14 days from it', (select due_at from platform_admin.auto_due(now()) where kind = 'quiet' and clinic_id = pg_temp.c(1)), now() + interval '4 days');
select pg_temp.is('has records', (public.admin_clinic(pg_temp.c(1)) ->> 'hasRecords')::boolean, true);
select pg_temp.is('has none', (public.admin_clinic(pg_temp.c(2)) ->> 'hasRecords')::boolean, false);

-- The history.
create function pg_temp.h(p_n int, p_action text) returns jsonb language sql as $$ select jsonb_agg(x) from jsonb_array_elements(public.admin_clinic(pg_temp.c(p_n)) -> 'history') x where x ->> 'action' = p_action $$;
select pg_temp.attempt('a plan change with a note', 'ok', format('select public.admin_change_plan(%L, %L, null, %L)', pg_temp.c(1), 'solo', 'Partner clinic'));
select pg_temp.is('shows the note, once', pg_temp.h(1, 'plan') @> '[{"to": "solo", "note": "Partner clinic"}]' and pg_temp.h(1, 'change_plan') is null, true);
select pg_temp.attempt('another account type', 'ok', format('select public.admin_set_clinic_flags(%L, %L, %L)', pg_temp.c(1), 'free', platform_admin.billing_contact(pg_temp.c(1))));
select pg_temp.is('is that, and no new contact', jsonb_array_length(pg_temp.h(1, 'flags')) = 1 and pg_temp.h(1, 'contact') is null, true);
select pg_temp.is('and does not fix the contact', (select billing_contact from platform_admin.clinic_flags where clinic_id = pg_temp.c(1)), null::uuid);
select pg_temp.attempt('another contact', 'ok', format('select public.admin_set_clinic_flags(%L, %L, %L)', pg_temp.c(1), 'free', (select id from u where n = 4)));
select pg_temp.is('is that, by name, and no new account type', jsonb_array_length(pg_temp.h(1, 'flags')) = 1 and pg_temp.h(1, 'contact') @> '[{"details": {"name": "Meena"}}]', true);
select pg_temp.attempt('the account type again', 'ok', format('select public.admin_set_clinic_flags(%L, %L, %L)', pg_temp.c(1), 'normal', (select id from u where n = 4)));
select pg_temp.is('keeps the chosen contact', platform_admin.billing_contact(pg_temp.c(1)), (select id from u where n = 4));

-- What became of an email.
create function pg_temp.state() returns text language sql as $$ select (pg_temp.h(1, 'message') -> 0 -> 'details' ->> 'state') || coalesce(' ' || (pg_temp.h(1, 'message') -> 0 -> 'details' ->> 'reason'), '') $$;
select public.admin_send_message('00000000-0000-4000-8000-000000000001', 'Hello', 'Hi', pg_temp.c(1), null);
select pg_temp.is('on its way', pg_temp.state(), 'waiting');
select count(*) from public.claim_owner_messages();
select pg_temp.is('tried and not gone', pg_temp.state(), 'failing');
select public.mark_owner_message_emailed('00000000-0000-4000-8000-000000000001', '<1@relay>');
select pg_temp.is('sent, once in the history', pg_temp.state() || jsonb_array_length(pg_temp.h(1, 'message')), 'sent1');
select pg_temp.is('not asked about at once', (select count(*)::int from public.claim_message_checks()), 0);
update platform_admin.messages set emailed_at = now() - interval '2 minutes';
select pg_temp.is('asked about after a minute, with Brevo''s id', (select string_agg(brevo_id, ',') from public.claim_message_checks()), '<1@relay>');
select pg_temp.is('not twice', (select count(*)::int from public.claim_message_checks()), 0);
select public.save_message_outcome('00000000-0000-4000-8000-000000000001', 'delivered');
update platform_admin.messages set checked_at = now() - interval '10 minutes';
select pg_temp.is('delivered is asked again: it may be opened', pg_temp.state() || (select count(*) from public.claim_message_checks()), 'delivered1');
select public.save_message_outcome('00000000-0000-4000-8000-000000000001', 'bounced', 'No such mailbox');
update platform_admin.messages set checked_at = now() - interval '2 days';
select pg_temp.is('bounced is the end of it, with the reason', pg_temp.state() || (select count(*) from public.claim_message_checks()), 'bounced No such mailbox0');
select pg_temp.attempt('the mailer before this still marks one', 'ok', 'select public.mark_owner_message_emailed(p_message => ''00000000-0000-4000-8000-000000000001'')');
select public.admin_send_broadcast('00000000-0000-4000-8000-0000000000b1', 'News', 'Hi', 'notice', array[pg_temp.c(1)]);
update platform_admin.messages set emailed_at = now(), outcome = 'blocked' where broadcast_id is not null and to_email = 'message-4@example.com';
select pg_temp.is('Messages counts those not delivered', (public.admin_broadcasts() -> 0 ->> 'notDelivered')::int, 1);
select pg_temp.is('only the mailer reaches its part', has_function_privilege('authenticated', 'public.claim_message_checks()', 'execute') or has_function_privilege('authenticated', 'public.save_message_outcome(uuid, text, text)', 'execute') or has_function_privilege('authenticated', 'public.mark_owner_message_emailed(uuid, text)', 'execute'), false);
select pg_temp.is('the owner still reaches the panel''s', has_function_privilege('authenticated', 'public.admin_clinics()', 'execute') and has_function_privilege('authenticated', 'public.admin_set_clinic_flags(uuid, text, uuid)', 'execute'), true);

do $$
declare v text;
begin
  select format('RESULTS %s of %s ok. Failed: %s', count(*) filter (where ok), count(*), coalesce(json_agg(json_build_object('name', name, 'got', got)) filter (where not ok), '[]')) into v from res;
  raise exception '%', v;
end $$;
