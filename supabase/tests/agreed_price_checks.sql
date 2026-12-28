-- Checks for the agreed price and recording payments (migration 20270127100000). Rolled back: nothing is kept. The last
-- statement raises on purpose, so the results come back as the error text.
begin;
create temp table u (n int primary key, id uuid default gen_random_uuid());
insert into u (n) values (1), (2), (3);  -- 1 TheraNet's owner, 2 a clinic's admin, 3 one whose email is not confirmed
insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'agreed-price-' || n || '@example.com', 'authenticated', 'authenticated', now(), case when n < 3 then now() end from u;
insert into platform_admin.owners (user_id) select id from u where n = 1;
create temp table cl (n int primary key, id uuid default gen_random_uuid());
insert into cl (n) select generate_series(1, 6);
-- Each has its own creator but 2, which is that person's second; 5 has none recorded.
insert into public.clinics (id, name, timezone, onboarding_completed_at) select id, 'Agreed price ' || n, 'Asia/Kolkata', now() + n * interval '1 minute' from cl;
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
-- One price list from yesterday, whatever is in force. Later lists are added as data.
alter table platform_admin.plan_versions disable trigger keep_started; alter table platform_admin.plan_terms disable trigger keep_started;
delete from platform_admin.plan_versions; delete from platform_admin.plan_terms;
insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, front_desk, other_logins, visits_per_month, exercises, active_programs, applied_at) values
  ('lite', '2020-01-01', null, null, 1, 0, 2, 50, 10, 5, now()), ('solo', '2020-01-01', 42900, 29900, 1, 1, 2, null, null, null, now()),
  ('clinic', '2020-01-01', 129900, 89900, 5, null, 8, null, null, null, now()), ('clinic_plus', '2020-01-01', 209900, 149900, 10, null, 15, null, null, null, now());
insert into platform_admin.plan_terms (starts_on, launch_until, extra_clinic_percent, applied_at) values ('2020-01-01', pg_temp.today() + 100, 50, now());
create function pg_temp.raise_solo(p_in int, p_month int, p_year int) returns void language sql as $$
  insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, front_desk, other_logins) values ('solo', pg_temp.today() + p_in, p_month, p_year, 1, 1, 2)
  on conflict (plan_tier, starts_on) do update set monthly_paise = excluded.monthly_paise, yearly_per_month_paise = excluded.yearly_per_month_paise $$;

-- ---------- first payment ----------
select pg_temp.is('a first clinic: the list price', pg_temp.q(1, 'solo', 'year', 'pricePaise'), '358800');
select pg_temp.is('an extra clinic: half, rounded up to the rupee', pg_temp.q(2, 'solo', 'month', 'pricePaise'), '21500');
select pg_temp.is('nobody recorded as creator: the owner decides', pg_temp.q(5, 'solo', 'month', 'hold') || coalesce(pg_temp.q(5, 'solo', 'month', 'pricePaise'), ''), 'creator');
select pg_temp.attempt('a price is needed', 'above 0', format('select public.admin_record_payment(gen_random_uuid(), %L, ''solo'', ''year'', 0, 0, 0, ''waived'', pg_temp.today())', pg_temp.c(1)));
select pg_temp.attempt('no money: say so', 'Waived', format('select public.admin_record_payment(gen_random_uuid(), %L, ''solo'', ''year'', 358800, 0, 0, ''upi'', pg_temp.today())', pg_temp.c(1)));
select pg_temp.attempt('not in the future', 'last 60 days', format('select public.admin_record_payment(gen_random_uuid(), %L, ''solo'', ''year'', 358800, 358800, 0, ''upi'', pg_temp.today() + 1)', pg_temp.c(1)));
select pg_temp.attempt('Starter is not bought', 'Choose a plan', format('select public.admin_record_payment(gen_random_uuid(), %L, ''lite'', ''year'', 358800, 358800, 0, ''upi'', pg_temp.today())', pg_temp.c(1)));
select pg_temp.attempt('credit that is not there', 'credit has changed', format('select public.admin_record_payment(gen_random_uuid(), %L, ''solo'', ''year'', 358800, 0, 358800, ''credit'', pg_temp.today())', pg_temp.c(1)));
select pg_temp.attempt('paid', 'ok', format('select public.admin_record_payment(%L, %L, ''solo'', ''year'', 358800, 358800, 0, ''upi'', pg_temp.today(), ''111122223333'')', '00000000-0000-4000-8000-000000000001', pg_temp.c(1)));
select pg_temp.attempt('pressed twice', 'ok', format('select public.admin_record_payment(%L, %L, ''solo'', ''year'', 358800, 358800, 0, ''upi'', pg_temp.today(), ''111122223333'')', '00000000-0000-4000-8000-000000000001', pg_temp.c(1)));
select pg_temp.is('is one payment', (select count(*)::int from platform_admin.subscription_payments where clinic_id = pg_temp.c(1)), 1);
select pg_temp.attempt('one reference, one payment', 'already on a payment from Agreed price 1', format('select public.admin_record_payment(gen_random_uuid(), %L, ''solo'', ''month'', 21500, 21500, 0, ''upi'', pg_temp.today(), '' 111122223333'')', pg_temp.c(2)));
select pg_temp.is('the plan is on, for a year', (select plan_tier || status || pg_temp.until(1) from public.clinic_plans where clinic_id = pg_temp.c(1)), 'soloactive365');
select pg_temp.is('the price is agreed, as a launch price', (select price_paise || period || launch from platform_admin.agreed_prices where clinic_id = pg_temp.c(1)), '358800yeartrue');

