-- audit_log keeps full before/after copies of rows, clinical notes included. Any clinic member could read it, so front
-- desk and non-treating managers could read through the API what consultation_notes_select hides from them.
-- Only the clinic's admins can read it now. The app does not read this table.
drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated using (public.is_clinic_admin(clinic_id));

-- Rows are written only by audit_row_change() (security definer), so no login needs more than SELECT.
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
