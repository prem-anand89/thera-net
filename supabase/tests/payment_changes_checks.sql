-- Checks for payment corrections, removals, moves and refunds (migration 20270211100000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database. The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 3;
create temp table res (n serial, name text, ok boolean, got text);
create temp table ids (k text primary key, id uuid not null default gen_random_uuid());
insert into ids (k) values ('c'), ('c2'), ('t'), ('s'), ('pa'), ('pb'), ('v1'), ('v2'), ('v3'), ('vb'), ('inv'), ('p1'), ('p2'), ('p3'), ('adv'), ('pd'), ('late'), ('gone');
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

select pg_temp.be(1);
insert into clinics (id, name) values (pg_temp.i('c'), 'Payment check');
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c'), id, 'admin' from u where n = 1 on conflict do nothing;
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c'), id, 'therapist' from u where n = 2 on conflict do nothing;
select platform_admin.set_clinic_tier(pg_temp.i('c'), 'clinic_plus');
insert into therapists (id, clinic_id, name) values (pg_temp.i('t'), pg_temp.i('c'), 'T');
insert into service_catalog (id, clinic_id, category, name, base_price_paise) values (pg_temp.i('s'), pg_temp.i('c'), 'x', 'x', 100000);
insert into patients (id, clinic_id, mrno, name) values (pg_temp.i('pa'), pg_temp.i('c'), '1', 'A'), (pg_temp.i('pb'), pg_temp.i('c'), '2', 'B');
insert into visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise)
  select pg_temp.i(k), pg_temp.i('c'), pg_temp.i(p), pg_temp.i('t'), current_date - d, pg_temp.i('s'), 100000, 100000, 100, 0, 'gross_bill', 100000, 100000, 0, 0
  from (values ('v1', 'pa', 10), ('v2', 'pa', 5), ('v3', 'pa', 2), ('vb', 'pb', 3)) x(k, p, d);
insert into invoices (id, clinic_id, invoice_no, fy_label, seq, patient_snapshot, line_items, total_paise, payment_mode, issued_at)
  select pg_temp.i('inv'), pg_temp.i('c'), 'T/1', '26-27', 1, '{}', '[]', 200000, 'Cash', now();
update visits set invoice_id = pg_temp.i('inv') where id in (pg_temp.i('v1'), pg_temp.i('v2'));
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date, notes) values
  (pg_temp.i('p1'), pg_temp.i('c'), pg_temp.i('v1'), 100000, 'cash', current_date - 5, null),
  (pg_temp.i('p2'), pg_temp.i('c'), pg_temp.i('v2'), 100000, 'cash', current_date - 5, null),
  (pg_temp.i('p3'), pg_temp.i('c'), pg_temp.i('v3'), 60000, 'upi', current_date - 2, 'UTR1');
insert into invoice_payments (clinic_id, invoice_id, status, paid_at) values (pg_temp.i('c'), pg_temp.i('inv'), 'paid', now()) on conflict (invoice_id) do update set status = 'paid';
insert into patient_advances (id, clinic_id, patient_id, amount_paise, method, received_date) values (pg_temp.i('adv'), pg_temp.i('c'), pg_temp.i('pa'), 50000, 'cash', current_date - 9);
set local role authenticated;

-- who and why
select pg_temp.be(2);
select pg_temp.refused('a therapist may not correct', 'only an admin or the front desk', format('select correct_payment(gen_random_uuid(), array[%L]::uuid[], 60000, 50000, %L, current_date, null, %L)', pg_temp.i('p3'), 'upi', 'x'));
select pg_temp.refused('nor refund', 'only an admin or the front desk', format('select refund_payment(gen_random_uuid(), array[%L]::uuid[], 60000, 50000, %L, current_date, null, %L)', pg_temp.i('p3'), 'upi', 'x'));
select pg_temp.refused('nor slip in a refund row', 'only an admin or the front desk', format('insert into payments (clinic_id, visit_id, amount_paise, method, received_date, refund_of) values (%L, %L, -100, %L, current_date, %L)', pg_temp.i('c'), pg_temp.i('v3'), 'cash', pg_temp.i('p3')));
select pg_temp.be(3);
select pg_temp.refused('nor someone outside', 'only an admin or the front desk', format('select remove_payment(gen_random_uuid(), array[%L]::uuid[], 60000, %L)', pg_temp.i('p3'), 'x'));
select pg_temp.be(1);
select pg_temp.refused('a reason is needed', 'a reason is required', format('select remove_payment(gen_random_uuid(), array[%L]::uuid[], 60000, %L)', pg_temp.i('p3'), '  '));
select pg_temp.refused('a stale screen is told', 'changed by someone else', format('select remove_payment(gen_random_uuid(), array[%L]::uuid[], 1, %L)', pg_temp.i('p3'), 'x'));
select pg_temp.refused('no plain minus payment', 'payments_amount_paise_check', format('insert into payments (clinic_id, visit_id, amount_paise, method, received_date) values (%L, %L, -100, %L, current_date)', pg_temp.i('c'), pg_temp.i('v3'), 'cash'));

