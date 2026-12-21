-- Checks for the enquiry functions (add, contact log, close, reopen, auto-lapse) and who may use them.
-- Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic"; change the ids in
-- `cfg` for another (an admin login, and a front-desk login in the same clinic). Every row's `ok` must be true.
begin;

create temp table cfg as select
  '11111111-1111-4111-8111-111111111111'::uuid as clinic_id,
  'd5a0dd40-9b84-4a79-87a6-d27bd9954526'::uuid as admin_user,
  'b5ece2ee-4269-4ec2-9df6-7c7ff75bea1e'::uuid as desk_user,
  (select id from auth.users where id not in (select user_id from public.clinic_members) order by id limit 1) as outsider;

create temp table res (n serial, name text, expected text, got text, ok boolean);
create temp table ids (k text primary key, id uuid);

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;

create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin
    execute p_sql;
    v_got := 'ok';
  exception when others then
    v_got := sqlerrm;
  end;
  insert into res (name, expected, got, ok)
    values (p_name, p_expected, v_got, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end);
end $$;

create function pg_temp.check_eq(p_name text, p_expected text, p_got text) returns void language sql as $$
  insert into res (name, expected, got, ok) values (p_name, p_expected, p_got, p_expected = p_got)
$$;

-- add an enquiry as the current user and remember its id under a key
create function pg_temp.add(p_key text, p_kind text, p_name text, p_phone text) returns void language plpgsql as $$
begin
  insert into ids values (p_key, public.add_enquiry((select clinic_id from cfg), p_kind, p_name, p_phone));
end $$;

create function pg_temp.q(p_key text) returns uuid language sql as $$ select id from ids where k = p_key $$;

select pg_temp.as_user((select desk_user from cfg));

-- ---- add_enquiry ----
select pg_temp.attempt('a general enquiry with a day is refused', 'no day, time or therapist',
  $q$select public.add_enquiry((select clinic_id from cfg), 'general', 'T One', '9000000001', null, null, null, current_date + 1)$q$);
select pg_temp.attempt('an unknown kind is refused', 'Unknown enquiry type', $q$select public.add_enquiry((select clinic_id from cfg), 'weird', 'T One', '9000000001')$q$);
select pg_temp.attempt('a missing phone is refused', 'Name and phone are required', $q$select public.add_enquiry((select clinic_id from cfg), 'general', 'T One', ' ')$q$);
select pg_temp.attempt('an appointment request cannot carry a topic', 'Only a general enquiry has a topic',
  $q$select public.add_enquiry((select clinic_id from cfg), 'appointment', 'T One', '9000000001', null, null, null, null, null, null, 'fees')$q$);
select pg_temp.attempt('front desk can add a general enquiry', 'ok', $q$select pg_temp.add('gen', 'general', 'T General', '9000000002')$q$);
select pg_temp.attempt('front desk can add an appointment request', 'ok', $q$select pg_temp.add('appt', 'appointment', 'T Appt', '9000000003')$q$);

-- ---- log_enquiry_contact ----
select pg_temp.attempt('a contact result must be spoke or no_reply', 'Choose how the contact went', $q$select public.log_enquiry_contact(pg_temp.q('gen'), 'maybe')$q$);
select pg_temp.attempt('a follow-up date in the past is refused', 'cannot be in the past', $q$select public.log_enquiry_contact(pg_temp.q('gen'), 'no_reply', null, current_date - 5)$q$);
select pg_temp.attempt('logging a contact works', 'ok', $q$select public.log_enquiry_contact(pg_temp.q('gen'), 'no_reply', 'rang twice', current_date + 2)$q$);
create temp table first_contact as select first_contact_at from public.appointment_requests where id = pg_temp.q('gen');
select pg_temp.attempt('a second contact works', 'ok', $q$select public.log_enquiry_contact(pg_temp.q('gen'), 'spoke', 'asked about fees', null)$q$);
select pg_temp.check_eq('the first contact time is kept, not replaced', 'true',
  (select (r.first_contact_at = f.first_contact_at)::text from public.appointment_requests r, first_contact f where r.id = pg_temp.q('gen')));
select pg_temp.check_eq('every contact is kept in the history', '2', (select count(*)::text from public.enquiry_contacts where request_id = pg_temp.q('gen')));
select pg_temp.check_eq('only the latest result sits on the enquiry', 'spoke', (select last_contact_result from public.appointment_requests where id = pg_temp.q('gen')));
select pg_temp.check_eq('a new follow-up replaces the old (null clears it)', 'true', (select (follow_up_on is null)::text from public.appointment_requests where id = pg_temp.q('gen')));

