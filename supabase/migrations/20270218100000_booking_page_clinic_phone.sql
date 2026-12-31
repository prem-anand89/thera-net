-- The clinic's phone on its public booking page, so a patient who can't wait has a number to call or message.
--
--   * get_booking_clinic_info(): the same answer as before plus 'phone'. Apps that don't know it ignore it.
--   * get_booking_clinic_contact(): new. The clinic's name and phone when its page is switched off (null when the link is
--     unknown or the clinic has no phone saved). Only what the clinic already prints on its bills.
--
-- No row is changed. Safe to run again.

create or replace function public.get_booking_clinic_info(p_slug text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_row record;
begin
  perform public.check_public_rpc_rate_limit('get_booking_clinic_info', 30, 60);

  select id, name, logo_path, online_booking_enabled, slot_duration_minutes, booking_start_hour, booking_end_hour, timezone,
         operating_hours, phone
    into v_row
    from clinics where booking_slug = p_slug;

  if not found or v_row.online_booking_enabled is not true or not public.clinic_has_feature(v_row.id, 'booking') then
    raise exception 'This booking page is not available.';
  end if;

  return jsonb_build_object(
    'name', v_row.name,
    'logoPath', v_row.logo_path,
    'slotDurationMinutes', v_row.slot_duration_minutes,
    'bookingStartHour', v_row.booking_start_hour,
    'bookingEndHour', v_row.booking_end_hour,
    'timezone', v_row.timezone,
    'operatingHours', v_row.operating_hours,
    'phone', nullif(trim(v_row.phone), '')
  );
end $function$;

create or replace function public.get_booking_clinic_contact(p_slug text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform public.check_public_rpc_rate_limit('get_booking_clinic_contact', 30, 60);
  return (
    select jsonb_build_object('name', c.name, 'phone', trim(c.phone))
      from clinics c
     where c.booking_slug = p_slug and nullif(trim(c.phone), '') is not null
  );
end $function$;

revoke all on function public.get_booking_clinic_contact(text) from public;
grant execute on function public.get_booking_clinic_contact(text) to anon, authenticated;
