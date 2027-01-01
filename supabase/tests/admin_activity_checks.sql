-- Checks for what the admin panel shows (migration 20270223100000, who uses it now). Rolled back: the last statement raises, with the results.
begin;
create temp table u (n int primary key, id uuid default gen_random_uuid());
insert into u (n) values (1), (2), (3);  -- 1 TheraNet's owner, 2 a clinic's admin, 3 one whose email is not confirmed
insert into auth.users (id, email, aud, role, created_at, email_confirmed_at) select id, 'message-' || n || '@example.com', 'authenticated', 'authenticated', now(), case when n < 3 then now() end from u;
insert into platform_admin.owners (user_id) select id from u where n = 1;
create temp table cl (n int primary key, id uuid default gen_random_uuid());
insert into cl (n) select generate_series(1, 6);
-- Each has its own creator but 2, which is that person's second; 5 has none recorded.
insert into public.clinics (id, name, timezone, onboarding_completed_at) select id, 'Message ' || n, 'Asia/Kolkata', now() + n * interval '1 minute' from cl;
-- The app stamps the creator from the login, so it is set here.
update public.clinics k set created_by = x.by from (select id, case n when 1 then (select id from u where u.n = 2) when 2 then (select id from u where u.n = 2) when 3 then (select id from u where u.n = 1) when 4 then (select id from u where u.n = 3) end as by from cl) x where x.id = k.id;
insert into public.clinic_members (clinic_id, user_id, role) select cl.id, (select id from u where u.n = case when cl.n = 4 then 3 else 2 end), 'admin' from cl;
create temp table res (n serial, name text, ok boolean, got text);
create function pg_temp.c(p_n int) returns uuid language sql as $$ select id from cl where n = p_n $$;
create function pg_temp.today() returns date language sql as $$ select platform_admin.today() $$;
select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = 1), 'role', 'authenticated', 'aal', 'aal2',
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint)))::text, true);
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
create function pg_temp.is(p_name text, p_got anyelement, p_want anyelement) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got::text, 'null') || ' <> ' || coalesce(p_want::text, 'null')) $$;
create function pg_temp.a(p_n int) returns jsonb language sql as $$ select x from jsonb_array_elements(public.admin_clinic_activity()) x where x ->> 'id' = pg_temp.c(p_n)::text $$;
create function pg_temp.be(p_n int) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', (select id from u where n = p_n), 'role', 'authenticated', 'aal', case when p_n = 1 then 'aal2' else 'aal1' end,
  'amr', json_build_array(json_build_object('method', 'totp', 'timestamp', extract(epoch from now())::bigint)))::text, true) $$;
insert into public.patients (id, clinic_id, mrno, name) values ('00000000-0000-4000-8000-0000000000aa', pg_temp.c(1), 'P1', 'Made up');
insert into public.therapists (id, clinic_id, name) values ('00000000-0000-4000-8000-0000000000bb', pg_temp.c(1), 'T');
insert into public.service_catalog (id, clinic_id, category, name, base_price_paise) values ('00000000-0000-4000-8000-0000000000cc', pg_temp.c(1), 'x', 'x', 70000);
insert into public.visits (clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis, clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise)
  select pg_temp.c(1), '00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-0000000000bb', platform_admin.clinic_today(pg_temp.c(1)) - d, '00000000-0000-4000-8000-0000000000cc', 70000, 70000, 100, 0, 'gross_bill', 70000, 70000, 0, 0 from unnest(array[0, 0, 6, 7, 13, 14]) d;