-- correct
insert into ids (k) values ('r1');
select correct_payment(pg_temp.i('r1'), array[pg_temp.i('p3')], 60000, 40000, 'cash', current_date - 1, '', 'Typed wrong');
select pg_temp.is('amount, method and date are corrected', (select amount_paise || ' ' || method || ' ' || (current_date - received_date) || ' ' || coalesce(notes, '-') from payments where id = pg_temp.i('p3')), '40000 cash 1 -');
select pg_temp.is('the old entry is kept with the reason', (select kind || ' ' || (before ->> 'amountPaise') || ' ' || (before ->> 'method') || ' ' || (after ->> 'amountPaise') || ' ' || reason from payment_changes where payment_id = pg_temp.i('p3')), 'corrected 60000 upi 40000 Typed wrong');
select correct_payment(pg_temp.i('r1'), array[pg_temp.i('p3')], 60000, 40000, 'cash', current_date - 1, '', 'Typed wrong');
select pg_temp.is('sent twice, done once', (select count(*)::text from payment_changes where payment_id = pg_temp.i('p3')), '1');
select pg_temp.refused('not above the bill', 'more than this visit''s bill', format('select correct_payment(gen_random_uuid(), array[%L]::uuid[], 40000, 100001, %L, current_date, null, %L)', pg_temp.i('p3'), 'cash', 'x'));
select pg_temp.refused('not in the future', 'in the future', format('select correct_payment(gen_random_uuid(), array[%L]::uuid[], 40000, 40000, %L, current_date + 3, null, %L)', pg_temp.i('p3'), 'cash', 'x'));
select correct_payment(gen_random_uuid(), array[pg_temp.i('p1'), pg_temp.i('p2')], 200000, 200000, 'upi', current_date - 5, 'UTR9', 'Was UPI');
select pg_temp.is('one payment across a bill''s visits changes method in one go', (select string_agg(method || notes, ',') from payments where id in (pg_temp.i('p1'), pg_temp.i('p2'))), 'upiUTR9,upiUTR9');
select pg_temp.is('and the bill stays paid', pg_temp.bill(), 'paid');
select pg_temp.refused('but not amount', 'covers several visits', format('select correct_payment(gen_random_uuid(), array[%L, %L]::uuid[], 200000, 100000, %L, current_date, null, %L)', pg_temp.i('p1'), pg_temp.i('p2'), 'cash', 'x'));

-- an older copy of the row
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date, notes) values (pg_temp.i('p3'), pg_temp.i('c'), pg_temp.i('v3'), 60000, 'upi', current_date - 2, 'UTR1')
  on conflict (id) do update set amount_paise = excluded.amount_paise, method = excluded.method, received_date = excluded.received_date, notes = excluded.notes;
select pg_temp.is('an older copy does not undo the correction', (select amount_paise || ' ' || method from payments where id = pg_temp.i('p3')), '40000 cash');

