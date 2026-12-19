-- Enquiries, Phase B (plan docs/superpowers/plans/2026-12-19-enquiries.md).
-- appointment_requests grows into one enquiry list: an "appointment request" (wants a slot; the old Awaiting row)
-- or a "general enquiry" (a question; no day, time or therapist). No new table. status keeps its values:
-- pending = Open, confirmed = Booked, declined = Closed. Every write stays a security-definer RPC.
--
-- Two different "source" columns, do not mix them up:
--   * appointment_requests.source            = ORIGIN of the row: 'online' (public booking page) | 'staff'.
--   * appointment_requests.referring_source_id = the clinic's Referral source (referring_source_catalog), shown on
--                                               screen as "Source".
--
-- Older app versions keep calling add_waitlist_entry and decline_appointment_request; both stay. Their rows read as
-- kind 'appointment' and, when declined, closed_reason null ("Not recorded").

-- ---------- columns ----------
alter table public.appointment_requests
  add column if not exists kind text not null default 'appointment'
    check (kind in ('appointment', 'general')),
  add column if not exists referring_source_id uuid references public.referring_source_catalog (id),
  add column if not exists topic text
    check (topic in ('fees', 'condition_or_service', 'availability', 'other')),
  add column if not exists first_contact_at timestamptz,
  add column if not exists last_contact_result text
    check (last_contact_result in ('spoke', 'no_reply')),
  add column if not exists last_contact_at timestamptz,
  add column if not exists last_contact_by uuid references auth.users (id),
  add column if not exists last_contact_note text,
  add column if not exists follow_up_on date,
  add column if not exists closed_reason text
    check (closed_reason in ('chose_another_provider', 'cost', 'timing_or_location', 'not_suitable',
                             'unable_to_contact', 'information_only', 'duplicate', 'other', 'lapsed')),
  add column if not exists closed_note text,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid references auth.users (id);

-- A close reason only on a closed row (reopen clears it).
alter table public.appointment_requests drop constraint if exists appointment_requests_closed_reason_status_check;
alter table public.appointment_requests add constraint appointment_requests_closed_reason_status_check
  check (closed_reason is null or status = 'declined');

-- Serves the lapse job only; lists, tabs and the Numbers card run on the device against Dexie.
create index if not exists appointment_requests_pending_lapse_idx
  on public.appointment_requests (clinic_id, preferred_date) where status = 'pending';

