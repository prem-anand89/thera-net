-- Checks for bill links (migration 20270217100000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database. The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table u (who text primary key, id uuid default gen_random_uuid());
insert into u (who) values ('admin'), ('therapist'), ('outsider');
create temp table ids (k text primary key, id uuid not null default gen_random_uuid());
insert into ids (k) values ('c'), ('p'), ('p2'), ('t'), ('s'), ('v'), ('v2'), ('inv'), ('inv2'), ('inv3'), ('new');
create temp table res (n serial, name text, ok boolean, got text);
create temp table got (k text primary key, j jsonb);
grant all on u, ids, res, got to public; grant usage on sequence res_n_seq to public;
create function pg_temp.i(p text) returns uuid language sql as $$ select id from ids where k = p $$;
create function pg_temp.sign_in(p text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', (select id from u where who = p), 'role', 'authenticated')::text, true) $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null')) $$;
create function pg_temp.refused(p_name text, p_like text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into res (name, ok, got) values (p_name, false, 'went through');
exception when others then insert into res (name, ok, got) values (p_name, sqlerrm ilike '%' || p_like || '%', sqlerrm); end $$;
create function pg_temp.bill(p_no text, p_total int, p_note text default 'first') returns jsonb language sql as $$ select jsonb_build_object('invoiceNo', p_no, 'totalPaise', p_total, 'note', p_note) $$;

insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'bill-link-' || who || '@example.com', 'authenticated', 'authenticated', now(), now() from u;
insert into clinics (id, name, phone) values (pg_temp.i('c'), 'Bill link check', '+91 40 1234');
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c'), id, who from u where who <> 'outsider';
select platform_admin.set_clinic_tier(pg_temp.i('c'), 'clinic_plus');
insert into therapists (id, clinic_id, name) values (pg_temp.i('t'), pg_temp.i('c'), 'T');
insert into service_catalog (id, clinic_id, category, name, base_price_paise) values (pg_temp.i('s'), pg_temp.i('c'), 'x', 'x', 70000);
insert into patients (id, clinic_id, name, mrno) values (pg_temp.i('p'), pg_temp.i('c'), 'A', 'BL-1'), (pg_temp.i('p2'), pg_temp.i('c'), 'B', 'BL-2');
insert into visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise)
  select pg_temp.i(k), pg_temp.i('c'), pg_temp.i(p), pg_temp.i('t'), current_date, pg_temp.i('s'), 70000, 70000, 100, 0, 'gross_bill', 70000, 70000, 0, 0 from (values ('v', 'p'), ('v2', 'p2')) x(k, p);
insert into invoices (id, clinic_id, invoice_no, fy_label, seq, patient_snapshot, line_items, total_paise, payment_mode, issued_at)
  select pg_temp.i(k), pg_temp.i('c'), 'BL/' || n, '26-27', n, '{}', '[]', 70000, 'Cash', now() from (values ('inv', 1), ('inv2', 2), ('inv3', 3)) x(k, n);
update visits set invoice_id = pg_temp.i('inv') where id = pg_temp.i('v');
update visits set invoice_id = pg_temp.i('inv2') where id = pg_temp.i('v2');

-- Who can make one
select pg_temp.sign_in('therapist'); set local role authenticated;
insert into got values ('a', create_bill_link(pg_temp.i('inv'), pg_temp.bill('BL/1', 70000)));
select pg_temp.is('a member gets a long random token', (length((select j ->> 'token' from got where k = 'a')) >= 43)::text, 'true');
select pg_temp.refused('another bill''s contents are refused', 'could not be prepared', $q$select create_bill_link(pg_temp.i('inv'), pg_temp.bill('BL/2', 70000))$q$);
select pg_temp.refused('so is a wrong total', 'could not be prepared', $q$select create_bill_link(pg_temp.i('inv'), pg_temp.bill('BL/1', 1))$q$);
select pg_temp.refused('and nothing at all', 'could not be prepared', $q$select create_bill_link(pg_temp.i('inv'), null)$q$);
select pg_temp.refused('no one reads the table', 'permission denied', $q$select * from bill_links$q$);
select pg_temp.refused('or writes it', 'permission denied', $q$update bill_links set token = 'x'$q$);
select pg_temp.sign_in('outsider');
select pg_temp.refused('someone from outside the clinic can''t make one', 'Bill not found', $q$select create_bill_link(pg_temp.i('inv'), pg_temp.bill('BL/1', 70000))$q$);
reset role; set local role anon;
select pg_temp.refused('nor someone not signed in', 'permission denied', $q$select create_bill_link(pg_temp.i('inv'), pg_temp.bill('BL/1', 70000))$q$);

