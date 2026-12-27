-- Checks for the plan limits and plan features (migrations 20270109100000 and 20270109110000).
-- Runs entirely in a transaction that is rolled back: nothing is kept. It makes its own clinics and borrows existing
-- logins. The last statement raises on purpose, so the results come back as the error text. Every `ok` must be true.
begin;

create temp table u as select id, row_number() over (order by id) as n from auth.users order by id limit 12;
create temp table cl (tier text primary key, id uuid default gen_random_uuid());
insert into cl (tier) values ('lite'), ('solo'), ('clinic'), ('clinic_plus');
insert into public.clinics (id, name, booking_slug, online_booking_enabled)
  select id, 'Plan check ' || tier, 'plan-check-' || replace(tier, '_', '-'), true from cl;
select platform_admin.set_clinic_tier(id, tier) from cl;

create temp table res (n serial, name text, ok boolean, got text);
create function pg_temp.clinic(p_tier text) returns uuid language sql as $$ select id from cl where tier = p_tier $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select id from u where n = p_n $$;
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
create function pg_temp.login(p_tier text, p_user int, p_role text) returns text language sql as $$
  select format('insert into public.clinic_members (clinic_id, user_id, role) values (%L, %L, %L)', pg_temp.clinic(p_tier), pg_temp.usr(p_user), p_role) $$;
create function pg_temp.therapist(p_tier text, p_name text, p_active boolean default true) returns text language sql as $$
  select format('insert into public.therapists (clinic_id, name, active) values (%L, %L, %L)', pg_temp.clinic(p_tier), p_name, p_active) $$;

-- Numbers ---------------------------------------------------------------------------------------------------------
insert into res (name, ok, got)
  select 'a new clinic starts on Starter''s numbers; a tier change moves every number', bool_and(ok), string_agg(got, ' | ')
    from (select (max_members, visit_cap_per_month, max_therapists, max_front_desk) is not distinct from
                 (case plan_tier when 'lite' then row(2, 50, 1, 0) when 'solo' then row(2, null::int, 1, 1)
                                 when 'clinic' then row(8, null::int, 5, null::int) else row(15, null::int, 10, null::int) end) as ok,
                 concat_ws(',', plan_tier, max_members, visit_cap_per_month, max_therapists, max_front_desk) as got
            from public.clinic_plans where clinic_id in (select id from cl)) x;

-- Logins ----------------------------------------------------------------------------------------------------------
select pg_temp.attempt('Starter: the first admin', 'ok', pg_temp.login('lite', 1, 'admin'));
select pg_temp.attempt('Starter: no front desk login', 'does not include front desk logins', pg_temp.login('lite', 2, 'front_desk'));
select pg_temp.attempt('Starter: a login for the therapist of an owner who does not treat', 'ok', pg_temp.login('lite', 2, 'therapist'));
select pg_temp.attempt('Starter: no third login', 'includes 2 logins, and all', pg_temp.login('lite', 3, 'therapist'));
select pg_temp.attempt('Solo: the first admin', 'ok', pg_temp.login('solo', 1, 'admin'));
select pg_temp.attempt('Solo: first front desk login', 'ok', pg_temp.login('solo', 2, 'front_desk'));
select pg_temp.attempt('Solo: no second front desk login', 'includes 1 front desk login, and all', pg_temp.login('solo', 4, 'front_desk'));
select pg_temp.attempt('Solo: a second login that is not front desk', 'ok', pg_temp.login('solo', 3, 'admin'));
select pg_temp.attempt('Solo: no third', 'includes 2 logins, and all', pg_temp.login('solo', 4, 'admin'));
select pg_temp.attempt('Solo: a front desk login cannot be turned into a therapist', 'includes 2 logins, and all',
  format('update public.clinic_members set role = ''therapist'' where clinic_id = %L and user_id = %L', pg_temp.clinic('solo'), pg_temp.usr(2)));
select pg_temp.attempt('Solo, full: changing something else about a login still works', 'ok',
  format('update public.clinic_members set display_name = ''Desk'', role = role where clinic_id = %L and user_id = %L', pg_temp.clinic('solo'), pg_temp.usr(2)));
