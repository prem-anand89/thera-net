-- Checks for an enquiry saved with its next step (migration 20270213100000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database. The last statement raises on purpose, so the results come back as the error text.
begin;
insert into auth.users (id) select gen_random_uuid() from generate_series(1, 5 - (select count(*)::int from auth.users));
create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 5;
create temp table res (n serial, name text, ok boolean, got text);
create temp table ids (k text primary key, id uuid not null default gen_random_uuid());
insert into ids (k) values ('c'), ('c2'), ('src');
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
create function pg_temp.row(p text) returns text language sql as $$
  select concat_ws(' ', status, kind, coalesce(topic, '-'), coalesce(contact_mode, '-'), coalesce((follow_up_on - (now() at time zone 'Asia/Kolkata')::date)::text, '-'), coalesce(closed_reason, '-'), last_contact_result) from appointment_requests where id = pg_temp.i(p) $$;
create function pg_temp.day(n int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date + n $$;

insert into clinics (id, name) values (pg_temp.i('c'), 'Enquiry check'), (pg_temp.i('c2'), 'Other');
select pg_temp.be(1);
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c'), id, 'admin' from u where n = 1 on conflict do nothing;
select platform_admin.set_clinic_tier(pg_temp.i('c'), 'clinic_plus');
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c'), id, (array['admin', 'therapist', 'front_desk', 'manager'])[n] from u where n < 5 on conflict do nothing;
insert into clinic_members (clinic_id, user_id, role) select pg_temp.i('c2'), id, 'admin' from u where n = 5 on conflict do nothing;
insert into referring_source_catalog (id, clinic_id, name) values (pg_temp.i('src'), pg_temp.i('c'), 'Newspaper');
set local role authenticated;

select pg_temp.be(3);
insert into ids select 'f', record_enquiry(pg_temp.i('c'), 'general', 'A', '9000000001', 'follow_up', pg_temp.day(3), 'phone', null, 'note', null, null, pg_temp.i('src'), 'fees');
select pg_temp.is('a follow-up is saved with its date and contact', pg_temp.row('f'), 'pending general fees phone 3 - spoke');
insert into ids select 'b', record_enquiry(pg_temp.i('c'), 'general', 'B', '9000000002', 'book', null, 'whatsapp', p_topic => 'availability');
select pg_temp.is('a question that is being booked becomes a request, due today', pg_temp.row('b'), 'pending appointment availability whatsapp 0 - spoke');
insert into ids select 'x', record_enquiry(pg_temp.i('c'), 'general', 'C', '9000000003', 'close', p_topic => 'fees');
select pg_temp.is('a closed one is counted as information only', pg_temp.row('x'), 'declined general fees - - information_only spoke');
insert into ids select 'w', record_enquiry(pg_temp.i('c'), 'appointment', 'D', '9000000004', 'check_in', null, 'walk_in', p_preferred_time_of_day => 'any');
select pg_temp.is('a walk-in waits for its check-in', pg_temp.row('w'), 'pending appointment - walk_in 0 - spoke');
select pg_temp.is('each has one contact in its history', (select count(*)::text from enquiry_contacts where request_id in (select id from ids)), '4');
insert into ids select 'a', start_walk_in(pg_temp.i('c'), null, 'D', '9000000004');
select enquiry_checked_in(pg_temp.i('w'), pg_temp.i('a'));
select pg_temp.is('checked in: the enquiry is booked', pg_temp.row('w'), 'confirmed appointment - walk_in - - spoke');
select pg_temp.is('and the appointment points back to it', (select request_id::text from appointments where id = pg_temp.i('a')), pg_temp.i('w')::text);
select enquiry_checked_in(pg_temp.i('w'), pg_temp.i('a'));
select pg_temp.is('the same call again changes nothing', pg_temp.row('w'), 'confirmed appointment - walk_in - - spoke');
select pg_temp.refused('one check-in serves one enquiry', 'was not found', $q$select enquiry_checked_in(pg_temp.i('b'), pg_temp.i('a'))$q$);
select pg_temp.refused('a closed enquiry is not checked in', 'no longer open', $q$select enquiry_checked_in(pg_temp.i('x'), pg_temp.i('a'))$q$);

select pg_temp.refused('no next step', 'next step', $q$select record_enquiry(pg_temp.i('c'), 'general', 'Z', '9000000009', null)$q$);
select pg_temp.refused('a follow-up without a date', 'follow-up date', $q$select record_enquiry(pg_temp.i('c'), 'general', 'Z', '9000000009', 'follow_up')$q$);
select pg_temp.refused('a date in the past saves nothing', 'in the past', $q$select record_enquiry(pg_temp.i('c'), 'general', 'Z', '9000000009', 'follow_up', pg_temp.day(-1))$q$);
select pg_temp.refused('an unknown mode', 'mode of enquiry', $q$select record_enquiry(pg_temp.i('c'), 'general', 'Z', '9000000009', 'close', null, 'fax')$q$);
select pg_temp.refused('no phone', 'required', $q$select record_enquiry(pg_temp.i('c'), 'general', 'Z', ' ', 'close')$q$);
select pg_temp.is('none of the refused ones was kept', (select count(*)::text from appointment_requests where name = 'Z'), '0');

select pg_temp.be(4);
insert into ids select 'm', record_enquiry(pg_temp.i('c'), 'general', 'E', '9000000005', 'close');
select pg_temp.is('a manager can add one', pg_temp.row('m'), 'declined general - - - information_only spoke');
insert into ids select 'old', add_enquiry(pg_temp.i('c'), 'appointment', 'F', '9000000006');
select pg_temp.is('an older app still adds one its own way', pg_temp.row('old'), 'pending appointment - - - -');
select pg_temp.be(2);
select pg_temp.refused('a therapist can not', 'Not authorized', $q$select record_enquiry(pg_temp.i('c'), 'general', 'Z', '9000000009', 'close')$q$);
select pg_temp.refused('nor mark one checked in', 'Not authorized', $q$select enquiry_checked_in(pg_temp.i('b'), pg_temp.i('a'))$q$);
select pg_temp.be(5);
select pg_temp.refused('another clinic can not add here', 'Not authorized', $q$select record_enquiry(pg_temp.i('c'), 'general', 'Z', '9000000009', 'close')$q$);
select pg_temp.refused('or touch an enquiry here', 'Not authorized', $q$select enquiry_checked_in(pg_temp.i('b'), pg_temp.i('a'))$q$);
reset role;
select pg_temp.is('signed-out visitors have no access', has_function_privilege('anon', 'record_enquiry(uuid,text,text,text,text,date,text,uuid,text,date,text,uuid,text)', 'execute')::text || has_function_privilege('anon', 'enquiry_checked_in(uuid,uuid)', 'execute')::text, 'falsefalse');

do $$ begin raise exception E'% of % passed\n%', (select count(*) from res where ok), (select count(*) from res), (select coalesce(string_agg(name || ': ' || got, E'\n'), '') from res where not ok); end $$;
rollback;