-- refund
select refund_payment(gen_random_uuid(), array[pg_temp.i('p1'), pg_temp.i('p2')], 200000, 120000, 'cash', current_date, null, 'Stopped treatment');
select pg_temp.is('a refund comes off the latest visit first', pg_temp.paid('v1') || ' ' || pg_temp.paid('v2'), '80000 0');
select pg_temp.is('the bill is due again', pg_temp.bill(), 'outstanding');
select pg_temp.is('the payment itself is unchanged', (select amount_paise::text from payments where id = pg_temp.i('p2')), '100000');
select pg_temp.refused('not more than is left', 'more than what is left', format('select refund_payment(gen_random_uuid(), array[%L]::uuid[], 100000, 80001, %L, current_date, null, %L)', pg_temp.i('p1'), 'cash', 'x'));
select pg_temp.refused('not before the payment', 'before the payment', format('select refund_payment(gen_random_uuid(), array[%L]::uuid[], 100000, 100, %L, current_date - 6, null, %L)', pg_temp.i('p1'), 'cash', 'x'));
select pg_temp.refused('a refunded payment is not removed', 'remove the refund first', format('select remove_payment(gen_random_uuid(), array[%L]::uuid[], 100000, %L)', pg_temp.i('p1'), 'x'));
select pg_temp.refused('nor moved', 'cannot be moved', format('select move_payment(gen_random_uuid(), %L, 100000, %L, %L)', pg_temp.i('p1'), pg_temp.i('vb'), 'x'));
select pg_temp.refused('nor cut below the refund', 'already refunded', format('select correct_payment(gen_random_uuid(), array[%L]::uuid[], 100000, 10000, %L, current_date - 5, null, %L)', pg_temp.i('p1'), 'cash', 'x'));
select remove_payment(gen_random_uuid(), array(select id from payments where refund_of is not null), -120000, 'Refund did not happen');
select pg_temp.is('taking the refund out makes the bill paid again', pg_temp.bill() || ' ' || pg_temp.paid('v2'), 'paid 100000');

-- move
select move_payment(gen_random_uuid(), pg_temp.i('p3'), 40000, pg_temp.i('vb'), 'Wrong patient');
select pg_temp.is('a payment moves to the right patient''s visit', pg_temp.paid('v3') || ' ' || pg_temp.paid('vb'), '0 40000');
select move_payment(gen_random_uuid(), pg_temp.i('p2'), 100000, pg_temp.i('v3'), 'Wrong visit');
select pg_temp.is('the bill it left is due again', pg_temp.bill(), 'outstanding');
select pg_temp.refused('not onto a visit that owes less', 'more than what is due', format('select move_payment(gen_random_uuid(), %L, 100000, %L, %L)', pg_temp.i('p2'), pg_temp.i('vb'), 'x'));

-- remove
select remove_payment(gen_random_uuid(), array[pg_temp.i('p2')], 100000, 'Never received');
select pg_temp.is('a payment that never came is gone', pg_temp.paid('v3'), '0');
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date) values (pg_temp.i('p2'), pg_temp.i('c'), pg_temp.i('v3'), 100000, 'cash', current_date);
select pg_temp.is('and an older copy does not bring it back', pg_temp.paid('v3'), '0');

-- advances
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date, advance_id) values (pg_temp.i('pd'), pg_temp.i('c'), pg_temp.i('v3'), 30000, 'cash', current_date, pg_temp.i('adv'));
select pg_temp.refused('an advance is not cut below what was used', 'already used', format('select change_advance(gen_random_uuid(), %L, 50000, %L, 29999, %L, current_date, null, %L)', pg_temp.i('adv'), 'correct', 'cash', 'x'));
select pg_temp.refused('a used advance is not removed', 'already used', format('select change_advance(gen_random_uuid(), %L, 50000, %L, null, null, null, null, %L)', pg_temp.i('adv'), 'remove', 'x'));
select pg_temp.refused('nor refunded beyond what is left', 'more than what is left', format('select change_advance(gen_random_uuid(), %L, 50000, %L, 20001, %L, current_date, null, %L)', pg_temp.i('adv'), 'refund', 'cash', 'x'));
select change_advance(gen_random_uuid(), pg_temp.i('adv'), 50000, 'refund', 20000, 'upi', current_date, null, 'Moving city');
reset role;
select pg_temp.is('the rest of an advance is given back', pg_temp.adv(), 'exhausted 0');
select pg_temp.is('as its own line', (select amount_paise || ' ' || method || ' ' || status from patient_advances where refund_of = pg_temp.i('adv')), '-20000 upi refunded');
set local role authenticated;
select pg_temp.refused('what was refunded can''t be used', 'draw down more', format('insert into payments (clinic_id, visit_id, amount_paise, method, received_date, advance_id) values (%L, %L, 100, %L, current_date, %L)', pg_temp.i('c'), pg_temp.i('v3'), 'cash', pg_temp.i('adv')));
select pg_temp.refused('what came from an advance is not refunded in cash', 'advance', format('select refund_payment(gen_random_uuid(), array[%L]::uuid[], 30000, 100, %L, current_date, null, %L)', pg_temp.i('pd'), 'cash', 'x'));
select pg_temp.is('and the app is told so at once', remove_payment(gen_random_uuid(), array[pg_temp.i('pd')], 30000, 'Not from the advance') #>> '{advances,0,clinic_id}', pg_temp.i('c')::text);
reset role;
select pg_temp.is('taken off a visit, it is back on the advance', pg_temp.adv(), 'open 30000');
set local role authenticated;
update patient_advances set status = 'exhausted', amount_paise = 99999 where id = pg_temp.i('adv');
reset role;
select pg_temp.is('an older copy does not change the advance''s money', (select amount_paise::text from patient_advances where id = pg_temp.i('adv')), '50000');

-- a backup put back, and a visit deleted
set local role authenticated;
insert into ids (k) values ('b1'), ('b2');
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date, refund_of) values
  (pg_temp.i('b1'), pg_temp.i('c'), pg_temp.i('v3'), 50000, 'cash', current_date, null), (pg_temp.i('b2'), pg_temp.i('c'), pg_temp.i('v3'), -20000, 'cash', current_date, pg_temp.i('b1'));
