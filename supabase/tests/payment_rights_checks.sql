-- Checks for who may change recorded money and package session numbers (migration 20270212100000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database. The last statement raises on purpose, so the results come back as the error text.
begin;
insert into auth.users (id) select gen_random_uuid() from generate_series(1, 4 - (select count(*)::int from auth.users));
create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 4;
create temp table res (n serial, name text, ok boolean, got text);
create temp table ids (k text primary key, id uuid not null default gen_random_uuid());
insert into ids (k) values ('c'), ('c2'), ('t'), ('s'), ('pa'), ('pb'), ('v1'), ('v2'), ('v3'), ('vb'), ('inv'), ('p1'), ('p2'), ('p3'), ('adv'), ('pd'), ('late'), ('gone'), ('g'), ('s1'), ('s2'), ('s3'), ('s4'), ('s5'), ('st'), ('new');
grant all on res, ids, u to authenticated; grant usage on sequence res_n_seq to authenticated;
create function pg_temp.i(p text) returns uuid language sql as $$ select id from ids where k = p $$;
create function pg_temp.be(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = p_n), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select id::text from u where n = p_n), true) $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null')) $$;
create function pg_temp.refused(p_name text, p_like text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into res (name, ok, got) values (p_name, false, 'went through');
exception when others then insert into res (name, ok, got) values (p_name, sqlerrm ilike '%' || p_like || '%', sqlerrm); end $$;
create function pg_temp.paid(p text) returns text language sql as $$ select coalesce(sum(amount_paise), 0)::text from payments where visit_id = pg_temp.i(p) $$;
create function pg_temp.bill() returns text language sql as $$ select status from invoice_payments where invoice_id = pg_temp.i('inv') $$;
create function pg_temp.adv() returns text language sql as $$ select status || ' ' || coalesce(advance_left(id)::text, '-') from patient_advances where id = pg_temp.i('adv') $$;

create function pg_temp.session(p_k text, p_n int) returns void language sql as $$
  insert into visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise, package_group_id, session_index, package_total)
  values (pg_temp.i(p_k), pg_temp.i('c'), pg_temp.i('pa'), pg_temp.i('t'), current_date, pg_temp.i('s'), 100000, 100000, 100, 0, 'gross_bill', 100000, 100000, 0, 0, pg_temp.i('g'), p_n, 5)
  on conflict (id) do update set session_index = excluded.session_index, package_group_id = excluded.package_group_id, package_total = excluded.package_total, deleted = excluded.deleted $$;
create function pg_temp.numbers() returns text language sql as $$ select string_agg(k || '=' || session_index, ' ' order by k) from visits join ids on ids.id = visits.id where package_group_id = pg_temp.i('g') and not deleted $$;

select pg_temp.be(1);
insert into clinics (id, name) values (pg_temp.i('c'), 'Rights check');
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c'), id, 'admin' from u where n = 1 on conflict do nothing;
select platform_admin.set_clinic_tier(pg_temp.i('c'), 'clinic_plus');
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c'), id, case n when 2 then 'therapist' when 3 then 'front_desk' else 'manager' end from u where n > 1;
insert into therapists (id, clinic_id, name, user_id) select pg_temp.i('t'), pg_temp.i('c'), 'T', id from u where n = 2;
insert into service_catalog (id, clinic_id, category, name, base_price_paise) values (pg_temp.i('s'), pg_temp.i('c'), 'x', 'x', 100000);
insert into patients (id, clinic_id, mrno, name) values (pg_temp.i('pa'), pg_temp.i('c'), '1', 'A');
insert into visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise) select pg_temp.i(k), pg_temp.i('c'), pg_temp.i('pa'), pg_temp.i('t'), current_date, pg_temp.i('s'), 100000, 100000, 100, 0, 'gross_bill', 100000, 100000, 0, 0 from (values ('v1'), ('v2'), ('v3')) x(k);
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date) values (pg_temp.i('p1'), pg_temp.i('c'), pg_temp.i('v1'), 60000, 'cash', current_date), (pg_temp.i('p2'), pg_temp.i('c'), pg_temp.i('v3'), 100000, 'cash', current_date);
insert into patient_advances (id, clinic_id, patient_id, amount_paise, method, received_date) values (pg_temp.i('adv'), pg_temp.i('c'), pg_temp.i('pa'), 50000, 'cash', current_date);
insert into settlement_payments (id, clinic_id, year, month, amount_received_paise, received_date) values (pg_temp.i('st'), pg_temp.i('c'), 2026, 12, 5000, current_date);
set local role authenticated;

-- a therapist
select pg_temp.be(2);
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date) values (pg_temp.i('new'), pg_temp.i('c'), pg_temp.i('v2'), 30000, 'upi', current_date);
select pg_temp.is('a therapist still takes a payment', pg_temp.paid('v2'), '30000');
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date) values (pg_temp.i('new'), pg_temp.i('c'), pg_temp.i('v2'), 30000, 'upi', current_date)
  on conflict (id) do update set amount_paise = excluded.amount_paise, method = excluded.method, visit_id = excluded.visit_id, received_date = excluded.received_date;
