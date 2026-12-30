-- Checks for hours that keep a start date (migration 20270210100000): what is kept when hours change, moving the start, and who
-- may read and move. Rolled back: nothing is kept. The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table k as select gen_random_uuid() id;
create temp table ids (k text primary key, id uuid default gen_random_uuid());
insert into ids (k) values ('admin'), ('mgr'), ('desk'), ('pt'), ('out'), ('a'), ('b'), ('m'), ('s'), ('ms'), ('am'), ('spare');
create function pg_temp.i(x text) returns uuid language sql as $$ select id from ids where k = x $$;
create function pg_temp.c() returns uuid language sql as $$ select id from k $$;
create function pg_temp.d(n int) returns date language sql as $$ select (now() at time zone 'Asia/Kolkata')::date - n $$;
insert into auth.users (id, email) select id, k || '-' || id || '@example.test' from ids where k in ('admin', 'mgr', 'desk', 'pt', 'out');
insert into public.clinics (id, name, timezone, onboarding_completed_at, hr_enabled, closed_weekdays) select id, 'Hours checks', 'Asia/Kolkata', now(), true, '{0}' from k;
update public.clinic_plans set plan_tier = 'clinic_plus', status = 'active', max_members = 20, max_therapists = 10, max_roster_therapists = 10, max_front_desk = 5 where clinic_id = (select id from k);
insert into public.clinic_members (clinic_id, user_id, role) values (pg_temp.c(), pg_temp.i('admin'), 'admin'), (pg_temp.c(), pg_temp.i('mgr'), 'manager'), (pg_temp.c(), pg_temp.i('desk'), 'front_desk'), (pg_temp.c(), pg_temp.i('pt'), 'therapist');
insert into public.therapists (id, clinic_id, name, user_id, working_hours) values
  (pg_temp.i('a'), pg_temp.c(), 'A', pg_temp.i('pt'), '{"1":[[540,1020]],"2":[[540,1020]],"3":[[540,1020]]}'),
  (pg_temp.i('b'), pg_temp.c(), 'B', null, null);
insert into public.shift_templates (id, clinic_id, name, start_minute, end_minute) values (pg_temp.i('am'), pg_temp.c(), 'Morning', 540, 780), (pg_temp.i('spare'), pg_temp.c(), 'Spare', 600, 700);
insert into public.clinic_staff (id, clinic_id, name, role_kind, shift_schedule) values (pg_temp.i('s'), pg_temp.c(), 'S', 'attendant', '{"mon":{"kind":"off"}}');
insert into public.clinic_staff (id, clinic_id, name, role_kind, user_id) values (pg_temp.i('ms'), pg_temp.c(), 'M', 'manager', pg_temp.i('mgr'));

create temp table res (n serial, name text, ok boolean, got text);
create function pg_temp.as_user(x text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.i(x), 'role', 'authenticated')::text, true) $$;
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null') || ' <> ' || coalesce(p_want, 'null')) $$;
-- The live entries of someone, oldest first: "days ago: value".
create function pg_temp.kept(x text, p_kind text) returns text language sql as $$
  select string_agg((pg_temp.d(0) - applies_before) || ':' || case p_kind
      when 'therapist' then coalesce((select string_agg(key, '' order by key) from jsonb_object_keys(case when value -> 'workingHours' = 'null' then '{}' else value -> 'workingHours' end) key), '')
      when 'shift' then (value ->> 'startMinute') || '-' || (value ->> 'endMinute')
      when 'staff' then value -> 'shiftSchedule' ->> 'mon'
      else value ->> 'closedWeekdays' end, ' ' order by applies_before)
  from public.work_hours_history where subject_id = case when x = 'clinic' then pg_temp.c() else pg_temp.i(x) end and kind = p_kind and replaced_at is null $$;
create function pg_temp.start(x text, p_kind text, n int) returns text language sql as $$
  select format('select public.set_hours_start(%L, %L, %L, %L)', pg_temp.c(), p_kind, pg_temp.i(x), pg_temp.d(n)) $$;