-- ---------- launch price ----------
select pg_temp.pass(1, 360);
select pg_temp.raise_solo(-1, 59900, 49900);
update platform_admin.plan_terms set launch_until = pg_temp.today() - 50;
select pg_temp.is('the launch price stays after it has ended and the list went up', pg_temp.q(1, 'solo', 'year', 'pricePaise') || pg_temp.q(1, 'solo', 'year', 'why'), '358800launch');
select pg_temp.is('no notice is ever due for it', platform_admin.notice_due(pg_temp.c(1)), null::jsonb);
select pg_temp.pass(1, 12);
select pg_temp.is('7 days after the end is on time', pg_temp.q(1, 'solo', 'year', 'pricePaise') || pg_temp.q(1, 'solo', 'year', 'why'), '358800launch');
select pg_temp.pass(1, 1);
select pg_temp.is('8 days is late: the launch price is gone', pg_temp.q(1, 'solo', 'year', 'hold') || coalesce(pg_temp.q(1, 'solo', 'year', 'pricePaise'), ''), 'yearly_ended');
select pg_temp.is('unless the money came on time and is recorded late', platform_admin.quote(pg_temp.c(1), 'solo', 'year', pg_temp.today() - 1) ->> 'pricePaise', '358800');
select pg_temp.pass(1, -3);
select pg_temp.pay(1, 'solo', 'year');
select pg_temp.is('a renewal in the 7 days runs on from the old end, and stays a launch price', pg_temp.until(1) || (select launch::text from platform_admin.agreed_prices where clinic_id = pg_temp.c(1)), '360true');
delete from platform_admin.plan_versions where starts_on > '2020-01-01';

-- ---------- 30 days' notice ----------
select pg_temp.pay(3, 'solo', 'month');
select pg_temp.is('monthly is not a launch price', (select launch from platform_admin.agreed_prices where clinic_id = pg_temp.c(3)), false);
select pg_temp.is('nothing to tell while the list stays', platform_admin.notice_due(pg_temp.c(3)), null::jsonb);
select pg_temp.raise_solo(10, 49900, 34900);
select pg_temp.is('a scheduled rise needs a notice, for renewals 30 days on', platform_admin.notice_due(pg_temp.c(3)) ->> 'newPaise' || ' ' || ((platform_admin.notice_due(pg_temp.c(3)) ->> 'from')::date - pg_temp.today()), '49900 30');
select pg_temp.is('and is in the list of notices', (select count(*)::int from jsonb_array_elements(public.admin_price_notices()) x where x ->> 'clinicId' = pg_temp.c(3)::text and (x ->> 'canEmail')::boolean), 1);
select pg_temp.raise_solo(-1, 49900, 34900);
select pg_temp.is('without a notice the renewal keeps its price', pg_temp.q(3, 'solo', 'month', 'pricePaise'), '42900');
select pg_temp.attempt('a price that changed since is refused', 'prices have changed', format('select public.admin_send_price_notices(jsonb_build_object(%L::text, 48900))', pg_temp.c(3)));
select pg_temp.attempt('the notice goes out', 'ok', format('select public.admin_send_price_notices(jsonb_build_object(%L::text, 49900))', pg_temp.c(3)));
select pg_temp.is('once', platform_admin.notice_due(pg_temp.c(3)), null::jsonb);
select pg_temp.pass(3, 31);
select pg_temp.is('a notice that was never emailed does not count', pg_temp.q(3, 'solo', 'month', 'pricePaise'), '42900');
create temp table mail as select * from public.claim_price_notices();
select pg_temp.is('the mailer gets it, with a new day at least 30 days ahead', (select plan_tier || old_paise || '>' || new_paise || ' ' || (effective_from - pg_temp.today()) from mail where clinic_name = 'Agreed price 3'), 'solo42900>49900 30');
select public.mark_price_notice_emailed(notice_id) from mail;
select pg_temp.is('it is not sent again', (select count(*)::int from public.claim_price_notices()), 0);
select pg_temp.is('a renewal before that day keeps the old price', pg_temp.q(3, 'solo', 'month', 'pricePaise') || pg_temp.q(3, 'solo', 'month', 'why'), '42900agreed');
select pg_temp.pay(3, 'solo', 'month');
select pg_temp.is('the renewal is 30 days more', pg_temp.until(3), 29);
select pg_temp.pass(3, 29);
select pg_temp.is('one day short of 30: still the old price', pg_temp.q(3, 'solo', 'month', 'pricePaise'), '42900');
update platform_admin.price_notices set effective_from = pg_temp.today() where clinic_id = pg_temp.c(3);
select pg_temp.is('from that day on: the new price', pg_temp.q(3, 'solo', 'month', 'pricePaise') || pg_temp.q(3, 'solo', 'month', 'why'), '49900notice');
select pg_temp.raise_solo(0, 69900, 34900);
select pg_temp.is('never more than the notice said', pg_temp.q(3, 'solo', 'month', 'pricePaise'), '49900');
select pg_temp.raise_solo(0, 39900, 24900);
select pg_temp.is('a cheaper list counts at once', pg_temp.q(3, 'solo', 'month', 'pricePaise') || pg_temp.q(3, 'solo', 'month', 'why'), '39900cheaper');
delete from platform_admin.plan_versions where starts_on > pg_temp.today();
select pg_temp.pay(4, 'solo', 'month');
select pg_temp.raise_solo(0, 69900, 34900);
select pg_temp.attempt('no confirmed email, no notice', 'no confirmed email', format('select public.admin_send_price_notices(jsonb_build_object(%L::text, 69900))', pg_temp.c(4)));
delete from platform_admin.plan_versions where starts_on > '2020-01-01';

