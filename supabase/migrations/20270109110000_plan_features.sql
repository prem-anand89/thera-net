-- What each plan switches on, checked by the server (owner's decisions, 24 and 25 Dec 2026).
--
-- One table of ticks for every server check, the same as TIER_FEATURES in src/domain/plans.ts (planLimits.parity.test.ts
-- compares them). Online booking now needs Solo or above; until now any clinic could switch it on. Bills, inpatient and
-- locking a pay month start at the same plans as before, but read the shared table and use the new plan names.

create or replace function public.tier_has_feature(p_tier text, p_feature text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce((
    select v.has_it from (values
      ('lite',        'invoicing',    false), ('solo',        'invoicing',    true),
      ('clinic',      'invoicing',    true),  ('clinic_plus', 'invoicing',    true),
      ('lite',        'notePrinting', false), ('solo',        'notePrinting', true),
      ('clinic',      'notePrinting', true),  ('clinic_plus', 'notePrinting', true),
      ('lite',        'booking',      false), ('solo',        'booking',      true),
      ('clinic',      'booking',      true),  ('clinic_plus', 'booking',      true),
      ('lite',        'sports',       false), ('solo',        'sports',       true),
      ('clinic',      'sports',       true),  ('clinic_plus', 'sports',       true),
      ('lite',        'revenueSplit', false), ('solo',        'revenueSplit', true),
      ('clinic',      'revenueSplit', true),  ('clinic_plus', 'revenueSplit', true),
      ('lite',        'inpatient',    false), ('solo',        'inpatient',    false),
      ('clinic',      'inpatient',    true),  ('clinic_plus', 'inpatient',    true),
      ('lite',        'teamPay',      false), ('solo',        'teamPay',      false),
      ('clinic',      'teamPay',      true),  ('clinic_plus', 'teamPay',      true),
      ('lite',        'hr',           false), ('solo',        'hr',           false),
      ('clinic',      'hr',           false), ('clinic_plus', 'hr',           true)
    ) as v (tier, feature, has_it)
    where v.tier = p_tier and v.feature = p_feature
  ), false);
$$;

-- Whether this clinic's plan includes a feature. True for everything while limits are switched off. Says nothing about
-- the plan being past due; callers that care check the status themselves, as before.
create or replace function public.clinic_has_feature(p_clinic uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select not tier_enforcement_enabled()
      or exists (select 1 from clinic_plans where clinic_id = p_clinic and tier_has_feature(plan_tier, p_feature));
$$;
-- Only for the functions below (they run as the owner): nobody should be able to ask about another clinic's plan.
revoke all on function public.clinic_has_feature(uuid, text) from public, anon, authenticated;
grant execute on function public.clinic_has_feature(uuid, text) to service_role;

-- Online booking: a clinic without it answers exactly as when its switch is off.
create or replace function public.get_booking_clinic_name(p_slug text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_name text;
  v_enabled boolean;
  v_clinic_id uuid;
begin
  perform public.check_public_rpc_rate_limit('get_booking_clinic_name', 30, 60);

  select id, name, online_booking_enabled into v_clinic_id, v_name, v_enabled
    from clinics where booking_slug = p_slug;

  if not found or v_enabled is not true or not public.clinic_has_feature(v_clinic_id, 'booking') then
    raise exception 'This booking page is not available.';
  end if;

  return v_name;
end $function$;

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
         operating_hours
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
    'operatingHours', v_row.operating_hours
  );
end $function$;

create or replace function public.list_booking_therapists(p_slug text)
 returns table(id uuid, name text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_clinic_id uuid;
  v_enabled boolean;
begin
  perform public.check_public_rpc_rate_limit('list_booking_therapists', 30, 60);

  select c.id, c.online_booking_enabled into v_clinic_id, v_enabled
    from clinics c where c.booking_slug = p_slug;

  if not found or v_enabled is not true or not public.clinic_has_feature(v_clinic_id, 'booking') then
    raise exception 'This booking page is not available.';
  end if;

  return query
    select t.id, t.name from therapists t
    where t.clinic_id = v_clinic_id and t.active is true and t.public_bookable is true
    order by t.name;
end $function$;

create or replace function public.get_booking_availability(p_slug text, p_start_date date, p_end_date date)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_clinic_id uuid;
  v_enabled boolean;
  v_closed_weekdays integer[];
  v_closed_dates json;
  v_booked_slots json;
  v_hours json;
  v_leave json;
begin
  perform public.check_public_rpc_rate_limit('get_booking_availability', 60, 60);

  select c.id, c.online_booking_enabled, c.closed_weekdays
    into v_clinic_id, v_enabled, v_closed_weekdays
    from public.clinics c
    where c.booking_slug = p_slug;

  if not found or v_enabled is not true or not public.clinic_has_feature(v_clinic_id, 'booking') then
    raise exception 'This booking page is not available.';
  end if;

  select coalesce(json_agg(json_build_object('date', d.closed_date, 'label', d.label)), '[]'::json)
    into v_closed_dates
    from public.clinic_closed_dates d
    where d.clinic_id = v_clinic_id
      and d.removed_at is null
      and d.closed_date between p_start_date and p_end_date
      and (d.departments is null or 'clinic' = any(d.departments));

  select coalesce(json_agg(json_build_object(
      'scheduled_at', a.scheduled_at,
      'therapist_id', a.therapist_id,
      'duration_minutes', a.duration_minutes
    )), '[]'::json)
    into v_booked_slots
    from public.appointments a
    where a.clinic_id = v_clinic_id
      and a.status <> 'cancelled'
      and a.scheduled_at >= p_start_date::timestamp
      and a.scheduled_at < (p_end_date + interval '1 day')::timestamp;

  select coalesce(json_object_agg(t.id, t.working_hours), '{}'::json)
    into v_hours
    from public.therapists t
    where t.clinic_id = v_clinic_id and t.active and t.working_hours is not null;

  select coalesce(json_agg(json_build_object(
      'therapistId', l.therapist_id,
      'date', l.leave_date,
      'part', l.half_day
    )), '[]'::json)
    into v_leave
    from public.therapist_leave_days l
    join public.therapists t on t.id = l.therapist_id and t.active
    where l.clinic_id = v_clinic_id
      and not l.deleted
      and l.leave_date between p_start_date and p_end_date;

  return json_build_object(
    'closedWeekdays', v_closed_weekdays,
    'closedDates', v_closed_dates,
    'appointments', v_booked_slots,
    'therapistHours', v_hours,
    'therapistLeave', v_leave
  );
end $function$;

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

  if not found or v_enabled is not true or not public.clinic_has_feature(v_clinic_id, 'booking') then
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

-- The patient's home programme page never offers a booking page that would refuse.
create or replace function public.get_public_hep_home(p_token text, p_pin text, p_device text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, platform_admin
as $$
declare
  v record;
  v_patient_id uuid;
  v_clinic_id uuid;
  v_today date;
  v_first text;
  v_slug text;
  v_next jsonb;
  v_package jsonb;
  v_programs jsonb;
begin
  if not public.hep_rate_ok(p_token) then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;
  select * into v from public.hep_verify(p_token, p_pin, p_device);
  if v.outcome <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', v.outcome, 'attemptsLeft', v.attempts_left);
  end if;
  v_patient_id := v.patient_id;

  -- The booking slug only while online booking is on and in the plan, so the page never offers a booking page that refuses.
  select p.clinic_id, nullif(split_part(btrim(coalesce(p.name, '')), ' ', 1), ''),
         case when c.online_booking_enabled and public.clinic_has_feature(c.id, 'booking') then c.booking_slug end
    into v_clinic_id, v_first, v_slug
    from public.patients p
    join public.clinics c on c.id = p.clinic_id
   where p.id = v_patient_id;
  v_today := platform_admin.clinic_today(v_clinic_id);

  -- Next visit: this patient's earliest booking still to come.
  select jsonb_build_object(
           'at', a.scheduled_at,
           'therapistName', nullif(split_part(btrim(coalesce(t.name, '')), ' ', 1), ''),
           'location', a.location
         )
    into v_next
    from public.appointments a
    left join public.therapists t on t.id = a.therapist_id
   where a.patient_id = v_patient_id
     and a.clinic_id = v_clinic_id
     and a.scheduled_at >= now()
     and a.status in ('confirmed', 'rescheduled')
   order by a.scheduled_at
   limit 1;

  -- Package: the newest open one, the same rule as groupOpenPackages / packageExpiresOn (src/domain/packageTracking.ts):
  -- live sessions of one package_group_id, still short of package_total (1 when unset), and not past its last valid
  -- day (first live visit + package_validity_days; the last valid day itself still counts). Name from the catalog only.
  select jsonb_build_object('name', sc.name, 'done', g.done, 'total', g.total, 'expiresOn', g.expires_on)
    into v_package
    from (
      select s.*,
             case when s.validity is null then null else s.first_on + s.validity end as expires_on
        from (
          select vi.package_group_id,
                 count(*)::int as done,
                 coalesce((array_agg(vi.package_total order by vi.visit_date, vi.session_index nulls last))[1], 1)::int as total,
                 max(vi.package_validity_days)::int as validity,
                 min(vi.visit_date) as first_on,
                 max(vi.visit_date) as last_on,
                 (array_agg(vi.service_catalog_id order by vi.visit_date, vi.session_index nulls last))[1] as service_catalog_id
            from public.visits vi
           where vi.patient_id = v_patient_id
             and vi.clinic_id = v_clinic_id
             and not vi.deleted
             and vi.package_group_id is not null
           group by vi.package_group_id
        ) s
    ) g
    left join public.service_catalog sc on sc.id = g.service_catalog_id
   where g.done < g.total
     and (g.expires_on is null or g.expires_on >= v_today)
   order by g.first_on desc, g.last_on desc
   limit 1;

  -- Programs: active, paused and completed, newest first, with how many exercises each holds today.
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', prog.id,
           'title', prog.title,
           'status', prog.status,
           'startDate', prog.start_date,
           'durationDays', prog.duration_days,
           'itemCount', (select count(*)::int from public.program_items pi
                          where pi.program_id = prog.id and pi.removed_on is null)
         ) order by prog.start_date desc, prog.created_at desc), '[]'::jsonb)
    into v_programs
    from public.programs prog
   where prog.patient_id = v_patient_id
     and prog.clinic_id = v_clinic_id
     and prog.status in ('active', 'paused', 'completed');

  return jsonb_build_object(
    'ok', true,
    'firstName', v_first,
    'bookingSlug', v_slug,
    'nextVisit', v_next,
    'package', v_package,
    'programs', v_programs
  );
end;
$$;

-- Bills, inpatient and locking a pay month.
create or replace function public.issue_invoice(
  p_clinic_id uuid,
  p_fy_label text,
  p_patient_snapshot jsonb,
  p_line_items jsonb,
  p_total_paise bigint,
  p_payment_mode text,
  p_therapist_id uuid,
  p_visit_ids uuid[],
  p_clinical_snapshot jsonb default null
)
 returns invoices
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_seq int;
  v_prefix text;
  v_ip_prefix text;
  v_effective_prefix text;
  v_series text;
  v_is_ip boolean;
  v_billing_enabled boolean;
  v_invoicing_access text;
  v_caller_role text;
  v_plan_tier text;
  v_plan_status text;
  v_invoice public.invoices;
  v_stamped int;
begin
  if not is_clinic_member(p_clinic_id) then
    raise exception 'not a member of this clinic';
  end if;

  if tier_enforcement_enabled() then
    select plan_tier, status into v_plan_tier, v_plan_status
      from clinic_plans where clinic_id = p_clinic_id;

    if v_plan_status is not null and v_plan_status <> 'active' then
      raise exception 'this clinic''s plan is read-only -- invoicing is unavailable until payment resumes';
    end if;

    if not public.clinic_has_feature(p_clinic_id, 'invoicing') then
      raise exception 'invoicing is not included in the % plan -- upgrade to use it', public.plan_tier_label(v_plan_tier);
    end if;
  end if;

  if not coalesce(
    (select entitled from clinic_entitlements
     where clinic_id = p_clinic_id and module_key = 'invoicing'),
    true
  ) then
    raise exception 'clinic is not entitled to invoicing';
  end if;

  select invoice_prefix, ip_invoice_prefix, billing_enabled, invoicing_access
    into v_prefix, v_ip_prefix, v_billing_enabled, v_invoicing_access
    from clinics where id = p_clinic_id;

  if not v_billing_enabled then
    raise exception 'billing is turned off for this clinic';
  end if;

  if v_invoicing_access = 'billing_staff' then
    select role into v_caller_role from clinic_members
      where clinic_id = p_clinic_id and user_id = auth.uid();
    if v_caller_role not in ('admin', 'front_desk', 'manager') then
      raise exception 'only front desk, a manager, or an admin can issue invoices at this clinic';
    end if;
  end if;

  select exists (
    select 1
      from visits
     where id = any (coalesce(p_visit_ids, '{}'))
       and clinic_id = p_clinic_id
       and not deleted
       and (admission_id is not null or location = 'ward')
  ) into v_is_ip;

  if v_is_ip then
    v_series := 'ip';
    v_effective_prefix := coalesce(nullif(btrim(v_ip_prefix), ''), v_prefix || 'IP');
  else
    v_series := 'main';
    v_effective_prefix := v_prefix;
  end if;

  insert into invoice_counters (clinic_id, fy_label, series)
  values (p_clinic_id, p_fy_label, v_series)
  on conflict (clinic_id, fy_label, series) do nothing;

  update invoice_counters
  set next_seq = next_seq + 1
  where clinic_id = p_clinic_id and fy_label = p_fy_label and series = v_series
  returning next_seq - 1 into v_seq;

  insert into invoices (
    clinic_id, invoice_no, fy_label, seq, patient_snapshot, line_items,
    total_paise, payment_mode, therapist_id, clinical_snapshot
  ) values (
    p_clinic_id,
    v_effective_prefix || '/' || p_fy_label || '/' || lpad(v_seq::text, 4, '0'),
    p_fy_label, v_seq, p_patient_snapshot, p_line_items,
    p_total_paise, p_payment_mode, p_therapist_id, p_clinical_snapshot
  ) returning * into v_invoice;

  update visits
  set invoice_id = v_invoice.id
  where id = any (p_visit_ids)
    and clinic_id = p_clinic_id
    and invoice_id is null
    and not deleted;
  get diagnostics v_stamped = row_count;
  if v_stamped <> coalesce(array_length(p_visit_ids, 1), 0) then
    raise exception 'one or more visits are missing, deleted, or already invoiced';
  end if;

  perform public.check_invoice_matches_visits(
    p_clinic_id, p_visit_ids, p_total_paise, p_line_items, p_patient_snapshot
  );

  return v_invoice;
end $function$;

create or replace function public.check_admission() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_tier text;
  v_status text;
begin
  if not exists (select 1 from patients where id = new.patient_id and clinic_id = new.clinic_id) then
    raise exception 'The patient must belong to the stay''s clinic.' using errcode = '23514';
  end if;

  if tg_op = 'INSERT' and tier_enforcement_enabled() then
    -- The sync and a backup restore push with an upsert; the BEFORE INSERT trigger fires before the conflict check,
    -- so a row whose id already exists is judged as the UPDATE it is, not as a new admission.
    if not exists (select 1 from public.admissions where id = new.id) then
      select plan_tier, status into v_tier, v_status from clinic_plans where clinic_id = new.clinic_id;
      if v_status is not null and v_status <> 'active' then
        raise exception 'this clinic''s plan is read-only -- patients cannot be admitted until payment resumes'
          using errcode = '42501';
      end if;
      if not public.clinic_has_feature(new.clinic_id, 'inpatient') then
        raise exception 'inpatient admissions are not included in the % plan -- upgrade to use them', public.plan_tier_label(v_tier)
          using errcode = '42501';
      end if;
    end if;
  end if;

  if tg_op = 'UPDATE' and new.deleted and not old.deleted
     and exists (select 1 from visits where admission_id = old.id and not deleted) then
    raise exception 'This stay has visits logged against it; it cannot be deleted.' using errcode = '23514';
  end if;

  return new;
end $$;

create or replace function public.lock_pay_month(p_clinic uuid, p_year int, p_month int, p_lines jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_tier text;
  v_status text;
  l jsonb;
  v_tid uuid;
  v_earn bigint;
  v_adj jsonb;
  v_add bigint;
  v_ded bigint;
  v_count int := 0;
begin
  if auth.uid() is null or not is_clinic_admin(p_clinic) then
    raise exception 'Only a clinic admin can lock a month.' using errcode = '42501';
  end if;
  if tier_enforcement_enabled() then
    select plan_tier, status into v_tier, v_status from clinic_plans where clinic_id = p_clinic;
    if v_status is not null and v_status <> 'active' then
      raise exception 'This clinic''s plan is read-only; a month cannot be locked until payment resumes.' using errcode = '42501';
    end if;
    if not public.clinic_has_feature(p_clinic, 'teamPay') then
      raise exception 'Locking a pay month is not included in the % plan; upgrade to use it.', public.plan_tier_label(v_tier) using errcode = '42501';
    end if;
  end if;
  if p_month not between 1 and 12 or make_date(p_year, p_month, 1) > current_date + 1 then
    raise exception 'A month that has not started cannot be locked.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_lines) <> 'array' then
    raise exception 'The lines must be a list.' using errcode = '22023';
  end if;
  if exists (select 1 from pay_months where clinic_id = p_clinic and year = p_year and month = p_month and status = 'locked') then
    raise exception 'This month is already locked.' using errcode = '23514';
  end if;

  insert into pay_months (clinic_id, year, month, status, locked_at, locked_by, unlocked_at, unlocked_by, unlock_reason)
  values (p_clinic, p_year, p_month, 'locked', now(), auth.uid(), null, null, null)
  on conflict (clinic_id, year, month) do update
    set status = 'locked', locked_at = now(), locked_by = auth.uid(), unlocked_at = null, unlocked_by = null, unlock_reason = null;
  delete from pay_month_lines where clinic_id = p_clinic and year = p_year and month = p_month;

  for l in select * from jsonb_array_elements(p_lines) loop
    v_tid := (l ->> 'therapistId')::uuid;
    if not exists (select 1 from therapists where id = v_tid and clinic_id = p_clinic) then
      raise exception 'A therapist in the list is not in this clinic.' using errcode = '23514';
    end if;
    if jsonb_typeof(l -> 'earnings') <> 'array' then
      raise exception 'Each therapist needs a list of earnings lines.' using errcode = '22023';
    end if;
    select coalesce(sum((e ->> 'amountPaise')::bigint), 0) into v_earn from jsonb_array_elements(l -> 'earnings') e;
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'amountPaise', a.amount_paise, 'note', a.note) order by a.updated_at), '[]'::jsonb),
           coalesce(sum(a.amount_paise) filter (where a.kind in ('bonus', 'reimbursement')), 0),
           coalesce(sum(a.amount_paise) filter (where a.kind not in ('bonus', 'reimbursement')), 0)
      into v_adj, v_add, v_ded
      from pay_adjustments a
     where a.clinic_id = p_clinic and a.therapist_id = v_tid and a.year = p_year and a.month = p_month and not a.deleted;
    insert into pay_month_lines (clinic_id, year, month, therapist_id, therapist_name, plan_text, visit_counts, earnings, adjustments,
                                 total_earnings_paise, total_deductions_paise, net_pay_paise)
    values (p_clinic, p_year, p_month, v_tid, coalesce(l ->> 'name', ''), l ->> 'planText', coalesce(l -> 'visitCounts', '{}'::jsonb),
            l -> 'earnings', v_adj, v_earn + v_add, v_ded, v_earn + v_add - v_ded);
    v_count := v_count + 1;
  end loop;

  insert into pay_audit (clinic_id, year, month, action, detail, by_user)
  values (p_clinic, p_year, p_month, 'lock', jsonb_build_object('therapists', v_count), auth.uid());
end $$;