select pg_temp.is('sending it twice is no error and counts once', pg_temp.paid('v2'), '30000');
update payments set amount_paise = 1, method = 'upi', notes = 'x' where id = pg_temp.i('p1');
select pg_temp.is('but cannot change a recorded one', (select amount_paise || method || coalesce(notes, '') from payments where id = pg_temp.i('p1')), '60000cash');
delete from payments where id = pg_temp.i('p1');
select pg_temp.is('nor delete it', pg_temp.paid('v1'), '60000');
update patient_advances set amount_paise = 1, deleted = true where id = pg_temp.i('adv');
delete from patient_advances where id = pg_temp.i('adv');
select pg_temp.is('nor an advance', (select amount_paise || ' ' || deleted from patient_advances where id = pg_temp.i('adv')), '50000 false');
insert into payments (clinic_id, visit_id, amount_paise, method, received_date, advance_id) values (pg_temp.i('c'), pg_temp.i('v2'), 50000, 'cash', current_date, pg_temp.i('adv'));
update patient_advances set status = 'exhausted' where id = pg_temp.i('adv');
select pg_temp.is('but uses it on a visit', (select status from patient_advances where id = pg_temp.i('adv')), 'exhausted');
select pg_temp.is('partner settlements are not theirs to read', count(*)::text, '0') from settlement_payments;
select pg_temp.refused('nor to add', 'row-level security', format('insert into settlement_payments (clinic_id, year, month, amount_received_paise, received_date) values (%L, 2026, 12, 1, current_date)', pg_temp.i('c')));
select pg_temp.is('they still see payments', (count(*) > 0)::text, 'true') from payments where clinic_id = pg_temp.i('c');

-- the desk
select pg_temp.be(3);
select pg_temp.is('the front desk does not read settlements', count(*)::text, '0') from settlement_payments;
select correct_payment(gen_random_uuid(), array[pg_temp.i('p1')], 60000, 40000, 'upi', current_date, null, 'Typed wrong');
select pg_temp.is('the front desk corrects a payment as before', pg_temp.paid('v1'), '40000');
select refund_payment(gen_random_uuid(), array[pg_temp.i('p1')], 40000, 10000, 'cash', current_date, null, 'Gave back');
select pg_temp.is('and refunds', pg_temp.paid('v1'), '30000');
select remove_payment(gen_random_uuid(), array[pg_temp.i('new')], 30000, 'Never came');
select pg_temp.is('and removes', pg_temp.paid('v2'), '50000');

-- manager and admin
select pg_temp.be(4);
select pg_temp.is('a manager reads settlements', count(*)::text, '1') from settlement_payments;
update payments set amount_paise = 1 where id = pg_temp.i('p2');
select pg_temp.is('and changes no recorded payment', pg_temp.paid('v3'), '100000');
select pg_temp.be(1);
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date) values (pg_temp.i('p2'), pg_temp.i('c'), pg_temp.i('v3'), 90000, 'cash', current_date)
  on conflict (id) do update set amount_paise = excluded.amount_paise;
select pg_temp.is('an admin restores a backup over a row', pg_temp.paid('v3'), '90000');
select pg_temp.is('an admin keeps settlements', count(*)::text, '1') from settlement_payments;

-- a visit removed by its therapist takes its payment along, though the therapist may not delete one
select pg_temp.be(2);
update visits set deleted = true where id = pg_temp.i('v3');
reset role;
select pg_temp.is('a removed visit takes its payment', (select count(*)::text from payments where visit_id = pg_temp.i('v3')) || (select deleted::text from visits where id = pg_temp.i('v3')), '0true');
select pg_temp.be(1); set local role authenticated;

-- package numbers
select pg_temp.session('s1', 1), pg_temp.session('s2', 2);
select pg_temp.is('numbers in order are left alone', pg_temp.numbers(), 's1=1 s2=2');
select pg_temp.session('s3', 2);
select pg_temp.is('the second "session 2" becomes 3', pg_temp.numbers(), 's1=1 s2=2 s3=3');
select pg_temp.session('s3', 2);
select pg_temp.is('an older copy sending 2 again changes nothing', pg_temp.numbers(), 's1=1 s2=2 s3=3');
select pg_temp.session('s4', 4), pg_temp.session('s5', 5);
update visits set deleted = true where id = pg_temp.i('s2');
select pg_temp.is('a removed one leaves its number free', pg_temp.numbers(), 's1=1 s3=3 s4=4 s5=5');
select pg_temp.session('gone', 5);
select pg_temp.is('and a clash at the end takes it', pg_temp.numbers(), 'gone=2 s1=1 s3=3 s4=4 s5=5');
select pg_temp.refused('a full package still takes no more', 'nothing left to add', 'select pg_temp.session(''late'', 5)');
update visits set treatment_notes = 'x' where id = pg_temp.i('s5');
select pg_temp.is('an ordinary edit keeps its number', pg_temp.numbers(), 'gone=2 s1=1 s3=3 s4=4 s5=5');
reset role;

do $$ begin raise exception '%', (select count(*) filter (where ok) || ' of ' || count(*) || ' passed' || coalesce(string_agg(E'\n FAIL ' || name || ': ' || got, '' order by n) filter (where not ok), '') from res); end $$;
rollback;