-- ---------- credit, and undo ----------
update platform_admin.plan_terms set launch_until = pg_temp.today() + 100;
update public.clinic_plans set max_front_desk = 7 where clinic_id = pg_temp.c(6);
update public.clinics set created_by = (select id from u where n = 3) where id = pg_temp.c(6);
update public.clinics set created_by = null where id = pg_temp.c(4);
select pg_temp.pay(6, 'solo', 'year');
select pg_temp.pass(6, 165);
select pg_temp.is('unused days come off another plan: 200 of 365', pg_temp.q(6, 'clinic', 'month', 'creditPaise'), '196700');
select pg_temp.is('but not off a renewal, which runs on', pg_temp.q(6, 'solo', 'year', 'creditPaise') || ' ' || (pg_temp.q(6, 'solo', 'year', 'startsOn')::date - pg_temp.today()), '0 200');
select pg_temp.pay(6, 'clinic', 'month');
select pg_temp.is('a month of Practice paid by credit alone, the rest is kept', pg_temp.until(6) || ' ' || platform_admin.credit_balance(pg_temp.c(6)), '30 66800');
select pg_temp.is('the overview reads the new end day', (select days_remaining from platform_admin.clinics_overview where clinic_id = pg_temp.c(6)), 30);
select pg_temp.pass(6, 15);
select pg_temp.is('credit is worth its value again: half of 1,299 and the 668 left', pg_temp.q(6, 'clinic_plus', 'month', 'creditPaise'), '131800');
select pg_temp.is('the balance also comes off a renewal', pg_temp.q(6, 'clinic', 'month', 'creditPaise'), '66800');
select pg_temp.pay(6, 'clinic_plus', 'month');
select pg_temp.is('credit first, money for the rest', (select amount_paise || '+' || credit_paise from platform_admin.subscription_payments where clinic_id = pg_temp.c(6) and plan_tier = 'clinic_plus'), '78100+131800');
create temp table ids as select id, plan_tier from platform_admin.subscription_payments where clinic_id = pg_temp.c(6);
select pg_temp.attempt('only the latest can be undone', 'later payment first', format('select public.admin_undo_payment(%L, ''x'')', (select id from ids where plan_tier = 'clinic')));
select pg_temp.attempt('with a reason', 'Write why', format('select public.admin_undo_payment(%L, '' '')', (select id from ids where plan_tier = 'clinic_plus')));
select pg_temp.attempt('undone', 'ok', format('select public.admin_undo_payment(%L, ''Bounced'')', (select id from ids where plan_tier = 'clinic_plus')));
select pg_temp.is('the plan, its time, credit, price and hand-set limit are back', (select p.plan_tier || pg_temp.until(6) || ' ' || platform_admin.credit_balance(p.clinic_id) || ' ' || g.price_paise || ' ' || p.max_front_desk from public.clinic_plans p join platform_admin.agreed_prices g using (clinic_id) where clinic_id = pg_temp.c(6)), 'clinic15 66800 129900 7');
select pg_temp.attempt('not twice', 'already undone', format('select public.admin_undo_payment(%L, ''x'')', (select id from ids where plan_tier = 'clinic_plus')));
select public.admin_change_plan(pg_temp.c(6), 'lite');
select pg_temp.is('going to Starter keeps the unused part as credit', platform_admin.credit_balance(pg_temp.c(6)), 131800::bigint);
select pg_temp.is('and Starter has no end day', (select renewal_status from platform_admin.clinics_overview where clinic_id = pg_temp.c(6)), 'exempt_unpaid');
select pg_temp.attempt('a payment from before the plan changed is not undone', 'plan has changed', format('select public.admin_undo_payment(%L, ''x'')', (select id from ids where plan_tier = 'clinic')));
select pg_temp.attempt('a gift leaves the credit alone', 'ok', format('select public.admin_record_payment(gen_random_uuid(), %L, ''solo'', ''month'', 42900, 0, 131800, ''waived'', pg_temp.today())', pg_temp.c(6)));
select pg_temp.is('it does', platform_admin.credit_balance(pg_temp.c(6)), 131800::bigint);