select pg_temp.is('a restored payment and its refund both go in', pg_temp.paid('v3'), '30000');
select pg_temp.refused('but not a refund beyond it', 'more than what is left', format('insert into payments (clinic_id, visit_id, amount_paise, method, received_date, refund_of) values (%L, %L, -30001, %L, current_date, %L)', pg_temp.i('c'), pg_temp.i('v3'), 'cash', pg_temp.i('b1')));
reset role;

-- a repeated request never answers with another clinic's payments
insert into ids (k) values ('t2'), ('s2'), ('px'), ('vx'), ('pxx'), ('ax'), ('m'), ('own'), ('rc'), ('rm'), ('rr'), ('rd'), ('ra'), ('o1'), ('o2');
select pg_temp.be(3);
insert into clinics (id, name) values (pg_temp.i('c2'), 'Other clinic');
insert into therapists (id, clinic_id, name) values (pg_temp.i('t2'), pg_temp.i('c2'), 'T');
insert into service_catalog (id, clinic_id, category, name, base_price_paise) values (pg_temp.i('s2'), pg_temp.i('c2'), 'x', 'x', 100000);
insert into patients (id, clinic_id, mrno, name) values (pg_temp.i('px'), pg_temp.i('c2'), '1', 'X');
insert into visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise)
  values (pg_temp.i('vx'), pg_temp.i('c2'), pg_temp.i('px'), pg_temp.i('t2'), current_date, pg_temp.i('s2'), 100000, 100000, 100, 0, 'gross_bill', 100000, 100000, 0, 0);
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date) values (pg_temp.i('pxx'), pg_temp.i('c2'), pg_temp.i('vx'), 77700, 'cash', current_date);
insert into patient_advances (id, clinic_id, patient_id, amount_paise, method, received_date) values (pg_temp.i('ax'), pg_temp.i('c2'), pg_temp.i('px'), 77700, 'cash', current_date);
insert into payments (id, clinic_id, visit_id, amount_paise, method, received_date) values (pg_temp.i('o1'), pg_temp.i('c'), pg_temp.i('v3'), 20000, 'cash', current_date), (pg_temp.i('o2'), pg_temp.i('c'), pg_temp.i('v3'), 10000, 'cash', current_date);
select pg_temp.be(1);
select pg_temp.is('(the admin is not in the other clinic)', count(*)::text, '0') from clinic_members where clinic_id = pg_temp.i('c2') and user_id = (select id from u where n = 1);
create function pg_temp.leaks(p jsonb) returns text language sql as $$ select (p::text like '%77700%' or p::text like '%' || pg_temp.i('vx') || '%')::text $$;
set local role authenticated;
create temp table ans (k text, j jsonb);
insert into ans select 'correct', correct_payment(pg_temp.i('rc'), array[pg_temp.i('o1')], 20000, 15000, 'cash', current_date, null, 'x');
select pg_temp.refused('correct: a repeat with another clinic''s payment is refused', 'one clinic only', format('select correct_payment(%L, array[%L, %L]::uuid[], 20000, 15000, %L, current_date, null, %L)', pg_temp.i('rc'), pg_temp.i('o1'), pg_temp.i('pxx'), 'cash', 'x'));
insert into ans select 'refund', refund_payment(pg_temp.i('rr'), array[pg_temp.i('o1')], 15000, 5000, 'cash', current_date, null, 'x');
select pg_temp.refused('refund: the same', 'one clinic only', format('select refund_payment(%L, array[%L, %L]::uuid[], 15000, 5000, %L, current_date, null, %L)', pg_temp.i('rr'), pg_temp.i('o1'), pg_temp.i('pxx'), 'cash', 'x'));
insert into ans select 'move', move_payment(pg_temp.i('rm'), pg_temp.i('o2'), 10000, pg_temp.i('v2'), 'x');
select pg_temp.is('move: a repeat naming another clinic''s visit gives nothing of it', pg_temp.leaks(move_payment(pg_temp.i('rm'), pg_temp.i('o2'), 10000, pg_temp.i('vx'), 'x')), 'false');
select pg_temp.is('and a true repeat still answers with both visits', (move_payment(pg_temp.i('rm'), pg_temp.i('o2'), 10000, pg_temp.i('v2'), 'x') = (select j from ans where k = 'move'))::text, 'true');
insert into ans select 'remove', remove_payment(pg_temp.i('rd'), array[pg_temp.i('o2')], 10000, 'x');
select pg_temp.is('remove: the same', pg_temp.leaks(remove_payment(pg_temp.i('rd'), array[pg_temp.i('o2'), pg_temp.i('pxx')], 10000, 'x')), 'false');
select pg_temp.refused('advance: another clinic''s is refused, repeat or not', 'only an admin or the front desk', format('select change_advance(%L, %L, 77700, %L, null, null, null, null, %L)', pg_temp.i('rd'), pg_temp.i('ax'), 'remove', 'x'));
select pg_temp.refused('a first request mixing clinics is refused', 'one clinic only', format('select remove_payment(gen_random_uuid(), array[%L, %L]::uuid[], 92700, %L)', pg_temp.i('o1'), pg_temp.i('pxx'), 'x'));
select pg_temp.is('no two clinics share a request', (select count(distinct clinic_id)::text from payment_changes where request_id = pg_temp.i('rd')), '1');
reset role;

