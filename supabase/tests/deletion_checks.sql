-- Checks that deleting removes everything (migrations 20270113100000, 20270113110000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database. The clean-up runs at commit, so `set constraints all immediate` stands in for it here.
-- The last statement raises on purpose, so the results come back as the error text.
begin;

create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 2;
create temp table res (n serial, name text, ok boolean, got text);
create temp table k (clinic int, patient int, c uuid, t uuid, s uuid, p uuid, v uuid, a uuid, note uuid, f uuid, e uuid);
grant all on res, k, u to authenticated; grant usage on sequence res_n_seq to authenticated;
create function pg_temp.be(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = p_n), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select id::text from u where n = p_n), true) $$;
create function pg_temp.fill(p_clinic int) returns void language plpgsql as $$
declare r k; i int; c uuid := gen_random_uuid(); t uuid := gen_random_uuid(); s uuid := gen_random_uuid();
begin
  perform pg_temp.be(1);
  insert into clinics (id, name) values (c, 'Deletion check ' || p_clinic);
  insert into clinic_members (clinic_id, user_id, role) select c, id, 'admin' from u where n = 1 on conflict do nothing;
  perform platform_admin.set_clinic_tier(c, 'clinic_plus');
  insert into therapists (id, clinic_id, name) values (t, c, 'T');
  insert into service_catalog (id, clinic_id, category, name, base_price_paise) values (s, c, 'x', 'x', 100);
  for i in 1..2 loop
    r := row(p_clinic, i, c, t, s, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid());
    insert into k select r.*;
    insert into patients (id, clinic_id, mrno, name) values (r.p, c, i::text, 'Secret ' || i);
    insert into visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise)
      values (r.v, c, r.p, t, current_date, s, 100, 100, 0, 'gross_bill', 100, 100, 0, 0);
    insert into payments (clinic_id, visit_id, amount_paise, method, received_date) values (c, r.v, 100, 'cash', current_date);
  end loop;
end $$;
-- The records that point at each other, and used to make the clinic-wide delete fail.
create function pg_temp.fill_clinical(p_clinic int) returns void language sql as $$
  insert into appointments (id, clinic_id, patient_id, patient_name, patient_phone, scheduled_at) select a, c, p, 'Secret', '99', now() from k where clinic = p_clinic;
  insert into appointment_requests (clinic_id, name, phone, appointment_id) select c, 'Secret', '99', a from k where clinic = p_clinic;
  insert into patient_module_enrollments (id, clinic_id, patient_id, module_type) select e, c, p, 'consultation_notes' from k where clinic = p_clinic;
  insert into consultation_notes (id, clinic_id, patient_id, therapist_id, note_mode, notes_text, visit_id, appointment_id, enrollment_id)
    select note, c, p, t, 'initial', 'Secret', v, a, e from k where clinic = p_clinic;
  update visits set consultation_note_id = k.note from k where visits.id = k.v and k.clinic = p_clinic;
  insert into feedback_requests (id, clinic_id, visit_id, patient_id, therapist_id) select f, c, v, p, t from k where clinic = p_clinic;
  insert into message_log (clinic_id, kind, channel, recipient_patient_id) select c, 'feedback_request', 'wa_share', p from k where clinic = p_clinic;
  insert into admissions (clinic_id, patient_id, admitted_on) select c, p, current_date from k where clinic = p_clinic;
  insert into pay_months (clinic_id, year, month, status) select distinct c, 2026, 1, 'locked' from k where clinic = p_clinic;
$$;
create function pg_temp.settle() returns void language plpgsql as $$ begin set constraints all immediate; set constraints all deferred; end $$;
create function pg_temp.logged(p_clinic int, p_patient int) returns bigint language sql as $$
  select count(*) from audit_log l, k where k.clinic = p_clinic and k.patient = p_patient and l.clinic_id = k.c
     and (l.row_id in (k.p, k.v, k.note) or coalesce(l.new_data, l.old_data) ->> 'patient_id' = k.p::text or coalesce(l.new_data, l.old_data) ->> 'visit_id' = k.v::text) $$;

select pg_temp.fill(1), pg_temp.fill(2), pg_temp.fill(3);
select pg_temp.fill_clinical(2), pg_temp.fill_clinical(3);
create temp table before as select pg_temp.logged(1, 2) as other_patient, pg_temp.logged(2, 1) as wiped, (select count(*) from audit_log where clinic_id = (select c from k where clinic = 3 limit 1)) as clinic3;
insert into res (name, ok, got) select 'edits are logged', other_patient > 0 and wiped > 0, other_patient || ',' || wiped from before;

-- One visit's payment removed: still logged.
delete from payments where visit_id = (select v from k where clinic = 1 and patient = 2);
select pg_temp.settle();
insert into res (name, ok, got) select 'removing one payment stays in the log', count(*) = 1, count(*)::text from audit_log
  where table_name = 'payments' and action = 'delete' and old_data ->> 'visit_id' = (select v::text from k where clinic = 1 and patient = 2);

select pg_temp.be(2); set local role authenticated;
do $$ begin perform admin_wipe_clinic_data((select c from k where clinic = 2 limit 1)); insert into res (name, ok) values ('someone else cannot delete the data', false);
  exception when others then insert into res (name, ok, got) values ('someone else cannot delete the data', sqlerrm like 'only clinic admins%', sqlerrm); end $$;
do $$ begin perform erase_clinic_patient_data((select c from k where clinic = 2 limit 1)); insert into res (name, ok) values ('nor call the inner step', false);
  exception when others then insert into res (name, ok, got) values ('nor call the inner step', sqlerrm like 'permission denied%', sqlerrm); end $$;
select pg_temp.be(1);