-- ---------- a request keeps its price ----------
insert into public.plan_requests (clinic_id, requested_tier, billing, source, created_by) values (pg_temp.c(2), 'clinic', 'yearly', 'signup', (select id from u where n = 2));
insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, other_logins) values ('clinic', pg_temp.today(), 199900, 149900, 5, 8);
update public.plan_requests set priced_on = pg_temp.today() - 10 where clinic_id = pg_temp.c(2);
select pg_temp.is('for 30 days', pg_temp.q(2, 'clinic', 'year', 'pricePaise') || pg_temp.q(2, 'clinic', 'year', 'why'), '539400request');
select pg_temp.is('the payment page says the same', (select public.plan_request_price(id) -> 'choices' -> 0 ->> 'amount' from public.plan_requests where clinic_id = pg_temp.c(2)), '5394');
update public.plan_requests set priced_on = pg_temp.today() - 30 where clinic_id = pg_temp.c(2);
select pg_temp.is('then the price of today', pg_temp.q(2, 'clinic', 'year', 'pricePaise'), '899400');
select pg_temp.pay(2, 'clinic', 'year');
select pg_temp.is('paying closes the request', (select count(*)::int from public.plan_requests where clinic_id = pg_temp.c(2) and handled_at is null), 0);
select pg_temp.is('the page reads it all', (select concat_ws(' ', x -> 'agreed' ->> 'pricePaise', x -> 'renewal' ->> 'pricePaise', jsonb_array_length(x -> 'payments'), x -> 'payments' -> 0 ->> 'canUndo') from public.admin_clinic_money(pg_temp.c(2)) x), '899400 899400 1 true');

-- ---------- the renewal link and the receipt (20270128100000) ----------
create function pg_temp.link(p_n int) returns uuid language sql as $$ select id from platform_admin.renewal_links where clinic_id = pg_temp.c(p_n) $$;
create function pg_temp.page(p_n int, p_key text) returns text language sql as $$ select public.plan_renewal_payment(pg_temp.link(p_n)) ->> p_key $$;
select pg_temp.is('every clinic that paid has a link, in its own page too', (public.admin_clinic_money(pg_temp.c(2)) ->> 'payLink')::uuid, pg_temp.link(2));
select pg_temp.is('no such link', public.plan_renewal_payment(gen_random_uuid()), null::jsonb);
select pg_temp.is('no money is asked long before the end', pg_temp.page(2, 'state'), 'paid');
select pg_temp.pass(2, 334);
select pg_temp.is('still not 31 days before', pg_temp.page(2, 'state'), 'paid');
select pg_temp.pass(2, 1);
select pg_temp.is('from 30 days before: the agreed price', pg_temp.page(2, 'state') || pg_temp.page(2, 'amount'), 'pay8994');
insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, other_logins) values ('clinic', pg_temp.today() - 1, 299900, 249900, 5, 8);
delete from platform_admin.plan_versions where plan_tier = 'clinic' and starts_on = pg_temp.today();
select pg_temp.is('a dearer list does not reach a launch price', pg_temp.page(2, 'amount'), '8994');
select pg_temp.pass(2, 38);
select pg_temp.is('late, the page asks the list price', pg_temp.page(2, 'state') || pg_temp.page(2, 'amount'), 'pay14994');
update public.clinics set currency_code = 'AED' where id = pg_temp.c(2);
select pg_temp.is('no UPI for a clinic outside rupees', pg_temp.page(2, 'state'), 'ask');
select pg_temp.is('nothing about a person', (select count(*)::int from public.plan_renewal_payment(pg_temp.link(2)) x where x::text ~* 'example.com|agreed-price-'), 0);
-- A monthly plan: the page asks in its last 7 days only.
select pg_temp.pass(6, pg_temp.until(6) - 5);
select pg_temp.is('credit that covers it', pg_temp.page(6, 'state') || ' ' || pg_temp.page(6, 'credit') || ' ' || pg_temp.page(6, 'amount'), 'covered 429 0');
update platform_admin.subscription_payments set credited_paise = 10000 where clinic_id = pg_temp.c(6) and credited_paise > 0;
update platform_admin.subscription_payments set credit_paise = 0 where clinic_id = pg_temp.c(6);
select pg_temp.is('credit that covers a part', (select x ->> 'state' || ' ' || ((x ->> 'credit')::int + (x ->> 'amount')::int) || ' ' || ((x ->> 'credit')::int > 0) from public.plan_renewal_payment(pg_temp.link(6)) x), 'pay 429 true');
create temp table was as select pg_temp.link(6) as id;
select public.admin_change_plan(pg_temp.c(6), 'lite');
select pg_temp.is('off the plan it paid for: nothing to pay', pg_temp.page(6, 'state'), 'closed');
select pg_temp.pay(6, 'solo', 'month');
select pg_temp.is('the link stays the same one', pg_temp.link(6), (select id from was));
-- A monthly plan is asked for in its last 7 days only (20270131100000).
create temp table left6 as select pg_temp.until(6) as d;
select pg_temp.pass(6, (select d from left6) - 8);
select pg_temp.is('monthly: nothing to pay 8 days before', pg_temp.page(6, 'state'), 'paid');
select pg_temp.pass(6, 1);
select pg_temp.is('monthly: asked from 7 days before', pg_temp.page(6, 'state') in ('pay', 'covered'), true);
select pg_temp.pass(6, 7 - (select d from left6));
select pg_temp.is('no receipt unless asked for', (select count(*)::int from public.claim_payment_receipts()), 0);
create function pg_temp.receipt(p_n int, p_ref text) returns void language sql as $$
  select public.admin_record_payment(gen_random_uuid(), pg_temp.c(p_n), 'solo', 'month', 42900, 42900, (platform_admin.quote(pg_temp.c(p_n), 'solo', 'month') ->> 'creditPaise')::bigint, 'upi', pg_temp.today(), p_ref, null, true) $$;
