-- Enquiries hardening: flood and length limits on the public form, a cancelled booking reopens its enquiry,
-- and closed enquiries that never became a booking are deleted after one year.

-- 1. Length limits on every path (public form, staff add). NOT VALID: existing rows are not re-checked.
alter table public.appointment_requests
  add constraint appointment_requests_lengths_check check (
    char_length(name) <= 200
    and char_length(phone) <= 40
    and char_length(coalesce(email, '')) <= 200
    and char_length(coalesce(notes, '')) <= 2000
    and char_length(coalesce(preferred_time_text, '')) <= 100
  ) not valid;

-- 2. The public form: friendly length errors, at most 3 open online enquiries per phone per clinic,
--    and at most 40 online enquiries per clinic per hour (on top of the per-IP limit).
create or replace function public.submit_appointment_request(
  p_slug text, p_name text, p_phone text, p_email text, p_preferred_therapist_id uuid, p_notes text,
  p_preferred_date date, p_preferred_time_text text, p_preferred_time_of_day text default null::text,
  p_is_waitlist boolean default false
) returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_clinic_id uuid;
  v_enabled boolean;
  v_source_id uuid;
  v_digits text;
begin
  perform public.check_public_rpc_rate_limit('submit_appointment_request', 10, 60);

  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then
    raise exception 'Name and phone are required.';
  end if;

  if char_length(p_name) > 200 or char_length(p_phone) > 40 or char_length(coalesce(p_email, '')) > 200
     or char_length(coalesce(p_notes, '')) > 2000 or char_length(coalesce(p_preferred_time_text, '')) > 100 then
    raise exception 'Something you entered is too long. Please shorten it and try again.';
  end if;

  if p_preferred_time_of_day is not null and p_preferred_time_of_day not in ('morning', 'afternoon', 'evening', 'any') then
    raise exception 'Invalid time-of-day preference.';
  end if;

  select c.id, c.online_booking_enabled into v_clinic_id, v_enabled
    from clinics c where c.booking_slug = p_slug;

  if not found or v_enabled is not true then
    raise exception 'This booking page is not available.';
  end if;

  if p_preferred_therapist_id is not null then
    if not exists (select 1 from therapists where id = p_preferred_therapist_id and clinic_id = v_clinic_id) then
      raise exception 'Therapist is not a member of this clinic.';
    end if;
    if exists (select 1 from therapists where id = p_preferred_therapist_id and clinic_id = v_clinic_id and (active is false or public_bookable is false)) then
      raise exception 'This therapist is not available for online booking.';
    end if;
  end if;

  if (select count(*) from appointment_requests
        where clinic_id = v_clinic_id and source = 'online' and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'We are receiving a lot of requests right now. Please try again shortly or call the clinic.';
  end if;

  v_digits := right(regexp_replace(p_phone, '\D', '', 'g'), 10);
  if char_length(v_digits) >= 7 and (select count(*) from appointment_requests
        where clinic_id = v_clinic_id and source = 'online' and status = 'pending'
          and right(regexp_replace(phone, '\D', '', 'g'), 10) = v_digits) >= 3 then
    raise exception 'We already have your requests and will call you soon.';
  end if;

  select s.id into v_source_id
    from referring_source_catalog s
    where s.clinic_id = v_clinic_id and s.active and lower(trim(s.name)) = 'online'
    order by s.name
    limit 1;

  insert into appointment_requests (
    clinic_id, name, phone, email, preferred_therapist_id,
    notes, preferred_date, preferred_time_text, preferred_time_of_day, is_waitlist, referring_source_id
  ) values (
    v_clinic_id, trim(p_name), trim(p_phone), nullif(trim(p_email), ''),
    p_preferred_therapist_id,
    nullif(trim(both from p_notes), ''), p_preferred_date,
    nullif(trim(both from p_preferred_time_text), ''), p_preferred_time_of_day, p_is_waitlist, v_source_id
  );
end $function$;

-- 3. A cancelled booking puts its enquiry back on the open list, due for follow-up today. Never raises.
create or replace function public.enquiry_reopen_on_cancel()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  begin
    if new.status = 'cancelled' and old.status is distinct from 'cancelled' and new.request_id is not null then
      update appointment_requests r
         set status = 'pending',
             appointment_id = null,
             closed_reason = null, closed_note = null, closed_at = null, closed_by = null,
             follow_up_on = (now() at time zone coalesce((select c.timezone from clinics c where c.id = r.clinic_id), 'UTC'))::date
       where r.id = new.request_id and r.status = 'confirmed' and r.appointment_id = new.id;
    end if;
  exception when others then
    null;
  end;
  return new;
end $function$;

drop trigger if exists appointments_reopen_enquiry on public.appointments;
create trigger appointments_reopen_enquiry
  after update of status on public.appointments
  for each row execute function public.enquiry_reopen_on_cancel();

-- 4. Retention: a closed enquiry that never became a booking is deleted one year after it was closed.
create or replace function public.enquiry_retention()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_n integer;
begin
  delete from appointment_requests
   where status = 'declined' and appointment_id is null
     and coalesce(closed_at, updated_at) < now() - interval '1 year';
  get diagnostics v_n = row_count;
  return v_n;
end $function$;

revoke all on function public.enquiry_retention() from public, anon, authenticated;

select cron.schedule('enquiry-retention', '20 3 * * *', $$select public.enquiry_retention()$$);