select pg_temp.as_user('admin');
select pg_temp.is('nothing is kept before the first change', pg_temp.kept('a', 'therapist'), null);
select public.assign_custom_hours(pg_temp.i('a'), '{"1":[[540,1020]],"4":[[540,1020]]}');
select pg_temp.is('a change keeps the old week, until today', pg_temp.kept('a', 'therapist'), '0:123');
select public.assign_custom_hours(pg_temp.i('a'), '{"5":[[540,1020]]}');
select pg_temp.is('a second change the same day keeps nothing more', pg_temp.kept('a', 'therapist'), '0:123');
update public.therapists set name = 'A2' where id = pg_temp.i('a');
select pg_temp.is('other edits keep nothing', (select count(*)::text from public.work_hours_history where subject_id = pg_temp.i('a')), '1');
select pg_temp.attempt('the start moves back', 'ok', pg_temp.start('a', 'therapist', 10));
select pg_temp.is('the old week now ends 10 days ago', pg_temp.kept('a', 'therapist'), '10:123');
select pg_temp.attempt('and forward again', 'ok', pg_temp.start('a', 'therapist', 4));
select pg_temp.is('4 days ago', pg_temp.kept('a', 'therapist'), '4:123');
select public.assign_custom_hours(pg_temp.i('a'), '{"6":[[540,1020]]}');
select pg_temp.is('the next change is kept beside it', pg_temp.kept('a', 'therapist'), '4:123 0:5');
select pg_temp.attempt('between the two', 'ok', pg_temp.start('a', 'therapist', 2));
select pg_temp.is('moves only the last', pg_temp.kept('a', 'therapist'), '4:123 2:5');
select pg_temp.attempt('before both', 'ok', pg_temp.start('a', 'therapist', 7));
select pg_temp.is('replaces what lay between', pg_temp.kept('a', 'therapist'), '7:123');
select pg_temp.is('and nothing was deleted', (select (count(*) > 3)::text from public.work_hours_history where subject_id = pg_temp.i('a')), 'true');
select pg_temp.attempt('not ahead', 'today or earlier', pg_temp.start('a', 'therapist', -1));
select pg_temp.attempt('not over a year back', 'up to a year back', pg_temp.start('a', 'therapist', 400));
select pg_temp.is('no earlier hours kept: nothing moves', public.set_hours_start(pg_temp.c(), 'therapist', pg_temp.i('b'), pg_temp.d(3))::text, 'false');

-- A shift type: therapists on it are rewritten, support staff follow the type itself.
insert into public.work_hours_history (clinic_id, kind, subject_id, value, applies_before) values (pg_temp.c(), 'therapist', pg_temp.i('b'), '{"workingHours":null}', pg_temp.d(5));
select public.assign_shift(pg_temp.i('b'), pg_temp.i('am'), array[1, 2], null, null);
update public.work_hours_history set replaced_at = now() where subject_id = pg_temp.i('b') and applies_before = pg_temp.d(0);
select public.update_shift_template(pg_temp.i('am'), 'Morning', 600, 780, 0, null, true);
select pg_temp.is('new times keep the old times of the type', pg_temp.kept('am', 'shift'), '0:540-780');
select pg_temp.is('and the old week of a therapist on it', pg_temp.kept('b', 'therapist'), '5: 0:12');
select pg_temp.attempt('its start moves back', 'ok', pg_temp.start('am', 'shift', 9));
select pg_temp.is('for the type', pg_temp.kept('am', 'shift'), '9:540-780');
select pg_temp.is('for the therapist only to when they came onto it', pg_temp.kept('b', 'therapist'), '5:');
select public.update_shift_template(pg_temp.i('spare'), 'Spare 2', 600, 700, 0, null, true);
select pg_temp.is('a new name alone keeps nothing', pg_temp.kept('spare', 'shift'), null);
select public.delete_shift_template(pg_temp.i('spare'));
select pg_temp.is('a deleted type keeps its last times for good', (select value ->> 'startMinute' || '/' || applies_before from public.work_hours_history where subject_id = pg_temp.i('spare')), '600/9999-12-31');