-- ---------- add_enquiry (staff) ----------
create or replace function public.add_enquiry(
  p_clinic_id uuid, p_kind text, p_name text, p_phone text, p_email text default null,
  p_preferred_therapist_id uuid default null, p_notes text default null, p_preferred_date date default null,
  p_preferred_time_of_day text default null, p_referring_source_id uuid default null, p_topic text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_kind text := coalesce(p_kind, 'appointment');
  v_id uuid;
begin
  if not (is_clinic_admin(p_clinic_id) or is_front_desk(p_clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_kind not in ('appointment', 'general') then
    raise exception 'Unknown enquiry type.';
  end if;
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then
    raise exception 'Name and phone are required.';
  end if;
  if p_preferred_time_of_day is not null and p_preferred_time_of_day not in ('morning', 'afternoon', 'evening', 'any') then
    raise exception 'Invalid time-of-day preference.';
  end if;
  if v_kind = 'general' then
    if p_preferred_therapist_id is not null or p_preferred_date is not null or p_preferred_time_of_day is not null then
      raise exception 'A general enquiry has no day, time or therapist.';
    end if;
    if p_topic is not null and p_topic not in ('fees', 'condition_or_service', 'availability', 'other') then
      raise exception 'Unknown topic.';
    end if;
  elsif p_topic is not null then
    raise exception 'Only a general enquiry has a topic.';
  end if;
  if p_preferred_therapist_id is not null
     and not exists (select 1 from therapists where id = p_preferred_therapist_id and clinic_id = p_clinic_id) then
    raise exception 'Therapist is not a member of this clinic.';
  end if;
  if p_referring_source_id is not null
     and not exists (select 1 from referring_source_catalog
                     where id = p_referring_source_id and clinic_id = p_clinic_id and active) then
    raise exception 'Choose one of this clinic''s active sources.';
  end if;

  insert into appointment_requests (
    clinic_id, kind, name, phone, email, preferred_therapist_id, notes, preferred_date, preferred_time_of_day,
    is_waitlist, source, referring_source_id, topic
  ) values (
    p_clinic_id, v_kind, trim(p_name), trim(p_phone), nullif(trim(p_email), ''), p_preferred_therapist_id,
    nullif(trim(p_notes), ''), p_preferred_date, p_preferred_time_of_day,
    v_kind = 'appointment', 'staff', p_referring_source_id, p_topic
  ) returning id into v_id;

  return v_id;
end $$;

revoke all on function public.add_enquiry(uuid, text, text, text, text, uuid, text, date, text, uuid, text) from public, anon;
grant execute on function public.add_enquiry(uuid, text, text, text, text, uuid, text, date, text, uuid, text) to authenticated;

-- ---------- log_enquiry_contact ----------
-- Contact is a state, not a log: only the latest result is kept. first_contact_at is set once. follow_up_on is
-- replaced by this call's value (null clears it).
create or replace function public.log_enquiry_contact(
  p_request_id uuid, p_result text, p_note text default null, p_follow_up_on date default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
  v_today date;
begin
  select r.id, r.clinic_id, r.status, c.timezone into v_req
    from appointment_requests r join clinics c on c.id = r.clinic_id
    where r.id = p_request_id for update of r;
  if not found then
    raise exception 'Enquiry not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This enquiry is no longer open.';
  end if;
  if p_result is null or p_result not in ('spoke', 'no_reply') then
    raise exception 'Choose how the contact went.';
  end if;
  v_today := (now() at time zone v_req.timezone)::date;
  if p_follow_up_on is not null and p_follow_up_on < v_today then
    raise exception 'The follow-up date cannot be in the past.';
  end if;

  update appointment_requests set
    first_contact_at = coalesce(first_contact_at, now()),
    last_contact_result = p_result,
    last_contact_at = now(),
    last_contact_by = auth.uid(),
    last_contact_note = nullif(trim(p_note), ''),
    follow_up_on = p_follow_up_on
  where id = v_req.id;
end $$;

revoke all on function public.log_enquiry_contact(uuid, text, text, date) from public, anon;
grant execute on function public.log_enquiry_contact(uuid, text, text, date) to authenticated;

-- ---------- close_enquiry ----------
create or replace function public.close_enquiry(p_request_id uuid, p_reason text, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
  v_note text := nullif(trim(p_note), '');
begin
  select id, clinic_id, status into v_req from appointment_requests where id = p_request_id for update;
  if not found then
    raise exception 'Enquiry not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This enquiry is no longer open.';
  end if;
  if p_reason is null or p_reason not in ('chose_another_provider', 'cost', 'timing_or_location', 'not_suitable',
                                          'unable_to_contact', 'information_only', 'duplicate', 'other') then
    raise exception 'Choose a reason.';  -- 'lapsed' is set by the system only
  end if;
  if p_reason = 'other' and v_note is null then
    raise exception 'Add a note for Other.';
  end if;

  update appointment_requests set
    status = 'declined', closed_reason = p_reason, closed_note = v_note,
    closed_at = now(), closed_by = auth.uid(), follow_up_on = null
  where id = v_req.id;
end $$;

revoke all on function public.close_enquiry(uuid, text, text) from public, anon;
grant execute on function public.close_enquiry(uuid, text, text) to authenticated;

-- ---------- reopen_enquiry ----------
-- Closed (declined, including lapsed and legacy rows) and never booked -> Open. Contact fields are kept.
-- p_follow_up_on (optional) lets staff hold a reopened lapsed enquiry open; without one an old row can lapse again
-- at the next run of enquiry_auto_lapse.
create or replace function public.reopen_enquiry(p_request_id uuid, p_follow_up_on date default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
begin
  select r.id, r.clinic_id, r.status, r.appointment_id, c.timezone into v_req
    from appointment_requests r join clinics c on c.id = r.clinic_id
    where r.id = p_request_id for update of r;
  if not found then
    raise exception 'Enquiry not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'declined' or v_req.appointment_id is not null then
    raise exception 'Only a closed enquiry that was never booked can be reopened.';
  end if;
  if p_follow_up_on is not null and p_follow_up_on < (now() at time zone v_req.timezone)::date then
    raise exception 'The follow-up date cannot be in the past.';
  end if;

  update appointment_requests set
    status = 'pending', closed_reason = null, closed_note = null, closed_at = null, closed_by = null,
    follow_up_on = p_follow_up_on
  where id = v_req.id;
end $$;

revoke all on function public.reopen_enquiry(uuid, date) from public, anon;
grant execute on function public.reopen_enquiry(uuid, date) to authenticated;

-- ---------- set_enquiry_kind ----------
-- General enquiry -> appointment request only (pending rows). The day, time of day and therapist the sheet asks for
-- can be sent in the same call. topic is kept as a record of what they first asked about.
create or replace function public.set_enquiry_kind(
  p_request_id uuid, p_kind text, p_preferred_therapist_id uuid default null,
  p_preferred_date date default null, p_preferred_time_of_day text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
begin
  select id, clinic_id, status, kind into v_req from appointment_requests where id = p_request_id for update;
  if not found then
    raise exception 'Enquiry not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This enquiry is no longer open.';
  end if;
  if p_kind is distinct from 'appointment' or v_req.kind <> 'general' then
    raise exception 'Only a general enquiry can be changed to an appointment request.';
  end if;
  if p_preferred_time_of_day is not null and p_preferred_time_of_day not in ('morning', 'afternoon', 'evening', 'any') then
    raise exception 'Invalid time-of-day preference.';
  end if;
  if p_preferred_therapist_id is not null
     and not exists (select 1 from therapists where id = p_preferred_therapist_id and clinic_id = v_req.clinic_id) then
    raise exception 'Therapist is not a member of this clinic.';
  end if;

  update appointment_requests set
    kind = 'appointment', is_waitlist = true,
    preferred_therapist_id = p_preferred_therapist_id,
    preferred_date = p_preferred_date,
    preferred_time_of_day = p_preferred_time_of_day
  where id = v_req.id;
end $$;

revoke all on function public.set_enquiry_kind(uuid, text, uuid, date, text) from public, anon;
grant execute on function public.set_enquiry_kind(uuid, text, uuid, date, text) to authenticated;

-- ---------- enquiry_auto_lapse + cron ----------
-- A pending enquiry lapses once 7 days have passed since the latest of its preferred date and its follow-up date.
-- With no preferred date, 30 days from receipt also counts, so an "any day" request or a general enquiry cannot
-- stay open forever; a follow-up date still holds it open (greatest() ignores nulls). "Today" is the clinic's own
-- date. Runs hourly so each clinic lapses soon after its own midnight; repeated runs change nothing.
create or replace function public.enquiry_auto_lapse()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  update appointment_requests r set
    status = 'declined', closed_reason = 'lapsed', closed_note = null,
    closed_at = now(), closed_by = null, follow_up_on = null
  from clinics c
  where c.id = r.clinic_id
    and r.status = 'pending'
    and (now() at time zone c.timezone)::date >= greatest(
          r.preferred_date + 7,
          r.follow_up_on + 7,
          case when r.preferred_date is null then (r.created_at at time zone c.timezone)::date + 30 end);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.enquiry_auto_lapse() from public, anon, authenticated;

do $$ begin perform cron.unschedule('enquiry-auto-lapse'); exception when others then null; end $$;
select cron.schedule('enquiry-auto-lapse', '5 * * * *', 'select public.enquiry_auto_lapse()');

-- ---------- booking RPCs refuse general enquiries ----------
-- confirm_booking_slot: unchanged from 20261110020000 apart from the kind check on p_request_id.
-- (confirm_booking_series takes no request id, so it needs no change.)
create or replace function public.confirm_booking_slot(
  p_clinic_id uuid, p_name text, p_phone text, p_therapist_id uuid, p_scheduled_at timestamptz,
  p_patient_id uuid default null, p_request_id uuid default null, p_duration_minutes integer default null,
  p_location text default 'clinic', p_admission_id uuid default null
) returns uuid
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_appointment_id uuid;
  v_minutes integer;
  v_staff boolean := is_clinic_admin(p_clinic_id) or is_front_desk(p_clinic_id);
  v_location text := coalesce(p_location, 'clinic');
  v_kind text;
begin
  if p_therapist_id is null then
    raise exception 'Therapist selection is required to book a slot.';
  end if;
  if not exists (
    select 1 from therapists where id = p_therapist_id and clinic_id = p_clinic_id and active
  ) then
    raise exception 'Therapist is not part of this clinic.';
  end if;
  if not can_manage_appointment(p_clinic_id, p_therapist_id) then
    raise exception 'Not authorized.';
  end if;
  if p_request_id is not null and not v_staff then
    raise exception 'Only front desk or an admin can confirm booking requests.';
  end if;

  if trim(coalesce(p_name, '')) = '' then raise exception 'Name is required.'; end if;
  if trim(coalesce(p_phone, '')) = '' then raise exception 'Phone is required.'; end if;
  if v_location not in ('clinic', 'home', 'ward') then raise exception 'Unknown location.'; end if;

  if p_patient_id is not null and not exists (
    select 1 from patients where id = p_patient_id and clinic_id = p_clinic_id
  ) then
    raise exception 'Patient not found in this clinic.';
  end if;

  if p_request_id is not null then
    select kind into v_kind from appointment_requests
      where id = p_request_id and clinic_id = p_clinic_id and status = 'pending'
      for update;
    if not found then
      raise exception 'Booking request not found or already actioned.';
    end if;
    if v_kind <> 'appointment' then
      raise exception 'Change this general enquiry to an appointment request before booking.';
    end if;
  end if;

  select coalesce(p_duration_minutes, c.slot_duration_minutes, 30) into v_minutes
    from clinics c where c.id = p_clinic_id;
  if v_minutes not between 5 and 240 then
    raise exception 'Appointment length must be between 5 and 240 minutes.';
  end if;

  if therapist_has_overlap(p_clinic_id, p_therapist_id, p_scheduled_at, v_minutes) then
    raise exception 'This therapist already has an appointment scheduled at this time.';
  end if;

  insert into appointments (
    clinic_id, patient_id, patient_name, patient_phone, therapist_id,
    scheduled_at, duration_minutes, request_id, location, admission_id
  ) values (
    p_clinic_id, p_patient_id, trim(p_name), trim(p_phone), p_therapist_id,
    p_scheduled_at, v_minutes, p_request_id, v_location, p_admission_id
  ) returning id into v_appointment_id;

  if p_request_id is not null then
    update appointment_requests
      set status = 'confirmed', appointment_id = v_appointment_id
      where id = p_request_id and clinic_id = p_clinic_id;
  end if;

  return v_appointment_id;
end;
$function$;

revoke all on function public.confirm_booking_slot(uuid, text, text, uuid, timestamptz, uuid, uuid, integer, text, uuid) from public, anon;
grant execute on function public.confirm_booking_slot(uuid, text, text, uuid, timestamptz, uuid, uuid, integer, text, uuid) to authenticated, service_role;

-- confirm_appointment_request (older path, not called by the app): unchanged from 20260928000000 apart from the kind
-- check.
create or replace function public.confirm_appointment_request(
  p_request_id uuid,
  p_scheduled_at timestamptz,
  p_therapist_id uuid,
  p_patient_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
  v_appointment_id uuid;
begin
  select id, clinic_id, name, phone, status, kind into v_req
    from appointment_requests where id = p_request_id for update;

  if not found then
    raise exception 'Booking request not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request has already been actioned.';
  end if;
  if v_req.kind <> 'appointment' then
    raise exception 'Change this general enquiry to an appointment request before booking.';
  end if;
  if p_patient_id is not null
     and not exists (select 1 from patients where id = p_patient_id and clinic_id = v_req.clinic_id) then
    raise exception 'Patient not found in this clinic.';
  end if;
  if p_therapist_id is not null then
    if not exists (select 1 from clinic_members where clinic_id = v_req.clinic_id and user_id = p_therapist_id) then
      raise exception 'Therapist is not a member of this clinic.';
    end if;
  end if;

  insert into appointments (
    clinic_id, patient_id, patient_name, patient_phone, therapist_id, scheduled_at, request_id
  ) values (
    v_req.clinic_id, p_patient_id, v_req.name, v_req.phone, p_therapist_id, p_scheduled_at, v_req.id
  ) returning id into v_appointment_id;

  update appointment_requests
    set status = 'confirmed', appointment_id = v_appointment_id
    where id = v_req.id;

  return v_appointment_id;
end $$;

revoke execute on function public.confirm_appointment_request(uuid, timestamptz, uuid, uuid) from public, anon;
grant execute on function public.confirm_appointment_request(uuid, timestamptz, uuid, uuid) to authenticated;

-- ---------- decline_appointment_request (kept for older apps) ----------
-- Same rules as before; now also stamps closed_at / closed_by and clears the follow-up. closed_reason stays null
-- ("Not recorded").
create or replace function public.decline_appointment_request(p_request_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
begin
  select id, clinic_id, status into v_req
    from appointment_requests where id = p_request_id for update;

  if not found then
    raise exception 'Booking request not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request has already been actioned.';
  end if;

  update appointment_requests
    set status = 'declined', closed_at = now(), closed_by = auth.uid(), follow_up_on = null
    where id = v_req.id;
end $$;

revoke execute on function public.decline_appointment_request(uuid) from public, anon;
grant execute on function public.decline_appointment_request(uuid) to authenticated;

-- ---------- submit_appointment_request (public) ----------
-- Unchanged from 20261105110000 apart from preselecting the clinic's active "Online" referral source (matched by
-- name, case-insensitive); null when the clinic has none.
create or replace function public.submit_appointment_request(p_slug text, p_name text, p_phone text, p_email text, p_preferred_therapist_id uuid, p_notes text, p_preferred_date date, p_preferred_time_text text, p_preferred_time_of_day text default null::text, p_is_waitlist boolean default false)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_clinic_id uuid;
  v_enabled boolean;
  v_source_id uuid;
begin
  perform public.check_public_rpc_rate_limit('submit_appointment_request', 10, 60);

  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then
    raise exception 'Name and phone are required.';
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

revoke all on function public.submit_appointment_request(text, text, text, text, uuid, text, date, text, text, boolean) from public, anon;
grant execute on function public.submit_appointment_request(text, text, text, text, uuid, text, date, text, text, boolean) to anon, authenticated;

-- ---------- push: online appointment requests only ----------
-- Staff-added rows and general enquiries no longer alert the desk (owner answer 1, 2026-12-19).
create or replace function public.appointment_requests_push_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.source = 'online' and new.kind = 'appointment' then
    perform notify_push('booking_request', new.clinic_id, new.id);
  end if;
  return new;
end $$;
