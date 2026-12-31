-- Checks for the clinic's phone on the public booking page (migration 20270218100000). Rolled back: nothing is kept.
-- For a LOCAL throwaway database. The last statement raises on purpose, so the results come back as the error text.
begin;
create temp table res (n serial, name text, ok boolean, got text);
grant all on res to public; grant usage on sequence res_n_seq to public;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null')) $$;
create function pg_temp.info(p_slug text) returns text language plpgsql as $$
begin return coalesce(get_booking_clinic_info(p_slug) ->> 'phone', 'none'); exception when others then return sqlerrm; end $$;

insert into clinics (name, phone, booking_slug, online_booking_enabled) values
  ('Phone check on', ' +91 9800000001 ', 'phone-check-on', true),
  ('Phone check off', '+91 9800000002', 'phone-check-off', false),
  ('Phone check none', ' ', 'phone-check-none', true);
select platform_admin.set_clinic_tier(id, 'clinic_plus') from clinics where name like 'Phone check%';

set local role anon;
select pg_temp.is('an open page carries the phone', pg_temp.info('phone-check-on'), '+91 9800000001');
select pg_temp.is('no phone saved gives none', pg_temp.info('phone-check-none'), 'none');
select pg_temp.is('the old answers are all still there', (select count(*)::text from jsonb_object_keys(get_booking_clinic_info('phone-check-on'))), '8');
select pg_temp.is('a switched-off page still says so', pg_temp.info('phone-check-off'), 'This booking page is not available.');
select pg_temp.is('and gives only the name and phone', get_booking_clinic_contact('phone-check-off')::text, '{"name": "Phone check off", "phone": "+91 9800000002"}');
select pg_temp.is('nothing without a phone', get_booking_clinic_contact('phone-check-none')::text, null);
select pg_temp.is('nothing for an unknown link', get_booking_clinic_contact('phone-check-nobody')::text, null);
reset role;
do $$ begin raise exception '%', (select string_agg(case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else ' (got ' || got || ')' end, E'\n' order by n) from res); end $$;
