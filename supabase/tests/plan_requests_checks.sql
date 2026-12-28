-- Checks for upgrade requests (migrations 20270110100000, 20270111100000, 20270116100000, 20270117100000, 20270118100000, 20270120100000 and 20270122100000). Rolled back: nothing is kept. It makes its own clinics and
-- borrows existing logins. The last statement raises on purpose, so the results come back as the error text.
begin;
-- Prices are data the owner changes: check against the first ones, whatever is in force now.
alter table platform_admin.plan_versions disable trigger keep_started; delete from platform_admin.plan_versions where starts_on > '2026-01-01'; alter table platform_admin.plan_versions enable trigger keep_started;
alter table platform_admin.plan_terms disable trigger keep_started; delete from platform_admin.plan_terms where starts_on > '2026-01-01'; alter table platform_admin.plan_terms enable trigger keep_started;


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
         string_agg(requested_tier || ':' || coalesce(billing, '-'), ',' order by requested_tier) from public.plan_requests where clinic_id = pg_temp.clinic(1);
select pg_temp.attempt('a newer answer replaces it', 'ok', pg_temp.ask_billing(1, 'clinic', 'monthly'));
select pg_temp.attempt('an unknown billing', 'plan_requests_billing_check', pg_temp.ask_billing(1, 'clinic', 'weekly'));
select pg_temp.be(3);
insert into res (name, ok, got) select 'a therapist reads none', count(*) = 0, count(*)::text from public.plan_requests where clinic_id = pg_temp.clinic(1);
select pg_temp.be(2);
insert into res (name, ok, got) select 'another clinic''s admin reads none', count(*) = 0, count(*)::text from public.plan_requests where clinic_id = pg_temp.clinic(1);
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

-- ---------- the email to support (20270116100000) ----------
-- Other clinics' open requests are set aside for the checks (all of this is rolled back).
update public.plan_requests set emailed_at = now() where clinic_id <> pg_temp.clinic(1);
insert into res (name, ok, got)
  select 'a new request waits for its email', count(*) = 1, count(*)::text from public.plan_requests where clinic_id = pg_temp.clinic(1) and handled_at is null and emailed_at is null;
create temp table got as select * from public.claim_plan_request_emails();
insert into res (name, ok, got)
  select 'the mailer gets everything the email says',
         count(*) = 1 and bool_and(clinic_name = 'Request check 1' and requested_tier = 'clinic_plus' and current_tier = 'solo' and source = 'account' and attempt = 1
           and admin_email is not distinct from (select case when a.email_confirmed_at is not null then a.email end from auth.users a join u on u.id = a.id where u.n = 1)),
         coalesce(string_agg(clinic_name || ' ' || requested_tier || ' ' || current_tier, ','), 'none') from got;
insert into res (name, ok, got) select 'a second run at the same time gets nothing', count(*) = 0, count(*)::text from public.claim_plan_request_emails();
update public.plan_requests set email_tried_at = now() - interval '11 minutes' where clinic_id = pg_temp.clinic(1) and handled_at is null;
insert into res (name, ok, got) select 'an email that did not go out is tried again after 10 minutes', count(*) = 1 and max(attempt) = 2, count(*)::text from public.claim_plan_request_emails();
update public.plan_requests set email_tried_at = now() - interval '11 minutes' where clinic_id = pg_temp.clinic(1) and handled_at is null;
insert into res (name, ok, got) select 'and then waits longer', count(*) = 0, count(*)::text from public.claim_plan_request_emails();
insert into res (name, ok, got) select 'the owner''s list shows it is still unsent', max(email_attempts) = 2 and bool_and(emailed_at is null), max(email_attempts)::text
    from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1);
select public.mark_plan_request_emailed(request_id) from got;
select public.mark_plan_payment_emailed(request_id) from got;
insert into res (name, ok, got) select 'the owner''s list shows the payment email went', bool_and(payment_emailed_at is not null), '' from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1);
select pg_temp.be(1);
select pg_temp.attempt('asking again straight away', 'ok', pg_temp.ask(1, 'clinic_plus', 'locked', 'hr'));
insert into res (name, ok, got) select 'sends no second email', count(*) = 0, count(*)::text from public.plan_requests where clinic_id = pg_temp.clinic(1) and handled_at is null and emailed_at is null;
update public.plan_requests set emailed_at = now() - interval '2 hours' where clinic_id = pg_temp.clinic(1) and handled_at is null;
select pg_temp.attempt('asking again later', 'ok', pg_temp.ask(1, 'clinic_plus', 'locked', 'hr'));
insert into res (name, ok, got) select 'sends a new one, and the payment details again', count(*) = 1 and max(email_attempts) = 0 and bool_and(payment_emailed_at is null), count(*)::text from public.plan_requests where clinic_id = pg_temp.clinic(1) and handled_at is null and emailed_at is null;
select platform_admin.close_plan_request(request_id, 'Called') from platform_admin.open_plan_requests where clinic_id = pg_temp.clinic(1);
insert into res (name, ok, got) select 'an answered request is not emailed', count(*) = 0, count(*)::text from public.claim_plan_request_emails();