-- ---- close_enquiry ----
select pg_temp.attempt('closing needs a reason', 'Choose a reason', $q$select public.close_enquiry(pg_temp.q('gen'), null)$q$);
select pg_temp.attempt('lapsed is set by the system only', 'Choose a reason', $q$select public.close_enquiry(pg_temp.q('gen'), 'lapsed')$q$);
select pg_temp.attempt('Other needs a note', 'Add a note for Other', $q$select public.close_enquiry(pg_temp.q('gen'), 'other')$q$);
select pg_temp.attempt('closing with a reason works', 'ok', $q$select public.close_enquiry(pg_temp.q('gen'), 'cost', 'too dear')$q$);
select pg_temp.attempt('closing twice is refused', 'no longer open', $q$select public.close_enquiry(pg_temp.q('gen'), 'cost')$q$);
select pg_temp.attempt('a contact cannot be logged on a closed enquiry', 'no longer open', $q$select public.log_enquiry_contact(pg_temp.q('gen'), 'spoke')$q$);

-- ---- reopen_enquiry ----
select pg_temp.attempt('a past follow-up on reopen is refused', 'cannot be in the past', $q$select public.reopen_enquiry(pg_temp.q('gen'), current_date - 1)$q$);
select pg_temp.attempt('reopening a closed enquiry works', 'ok', $q$select public.reopen_enquiry(pg_temp.q('gen'))$q$);
select pg_temp.check_eq('a reopened enquiry is open again with no close reason', 'pending/true',
  (select status || '/' || (closed_reason is null)::text from public.appointment_requests where id = pg_temp.q('gen')));
select pg_temp.attempt('reopening an open enquiry is refused', 'Only a closed enquiry', $q$select public.reopen_enquiry(pg_temp.q('gen'))$q$);

-- an old general enquiry that lapsed: reopening it must not let it lapse again at once
update public.appointment_requests set created_at = now() - interval '60 days' where id = pg_temp.q('appt');
select public.close_enquiry(pg_temp.q('appt'), 'timing_or_location');
select pg_temp.attempt('reopening an old enquiry works', 'ok', $q$select public.reopen_enquiry(pg_temp.q('appt'))$q$);
select pg_temp.check_eq('an old reopened enquiry gets a follow-up 3 days out', 'true',
  (select (r.follow_up_on = (now() at time zone c.timezone)::date + 3)::text from public.appointment_requests r join public.clinics c on c.id = r.clinic_id where r.id = pg_temp.q('appt')));

-- ---- enquiry_auto_lapse ----
select pg_temp.add('fresh', 'general', 'T Fresh', '9000000004');
select pg_temp.add('stale', 'general', 'T Stale', '9000000005');
select pg_temp.add('held', 'general', 'T Held', '9000000006');
update public.appointment_requests set created_at = now() - interval '45 days' where id in (pg_temp.q('stale'), pg_temp.q('held'));
update public.appointment_requests set follow_up_on = (now() at time zone 'Asia/Kolkata')::date + 10 where id = pg_temp.q('held');
select public.enquiry_auto_lapse();
select pg_temp.check_eq('a general enquiry untouched for 30+ days lapses', 'declined/lapsed',
  (select status || '/' || closed_reason from public.appointment_requests where id = pg_temp.q('stale')));
select pg_temp.check_eq('a recent enquiry stays open', 'pending', (select status from public.appointment_requests where id = pg_temp.q('fresh')));
select pg_temp.check_eq('an old enquiry with a follow-up still ahead stays open', 'pending', (select status from public.appointment_requests where id = pg_temp.q('held')));

-- ---- who may use them ----
select pg_temp.as_user((select outsider from cfg));
select pg_temp.attempt('someone outside the clinic cannot add', 'Not authorized', $q$select public.add_enquiry((select clinic_id from cfg), 'general', 'X', '9000000009')$q$);
select pg_temp.attempt('someone outside the clinic cannot log a contact', 'Not authorized', $q$select public.log_enquiry_contact(pg_temp.q('fresh'), 'spoke')$q$);
select pg_temp.attempt('someone outside the clinic cannot close', 'Not authorized', $q$select public.close_enquiry(pg_temp.q('fresh'), 'cost')$q$);

-- a manager works the list
select pg_temp.as_user((select admin_user from cfg));  -- only an admin may change a role
update public.clinic_members set role = 'manager' where user_id = (select desk_user from cfg) and clinic_id = (select clinic_id from cfg);
select pg_temp.as_user((select desk_user from cfg));
select pg_temp.attempt('a manager can log a contact', 'ok', $q$select public.log_enquiry_contact(pg_temp.q('fresh'), 'spoke')$q$);
select pg_temp.attempt('a manager can close', 'ok', $q$select public.close_enquiry(pg_temp.q('fresh'), 'cost')$q$);
select pg_temp.attempt('a manager can reopen', 'ok', $q$select public.reopen_enquiry(pg_temp.q('fresh'))$q$);
select pg_temp.attempt('a manager can add an enquiry (is_front_desk includes managers)', 'ok', $q$select public.add_enquiry((select clinic_id from cfg), 'general', 'X', '9000000010')$q$);

do $$ begin raise exception 'RESULTS %', (select json_agg(json_build_object('n', n, 'name', name, 'ok', ok, 'got', case when ok then null else got end) order by n) from res); end $$;
rollback;
