-- Restoring a backup puts back appointments the server no longer has. Appointments are written only by functions, and a
-- normal insert tells the therapist (email and push), so restore needs its own way in: admins only, missing rows only
-- (an appointment the server still has is never touched), and nobody is told.
--
-- app.restoring_appointments is set for this transaction only, inside restore_appointments. Clients cannot set it: no
-- exposed function takes a setting name.

-- The one place that decides whether a therapist is told (push and email both ask it). STABLE now that it reads a setting.
create or replace function public.appointment_notice(p_old public.appointments, p_new public.appointments)
returns text language sql stable set search_path = public as $$
  select case
    when current_setting('app.restoring_appointments', true) = 'on' then null
    when p_new.therapist_id is null or p_new.status not in ('confirmed', 'rescheduled') then null
    when p_old.id is null then 'new'
    when p_new.therapist_id is distinct from p_old.therapist_id then 'new'
    when p_old.status in ('confirmed', 'rescheduled') then
      case when p_new.scheduled_at is distinct from p_old.scheduled_at then 'moved' end
    when p_old.status in ('arrived', 'no_show') and p_new.scheduled_at = p_old.scheduled_at then null
    else 'new'
  end
$$;

-- A past ward round belongs to a stay that may have ended since; a new one still needs an open stay.
create or replace function public.check_appointment_admission()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.admission_id is not null
     and (tg_op = 'INSERT' or new.admission_id is distinct from old.admission_id) then
    if not exists (
      select 1 from admissions a
      where a.id = new.admission_id and a.clinic_id = new.clinic_id and not a.deleted
        and (a.discharged_on is null or current_setting('app.restoring_appointments', true) = 'on')
        and (new.patient_id is null or a.patient_id = new.patient_id)
    ) then
      raise exception 'A ward round must belong to a patient who is currently admitted in this clinic.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- Returns {restored, existing, failed: [{id, reason}]}. A row that cannot go back is reported and the rest carry on, so
-- running the same file again is safe. The usual double-booking check still applies.
create or replace function public.restore_appointments(p_clinic_id uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.appointments;
  v_row jsonb;
  v_restored int := 0;
  v_existing int := 0;
  v_failed jsonb := '[]'::jsonb;
  v_reason text;
begin
  if not is_clinic_admin(p_clinic_id) then
    raise exception 'Only a clinic admin can restore appointments.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'Send a list of up to 500 appointments.' using errcode = '22023';
  end if;

  perform set_config('app.restoring_appointments', 'on', true);
  -- Checked per row, so one bad ward booking is reported instead of undoing the whole call at the end.
  set constraints public.appointments_ward_has_stay immediate;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    begin
      r := jsonb_populate_record(null::public.appointments, v_row);
      if r.id is null then
        raise exception 'It has no id.';
      end if;
      if exists (select 1 from appointments where id = r.id) then
        v_existing := v_existing + 1;
        continue;
      end if;
      v_reason := case
        when r.clinic_id is distinct from p_clinic_id then 'It belongs to another clinic.'
        when r.patient_id is not null and not exists (select 1 from patients where id = r.patient_id and clinic_id = p_clinic_id)
          then 'Its patient is not on the server.'
        when r.therapist_id is not null and not exists (select 1 from therapists where id = r.therapist_id and clinic_id = p_clinic_id)
          then 'Its therapist is not on the server.'
        when r.visit_id is not null and not exists (select 1 from visits where id = r.visit_id and clinic_id = p_clinic_id)
          then 'Its visit is not on the server.'
        when r.visit_id is not null and exists (select 1 from appointments where visit_id = r.visit_id)
          then 'Its visit is already linked to another appointment.'
      end;
      if v_reason is not null then
        v_failed := v_failed || jsonb_build_object('id', r.id, 'reason', v_reason);
        continue;
      end if;

      -- updated_at is left to default to now, so devices pull the row and an earlier deletion no longer applies to it.
      -- Booking requests are not in a backup, so a link to one that is gone is dropped.
      insert into appointments (
        id, clinic_id, patient_id, patient_name, patient_phone, therapist_id, scheduled_at, duration_minutes, status,
        request_id, visit_id, reschedule_count, previous_scheduled_at, series_id, source, location, admission_id,
        created_at, created_by, updated_by
      ) values (
        r.id, p_clinic_id, r.patient_id, r.patient_name, r.patient_phone, r.therapist_id, r.scheduled_at,
        coalesce(r.duration_minutes, 30), r.status,
        (select q.id from appointment_requests q where q.id = r.request_id and q.clinic_id = p_clinic_id),
        r.visit_id, coalesce(r.reschedule_count, 0), r.previous_scheduled_at, r.series_id, coalesce(r.source, 'booking'),
        coalesce(r.location, 'clinic'), r.admission_id, coalesce(r.created_at, now()), auth.uid(), auth.uid()
      );
      v_restored := v_restored + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('id', v_row ->> 'id', 'reason', sqlerrm);
    end;
  end loop;

  perform set_config('app.restoring_appointments', '', true);
  return jsonb_build_object('restored', v_restored, 'existing', v_existing, 'failed', v_failed);
end $$;
revoke all on function public.restore_appointments(uuid, jsonb) from public, anon;
grant execute on function public.restore_appointments(uuid, jsonb) to authenticated;