select pg_temp.is('visits today, this week and the week before', concat_ws(',', pg_temp.a(1) ->> 'visitsToday', pg_temp.a(1) ->> 'visitsWeek', pg_temp.a(1) ->> 'visitsWeekBefore'), '2,3,2');
select pg_temp.is('by week', (select string_agg(x ->> 'visits', ',') from jsonb_array_elements(public.admin_clinic_weeks(pg_temp.c(1))) x), '0,0,0,0,0,1,2,3');
update public.clinic_members set last_active_at = now() - interval '5 hours' where clinic_id in (pg_temp.c(1), pg_temp.c(2));
select pg_temp.is('what TheraNet''s owner changes is not the clinic using it', (pg_temp.a(1) ->> 'lastUsedAt')::timestamptz, now() - interval '5 hours');
update public.audit_log set changed_at = now() - interval '2 hours', changed_by = (select id from u where n = 2) where clinic_id = pg_temp.c(1);
select pg_temp.is('last used is the newest thing saved', (pg_temp.a(1) ->> 'lastUsedAt')::timestamptz, now() - interval '2 hours');
update public.audit_log set changed_by = null where clinic_id = pg_temp.c(1);
select pg_temp.is('a background job is not somebody using it', (pg_temp.a(1) ->> 'lastUsedAt')::timestamptz, now() - interval '5 hours');
delete from public.audit_log where clinic_id = pg_temp.c(2);
select pg_temp.is('opening the app counts when nothing was saved', (pg_temp.a(2) ->> 'lastUsedAt')::timestamptz, now() - interval '5 hours');
select pg_temp.is('nothing contacted yet', pg_temp.a(1) ->> 'whatsappAt' is null and pg_temp.a(1) -> 'email' = 'null' and pg_temp.a(1) ->> 'followUpOn' is null, true);
select public.admin_note_whatsapp(pg_temp.c(1));
select public.admin_set_follow_up(pg_temp.c(1), platform_admin.today() + 7, ' Call after the holidays ');
select pg_temp.is('WhatsApp and the day are kept together', (pg_temp.a(1) ->> 'whatsappAt')::timestamptz = now() and (pg_temp.a(1) ->> 'followUpOn')::date = platform_admin.today() + 7 and pg_temp.a(1) ->> 'followUpNote' = 'Call after the holidays', true);
select public.admin_note_whatsapp(pg_temp.c(1));
select public.admin_set_follow_up(pg_temp.c(1), platform_admin.today() + 7, 'Call after the holidays');
select pg_temp.is('a second message keeps the day', (pg_temp.a(1) ->> 'followUpOn')::date, platform_admin.today() + 7);
select pg_temp.is('both are in the history', (select count(*)::int from jsonb_array_elements(public.admin_clinic(pg_temp.c(1)) -> 'history') h where h ->> 'action' = 'whatsapp' or h ->> 'note' = 'Call after the holidays'), 3);
select pg_temp.attempt('not a day gone by', 'later day', format('select public.admin_set_follow_up(%L, platform_admin.today() - 2)', pg_temp.c(1)));
select pg_temp.is('a day picked by hand', (pg_temp.a(1) ->> 'followUpAuto') || (pg_temp.a(1) ->> 'followUpSetAt' is not null), 'falsetrue');
select public.admin_set_follow_up(pg_temp.c(1), platform_admin.today() + 7, null, true);
select pg_temp.is('and one set after a message', pg_temp.a(1) ->> 'followUpAuto', 'true');
select public.admin_set_follow_up(pg_temp.c(1), null);
select pg_temp.is('the day can be taken off', pg_temp.a(1) ->> 'followUpOn' is null and pg_temp.a(1) ->> 'whatsappAt' is not null, true);
insert into platform_admin.messages (id, clinic_id, to_email, subject, body, emailed_at, outcome, created_at) values (gen_random_uuid(), pg_temp.c(1), 'a@example.com', 's', 'b', now() - interval '2 days', 'bounced', now() - interval '2 days'), (gen_random_uuid(), pg_temp.c(1), 'a@example.com', 's', 'b', null, null, now() - interval '1 minute');
select pg_temp.is('the newest email and its state', pg_temp.a(1) -> 'email' ->> 'state', 'waiting');
select pg_temp.be(2);
select public.note_plan_look(pg_temp.c(1)); select public.note_plan_look(pg_temp.c(1));
select pg_temp.attempt('a clinic''s admin sees none of it', 'Not allowed', 'select public.admin_clinic_activity()');
select pg_temp.attempt('nor one clinic''s weeks', 'Not allowed', format('select public.admin_clinic_weeks(%L)', pg_temp.c(1)));
select pg_temp.attempt('nor notes a contact', 'Not allowed', format('select public.admin_note_whatsapp(%L)', pg_temp.c(1)));
select pg_temp.attempt('nor sets a day', 'Not allowed', format('select public.admin_set_follow_up(%L, null)', pg_temp.c(1)));
select pg_temp.be(3); select public.note_plan_look(pg_temp.c(2));
select pg_temp.be(1);
select pg_temp.is('looking at the plans counts once an hour', (pg_temp.a(1) ->> 'planLooks')::int, 1);
select pg_temp.is('only from the clinic''s own admin', (pg_temp.a(2) ->> 'planLooks')::int, 0);
update public.clinics set onboarding_completed_at = null where id = pg_temp.c(6);
select pg_temp.is('a clinic still being made is not listed', pg_temp.a(6) is null, true);
select pg_temp.is('nobody without a login reaches them', has_function_privilege('anon', 'public.admin_clinic_activity()', 'execute') or has_function_privilege('anon', 'public.note_plan_look(uuid)', 'execute'), false);

do $$
declare v text;
begin
  select format('RESULTS %s of %s ok. Failed: %s', count(*) filter (where ok), count(*), coalesce(json_agg(json_build_object('name', name, 'got', got)) filter (where not ok), '[]')) into v from res;
  raise exception '%', v;
end $$;
