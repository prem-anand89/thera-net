-- Enquiries: managers get the same access as the front desk, and Reopen no longer gets undone by the lapse job.
--
-- 1. Managers (clinic_members.role = 'manager') may read appointment_requests and use every staff enquiry function.
--    Each function below has exactly one `is_front_desk(<clinic>)` in its guard; that call becomes
--    `is_front_desk(<clinic>) or is_manager(<clinic>)` (the live definition is patched, so a later change to the body is kept).
-- 2. reopen_enquiry: when a reopened row would lapse again at once (its preferred date is 7+ days past, or it has none
--    and is 30+ days old) and no follow-up date was sent, the follow-up defaults to 3 days from today, which holds it
--    open for 10 days. Without this the hourly enquiry_auto_lapse() closed it again within the hour.

do $$
declare
  f record;
  d text;
begin
  for f in
    select p.oid
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('add_enquiry', 'add_waitlist_entry', 'close_enquiry', 'confirm_appointment_request',
                         'confirm_booking_slot', 'decline_appointment_request', 'log_enquiry_contact', 'set_enquiry_kind')
  loop
    d := pg_get_functiondef(f.oid);
    if d !~ 'is_manager\(' then
      d := regexp_replace(d, 'is_front_desk\(([a-z_\.]+)\)', 'is_front_desk(\1) or is_manager(\1)', 'g');
      execute d;
    end if;
  end loop;
end $$;

drop policy if exists appointment_requests_select on public.appointment_requests;
create policy appointment_requests_select on public.appointment_requests
  for select using (is_clinic_admin(clinic_id) or is_front_desk(clinic_id) or is_manager(clinic_id));

create or replace function public.reopen_enquiry(p_request_id uuid, p_follow_up_on date default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req record;
  v_today date;
  v_follow date := p_follow_up_on;
begin
  select r.id, r.clinic_id, r.status, r.appointment_id, r.preferred_date, r.created_at, c.timezone into v_req
    from appointment_requests r join clinics c on c.id = r.clinic_id
    where r.id = p_request_id for update of r;
  if not found then
    raise exception 'Enquiry not found.';
  end if;
  if not (is_clinic_admin(v_req.clinic_id) or is_front_desk(v_req.clinic_id) or is_manager(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'declined' or v_req.appointment_id is not null then
    raise exception 'Only a closed enquiry that was never booked can be reopened.';
  end if;
  v_today := (now() at time zone v_req.timezone)::date;
  if v_follow is not null and v_follow < v_today then
    raise exception 'The follow-up date cannot be in the past.';
  end if;
  -- The same test enquiry_auto_lapse() applies, with no follow-up: would it lapse again straight away?
  if v_follow is null and v_today >= greatest(
       v_req.preferred_date + 7,
       case when v_req.preferred_date is null then (v_req.created_at at time zone v_req.timezone)::date + 30 end) then
    v_follow := v_today + 3;
  end if;

  update appointment_requests set
    status = 'pending', closed_reason = null, closed_note = null, closed_at = null, closed_by = null,
    follow_up_on = v_follow
  where id = v_req.id;
end $$;

revoke all on function public.reopen_enquiry(uuid, date) from public, anon;
grant execute on function public.reopen_enquiry(uuid, date) to authenticated;
