-- A staff enquiry is saved together with its next step, and with how the person got in touch.
--
-- 1. contact_mode: walk-in, phone, WhatsApp or social media. Empty on older rows and on online requests.
-- 2. record_enquiry(): the enquiry, the contact and its next step in one call, so a lost connection can't leave an enquiry
--    without a follow-up. It goes through add_enquiry, log_enquiry_contact and close_enquiry, which keep their own checks
--    and stay as they are for older app versions.
-- 3. enquiry_checked_in(): someone added from an enquiry was checked in at the desk, so the enquiry is booked.
--
-- No existing row is changed. Safe to run again.

alter table public.appointment_requests add column if not exists contact_mode text;
do $$ begin
  alter table public.appointment_requests add constraint appointment_requests_contact_mode_check
    check (contact_mode in ('walk_in', 'phone', 'whatsapp', 'social'));
exception when duplicate_object then null; end $$;

create or replace function public.record_enquiry(
  p_clinic_id uuid, p_kind text, p_name text, p_phone text, p_next text,
  p_follow_up_on date default null, p_contact_mode text default null, p_preferred_therapist_id uuid default null,
  p_notes text default null, p_preferred_date date default null, p_preferred_time_of_day text default null,
  p_referring_source_id uuid default null, p_topic text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_today date;
begin
  if p_next is null or p_next not in ('book', 'check_in', 'follow_up', 'close') then
    raise exception 'Choose the next step.';
  end if;
  if p_next = 'follow_up' and p_follow_up_on is null then
    raise exception 'Choose a follow-up date.';
  end if;
  if p_contact_mode is not null and p_contact_mode not in ('walk_in', 'phone', 'whatsapp', 'social') then
    raise exception 'Unknown mode of enquiry.';
  end if;

  v_id := add_enquiry(p_clinic_id, p_kind, p_name, p_phone, null, p_preferred_therapist_id, p_notes, p_preferred_date,
                      p_preferred_time_of_day, p_referring_source_id, p_topic);
  update appointment_requests set contact_mode = p_contact_mode where id = v_id;

  -- They are being spoken to now. Until the booking or check-in is finished, it stays among today's follow-ups.
  select (now() at time zone coalesce(timezone, 'Asia/Kolkata'))::date into v_today from clinics where id = p_clinic_id;
  perform log_enquiry_contact(v_id, 'spoke', null, case p_next when 'follow_up' then p_follow_up_on when 'close' then null else v_today end);

  if p_next = 'close' then
    perform close_enquiry(v_id, 'information_only', null);
  elsif p_next in ('book', 'check_in') then
    -- A question that ends in an appointment is an appointment request now; its topic stays as what they first asked.
    update appointment_requests set kind = 'appointment', is_waitlist = true where id = v_id and kind = 'general';
  end if;
  return v_id;
end $$;
revoke all on function public.record_enquiry(uuid, text, text, text, text, date, text, uuid, text, date, text, uuid, text) from public, anon;
grant execute on function public.record_enquiry(uuid, text, text, text, text, date, text, uuid, text, date, text, uuid, text) to authenticated;

create or replace function public.enquiry_checked_in(p_request_id uuid, p_appointment_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
begin
  select id, clinic_id, status, appointment_id into v_req from appointment_requests where id = p_request_id for update;
  if not found then
    raise exception 'Enquiry not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id) or is_manager(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status = 'confirmed' and v_req.appointment_id = p_appointment_id then
    return;  -- the same call again
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This enquiry is no longer open.';
  end if;
  update appointments set request_id = v_req.id
    where id = p_appointment_id and clinic_id = v_req.clinic_id and status = 'arrived' and (request_id is null or request_id = v_req.id);
  if not found then
    raise exception 'This check-in was not found.';
  end if;
  update appointment_requests
    set status = 'confirmed', appointment_id = p_appointment_id, kind = 'appointment', follow_up_on = null
    where id = v_req.id;
end $$;
revoke all on function public.enquiry_checked_in(uuid, uuid) from public, anon;
grant execute on function public.enquiry_checked_in(uuid, uuid) to authenticated;
