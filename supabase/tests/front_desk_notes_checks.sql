-- Checks for front_desk_note_list / front_desk_notes_for_print. For a LOCAL throwaway database: it creates small stand-ins
-- for the tables and helpers the functions use, then loads the migration. Every row's `ok` must be true.
-- Run: psql -v ON_ERROR_STOP=1 -f supabase/tests/front_desk_notes_checks.sql <empty database>
create role anon; create role authenticated;
create table consultation_notes (id uuid primary key, clinic_id uuid, patient_id uuid, therapist_id uuid, visit_id uuid, enrollment_id uuid,
  authorized_session_count int, notes_text text, assessment_payload jsonb, note_mode text, nrs_score int, psfs_mean numeric, red_flag_count int,
  status text, reopened_at timestamptz, edited_after_completion_at timestamptz, updated_at timestamptz default now());
create schema auth; grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
create table clinic_members (clinic_id uuid, user_id uuid, role text);
insert into clinic_members values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', 'front_desk'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a2', 'front_desk'),
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a3', 'manager');
\ir ../migrations/20270103100000_front_desk_completed_notes.sql
\ir ../migrations/20270105100000_front_desk_notes_summary.sql
alter table consultation_notes enable row level security;

\set c '''00000000-0000-0000-0000-0000000000c1'''
\set p '''00000000-0000-0000-0000-0000000000b1'''
\set e '''00000000-0000-0000-0000-0000000000e1'''
insert into consultation_notes (id, clinic_id, patient_id, enrollment_id, note_mode, status, reopened_at, assessment_payload)
select ('00000000-0000-0000-0000-00000000000' || k)::uuid, :c, :p, :e, m, s, r, a::jsonb from (values
  (1, 'initial', 'completed', null::timestamptz, '{"version":"1.4","chiefComplaint":{"side":"L","psychosocial":[{"label":"Fear"}]}}'),
  (2, 'followup', 'draft', null, '{}'),
  (3, 'followup', 'completed', now(), '{}'),
  (4, 'session', 'completed', null, '{"kind":"session"}'),
  (5, 'session', 'draft', null, '{}'),
  (6, 'initial', 'archived', null, '{}'),
  (7, 'initial', 'completed', null, '{"screening":{"redFlags":{"x":"yes"},"yellowFlags":{"y":"some-concern"}}}'),
  (8, 'initial', 'completed', null, null)) v(k, m, s, r, a);
update consultation_notes set notes_text = 'shoulder pain; psychosocial: fear' where right(id::text, 1) in ('1', '8');

grant select on consultation_notes to authenticated;
set role authenticated;
set app.uid = '00000000-0000-0000-0000-0000000000a1';
select 'the list holds completed notes only' as name, array_agg(right(id::text, 1) order by id) = array['1','4','7','8'] as ok from front_desk_note_list(:p)
union all select 'a completed note prints', count(*) = 1 from front_desk_notes_for_print('00000000-0000-0000-0000-000000000001')
union all select 'a draft does not', count(*) = 0 from front_desk_notes_for_print('00000000-0000-0000-0000-000000000002')
union all select 'a reopened note does not', count(*) = 0 from front_desk_notes_for_print('00000000-0000-0000-0000-000000000003')
union all select 'an archived note does not', count(*) = 0 from front_desk_notes_for_print('00000000-0000-0000-0000-000000000006')
union all select 'psychosocial notes are removed, the rest stays', n #> '{assessment_payload,chiefComplaint}' = '{"side":"L"}' from front_desk_notes_for_print('00000000-0000-0000-0000-000000000001') n
union all select 'older yellow flags are removed, red flags stay', n #> '{assessment_payload,screening}' = '{"redFlags":{"x":"yes"},"yellowFlags":{}}' from front_desk_notes_for_print('00000000-0000-0000-0000-000000000007') n
union all select 'a note with no form still prints', count(*) = 1 from front_desk_notes_for_print('00000000-0000-0000-0000-000000000008')
union all select 'the saved summary, which can name them, is not sent with a form', n ->> 'notes_text' is null from front_desk_notes_for_print('00000000-0000-0000-0000-000000000001') n
union all select 'a note with no form keeps its text', n ->> 'notes_text' is not null from front_desk_notes_for_print('00000000-0000-0000-0000-000000000008') n
union all select 'the session log holds completed session notes only', array_agg(right(n ->> 'id', 1)) = array['4'] from front_desk_notes_for_print(null, :e) n
union all select 'nothing asked, nothing returned', count(*) = 0 from front_desk_notes_for_print()
union all select 'the table itself stays closed', count(*) = 0 from consultation_notes;
set app.uid = '00000000-0000-0000-0000-0000000000a2';
select 'another clinic''s front desk gets no list' as name, count(*) = 0 as ok from front_desk_note_list(:p)
union all select 'and no note', count(*) = 0 from front_desk_notes_for_print('00000000-0000-0000-0000-000000000001')
union all select 'and no log', count(*) = 0 from front_desk_notes_for_print(null, :e);
set app.uid = '00000000-0000-0000-0000-0000000000a3';
select 'an operations manager gets no list' as name, count(*) = 0 as ok from front_desk_note_list(:p)
union all select 'and no note', count(*) = 0 from front_desk_notes_for_print('00000000-0000-0000-0000-000000000001');
reset role;
select 'signed-out visitors cannot call either' as name,
  not has_function_privilege('anon', 'front_desk_note_list(uuid)', 'execute') and not has_function_privilege('anon', 'front_desk_notes_for_print(uuid,uuid)', 'execute') as ok;