select pg_temp.attempt('Solo, full: re-linking an existing login passes', 'ok', pg_temp.login('solo', 3, 'admin') || ' on conflict do nothing');
select pg_temp.attempt('Practice: front desk logins are unlimited and leave the other logins alone', 'ok',
  format('insert into public.clinic_members (clinic_id, user_id, role) select %L, id, case when n = 1 then ''admin'' else ''front_desk'' end from u where n <= 11', pg_temp.clinic('clinic')));
select pg_temp.attempt('Practice: a therapist login still fits after ten front desk logins', 'ok', pg_temp.login('clinic', 12, 'therapist'));

delete from public.clinic_plans where clinic_id = pg_temp.clinic('lite');
select pg_temp.attempt('a clinic with no plan row is not locked out', 'ok', pg_temp.login('lite', 6, 'admin'));
delete from public.clinic_members where clinic_id = pg_temp.clinic('lite') and user_id = pg_temp.usr(6);
select platform_admin.set_clinic_tier(pg_temp.clinic('lite'), 'lite');

-- Therapists ------------------------------------------------------------------------------------------------------
select pg_temp.attempt('Solo: the first therapist', 'ok', pg_temp.therapist('solo', 'One'));
select pg_temp.attempt('Solo: no second therapist', 'includes 1 therapist, and all', pg_temp.therapist('solo', 'Two'));
select pg_temp.attempt('Solo: an inactive one can be kept', 'ok', pg_temp.therapist('solo', 'Old', false));
select pg_temp.attempt('Solo: but not switched on', 'includes 1 therapist, and all',
  format('update public.therapists set active = true where clinic_id = %L and name = ''Old''', pg_temp.clinic('solo')));
select pg_temp.attempt('Practice: five therapists', 'ok',
  format('insert into public.therapists (clinic_id, name) select %L, ''T'' || g from generate_series(1, 5) g', pg_temp.clinic('clinic')));
select pg_temp.attempt('Practice: no sixth', 'includes 5 therapists, and all', pg_temp.therapist('clinic', 'T6'));
select pg_temp.attempt('Practice: a therapist with a login counts too', 'includes 5 therapists, and all',
  format('insert into public.therapists (clinic_id, name, user_id) values (%L, ''T6'', %L)', pg_temp.clinic('clinic'), pg_temp.usr(12)));
