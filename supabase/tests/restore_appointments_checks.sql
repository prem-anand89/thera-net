-- Checks for restore_appointments (migration 20270114100000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database. The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 2;
create temp table res (n serial, name text, ok boolean, got text);
create temp table k as select gen_random_uuid() c, gen_random_uuid() c2, gen_random_uuid() t, gen_random_uuid() p, gen_random_uuid() stay, gen_random_uuid() kept;
create temp table r (n int, j jsonb);
grant all on res, k, u, r to authenticated; grant usage on sequence res_n_seq to authenticated;
create function pg_temp.be(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = p_n), 'role', 'authenticated')::text, true),
         set_config('request.jwt.claim.sub', (select id::text from u where n = p_n), true) $$;
create function pg_temp.told() returns bigint language sql security definer as $$ select count(*) from net.http_request_queue $$;
create function pg_temp.ap(p_id uuid, p_day int, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'clinic_id', c, 'patient_id', p, 'patient_name', 'P', 'patient_phone', '99', 'therapist_id', t,
    'scheduled_at', date_trunc('day', now()) + make_interval(days => p_day), 'duration_minutes', 30, 'status', 'confirmed', 'reschedule_count', 2,
    'created_at', '2026-01-01T00:00:00Z') || p_more from k $$;

select pg_temp.be(1);
insert into clinics (id, name) select c, 'Restore check' from k union all select c2, 'Other' from k;
select platform_admin.set_clinic_tier(c, 'clinic_plus') from k;
insert into clinic_members (clinic_id, user_id, role) select k.c, u.id, 'admin' from k, u where u.n = 1 on conflict do nothing;
insert into clinic_members (clinic_id, user_id, role) select k.c, u.id, 'therapist' from k, u where u.n = 2 on conflict do nothing;
insert into therapists (id, clinic_id, name) select t, c, 'T' from k;
insert into patients (id, clinic_id, mrno, name) select p, c, '1', 'P' from k;
insert into admissions (id, clinic_id, patient_id, admitted_on, discharged_on) select stay, c, p, current_date - 20, current_date - 10 from k;
insert into appointments (id, clinic_id, patient_id, patient_name, patient_phone, therapist_id, scheduled_at, status)
  select kept, c, p, 'Changed since', '99', t, date_trunc('day', now()) + interval '5 days', 'confirmed' from k;
insert into res (name, ok, got) select 'a normal booking does tell the therapist', pg_temp.told() >= 1, pg_temp.told()::text;
create temp table before as select pg_temp.told() n; grant all on before to authenticated;

set local role authenticated;
insert into r select 1, restore_appointments(c, jsonb_build_array(
  pg_temp.ap(gen_random_uuid(), 3), pg_temp.ap(gen_random_uuid(), -15, jsonb_build_object('location', 'ward', 'admission_id', stay, 'status', 'arrived')),
  pg_temp.ap(gen_random_uuid(), 9, jsonb_build_object('request_id', gen_random_uuid())),
  pg_temp.ap(kept, 5),
  pg_temp.ap(gen_random_uuid(), 5),
  pg_temp.ap(gen_random_uuid(), 11, jsonb_build_object('patient_id', gen_random_uuid())),
  pg_temp.ap(gen_random_uuid(), 12, jsonb_build_object('clinic_id', c2)),
  pg_temp.ap(gen_random_uuid(), 13, '{"location": "ward"}'),
  pg_temp.ap(gen_random_uuid(), 14, '{"status": "nonsense"}'),
  '{"id": "not-an-id"}'::jsonb)) from k;
reset role;
insert into res (name, ok, got) select 'missing ones go back, a past ward round and one with a lost request too', (j ->> 'restored')::int = 3, j::text from r where n = 1;
insert into res (name, ok, got) select 'one the server has is left as it is', (j ->> 'existing')::int = 1 and (select patient_name from appointments, k where id = kept) = 'Changed since', j ->> 'existing' from r where n = 1;
insert into res (name, ok, got) select 'the six bad rows are reported, not fatal', jsonb_array_length(j -> 'failed') = 6, (j -> 'failed')::text from r where n = 1;
insert into res (name, ok, got) select 'nobody is told', pg_temp.told() = before.n, pg_temp.told() || ' vs ' || before.n from before;
insert into res (name, ok, got) select 'kept: created date and move count; updated_at is now', bool_and(created_at = '2026-01-01T00:00:00Z' and reschedule_count = 2 and updated_at >= now()), count(*)::text
  from appointments, k where clinic_id = c and id <> kept;

set local role authenticated;
insert into r select 2, restore_appointments(c, (select jsonb_agg(to_jsonb(a)) from appointments a, k k2 where a.clinic_id = k2.c)) from k;
reset role;
insert into res (name, ok, got) select 'running it again adds nothing', (j ->> 'restored')::int = 0 and (j ->> 'existing')::int = 4, j::text from r where n = 2;

insert into appointments (clinic_id, patient_id, patient_name, patient_phone, therapist_id, scheduled_at) select c, p, 'P', '99', t, now() + interval '40 days' from k;
insert into res (name, ok, got) select 'a normal booking afterwards still tells the therapist', pg_temp.told() > before.n, pg_temp.told()::text from before;
do $$ begin
  insert into appointments (clinic_id, patient_id, patient_name, patient_phone, scheduled_at, location, admission_id) select c, p, 'P', '99', now(), 'ward', stay from k;
  insert into res (name, ok) values ('a new ward round still needs an open stay', false);
exception when others then insert into res (name, ok, got) values ('a new ward round still needs an open stay', sqlerrm like 'A ward round%', sqlerrm); end $$;

select pg_temp.be(2); set local role authenticated;
do $$ begin
  perform restore_appointments(c, '[]') from k; insert into res (name, ok) values ('a therapist cannot use it', false);
exception when others then insert into res (name, ok, got) values ('a therapist cannot use it', sqlstate = '42501', sqlerrm); end $$;
reset role;
insert into res (name, ok, got) select 'signed-out visitors cannot call it', not has_function_privilege('anon', 'public.restore_appointments(uuid,jsonb)', 'execute'), null;

do $$ begin raise exception 'RESULTS % of % ok. Failed: %', (select count(*) filter (where ok) from res), (select count(*) from res),
  (select coalesce(json_agg(json_build_object('name', name, 'got', got) order by n), '[]') from res where ok is not true); end $$;
rollback;
