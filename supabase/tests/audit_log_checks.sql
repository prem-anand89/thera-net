-- Checks for who can read audit_log (migration 20270112100000). Rolled back: nothing is kept. It makes its own clinics and
-- borrows existing logins. The last statement raises on purpose, so the results come back as the error text.
begin;

create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 3;
create temp table cl (n int primary key, id uuid default gen_random_uuid());
insert into cl (n) values (1), (2);
insert into public.clinics (id, name) select id, 'Audit check ' || n from cl;
select platform_admin.set_clinic_tier(id, 'clinic_plus') from cl;
insert into public.clinic_members (clinic_id, user_id, role) select cl.id, u.id, 'admin' from cl join u on u.n = cl.n;
insert into public.clinic_members (clinic_id, user_id, role) select cl.id, u.id, 'front_desk' from cl, u where cl.n = 1 and u.n = 3;
-- Copies of a note, as the trigger writes them.
insert into public.audit_log (clinic_id, table_name, row_id, action, new_data)
  select id, 'consultation_notes', gen_random_uuid(), 'insert', '{"notes_text":"private"}' from cl;

create temp table res (n serial, name text, ok boolean, got text);
grant all on res, u, cl to authenticated, anon;
grant usage on sequence res_n_seq to authenticated, anon;
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, position(p_expected in v_got) > 0, v_got);
end $$;
create function pg_temp.be(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = p_n), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select id::text from u where n = p_n), true) $$;

set local role authenticated;
select pg_temp.be(3);
-- This login may belong to other clinics too, so these three look at the check clinics only.
insert into res (name, ok, got) select 'the front desk login is a member (so the next line means something)', public.is_clinic_member(id), '' from cl where n = 1;
insert into res (name, ok, got) select 'front desk reads none', count(*) = 0, count(*)::text from public.audit_log where clinic_id in (select id from cl);
reset role;
select pg_temp.be(1); -- only an admin may change a role
update public.clinic_members set role = 'manager' where clinic_id = (select id from cl where n = 1) and user_id = (select id from u where n = 3);
select pg_temp.be(3);
set local role authenticated;
insert into res (name, ok, got) select 'a manager reads none', count(*) = 0, count(*)::text from public.audit_log where clinic_id in (select id from cl);
reset role;
select pg_temp.be(1); -- only an admin may change a role
update public.clinic_members set role = 'therapist' where clinic_id = (select id from cl where n = 1) and user_id = (select id from u where n = 3);
select pg_temp.be(3);
set local role authenticated;
insert into res (name, ok, got) select 'a therapist reads none', count(*) = 0, count(*)::text from public.audit_log where clinic_id in (select id from cl);

select pg_temp.be(1);
insert into res (name, ok, got) select 'an admin reads their own clinic''s, the note included', count(*) filter (where table_name = 'consultation_notes') = 1, count(*)::text
  from public.audit_log where clinic_id = (select id from cl where n = 1);
insert into res (name, ok, got) select 'and nothing from a clinic they do not run', count(*) = 0, count(*)::text from public.audit_log where not public.is_clinic_admin(clinic_id);
insert into res (name, ok, got) select 'the other check clinic included', count(*) = 0, count(*)::text from public.audit_log where clinic_id = (select id from cl where n = 2);
select pg_temp.attempt('even an admin cannot add to it', 'permission denied',
  $$insert into public.audit_log (clinic_id, table_name, row_id, action) values (gen_random_uuid(), 'x', gen_random_uuid(), 'insert')$$);
select pg_temp.attempt('or change it', 'permission denied', 'update public.audit_log set new_data = null');
select pg_temp.attempt('or delete from it', 'permission denied', 'delete from public.audit_log');
-- A change made by an ordinary login is still recorded.
update public.clinics set name = 'Audit check renamed' where id = (select id from cl where n = 1);
insert into res (name, ok, got) select 'changes are still recorded', count(*) = 1, count(*)::text
  from public.audit_log where clinic_id = (select id from cl where n = 1) and table_name = 'clinics' and new_data ->> 'name' = 'Audit check renamed';
set local role anon;
select pg_temp.attempt('signed out: cannot read', 'permission denied', 'select * from public.audit_log');
reset role;
insert into res (name, ok, got) select 'live updates do not carry the log', count(*) = 0, count(*)::text
  from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'audit_log';

do $$ begin raise exception 'RESULTS % of % ok. Failed: %', (select count(*) filter (where ok) from res), (select count(*) from res),
  (select coalesce(json_agg(json_build_object('name', name, 'got', got) order by n), '[]') from res where ok is not true); end $$;
rollback;