select pg_temp.receipt(3, 'REC-3');
select pg_temp.receipt(4, 'REC-4');
select pg_temp.is('a receipt waits, but not for a contact without a confirmed email', (select string_agg(payment_reference, ',') from platform_admin.subscription_payments where receipt_wanted), 'REC-3');
create temp table rec as select * from public.claim_payment_receipts();
select pg_temp.is('the mailer gets it', (select clinic_name || ' ' || amount_paise || ' ' || method || ' ' || reference || ' ' || admin_email from rec), 'Agreed price 3 42900 upi REC-3 agreed-price-2@example.com');
select public.mark_payment_receipt_emailed(payment_id) from rec;
select pg_temp.is('once, and the page says so', (select count(*)::int from public.claim_payment_receipts())::text || (select x ->> 'receipt' from jsonb_array_elements(public.admin_clinic_money(pg_temp.c(3)) -> 'payments') x where x ->> 'reference' = 'REC-3'), '0sent');

-- ---------- renewal reminders (20270129100000) ----------
-- Every clinic is at 11 in the morning, whatever the time of the check: only clinic 3 matters from here.
delete from platform_admin.subscription_payments; delete from platform_admin.agreed_prices; delete from platform_admin.renewal_reminders;
delete from platform_admin.plan_versions where starts_on > '2020-01-01'; delete from public.plan_requests;
create function pg_temp.at_hour(p_hour int) returns void language sql as $$
  update public.clinics set timezone = (select name from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name) = p_hour limit 1) where id = pg_temp.c(3) $$;
create function pg_temp.ends_in(p_days int) returns void language sql as $$
  update platform_admin.subscription_payments set valid_until = platform_admin.clinic_today(pg_temp.c(3)) + p_days where clinic_id = pg_temp.c(3) and voided_at is null and ended_at is null $$;
create function pg_temp.claimed() returns text language sql as $$ select coalesce(string_agg(days_left || ' ' || (page ->> 'state') || ' ' || (page ->> 'amount') || ' ' || admin_email, ';'), '-') from public.claim_renewal_reminders() $$;
select pg_temp.at_hour(11);
select pg_temp.pay(3, 'solo', 'month');
select pg_temp.ends_in(8);
select pg_temp.is('nothing 8 days before', platform_admin.write_renewal_reminders(), 0);
select pg_temp.ends_in(7);
update public.clinics set timezone = (select name from pg_timezone_names where name like 'Etc/GMT%' and extract(hour from now() at time zone name) = 3 limit 1) where id = pg_temp.c(3);
select pg_temp.ends_in(7);
select pg_temp.is('nor at 3 in the night', platform_admin.write_renewal_reminders(), 0);
select pg_temp.at_hour(11); select pg_temp.ends_in(7);
select pg_temp.is('7 days before: one', platform_admin.write_renewal_reminders(), 1);
select pg_temp.is('once', platform_admin.write_renewal_reminders(), 0);
create temp table rem as select * from public.claim_renewal_reminders();
select pg_temp.is('the mailer gets the page''s own numbers and link', (select days_left || ' ' || (page ->> 'state') || ' ' || (page ->> 'amount') || ' ' || (link = pg_temp.link(3)) || ' ' || admin_email from rem), '7 pay 429 true agreed-price-2@example.com');
select pg_temp.is('not again within the 10 minutes', pg_temp.claimed(), '-');
select public.mark_renewal_reminder_emailed(reminder_id) from rem;
select pg_temp.is('it is in the clinic''s history', (select count(*)::int from platform_admin.actions where clinic_id = pg_temp.c(3) and action = 'renewal_reminder'), 1);
update platform_admin.renewal_reminders set valid_until = platform_admin.clinic_today(clinic_id) + 1; select pg_temp.ends_in(1);
select pg_temp.is('the day before: the second', platform_admin.write_renewal_reminders(), 1);
update public.clinic_plans set plan_tier = 'clinic' where clinic_id = pg_temp.c(3);
select pg_temp.is('not when it has left the plan', pg_temp.claimed(), '-');
update public.clinic_plans set plan_tier = 'solo' where clinic_id = pg_temp.c(3);
insert into platform_admin.clinic_flags (clinic_id, billing_mark) values (pg_temp.c(3), 'free') on conflict (clinic_id) do update set billing_mark = 'free';
select pg_temp.is('nor a clinic that is free by choice', pg_temp.claimed(), '-');
update platform_admin.clinic_flags set billing_mark = 'normal' where clinic_id = pg_temp.c(3);
select public.admin_set_reminders(false);
select pg_temp.is('nor with the switch off', pg_temp.claimed() || (public.admin_reminders() ->> 'on') || platform_admin.has_reminders_due(), '-falsefalse');
select public.admin_set_reminders(true);
select pg_temp.is('on again, it is waiting', platform_admin.has_reminders_due(), true);
select pg_temp.ends_in(31);
select pg_temp.is('a clinic that has renewed gets no late reminder', pg_temp.claimed(), '-');
select pg_temp.ends_in(4);
select pg_temp.is('a new end day starts afresh, and a missed day is made up for', platform_admin.write_renewal_reminders() || ' ' || pg_temp.claimed(), '1 4 pay 429 agreed-price-2@example.com');
select pg_temp.ends_in(-1);
select pg_temp.is('nothing after the end', platform_admin.write_renewal_reminders() || pg_temp.claimed(), '0-');
select pg_temp.is('the panel counts what was sent', public.admin_reminders() ->> 'sent', '1');