-- What a request costs (20270120100000), with a login of its own. Clinic 3 is its first, 5 its second; 4 is somebody else's.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'plan-request-check@example.com', 'authenticated', 'authenticated');
insert into u select id, 4 from auth.users where email = 'plan-request-check@example.com';
insert into cl (n) values (3), (4), (5);
insert into public.clinics (id, name, currency_code, timezone, onboarding_completed_at)
  select id, 'Request check ' || n, 'INR', 'Asia/Kolkata', now() - make_interval(days => 10 - n) from cl where n >= 3;
-- A trigger records the maker from the login, and there is none here.
update public.clinics set created_by = (select id from u where u.n = 4) where id in (pg_temp.clinic(3), pg_temp.clinic(5));
insert into public.clinic_members (clinic_id, user_id, role) select id, (select id from u where u.n = 4), 'admin' from cl where n >= 3 on conflict do nothing;
create function pg_temp.price(p_name text, p_clinic int, p_hold text, p_percent int, p_choices text) returns void language plpgsql as $$
declare v jsonb; v_got text;
begin
  select public.plan_request_price(id) into v from public.plan_requests where clinic_id = pg_temp.clinic(p_clinic) and handled_at is null order by created_at desc limit 1;
  select string_agg((x ->> 'period') || ' ' || (x ->> 'amount'), ', ') into v_got from jsonb_array_elements(v -> 'choices') x;
  insert into res (name, ok, got) values (p_name, (v ->> 'hold') is not distinct from p_hold and (v ->> 'extraClinicPercent')::int is not distinct from p_percent and coalesce(v_got, '') = p_choices, v::text);
end $$;
select pg_temp.be(4);
select pg_temp.attempt('the first clinic asks, yearly', 'ok', pg_temp.ask_billing(3, 'solo', 'yearly'));
select pg_temp.price('it pays the full yearly price', 3, null, null, 'year 3588');
select pg_temp.attempt('the second asks, without saying how to pay', 'ok', pg_temp.ask(5, 'solo', 'account', null));
select pg_temp.price('it pays half of both, rounded up to the rupee, though the first is on Starter', 5, null, 50, 'year 1794, month 200');
update public.plan_requests set billing = 'monthly' where clinic_id = pg_temp.clinic(5);
select pg_temp.price('or half of the monthly one', 5, null, 50, 'month 200');
select pg_temp.attempt('a clinic with no recorded maker asks', 'ok', pg_temp.ask_billing(4, 'clinic', 'yearly'));
select pg_temp.price('its price needs a person', 4, 'creator', null, '');
update public.clinics set currency_code = 'AED' where id = pg_temp.clinic(3);
select pg_temp.price('so does one that does not work in rupees', 3, 'currency', null, '');
update public.clinics set currency_code = 'INR' where id = pg_temp.clinic(3);
select platform_admin.set_clinic_tier(pg_temp.clinic(5), 'solo');
select pg_temp.be(4);
select pg_temp.attempt('one on a paid plan asks for more', 'ok', pg_temp.ask_billing(5, 'clinic', 'yearly'));
select pg_temp.price('so does its price, when no payment is recorded', 5, 'paying', 50, '');
select platform_admin.set_clinic_tier(pg_temp.clinic(5), 'lite');

-- The numbers themselves.
insert into res (name, ok, got) select 'anyone may read the price list', has_function_privilege('anon', 'public.plan_numbers()', 'execute') and public.plan_numbers() -> 'plans' -> 'clinic' ->> 'monthlyPaise' = '129900', '';
select pg_temp.attempt('numbers that have started cannot be changed', 'cannot be changed or removed', $q$ update platform_admin.plan_versions set monthly_paise = 1 where plan_tier = 'solo' $q$);
select pg_temp.attempt('or removed', 'cannot be changed or removed', $q$ delete from platform_admin.plan_terms $q$);
insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, front_desk, other_logins, visits_per_month, exercises, active_programs)
  values ('solo', platform_admin.today() + 1, 49900, 39900, 2, 3, 2, null, null, null);