select delete_patient_with_visits((select p from k where clinic = 1 and patient = 1));
reset role; select pg_temp.settle();
insert into res (name, ok, got) select 'a deleted patient leaves no copies', pg_temp.logged(1, 1) = 0, pg_temp.logged(1, 1)::text;
insert into res (name, ok, got) select 'the other patient''s history is untouched', pg_temp.logged(1, 2) = other_patient + 1, pg_temp.logged(1, 2) || ' was ' || other_patient from before;

set local role authenticated; select admin_wipe_clinic_data((select c from k where clinic = 2 limit 1)); reset role; select pg_temp.settle();
insert into res (name, ok, got) select 'delete all data works with notes, and names are gone from the log', count(*) = 0, count(*)::text from audit_log
  where clinic_id = (select c from k where clinic = 2 limit 1) and (table_name in ('patients', 'visits', 'payments', 'consultation_notes', 'admissions', 'invoices') or coalesce(new_data, old_data)::text like '%Secret%');
insert into res (name, ok, got) select 'no patient, note, appointment or enquiry is left', n = 0, n::text from (select
  (select count(*) from patients where clinic_id = x.c) + (select count(*) from consultation_notes where clinic_id = x.c) + (select count(*) from appointments where clinic_id = x.c)
  + (select count(*) from appointment_requests where clinic_id = x.c) + (select count(*) from message_log where clinic_id = x.c) as n from (select c from k where clinic = 2 limit 1) x) y;
insert into res (name, ok, got) select 'the clinic, its team and services stay', (select count(*) from clinics where id = x.c) = 1 and (select count(*) from therapists where clinic_id = x.c) = 1
  and (select count(*) from service_catalog where clinic_id = x.c) = 1 and exists (select 1 from clinic_members where clinic_id = x.c), '' from (select c from k where clinic = 2 limit 1) x;

set local role authenticated; select admin_delete_clinic((select c from k where clinic = 3 limit 1)); reset role; select pg_temp.settle();
insert into res (name, ok, got) select 'a clinic can be deleted, locked pay month included', count(*) = 0, count(*)::text from clinics where id = (select c from k where clinic = 3 limit 1);
insert into res (name, ok, got) select 'and leaves no log', count(*) = 0, count(*)::text || ' was ' || (select clinic3 from before) from audit_log where clinic_id = (select c from k where clinic = 3 limit 1);
insert into res (name, ok, got) select 'the other clinics are untouched', count(*) = 1, count(*)::text from patients where clinic_id = (select c from k where clinic = 1 limit 1);
insert into res (name, ok, got) select 'the invoice locks are back on', bool_and(tgenabled = 'O'), count(*)::text from pg_trigger where tgname in ('invoices_immutable', 'visits_protect_invoiced', 'visit_items_protect_invoiced');
do $$ begin delete from clinic_members where clinic_id = (select c from k where clinic = 1 limit 1) and role = 'admin'; insert into res (name, ok) values ('a living clinic still keeps its last admin', false);
  exception when others then insert into res (name, ok, got) values ('a living clinic still keeps its last admin', sqlerrm like '%at least one admin%', sqlerrm); end $$;

-- The one-off: copies left by deletes that happened before the migration.
insert into audit_log (clinic_id, table_name, row_id, action, old_data) values (gen_random_uuid(), 'patients', gen_random_uuid(), 'delete', '{}');
insert into audit_log (clinic_id, table_name, row_id, action, old_data) select c, 'consultation_notes', gen_random_uuid(), 'insert', json_build_object('patient_id', gen_random_uuid())::jsonb from k where clinic = 1 and patient = 1;
create temp table kept as select pg_temp.logged(1, 2) as n;
\ir ../migrations/20270113110000_audit_log_clear_deleted.sql
insert into res (name, ok, got) select 'old leftovers are cleared', count(*) = 0, count(*)::text from audit_log a
  where not exists (select 1 from clinics c where c.id = a.clinic_id) or (table_name = 'consultation_notes' and clinic_id = (select c from k where clinic = 1 limit 1));
insert into res (name, ok, got) select 'and living patients keep their history', pg_temp.logged(1, 2) = n, n::text from kept;

-- The six tables: front desk reads none, a therapist does.
insert into screening_responses (clinic_id, patient_id, responses) select c, p, '{}' from k where clinic = 1 and patient = 2;
insert into clinic_members (clinic_id, user_id, role) select k.c, u.id, 'front_desk' from k, u where k.clinic = 1 and k.patient = 2 and u.n = 2;
select pg_temp.be(2); set local role authenticated;
insert into res (name, ok, got) select 'front desk reads no screening answers', count(*) = 0, count(*)::text from screening_responses where clinic_id = (select c from k where clinic = 1 limit 1);
reset role; select pg_temp.be(1);
update clinic_members set role = 'therapist' where clinic_id = (select c from k where clinic = 1 limit 1) and user_id = (select id from u where n = 2);
select pg_temp.be(2); set local role authenticated;
insert into res (name, ok, got) select 'a therapist still does', count(*) = 1, count(*)::text from screening_responses where clinic_id = (select c from k where clinic = 1 limit 1);
reset role;
insert into res (name, ok, got) select 'all six tables have the rule on every policy', count(*) = 10 and bool_and(coalesce(qual, with_check) like '%is_non_clinical_member%' and coalesce(with_check, qual) like '%is_non_clinical_member%'), count(*)::text
  from pg_policies where tablename in ('ai_generation_log', 'screening_responses', 'return_to_sport_responses', 'scoliosis_screening_responses', 'face_scale_responses', 'facial_palsy_assessments');

do $$ begin raise exception 'RESULTS % of % ok. Failed: %', (select count(*) filter (where ok) from res), (select count(*) from res),
  (select coalesce(json_agg(json_build_object('name', name, 'got', got) order by n), '[]') from res where ok is not true); end $$;
rollback;
