-- Checks for clinics.early_access: a signed-in admin cannot give it or take it away, and saving other settings still
-- works. Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic" and its admin;
-- change the ids for another clinic. Every row's `ok` must be true.
begin;

create temp table res (n serial, name text, ok boolean);
grant all on res to authenticated;
grant usage on sequence res_n_seq to authenticated;

select set_config('request.jwt.claims',
  json_build_object('sub', 'd5a0dd40-9b84-4a79-87a6-d27bd9954526', 'role', 'authenticated')::text, true);

-- Marked clinic: the admin's save goes through, the mark stays.
set local role authenticated;
update public.clinics set early_access = false, sports_enabled = true where id = '11111111-1111-4111-8111-111111111111';
reset role;
insert into res (name, ok) select 'admin cannot remove the mark', early_access from public.clinics where id = '11111111-1111-4111-8111-111111111111';
insert into res (name, ok) select 'the rest of the save goes through', sports_enabled from public.clinics where id = '11111111-1111-4111-8111-111111111111';

-- Unmarked clinic (made so here, by SQL with nobody signed in): the admin cannot give it to themselves.
select set_config('request.jwt.claims', '', true);
update public.clinics set early_access = false where id = '11111111-1111-4111-8111-111111111111';
insert into res (name, ok) select 'SQL on the database can change it', not early_access from public.clinics where id = '11111111-1111-4111-8111-111111111111';
select set_config('request.jwt.claims',
  json_build_object('sub', 'd5a0dd40-9b84-4a79-87a6-d27bd9954526', 'role', 'authenticated')::text, true);
set local role authenticated;
update public.clinics set early_access = true where id = '11111111-1111-4111-8111-111111111111';
reset role;
insert into res (name, ok) select 'admin cannot give the mark', not early_access from public.clinics where id = '11111111-1111-4111-8111-111111111111';

select * from res order by n;
rollback;
