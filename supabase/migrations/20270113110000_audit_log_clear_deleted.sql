-- One-off, after 20270113100000: the audit_log copies left by clinics and patients deleted before that migration.
-- Permanent. Nothing here touches a clinic or patient that still exists (a hidden patient still exists).
delete from public.audit_log a where not exists (select 1 from public.clinics c where c.id = a.clinic_id);

select public.purge_patient_audit(x.clinic_id, x.patient_id)
  from (select distinct clinic_id, case when table_name = 'patients' then row_id else (coalesce(new_data, old_data) ->> 'patient_id')::uuid end as patient_id
          from public.audit_log where table_name <> 'invoices') x
 where x.patient_id is not null and not exists (select 1 from public.patients p where p.id = x.patient_id);