-- ---------- "I have paid" (20270130100000) ----------
delete from platform_admin.subscription_payments; delete from platform_admin.agreed_prices; delete from public.plan_requests; delete from platform_admin.check_mails;
select platform_admin.set_clinic_tier(id, 'lite') from cl;
update public.clinics set timezone = 'Asia/Kolkata', currency_code = 'INR' where id in (select id from cl);
update public.clinics set created_by = gen.id from (select id from u where n = 3) gen where clinics.id = pg_temp.c(4);
update public.clinics set created_by = null where id = pg_temp.c(6);
create temp table rq (n int primary key, id uuid default gen_random_uuid());
insert into rq (n) values (1), (2), (4);
insert into public.plan_requests (id, clinic_id, requested_tier, source, billing, created_by, emailed_at) select rq.id, pg_temp.c(rq.n), 'solo', 'signup', case rq.n when 1 then 'yearly' end, (select id from u where u.n = 2), now() from rq;
create function pg_temp.r(p_n int) returns uuid language sql as $$ select id from rq where n = p_n $$;
create function pg_temp.sees(p_link uuid) returns text language sql as $$ select concat_ws(' ', x ->> 'state', x ->> 'tier', x ->> 'canSayPaid') from public.payment_check_state(p_link) x $$;
create function pg_temp.check_id(p_n int) returns uuid language sql as $$ select p.id from platform_admin.subscription_payments p where p.clinic_id = pg_temp.c(p_n) and platform_admin.is_unchecked(p) $$;
create function pg_temp.mails() returns text language sql as $$ select coalesce(string_agg(kind || ' ' || clinic_name || ' ' || coalesce(contact_email, 'none') || ' ' || now_tier, ';' order by kind, clinic_name), '-') from public.claim_payment_check_mails() $$;
create function pg_temp.plan(p_n int) returns text language sql as $$ select plan_tier || coalesce(pg_temp.until(p_n)::text, '') from public.clinic_plans where clinic_id = pg_temp.c(p_n) $$;
select pg_temp.is('the page may offer it', pg_temp.sees(pg_temp.r(1)), 'true');
select pg_temp.is('an unknown link says nothing', public.payment_check_state(gen_random_uuid()), null::jsonb);
select pg_temp.is('not 12 digits', public.say_paid(pg_temp.r(1), 'year', 3588, '12345') || public.say_paid(pg_temp.r(1), 'year', 3588, null) || public.say_paid(pg_temp.r(1), 'year', 3588, '41283390117a'), 'referencereferencereference');
select pg_temp.is('another amount, or a period that was not offered', public.say_paid(pg_temp.r(1), 'year', 1, '412833901175') || public.say_paid(pg_temp.r(1), 'month', 429, '412833901175'), 'priceprice');
select pg_temp.is('an unknown link', public.say_paid(gen_random_uuid(), 'year', 3588, '412833901175'), 'closed');
select pg_temp.is('nothing was saved', pg_temp.plan(1) || (select count(*) from platform_admin.subscription_payments), 'lite0');
select pg_temp.is('paid, with the number as the app shows it', public.say_paid(pg_temp.r(1), 'year', 3588, ' 4128 3390 1175 '), 'ok');
select pg_temp.is('the plan is on at once, for the year', pg_temp.plan(1), 'solo365');
select pg_temp.is('pressed twice is one payment', public.say_paid(pg_temp.r(1), 'year', 3588, '412833901175') || (select count(*) from platform_admin.subscription_payments), 'ok1');
select pg_temp.is('the page says it is being checked', pg_temp.sees(pg_temp.r(1)), 'checking solo');
select pg_temp.is('no second one while it is checked', public.say_paid(pg_temp.r(1), 'year', 3588, '999999999999'), 'blocked');
select pg_temp.is('the same number for another clinic', public.say_paid(pg_temp.r(2), 'month', 215, '412833901175'), 'used');
select pg_temp.is('nothing about a person on the page', (select count(*)::int from public.payment_check_state(pg_temp.r(1)) x where x::text ~* 'example.com|agreed-price-|4128'), 0);
select pg_temp.is('the panel lists it', (select x ->> 'clinic' || ' ' || (x ->> 'amountPaise') || ' ' || (x ->> 'reference') || ' ' || (x ->> 'renewal') from jsonb_array_elements(public.admin_payment_checks()) x), 'Agreed price 1 358800 412833901175 false');
select pg_temp.is('no Undo on it', (select (x ->> 'canUndo') || (x ->> 'checking') from jsonb_array_elements(public.admin_clinic_money(pg_temp.c(1)) -> 'payments') x), 'falsetrue');
select pg_temp.attempt('nor on the server', 'Press Received', format('select public.admin_undo_payment(%L, ''x'')', pg_temp.check_id(1)));
select pg_temp.attempt('nor is the same money recorded by hand', 'says it has paid', format('select public.admin_record_payment(gen_random_uuid(), %L, ''solo'', ''year'', 358800, 358800, 0, ''upi'', pg_temp.today())', pg_temp.c(1)));
select pg_temp.is('support is told, once', pg_temp.mails() || ' ' || pg_temp.mails(), 'said_paid Agreed price 1 agreed-price-2@example.com solo -');
select pg_temp.is('no receipt before it is checked', (select count(*)::int from public.claim_payment_receipts()), 0);
select pg_temp.is('no reminder on the same day', platform_admin.write_open_checks(), 0);
update platform_admin.subscription_payments set said_paid_at = now() - interval '21 hours';
select pg_temp.is('but the next morning', platform_admin.write_open_checks() || ' ' || pg_temp.mails(), '1 still_open Agreed price 1 agreed-price-2@example.com solo');
select platform_admin.write_open_checks();
select public.admin_check_payment(pg_temp.check_id(1), true);
select pg_temp.is('received: the plan stays, the receipt goes, no more mail about it', pg_temp.plan(1) || ' ' || (select count(*) from public.claim_payment_receipts()) || ' ' || pg_temp.mails(), 'solo365 1 -');
select pg_temp.is('it can be undone like any other', (select (x ->> 'canUndo') || (x ->> 'checking') from jsonb_array_elements(public.admin_clinic_money(pg_temp.c(1)) -> 'payments') x), 'truefalse');
select pg_temp.attempt('answered once', 'answered already', format('select public.admin_check_payment(%L, false)', (select id from platform_admin.subscription_payments where clinic_id = pg_temp.c(1))));
select pg_temp.is('its history says both', (select string_agg(action, ',' order by action) from platform_admin.actions where clinic_id = pg_temp.c(1) and action in ('said_paid', 'payment') and details ->> 'id' = (select id::text from platform_admin.subscription_payments where clinic_id = pg_temp.c(1))), 'payment,said_paid');
-- A renewal, by the clinic's own link.
select pg_temp.is('a renewal that is not due yet', public.say_paid(pg_temp.link(1), 'year', 3588, '500000000001'), 'closed');
select pg_temp.pass(1, 360);
update platform_admin.subscription_payments set checked_at = checked_at - interval '1 hour', created_at = created_at - interval '1 hour';
select pg_temp.is('a renewal', public.say_paid(pg_temp.link(1), 'year', 3588, '500000000001') || pg_temp.plan(1), 'oksolo370');
select public.admin_check_payment(pg_temp.check_id(1), false);
select pg_temp.is('not received: back to what was paid for, at the same price', pg_temp.plan(1) || ' ' || (select price_paise || launch::text from platform_admin.agreed_prices where clinic_id = pg_temp.c(1)), 'solo5 358800true');
select pg_temp.is('the clinic is told', pg_temp.mails(), 'not_received Agreed price 1 agreed-price-2@example.com solo');
select pg_temp.is('and may not do it again', pg_temp.sees(pg_temp.link(1)) || public.say_paid(pg_temp.link(1), 'year', 3588, '500000000002'), 'falseblocked');
select pg_temp.is('nor for the other clinic of the same person', pg_temp.sees(pg_temp.r(2)), 'false');
update platform_admin.subscription_payments set voided_at = voided_at - interval '1 minute' where voided_at is not null;
select pg_temp.pay(1, 'solo', 'year');
select pg_temp.is('until the owner has recorded a payment', pg_temp.sees(pg_temp.r(2)) || pg_temp.sees(pg_temp.link(1)), 'truetrue');
-- A first payment that never came.
select pg_temp.is('no yearly or monthly said: both are offered', public.say_paid(pg_temp.r(4), 'month', 429, '600000000001') || pg_temp.plan(4), 'oksolo30');
select pg_temp.mails();
select public.admin_check_payment(pg_temp.check_id(4), false);
select pg_temp.is('back on Starter, and its page asks again', pg_temp.plan(4) || ' ' || (select handled_at is null from public.plan_requests where id = pg_temp.r(4)) || ' ' || (select (public.plan_request_price(pg_temp.r(4)) ->> 'hold') is null), 'lite true true');
update platform_admin.check_mails set emailed_at = now() where attempts > 0;
select pg_temp.is('no mail to a contact without a confirmed email', pg_temp.mails() || platform_admin.has_check_mails_due(), '-false');
select pg_temp.is('the refused number does not work elsewhere', public.say_paid(pg_temp.r(2), 'month', 215, '600000000001'), 'used');
-- The owner moved it to Starter before answering.
select pg_temp.is('the half price of an extra clinic', public.say_paid(pg_temp.r(2), 'month', 215, '700000000001'), 'ok');
select public.admin_change_plan(pg_temp.c(2), 'lite');
select pg_temp.is('credit from money that is not checked', platform_admin.credit_balance(pg_temp.c(2)), 21500::bigint);
select public.admin_check_payment(pg_temp.check_id(2), false);
select pg_temp.is('goes when it was not received', platform_admin.credit_balance(pg_temp.c(2))::text || pg_temp.plan(2), '0lite');
select pg_temp.is('nobody calls it from a browser', has_function_privilege('anon', 'public.say_paid(uuid, text, int, text)', 'execute') or has_function_privilege('authenticated', 'public.say_paid(uuid, text, int, text)', 'execute')
  or has_function_privilege('authenticated', 'public.payment_check_state(uuid)', 'execute') or has_function_privilege('authenticated', 'platform_admin.record_payment(uuid, uuid, text, text, bigint, bigint, bigint, text, date, text, text, boolean, boolean)', 'execute'), false);
