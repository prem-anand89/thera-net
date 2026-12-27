-- Checks for upgrade requests (migrations 20270110100000, 20270111100000, 20270116100000, 20270117100000 and 20270118100000). Rolled back: nothing is kept. It makes its own clinics and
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

-- What decides whether the price can be sent without a person (20270117100000), with a login of its own: owner of 3 and 5, therapist at 4.
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'plan-request-check@example.com', 'authenticated', 'authenticated');
insert into u select id, 4 from auth.users where email = 'plan-request-check@example.com';
insert into cl (n) values (3), (4), (5);
insert into public.clinics (id, name, currency_code, timezone) select id, 'Request check ' || n, 'INR', 'Asia/Kolkata' from cl where n >= 3;
select platform_admin.set_clinic_tier(pg_temp.clinic(4), 'clinic');
insert into public.clinic_members (clinic_id, user_id, role) select id, (select id from u where u.n = 4), case when n = 4 then 'therapist' else 'admin' end from cl where n >= 3;
select platform_admin.set_clinic_tier(pg_temp.clinic(3), 'lite');
create function pg_temp.other(p_name text, p_expected boolean) returns void language plpgsql as $$
declare v_got boolean;
begin
  update public.plan_requests set emailed_at = null, email_tried_at = null where clinic_id = pg_temp.clinic(5);
  select has_other_clinic into v_got from public.claim_plan_request_emails() where clinic_name = 'Request check 5';
  insert into res (name, ok, got) values (p_name, v_got is not distinct from p_expected, coalesce(v_got::text, 'not claimed'));
end $$;
select pg_temp.be(4);
select pg_temp.attempt('an owner of a free clinic asks for a second one', 'ok', pg_temp.ask_billing(5, 'solo', 'yearly'));
select pg_temp.other('a free clinic, or a paid one where they only work, is not another clinic', false);
update public.plan_requests set emailed_at = null, email_tried_at = null where clinic_id = pg_temp.clinic(5);
insert into res (name, ok, got) select 'the clinic''s money, country and day come along', count(*) = 1 and bool_and(currency_code = 'INR' and default_country_code = '+91' and clinic_today = (now() at time zone 'Asia/Kolkata')::date), count(*)::text
    from public.claim_plan_request_emails() where clinic_name = 'Request check 5';
select platform_admin.set_clinic_tier(pg_temp.clinic(3), 'solo');
select pg_temp.other('their paid clinic is', true);
select platform_admin.set_clinic_tier(pg_temp.clinic(3), 'lite');
select pg_temp.attempt('they ask for the first one too', 'ok', pg_temp.ask_billing(3, 'solo', 'yearly'));
select pg_temp.other('so is one asking for a plan', true);
update public.plan_requests set handled_at = now() where clinic_id = pg_temp.clinic(3);
select pg_temp.other('and not once that is closed', false);
update public.clinics set created_by = (select id from u where n = 4) where id = pg_temp.clinic(4);
select pg_temp.other('a paid clinic they made is', true);

-- The payment page (20270118100000).
insert into res (name, ok, got) select 'the payment page gets the plan, the money and the same answer about other clinics',
         count(*) = 1 and bool_and(p.clinic_name = 'Request check 5' and p.requested_tier = 'solo' and p.billing = 'yearly' and p.current_tier = 'lite' and currency_code = 'INR' and has_other_clinic and not closed), count(*)::text
    from public.plan_requests r, public.plan_request_payment(r.id) p where r.clinic_id = pg_temp.clinic(5);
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