select pg_temp.price('a price that starts tomorrow changes nothing today', 3, null, null, 'year 3588');
insert into res (name, ok, got) select 'nor do its limits', max_therapists = 1 and max_front_desk = 2, max_therapists::text from public.plan_tier_defaults('solo');
select pg_temp.attempt('until then it can be corrected', 'ok', $q$ update platform_admin.plan_versions set starts_on = platform_admin.today() where plan_tier = 'solo' and monthly_paise = 49900 $q$);
update public.plan_requests set priced_on = platform_admin.today() - 1 where clinic_id = pg_temp.clinic(3); -- as if asked yesterday
select pg_temp.price('a request from before keeps the price it was sent', 3, null, null, 'year 3588');
select pg_temp.be(4);
update public.plan_requests set emailed_at = now() - interval '10 minutes' where clinic_id = pg_temp.clinic(3);
select pg_temp.attempt('asking again within the hour', 'ok', pg_temp.ask_billing(3, 'solo', 'yearly'));
select pg_temp.price('sends no new email, so the price stays', 3, null, null, 'year 3588');
update public.plan_requests set emailed_at = now() - interval '2 hours' where clinic_id = pg_temp.clinic(3);
select pg_temp.attempt('asking again later', 'ok', pg_temp.ask_billing(3, 'solo', 'yearly'));
select pg_temp.price('sends new emails, at the price of that day', 3, null, null, 'year 4788');
insert into res (name, ok, got) select 'and the limits for clinics that get the plan from then on', max_therapists = 2 and max_members = 2, max_therapists::text from public.plan_tier_defaults('solo');
insert into platform_admin.plan_terms (starts_on, launch_until, extra_clinic_percent) values (platform_admin.today(), platform_admin.today() - 1, 75);
select pg_temp.price('after the launch price has ended, yearly needs a person', 3, 'yearly_ended', null, '');
update public.plan_requests set billing = null where clinic_id = pg_temp.clinic(3);
select pg_temp.price('and otherwise only monthly is offered', 3, null, null, 'month 499');
-- Its Solo request was closed when it got Solo, so it asks again.
update public.plan_requests set handled_at = now() where clinic_id = pg_temp.clinic(5);
select pg_temp.be(4);
select pg_temp.attempt('back on Starter, the second asks again', 'ok', pg_temp.ask_billing(5, 'solo', 'monthly'));
select pg_temp.price('an extra clinic pays the share that is set', 5, null, 75, 'month 375');
update public.plan_requests set handled_at = now() where clinic_id in (pg_temp.clinic(3), pg_temp.clinic(4));

-- The payment page (20270118100000).
insert into res (name, ok, got) select 'the payment page gets the plan and the same price',
         count(*) = 1 and bool_and(p.clinic_name = 'Request check 5' and p.requested_tier = 'solo' and p.current_tier = 'lite' and p.price ->> 'extraClinicPercent' = '75' and p.price = public.plan_request_price(r.id) and not closed), count(*)::text
    from public.plan_requests r, public.plan_request_payment(r.id) p where r.clinic_id = pg_temp.clinic(5) and r.handled_at is null;
update public.plan_requests set handled_at = now() where clinic_id = pg_temp.clinic(5);
insert into res (name, ok, got) select 'and knows when it is closed', bool_and(closed), '' from public.plan_requests r, public.plan_request_payment(r.id) p where r.clinic_id = pg_temp.clinic(5);
insert into res (name, ok, got) select 'an unknown link gets nothing', count(*) = 0, count(*)::text from public.plan_request_payment(gen_random_uuid());
insert into res (name, ok, got) select 'only the server can ask', not has_function_privilege('anon', 'public.plan_request_payment(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.plan_request_payment(uuid)', 'execute')
         and not has_function_privilege('anon', 'public.plan_request_has_other_clinic(uuid, uuid)', 'execute') and not has_function_privilege('authenticated', 'public.plan_request_has_other_clinic(uuid, uuid)', 'execute')
         and has_function_privilege('service_role', 'public.plan_request_payment(uuid)', 'execute'), '';

insert into res (name, ok, got)
  select 'only the server can take or mark emails',
         not has_function_privilege('authenticated', 'public.mark_plan_payment_emailed(uuid)', 'execute') and not has_function_privilege('anon', 'public.mark_plan_payment_emailed(uuid)', 'execute')
         and not has_function_privilege('authenticated', 'public.claim_plan_request_emails()', 'execute') and not has_function_privilege('anon', 'public.claim_plan_request_emails()', 'execute')
         and not has_function_privilege('authenticated', 'public.mark_plan_request_emailed(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.send_plan_request_emails()', 'execute')
         and has_function_privilege('service_role', 'public.claim_plan_request_emails()', 'execute'), '';

do $$ begin raise exception 'RESULTS % of % ok. Failed: %', (select count(*) filter (where ok) from res), (select count(*) from res),
  (select coalesce(json_agg(json_build_object('name', name, 'got', got) order by n), '[]') from res where ok is not true); end $$;
rollback;