update public.clinic_plans set max_therapists = 3 where clinic_id = pg_temp.clinic('clinic');
select pg_temp.attempt('Over the limit: editing a therapist through the sync''s upsert still works', 'ok',
  format('insert into public.therapists (id, clinic_id, name, active) select id, clinic_id, ''T1 renamed'', true from public.therapists where clinic_id = %L and name = ''T1''
          on conflict (id) do update set name = excluded.name, active = excluded.active', pg_temp.clinic('clinic')));
select pg_temp.attempt('Over the limit: stopping one works', 'ok',
  format('update public.therapists set active = false where clinic_id = %L and name = ''T5''', pg_temp.clinic('clinic')));

-- Plan changes ----------------------------------------------------------------------------------------------------
update public.clinic_plans set max_members = 100, max_therapists = 10 where clinic_id = pg_temp.clinic('clinic_plus');
select platform_admin.set_clinic_tier(pg_temp.clinic('clinic_plus'), 'clinic');
insert into res (name, ok, got)
  select 'a clinic''s own limit survives a plan change; the rest move', (max_members, max_therapists) = (100, 5), concat_ws(',', max_members, max_therapists)
    from public.clinic_plans where clinic_id = pg_temp.clinic('clinic_plus');
select platform_admin.set_clinic_tier(pg_temp.clinic('clinic_plus'), 'clinic_plus');
insert into res (name, ok, got)
  select 'no live clinic lost anything it uses, and none is missing a therapist limit',
         count(*) filter (where cp.max_therapists is null or (cp.plan_tier <> 'lite' and o.other_logins > cp.max_members)) = 0, count(*)::text
    from public.clinic_plans cp join platform_admin.clinics_overview o on o.clinic_id = cp.clinic_id;

-- Features --------------------------------------------------------------------------------------------------------
select pg_temp.attempt('Starter with the booking switch on: the page is refused', 'This booking page is not available', $q$select public.get_booking_clinic_info('plan-check-lite')$q$);
select pg_temp.attempt('Starter: the clinic name is refused', 'This booking page is not available', $q$select public.get_booking_clinic_name('plan-check-lite')$q$);
select pg_temp.attempt('Starter: therapists are refused', 'This booking page is not available', $q$select * from public.list_booking_therapists('plan-check-lite')$q$);
select pg_temp.attempt('Starter: free times are refused', 'This booking page is not available', $q$select public.get_booking_availability('plan-check-lite', current_date, current_date + 1)$q$);
select pg_temp.attempt('Starter: a request is refused', 'This booking page is not available', $q$select public.submit_appointment_request('plan-check-lite', 'A', '9000000000', null, null, null, current_date, null)$q$);
select pg_temp.attempt('Solo: the page opens', 'ok', $q$select public.get_booking_clinic_info('plan-check-solo')$q$);
select pg_temp.attempt('Solo: the clinic name', 'ok', $q$select public.get_booking_clinic_name('plan-check-solo')$q$);
select pg_temp.attempt('Solo: therapists', 'ok', $q$select * from public.list_booking_therapists('plan-check-solo')$q$);
select pg_temp.attempt('Solo: free times', 'ok', $q$select public.get_booking_availability('plan-check-solo', current_date, current_date + 1)$q$);
select pg_temp.attempt('Solo: a request', 'ok', $q$select public.submit_appointment_request('plan-check-solo', 'A', '9000000000', null, null, null, current_date, null)$q$);
insert into res (name, ok, got)
  select 'every clinic using online booking today keeps it', coalesce(bool_and(public.clinic_has_feature(id, 'booking')), true), count(*)::text
    from public.clinics where online_booking_enabled and id not in (select id from cl);

insert into public.patients (clinic_id, mrno, name) select id, 'PC-1', 'Plan check' from cl;
create function pg_temp.admit(p_tier text) returns text language sql as $$
  select format('insert into public.admissions (clinic_id, patient_id, admitted_on) select clinic_id, id, current_date from public.patients where clinic_id = %L', pg_temp.clinic(p_tier)) $$;
select pg_temp.attempt('Solo: inpatient is refused, by its new name', 'not included in the Solo plan', pg_temp.admit('solo'));
select pg_temp.attempt('Practice: inpatient works', 'ok', pg_temp.admit('clinic'));

select set_config('request.jwt.claims', json_build_object('sub', pg_temp.usr(1), 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', pg_temp.usr(1)::text, true);
select pg_temp.attempt('Starter: bills are refused, by its new name', 'invoicing is not included in the Starter plan',
  format('select public.issue_invoice(%L, ''26-27'', ''{}'', ''[]'', 0, ''cash'', null, ''{}'')', pg_temp.clinic('lite')));
select pg_temp.attempt('Solo: locking a pay month is refused', 'not included in the Solo plan',
  format('select public.lock_pay_month(%L, 2026, 1, ''[]'')', pg_temp.clinic('solo')));
select pg_temp.attempt('Practice: locking a pay month works', 'ok',
  format('select public.lock_pay_month(%L, 2026, 1, ''[]'')', pg_temp.clinic('clinic')));

insert into res (name, ok, got)
  select 'nobody signed in or out can ask about another clinic''s plan',
         not has_function_privilege('anon', 'public.clinic_has_feature(uuid,text)', 'execute')
     and not has_function_privilege('authenticated', 'public.clinic_has_feature(uuid,text)', 'execute'), '';

-- Limits off ------------------------------------------------------------------------------------------------------
update public.platform_config set tier_enforcement_enabled = false;
select pg_temp.attempt('limits off: a Starter clinic can add a therapist login', 'ok', pg_temp.login('lite', 5, 'therapist'));
select pg_temp.attempt('limits off: and more therapists', 'ok',
  format('insert into public.therapists (clinic_id, name) select %L, ''L'' || g from generate_series(1, 3) g', pg_temp.clinic('lite')));
select pg_temp.attempt('limits off: and online booking', 'ok', $q$select public.get_booking_clinic_name('plan-check-lite')$q$);

do $$ begin raise exception 'RESULTS % of % ok. Failed: %', (select count(*) filter (where ok) from res), (select count(*) from res),
  (select coalesce(json_agg(json_build_object('name', name, 'got', got) order by n), '[]') from res where ok is not true); end $$;
rollback;