-- Who can open one
select pg_temp.is('the link opens without signing in', get_shared_bill((select j ->> 'token' from got where k = 'a')) -> 'bill' ->> 'note', 'first');
select pg_temp.is('a guessed link opens nothing', get_shared_bill('guess')::text, '{"state": "ended"}');
select pg_temp.refused('the table stays closed to them', 'permission denied', $q$select * from bill_links$q$);
reset role; select pg_temp.sign_in('admin'); set local role authenticated;
insert into got values ('b', create_bill_link(pg_temp.i('inv'), pg_temp.bill('BL/1', 70000, 'second')));
select pg_temp.is('sending again keeps the link', (select a.j ->> 'token' = b.j ->> 'token' from got a, got b where a.k = 'a' and b.k = 'b')::text, 'true');
select pg_temp.is('and shows the bill as it is now', get_shared_bill((select j ->> 'token' from got where k = 'a')) -> 'bill' ->> 'note', 'second');
insert into got values ('i2', create_bill_link(pg_temp.i('inv2'), pg_temp.bill('BL/2', 70000))), ('i3', create_bill_link(pg_temp.i('inv3'), pg_temp.bill('BL/3', 70000)));
reset role;

-- When it stops
update bill_links set expires_at = now() - interval '1 second' where invoice_id = pg_temp.i('inv');
select pg_temp.is('it ends after its days', get_shared_bill((select j ->> 'token' from got where k = 'a'))::text, '{"state": "ended"}');
set local role authenticated;
insert into got values ('d', create_bill_link(pg_temp.i('inv'), pg_temp.bill('BL/1', 70000)));
select pg_temp.is('an ended link comes back as a new one', (select a.j ->> 'token' = d.j ->> 'token' from got a, got d where a.k = 'a' and d.k = 'd')::text, 'false');
reset role;
select void_invoice(pg_temp.i('inv'), 'Wrong patient');
select pg_temp.is('a voided bill is no longer shown', get_shared_bill((select j ->> 'token' from got where k = 'd'))::text, '{"state": "withdrawn", "clinicName": "Bill link check", "clinicPhone": "+91 40 1234"}');
insert into invoices (id, clinic_id, invoice_no, fy_label, seq, patient_snapshot, line_items, total_paise, payment_mode, issued_at, supersedes_invoice_id)
  values (pg_temp.i('new'), pg_temp.i('c'), 'BL/4', '26-27', 4, '{}', '[]', 80000, 'Cash', now(), pg_temp.i('inv3'));
select pg_temp.is('nor one that was replaced', get_shared_bill((select j ->> 'token' from got where k = 'i3')) ->> 'state', 'withdrawn');
set local role authenticated;
select pg_temp.refused('and neither can be sent again', 'voided or replaced', $q$select create_bill_link(pg_temp.i('inv3'), pg_temp.bill('BL/3', 70000))$q$);
reset role;
select pg_temp.is('the helper is not open to anyone', has_function_privilege('authenticated', 'bill_is_withdrawn(uuid)', 'execute')::text || has_function_privilege('anon', 'bill_is_withdrawn(uuid)', 'execute')::text, 'falsefalse');

-- Deleting
select pg_temp.is('the link knows its patient', (select patient_id from bill_links where invoice_id = pg_temp.i('inv2'))::text, pg_temp.i('p2')::text);
select admin_wipe_clinic_data(pg_temp.i('c'));
select pg_temp.is('links go with the clinic''s data', (select count(*)::text from bill_links where clinic_id = pg_temp.i('c')), '0');

do $$ begin raise exception '%', (select count(*) filter (where ok) || ' of ' || count(*) || ' passed' || coalesce(string_agg(E'\n FAIL ' || name || ': ' || got, '' order by n) filter (where not ok), '') from res); end $$;
rollback;
