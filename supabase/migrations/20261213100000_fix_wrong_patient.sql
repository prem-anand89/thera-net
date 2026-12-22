-- Fixing a wrong patient (2026-12-13).
--
-- 1. move_visit_to_patient: a visit logged on the wrong person moves to the right one. Only a visit that is not on a live
--    invoice (void the invoice first, which releases it), not part of a package, not an inpatient stay and with no
--    consultation note attached, because those belong to the person they were made for. Payments, service lines and
--    revenue shares hang off the visit and travel with it. The caller must be able to edit the visit anyway (a clinic
--    admin or the visit's own therapist, as the visits update policy says).
-- 2. delete_patient_with_visits: removes a patient made by mistake together with their visits. Clinic admin only. Refused
--    when any visit is on an invoice that is not void (void it first), and when anything else still refers to the
--    patient (notes, appointments, ...): the error names what, and hiding the patient is the answer then. Payments on
--    those visits, service lines and shares go with them (they cascade). A void invoice keeps its number and its own copy
--    of the patient's name; nothing points at the patient row.

create or replace function public.move_visit_to_patient(p_visit_id uuid, p_patient_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v visits%rowtype;
  v_patient_clinic uuid;
begin
  select * into v from visits where id = p_visit_id;
  if not found then raise exception 'visit not found'; end if;
  if auth.uid() is null or not (is_clinic_admin(v.clinic_id) or is_own_therapist(v.clinic_id, v.therapist_id)) then
    raise exception 'only a clinic admin or the visit''s therapist can move a visit' using errcode = '42501';
  end if;
  select clinic_id into v_patient_clinic from patients where id = p_patient_id and deleted_at is null;
  if v_patient_clinic is distinct from v.clinic_id then
    raise exception 'choose a patient of this clinic';
  end if;
  if v.patient_id = p_patient_id then return; end if;
  if v.deleted then raise exception 'this visit is deleted'; end if;
  -- A void invoice has already released its visits (invoice_id is null), so any invoice here is a live one.
  if v.invoice_id is not null then
    raise exception 'this visit is on an invoice; void the invoice first, then move the visit';
  end if;
  if exists (select 1 from payments p where p.visit_id = p_visit_id and p.advance_id is not null) then
    raise exception 'part of this visit was paid from the patient''s advance, so it cannot be moved to another patient';
  end if;
  if v.package_group_id is not null then
    raise exception 'this visit belongs to a package, so it cannot be moved to another patient';
  end if;
  if v.admission_id is not null then
    raise exception 'this visit belongs to an inpatient stay, so it cannot be moved to another patient';
  end if;
  if exists (select 1 from consultation_notes n where n.visit_id = p_visit_id) then
    raise exception 'a note is attached to this visit, so it cannot be moved to another patient';
  end if;
  update visits set patient_id = p_patient_id, updated_at = now() where id = p_visit_id;
end $$;

revoke execute on function public.move_visit_to_patient(uuid, uuid) from public, anon;
grant execute on function public.move_visit_to_patient(uuid, uuid) to authenticated;

create or replace function public.delete_patient_with_visits(p_patient_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid;
  v_visits int;
  v_payments int;
  v_table text;
begin
  select clinic_id into v_clinic from patients where id = p_patient_id;
  if v_clinic is null then raise exception 'patient not found'; end if;
  if auth.uid() is null or not is_clinic_admin(v_clinic) then
    raise exception 'only a clinic admin can delete a patient and their visits' using errcode = '42501';
  end if;
  -- A void invoice releases its visits, so a visit that still has an invoice_id is on a live one.
  if exists (select 1 from visits vv where vv.patient_id = p_patient_id and vv.invoice_id is not null) then
    raise exception 'a visit of this patient is on an invoice; void the invoice first';
  end if;
  select count(*) into v_visits from visits where patient_id = p_patient_id;
  select count(*) into v_payments from payments p join visits vv on vv.id = p.visit_id where vv.patient_id = p_patient_id;
  begin
    delete from visits where patient_id = p_patient_id;
    delete from patients where id = p_patient_id;
  exception when foreign_key_violation then
    get stacked diagnostics v_table = table_name;
    raise exception 'this patient still has % attached (%), so they cannot be deleted; hide them instead',
      coalesce(v_table, 'other records'), 'notes, appointments or similar';
  end;
  return jsonb_build_object('visits', v_visits, 'payments', v_payments);
end $$;

revoke execute on function public.delete_patient_with_visits(uuid) from public, anon;
grant execute on function public.delete_patient_with_visits(uuid) to authenticated;
