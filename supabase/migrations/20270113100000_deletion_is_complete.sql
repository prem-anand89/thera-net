-- Deleting a patient, all clinic data, or a clinic now also removes the copies kept in audit_log, and the two clinic-wide
-- deletes work again:
--   * admin_wipe_clinic_data() failed for any clinic with a note on a visit (notes, appointments, consents and feedback
--     point at visits and patients, and it did not delete them).
--   * admin_delete_clinic() always failed, because the "keep at least one admin" guard also saw the clinic's own delete.
-- Ordinary edits, and removing one visit or payment, are still logged as before.
-- Also: six empty clinical tables were readable by front desk. They now follow the consultation_notes rule.

-- ---- audit_log copies ------------------------------------------------------------------------------------------------

-- Every logged copy that belongs to one patient: rows that name the patient, and the lines and payments of their visits.
-- Invoices are kept: they are the clinic's financial record, and outlive the patient in `invoices` too.
create or replace function public.purge_patient_audit(p_clinic uuid, p_patient uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_visits text[];
  v_count bigint;
begin
  select coalesce(array_agg(distinct row_id::text), '{}') into v_visits from audit_log
   where clinic_id = p_clinic and table_name = 'visits' and coalesce(new_data, old_data) ->> 'patient_id' = p_patient::text;
  delete from audit_log
   where clinic_id = p_clinic
     and ((table_name = 'patients' and row_id = p_patient)
       or (table_name <> 'invoices' and coalesce(new_data, old_data) ->> 'patient_id' = p_patient::text)
       or (table_name in ('payments', 'visit_items', 'visit_credits') and coalesce(new_data, old_data) ->> 'visit_id' = any (v_visits)));
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.purge_patient_audit(uuid, uuid) from public, anon, authenticated;

-- Deferred to the end of the transaction: deleting a row also deletes rows that hang off it, and audit_row_change() logs
-- those last. An earlier clean-up would miss them.
create or replace function public.purge_audit_of_deleted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'clinics' then
    delete from audit_log where clinic_id = old.id;
  else
    perform purge_patient_audit(old.clinic_id, old.id);
  end if;
  return null;
end $$;
revoke all on function public.purge_audit_of_deleted() from public, anon, authenticated;
create constraint trigger patients_purge_audit after delete on public.patients
  deferrable initially deferred for each row execute function public.purge_audit_of_deleted();
create constraint trigger clinics_purge_audit after delete on public.clinics
  deferrable initially deferred for each row execute function public.purge_audit_of_deleted();

-- ---- clinic-wide deletes ---------------------------------------------------------------------------------------------

-- Everything about patients in one clinic. One statement on purpose: these tables point at each other (a visit at its note,
-- the note at its visit), and links are only checked when the whole statement is done. The caller checks the login and
-- switches off the invoice locks.
create or replace function public.erase_clinic_patient_data(p_clinic uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  with
    d1 as (delete from invoice_payments where clinic_id = p_clinic),
    d2 as (delete from payments where clinic_id = p_clinic),
    d3 as (delete from visit_items where clinic_id = p_clinic),
    d4 as (delete from visit_credits where clinic_id = p_clinic),
    d5 as (delete from feedback_responses where clinic_id = p_clinic),
    d6 as (delete from feedback_requests where clinic_id = p_clinic),
    d7 as (delete from message_log where clinic_id = p_clinic),
    d8 as (delete from ai_generation_log where clinic_id = p_clinic),
    d9 as (delete from screening_responses where clinic_id = p_clinic),
    d10 as (delete from return_to_sport_responses where clinic_id = p_clinic),
    d11 as (delete from scoliosis_screening_responses where clinic_id = p_clinic),
    d12 as (delete from face_scale_responses where clinic_id = p_clinic),
    d13 as (delete from facial_palsy_assessments where clinic_id = p_clinic),
    d14 as (delete from consents where clinic_id = p_clinic and patient_id is not null),
    d15 as (delete from appointment_requests where clinic_id = p_clinic),
    d16 as (delete from appointments where clinic_id = p_clinic),
    d17 as (delete from consultation_notes where clinic_id = p_clinic),
    d18 as (delete from patient_module_enrollments where clinic_id = p_clinic),
    d19 as (delete from visits where clinic_id = p_clinic),
    d20 as (delete from invoices where clinic_id = p_clinic),
    d21 as (delete from admissions where clinic_id = p_clinic),
    d22 as (delete from patient_advances where clinic_id = p_clinic),
    d23 as (delete from settlements where clinic_id = p_clinic),
    d24 as (delete from settlement_payments where clinic_id = p_clinic),
    d25 as (delete from invoice_counters where clinic_id = p_clinic)
  delete from patients where clinic_id = p_clinic;

  -- What is left describes the clinic itself. A table added later is cleared unless it is listed here.
  delete from audit_log where clinic_id = p_clinic
    and table_name not in ('clinics', 'clinic_members', 'therapists', 'service_catalog', 'consent_form_templates', 'clinic_module_settings', 'clinic_entitlements')
    and not (table_name = 'consents' and coalesce(new_data, old_data) ->> 'patient_id' is null);
end $$;
revoke all on function public.erase_clinic_patient_data(uuid) from public, anon, authenticated;

create or replace function public.admin_wipe_clinic_data(p_clinic_id uuid) returns json
language plpgsql security definer set search_path = public as $$
declare
  p_count int;
  v_count int;
  i_count int;
begin
  if not is_clinic_admin(p_clinic_id) then
    raise exception 'only clinic admins can wipe clinic data';
  end if;

  select count(*) into i_count from invoices where clinic_id = p_clinic_id;
  select count(*) into v_count from visits where clinic_id = p_clinic_id;
  select count(*) into p_count from patients where clinic_id = p_clinic_id;

  -- A failure undoes the whole call, these switches included.
  alter table invoices disable trigger invoices_immutable;
  alter table visits disable trigger visits_protect_invoiced;
  alter table visit_items disable trigger visit_items_protect_invoiced;
  perform erase_clinic_patient_data(p_clinic_id);
  alter table visit_items enable trigger visit_items_protect_invoiced;
  alter table visits enable trigger visits_protect_invoiced;
  alter table invoices enable trigger invoices_immutable;

  return json_build_object('patients', p_count, 'visits', v_count, 'invoices', i_count);
end $$;

create or replace function public.admin_delete_clinic(p_clinic_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_clinic_admin(p_clinic_id) then
    raise exception 'only clinic admins can delete a clinic';
  end if;

  perform admin_wipe_clinic_data(p_clinic_id);
  -- These would stop the cascade: they point at, or are locked by, another table that goes with the clinic.
  delete from consents where clinic_id = p_clinic_id;
  delete from therapist_shift_assignments where clinic_id = p_clinic_id;
  delete from pay_months where clinic_id = p_clinic_id;
  delete from clinics where id = p_clinic_id;
end $$;

-- The clinic row is already gone when its members are removed with it; there is nothing left to keep an admin for.
create or replace function public.guard_clinic_members_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  remaining_admins int;
begin
  -- Only a change that removes an admin (role change away from 'admin', or
  -- the row being deleted) needs the count below.
  if old.role <> 'admin' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'admin' then
    return new;
  end if;
  if tg_op = 'DELETE' and not exists (select 1 from clinics where id = old.clinic_id) then
    return old;
  end if;

  select count(*) into remaining_admins
  from clinic_members
  where clinic_id = old.clinic_id and role = 'admin' and user_id <> old.user_id;

  if remaining_admins = 0 then
    raise exception 'This clinic must keep at least one admin.';
  end if;
  return coalesce(new, old);
end $$;

-- ---- clinical tables front desk could read ---------------------------------------------------------------------------

do $$
declare
  t record;
begin
  -- Same members as before, minus front desk and managers who do not treat. Module checks on insert/update stay.
  for t in select * from (values
    ('ai_generation_log', 'ai_generation_log_all', null), ('screening_responses', 'screening_responses_all', null),
    ('return_to_sport_responses', 'rts_responses_all', null), ('scoliosis_screening_responses', 'scoliosis_responses_all', null),
    ('face_scale_responses', 'face_scale_responses', 'face_scale'), ('facial_palsy_assessments', 'facial_palsy_assessments', 'facial_palsy')) v(tbl, pol, module)
  loop
    if t.module is null then
      execute format('alter policy %I on public.%I to authenticated using (is_clinic_member(clinic_id) and not is_non_clinical_member(clinic_id))
        with check (is_clinic_member(clinic_id) and not is_non_clinical_member(clinic_id))', t.pol, t.tbl);
    else
      execute format('alter policy %I on public.%I to authenticated using (is_clinic_member(clinic_id) and not is_non_clinical_member(clinic_id))', t.pol || '_select', t.tbl);
      execute format('alter policy %I on public.%I to authenticated with check (is_clinic_member(clinic_id) and not is_non_clinical_member(clinic_id) and can_use_module(clinic_id, %L))', t.pol || '_insert', t.tbl, t.module);
      execute format('alter policy %I on public.%I to authenticated using (is_clinic_member(clinic_id) and not is_non_clinical_member(clinic_id))
        with check (is_clinic_member(clinic_id) and not is_non_clinical_member(clinic_id) and can_use_module(clinic_id, %L))', t.pol || '_update', t.tbl, t.module);
    end if;
  end loop;
end $$;