update public.clinic_staff set shift_schedule = '{"mon":{"kind":"custom","startMinute":540,"endMinute":600}}' where id = pg_temp.i('s');
select pg_temp.is('support staff keep their old week', pg_temp.kept('s', 'staff'), '0:{"kind": "off"}');
update public.clinics set closed_weekdays = '{0,6}' where id = pg_temp.c();
select pg_temp.is('the clinic keeps its old closed days', pg_temp.kept('clinic', 'clinic'), '0:[0]');

-- Who may.
select pg_temp.is('an admin reads everything', (select string_agg(distinct e ->> 'kind', ',' order by e ->> 'kind') from jsonb_array_elements(public.work_hours_history_read(pg_temp.c())) e), 'clinic,shift,staff,therapist');
select pg_temp.as_user('mgr');
select pg_temp.attempt('a manager moves someone else', 'ok', pg_temp.start('a', 'therapist', 3));
update public.clinic_staff set shift_schedule = '{"mon":{"kind":"off"}}' where id = pg_temp.i('ms');
select pg_temp.attempt('not themselves', 'Ask an admin', pg_temp.start('ms', 'staff', 3));
update public.clinic_staff set shift_schedule = jsonb_build_object('mon', jsonb_build_object('kind', 'template', 'templateId', pg_temp.i('am'))) where id = pg_temp.i('ms');
select pg_temp.attempt('nor a type they are on', 'Ask an admin', pg_temp.start('am', 'shift', 3));
select pg_temp.as_user('desk');
select pg_temp.attempt('the front desk may not', 'Not authorized', pg_temp.start('a', 'therapist', 3));
select pg_temp.is('and does not see support staff', (select count(*)::text from jsonb_array_elements(public.work_hours_history_read(pg_temp.c())) e where e ->> 'kind' = 'staff'), '0');
select public.assign_custom_hours(pg_temp.i('a'), null);
select pg_temp.is('but what the desk changes is kept', pg_temp.kept('a', 'therapist'), '3:123 0:6');
select pg_temp.as_user('pt');
select pg_temp.attempt('a therapist may not', 'Not authorized', pg_temp.start('a', 'therapist', 3));
select pg_temp.as_user('out');
select pg_temp.attempt('someone outside reads nothing', 'Not authorized', format('select public.work_hours_history_read(%L)', pg_temp.c()));
select pg_temp.as_user('admin');
select pg_temp.attempt('someone of another clinic is not found', 'Not found', format('select public.set_hours_start(%L, %L, %L, %L)', pg_temp.c(), 'therapist', gen_random_uuid(), pg_temp.d(1)));
select pg_temp.is('the table itself is closed', (select string_agg(r || p, ',') from unnest(array['anon ', 'authenticated ']) r, unnest(array['select', 'insert', 'update', 'delete']) p where has_table_privilege(trim(r), 'public.work_hours_history', p)), null);
select pg_temp.is('so are the inner functions', (select string_agg(p.proname, ',') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('clinic_day', 'keep_old_hours', 'hours_changed', 'move_hours_start') and has_function_privilege('authenticated', p.oid, 'execute')), null);
select set_config('request.jwt.claims', '', true);
delete from public.clinics where id = pg_temp.c();
select pg_temp.is('and goes with the clinic', (select count(*)::text from public.work_hours_history where clinic_id = pg_temp.c()), '0');

do $$ begin raise exception '%', (select count(*) filter (where ok) || ' of ' || count(*) || ' passed' || coalesce(string_agg(E'\n FAIL ' || name || ': ' || got, '' order by n) filter (where not ok), '') from res); end $$;
rollback;