-- closed doors, and clean-up
set local role authenticated;
select pg_temp.refused('the record can''t be edited', 'permission denied', 'update payment_changes set reason = ''x''');
select pg_temp.refused('nor emptied', 'permission denied', 'delete from payment_changes');
select pg_temp.is('an admin reads it', (count(*) > 5)::text, 'true') from payment_changes;
select pg_temp.be(2);
select pg_temp.is('a therapist does not', count(*)::text, '0') from payment_changes;
reset role;
select pg_temp.is('inner functions are closed', (select string_agg(p.proname, ',') from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('settle_invoice_status', 'payments_clinic', 'lock_payments', 'payment_change_result', 'payment_as_json', 'advance_left', 'payment_change_guard', 'check_payment_day') and has_function_privilege('authenticated', p.oid, 'execute')), null);
select pg_temp.be(1); set local role authenticated;
update visits set deleted = true where id = pg_temp.i('v3');
select pg_temp.is('a deleted visit takes its payments and refunds', (select count(*)::text from payments where visit_id = pg_temp.i('v3')), '0');
select delete_patient_with_visits(pg_temp.i('pb'));
reset role;
select pg_temp.is('a deleted patient''s record goes with them', count(*)::text, '0') from payment_changes where patient_id = pg_temp.i('pb') or before::text || coalesce(after::text, '') like '%"B"%';
select admin_wipe_clinic_data(pg_temp.i('c'));
select pg_temp.is('and all of it with the clinic''s data', count(*)::text, '0') from payment_changes where clinic_id = pg_temp.i('c');

do $$ begin raise exception '%', (select count(*) filter (where ok) || ' of ' || count(*) || ' passed' || coalesce(string_agg(E'\n FAIL ' || name || ': ' || got, '' order by n) filter (where not ok), '') from res); end $$;
rollback;
