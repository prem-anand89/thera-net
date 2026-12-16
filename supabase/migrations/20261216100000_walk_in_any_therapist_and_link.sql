-- Front desk handover, Phase 1b.
--
-- 1. start_walk_in: the therapist may be left out ("Any therapist") by admin, front desk or manager; a retry or double
--    tap returns the walk-in already waiting instead of adding a second; a patient ID that is not on the server yet
--    is an error, not a silent "no patient".
-- 2. link_appointment_visit: an appointment with no therapist takes the visit's therapist when the visit is linked.
-- 3. clinic_has_desk: whether the clinic has a front desk login or a manager who does not treat, for people who cannot
--    read the member list (admin or a treating manager opening the Workspace). Shows or hides Check in only.

create or replace function public.start_walk_in(
  p_clinic_id uuid, p_therapist_id uuid, p_name text, p_phone text default null, p_patient_id uuid default null,
  p_location text default 'clinic'
) returns uuid
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_patient_id uuid;
  v_minutes integer;
  v_id uuid;
  v_tz text;
  v_location text := coalesce(p_location, 'clinic');
  v_phone text := coalesce(trim(p_phone), '');
begin
  if p_therapist_id is not null and not exists (
    select 1 from therapists where id = p_therapist_id and clinic_id = p_clinic_id and active
  ) then
    raise exception 'Therapist is not part of this clinic.';
  end if;
  -- A null therapist ("Any therapist") passes only for admin, front desk and manager (see can_manage_appointment).
  if not can_manage_appointment(p_clinic_id, p_therapist_id) then
    raise exception 'Not authorized.';
  end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Name is required.'; end if;
  if v_location not in ('clinic', 'home', 'ward') then raise exception 'Unknown location.'; end if;

  if p_patient_id is not null then
    select id into v_patient_id from patients where id = p_patient_id and clinic_id = p_clinic_id;
    if v_patient_id is null then
      raise exception 'This patient is not saved yet. Try again in a moment.';
    end if;
  end if;

  select coalesce(slot_duration_minutes, 30), coalesce(timezone, 'Asia/Kolkata')
    into v_minutes, v_tz from clinics where id = p_clinic_id;

  -- Same person, same therapist, already arrived today with no visit yet: a repeat of the same call.
  select a.id into v_id
    from appointments a
   where a.clinic_id = p_clinic_id
     and a.source = 'walk_in'
     and a.status = 'arrived'
     and a.visit_id is null
     and a.therapist_id is not distinct from p_therapist_id
     and (a.scheduled_at at time zone v_tz)::date = (now() at time zone v_tz)::date
     and (
       (v_patient_id is not null and a.patient_id = v_patient_id)
       or (v_patient_id is null and a.patient_id is null
           and lower(a.patient_name) = lower(trim(p_name)) and a.patient_phone = v_phone)
     )
   order by a.scheduled_at desc
   limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into appointments (
    clinic_id, patient_id, patient_name, patient_phone, therapist_id,
    scheduled_at, duration_minutes, status, source, location
  ) values (
    p_clinic_id, v_patient_id, trim(p_name), v_phone, p_therapist_id,
    date_trunc('minute', now()), v_minutes, 'arrived', 'walk_in', v_location
  ) returning id into v_id;

  return v_id;
end $function$;

revoke all on function public.start_walk_in(uuid, uuid, text, text, uuid, text) from public, anon;
grant execute on function public.start_walk_in(uuid, uuid, text, text, uuid, text) to authenticated, service_role;

create or replace function public.link_appointment_visit(
  p_appointment_id uuid,
  p_visit_id uuid,
  p_patient_id uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_clinic_id uuid;
  v_status text;
  v_visit_id uuid;
  v_visit_therapist uuid;
begin
  select clinic_id, status, visit_id into v_clinic_id, v_status, v_visit_id
    from appointments where id = p_appointment_id for update;
  if v_clinic_id is null then
    raise exception 'Appointment not found.';
  end if;
  if not is_clinic_member(v_clinic_id) then
    raise exception 'Not authorized.';
  end if;
  if v_visit_id is not null then
    raise exception 'This appointment already has a linked visit.';
  end if;
  if v_status in ('cancelled', 'no_show') then
    raise exception 'This appointment can no longer be linked to a visit.';
  end if;

  if not exists (select 1 from patients where id = p_patient_id and clinic_id = v_clinic_id) then
    raise exception 'Patient not found in this clinic.';
  end if;

  select therapist_id into v_visit_therapist
    from visits where id = p_visit_id and patient_id = p_patient_id and clinic_id = v_clinic_id;
  if not found then
    raise exception 'Visit does not belong to this patient or clinic.';
  end if;

  -- An "Any therapist" walk-in takes the therapist who logged the visit.
  update appointments
    set patient_id = p_patient_id, visit_id = p_visit_id, status = 'arrived',
        therapist_id = coalesce(therapist_id, v_visit_therapist)
    where id = p_appointment_id;
end $$;

revoke all on function public.link_appointment_visit(uuid, uuid, uuid) from public, anon;
grant execute on function public.link_appointment_visit(uuid, uuid, uuid) to authenticated, service_role;

create or replace function public.clinic_has_desk(p_clinic uuid)
returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_clinic_member(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  return exists (
    select 1 from clinic_members m
     where m.clinic_id = p_clinic
       and (
         m.role = 'front_desk'
         or (m.role = 'manager' and not exists (
               select 1 from therapists t
                where t.clinic_id = p_clinic and t.user_id = m.user_id and t.active))
       )
  );
end $$;

revoke all on function public.clinic_has_desk(uuid) from public, anon;
grant execute on function public.clinic_has_desk(uuid) to authenticated, service_role;

-- Checked live on 2026-12-16 with a DO block that ends in `raise exception 'RESULT: ...'` (so nothing is kept):
--   front desk, null therapist, called twice (name case/spacing differs)  -> same appointment id
--   front desk, known patient, null therapist, called twice               -> same id; a different therapist -> new row
--   unknown patient id                                                    -> "This patient is not saved yet. Try again in a moment."
--   therapist, null therapist                                             -> "Not authorized."; own therapist id -> OK
--   link_appointment_visit on a null-therapist walk-in                    -> appointment takes the visit's therapist
--   clinic_has_desk: front desk caller -> true; non-member -> "Not authorized."