select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = 2), 'role', 'authenticated')::text, true);
select pg_temp.attempt('only the owner answers', 'Not allowed', 'select public.admin_check_payment(gen_random_uuid(), true)');
select pg_temp.attempt('or sees them', 'Not allowed', 'select public.admin_payment_checks()');

-- ---------- the price of an upgrade (20270201100000) ----------
select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = 1), 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint)))::text, true);
delete from platform_admin.check_mails; delete from platform_admin.subscription_payments; delete from platform_admin.agreed_prices; delete from public.plan_requests;
select platform_admin.set_clinic_tier(id, 'lite') from cl;
create temp table up (id uuid);
create function pg_temp.asks(p_tier text, p_billing text) returns void language sql as $$
  delete from public.plan_requests where clinic_id = pg_temp.c(1) and handled_at is null; delete from up;
  with x as (insert into public.plan_requests (clinic_id, requested_tier, source, billing, created_by, emailed_at) values (pg_temp.c(1), p_tier, 'account', p_billing, (select id from u where u.n = 2), now()) returning id) insert into up select id from x $$;
create function pg_temp.costs() returns text language sql as $$
  select concat_ws(' ', v ->> 'hold', (select string_agg(concat_ws(' ', x ->> 'period', x ->> 'amount', x ->> 'price', x ->> 'credit'), ', ') from jsonb_array_elements(v -> 'choices') x)) from (select public.plan_request_price((select id from up)) as v) z $$;
