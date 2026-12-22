-- HR Phase 1 (Step 1B): split & widen therapist pay RLS for Operations / Clinical Managers.
--
-- * `therapist_pay_rules`: split into read (admin or hr_can_manage) and write (admin only — managers view pay plans,
--   never edit them).
-- * `therapist_pay_payments` & `pay_adjustments`: managers with hr_can_manage can read all rows and record/edit
--   payments or draft adjustments ONLY for colleagues (`not is_own_therapist(clinic_id, therapist_id)`), preventing
--   self-approval for Clinical Managers linked to a `therapists` row. Admins retain full access.
-- * `pay_months`, `pay_month_lines`, `pay_audit`: read widened to admin or hr_can_manage.
-- * `lock_pay_month` and `unlock_pay_month` RPCs stay strictly `is_clinic_admin` (unchanged).
-- * Idempotent: safe to re-run.

-- 1. therapist_pay_rules: read = admin or hr_can_manage; write = admin only
drop policy if exists therapist_pay_rules_admin on public.therapist_pay_rules;
drop policy if exists therapist_pay_rules_read on public.therapist_pay_rules;
drop policy if exists therapist_pay_rules_write on public.therapist_pay_rules;

create policy therapist_pay_rules_read on public.therapist_pay_rules
  for select using (
    public.is_clinic_admin(clinic_id) or public.hr_can_manage(clinic_id)
  );

create policy therapist_pay_rules_write on public.therapist_pay_rules
  for insert with check (public.is_clinic_admin(clinic_id));

drop policy if exists therapist_pay_rules_update on public.therapist_pay_rules;
create policy therapist_pay_rules_update on public.therapist_pay_rules
  for update using (public.is_clinic_admin(clinic_id))
  with check (public.is_clinic_admin(clinic_id));

drop policy if exists therapist_pay_rules_delete on public.therapist_pay_rules;
create policy therapist_pay_rules_delete on public.therapist_pay_rules
  for delete using (public.is_clinic_admin(clinic_id));

-- 2. therapist_pay_payments: read = admin or hr_can_manage; write = admin or manager for colleagues only (no self-pay)
drop policy if exists therapist_pay_payments_admin on public.therapist_pay_payments;
drop policy if exists therapist_pay_payments_read on public.therapist_pay_payments;
drop policy if exists therapist_pay_payments_insert on public.therapist_pay_payments;
drop policy if exists therapist_pay_payments_update on public.therapist_pay_payments;
drop policy if exists therapist_pay_payments_delete on public.therapist_pay_payments;

create policy therapist_pay_payments_read on public.therapist_pay_payments
  for select using (
    public.is_clinic_admin(clinic_id) or public.hr_can_manage(clinic_id)
  );

create policy therapist_pay_payments_insert on public.therapist_pay_payments
  for insert with check (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  );

create policy therapist_pay_payments_update on public.therapist_pay_payments
  for update using (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  )
  with check (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  );

create policy therapist_pay_payments_delete on public.therapist_pay_payments
  for delete using (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  );

-- 3. pay_adjustments: read = admin or hr_can_manage; write = admin or manager for colleagues only (no self-adjustment)
drop policy if exists pay_adjustments_admin on public.pay_adjustments;
drop policy if exists pay_adjustments_read on public.pay_adjustments;
drop policy if exists pay_adjustments_insert on public.pay_adjustments;
drop policy if exists pay_adjustments_update on public.pay_adjustments;
drop policy if exists pay_adjustments_delete on public.pay_adjustments;

create policy pay_adjustments_read on public.pay_adjustments
  for select using (
    public.is_clinic_admin(clinic_id) or public.hr_can_manage(clinic_id)
  );

create policy pay_adjustments_insert on public.pay_adjustments
  for insert with check (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  );

create policy pay_adjustments_update on public.pay_adjustments
  for update using (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  )
  with check (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  );

create policy pay_adjustments_delete on public.pay_adjustments
  for delete using (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_therapist(clinic_id, therapist_id))
  );

-- 4. pay_months, pay_month_lines, pay_audit: read = admin or hr_can_manage
drop policy if exists pay_months_admin_read on public.pay_months;
create policy pay_months_admin_read on public.pay_months
  for select using (public.is_clinic_admin(clinic_id) or public.hr_can_manage(clinic_id));

drop policy if exists pay_month_lines_admin_read on public.pay_month_lines;
create policy pay_month_lines_admin_read on public.pay_month_lines
  for select using (public.is_clinic_admin(clinic_id) or public.hr_can_manage(clinic_id));

drop policy if exists pay_audit_admin_read on public.pay_audit;
create policy pay_audit_admin_read on public.pay_audit
  for select using (public.is_clinic_admin(clinic_id) or public.hr_can_manage(clinic_id));