select platform_admin.set_clinic_tier(pg_temp.c(1), 'solo');
select pg_temp.asks('clinic', 'yearly');
select pg_temp.is('a plan that was given, with no payment recorded: the owner decides', pg_temp.costs(), 'paying');
select platform_admin.set_clinic_tier(pg_temp.c(1), 'lite');
select pg_temp.pay(1, 'solo', 'year');
select pg_temp.pass(1, 165);  -- 200 of 365 days left: 3588 * 200 / 365 = 1966.03, up to the rupee
select pg_temp.asks('clinic', null);
select pg_temp.is('what is left to pay, the price and the credit; a month that credit pays for is not offered', pg_temp.costs(), 'year 8821 10788 1967');
select pg_temp.is('the same credit as the panel', platform_admin.credit_on(pg_temp.c(1), pg_temp.today()), pg_temp.q(1, 'clinic', 'year', 'creditPaise')::bigint);
select pg_temp.asks('clinic', 'monthly');
select pg_temp.is('credit pays for it all', pg_temp.costs(), 'covered');
select pg_temp.asks('clinic', 'yearly');
select pg_temp.pass(1, 7); update public.plan_requests set priced_on = priced_on - 7 where id = (select id from up);
select pg_temp.is('7 days later the amount is still that of the email', pg_temp.costs(), 'year 8821 10788 1967');
select pg_temp.is('and it can be paid', public.say_paid((select id from up), 'year', 8821, '810000000001'), 'ok');
select pg_temp.is('the new plan runs a full year from today, at the full price each year', pg_temp.plan(1) || ' ' || (select price_paise from platform_admin.agreed_prices where clinic_id = pg_temp.c(1)), 'clinic365 1078800');
select pg_temp.is('the credit is used up, none is left over', (select credit_paise from platform_admin.subscription_payments where payment_reference = '810000000001') || ' ' || platform_admin.credit_balance(pg_temp.c(1)), '189800 0');
select pg_temp.asks('clinic_plus', 'yearly');
select pg_temp.is('no price on top of money that is not checked', pg_temp.costs(), 'unchecked');
update platform_admin.subscription_payments set created_at = created_at + interval '1 second' where payment_reference = '810000000001';
select public.admin_check_payment(pg_temp.check_id(1), false);
select pg_temp.is('not received: the old plan and its days are back', pg_temp.plan(1) || ' ' || platform_admin.credit_balance(pg_temp.c(1)), 'solo193 0');
select pg_temp.asks('clinic', 'yearly');
update public.plan_requests set priced_on = priced_on - 20 where id = (select id from up);
select pg_temp.is('an old request: the credit of 7 days ago at most', pg_temp.costs(), 'year 8821 10788 1967');
-- Credit from before, on Starter.
select public.admin_change_plan(pg_temp.c(1), 'lite');
select pg_temp.asks('clinic', 'yearly');
select pg_temp.is('credit comes off on Starter too', pg_temp.costs(), 'year 8890 10788 1898');

do $$
declare v text;
begin
  select format('RESULTS %s of %s ok. Failed: %s', count(*) filter (where ok), count(*), coalesce(json_agg(json_build_object('name', name, 'got', got)) filter (where not ok), '[]')) into v from res;
  raise exception '%', v;
end $$;
