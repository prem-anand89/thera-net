-- HR Phase 1 (Step 1E): Manager server-side operational parity + Clinic+ HR tier enforcement.
--
-- 1. Decouples `is_non_clinical_member` from `is_front_desk` and updates `is_hep_staff` to use
--    `is_non_clinical_member` so pure Ops Managers are blocked from HEP while Clinical Managers
--    (active linked `therapists` row) retain clinical notes and HEP access.
-- 2. Widens `is_front_desk` to include `'manager'`, granting Managers operational parity across
--    appointments, bookings, shifts, working hours, closed dates, visit items/credits, and
--    feedback requests (even when `clinics.hr_enabled` is off).
-- 3. Updates the four live invoice RPCs (`issue_invoice`, `amend_invoice`, `void_invoice`,
--    `update_invoice_clinical_details`) explicitly to allow `'manager'` alongside `'admin'` and
--    `'front_desk'`.
-- 4. Adds `clinic_has_hr_tier` (respecting `tier_enforcement_enabled()`) into `hr_can_manage` and
--    `hr_assert_admin` so Clinic+ tier gating is enforced server-side.
--
-- Idempotent: safe to re-run.

-- ---------------------------------------------------------------------------
-- 1. Clinical vs non-clinical membership (no circular dependency on is_front_desk)
-- ---------------------------------------------------------------------------
create or replace function public.is_non_clinical_member(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_members cm
    where cm.clinic_id = p_clinic
      and cm.user_id = auth.uid()
      and (
        cm.role = 'front_desk'
        or (
          cm.role = 'manager'
          and not exists (
            select 1 from public.therapists t
            where t.clinic_id = p_clinic
              and t.user_id = auth.uid()
              and coalesce(t.active, true)
          )
        )
      )
  );
$$;

create or replace function public.is_hep_staff(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_clinic_member(p_clinic) and not public.is_non_clinical_member(p_clinic);
$$;

grant execute on function public.is_non_clinical_member(uuid) to authenticated;
revoke all on function public.is_hep_staff(uuid) from public, anon;
grant execute on function public.is_hep_staff(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Operational front-desk parity for Managers across bookings, shifts, visits & feedback
-- ---------------------------------------------------------------------------
create or replace function public.is_front_desk(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_members
    where clinic_id = p_clinic and user_id = auth.uid() and role in ('front_desk', 'manager')
  );
$$;

drop policy if exists feedback_requests_insert on public.feedback_requests;
create policy feedback_requests_insert on public.feedback_requests
  for insert with check (
    public.is_clinic_admin(clinic_id)
    or public.is_front_desk(clinic_id)
    or public.is_own_therapist(clinic_id, therapist_id)
  );

drop policy if exists feedback_requests_update on public.feedback_requests;
create policy feedback_requests_update on public.feedback_requests
  for update using (
    public.is_clinic_admin(clinic_id)
    or public.is_front_desk(clinic_id)
    or public.is_own_therapist(clinic_id, therapist_id)
  );

-- ---------------------------------------------------------------------------
-- 3. Server-side Clinic+ tier gate for HR (`hr_can_manage` & `hr_assert_admin`)
-- ---------------------------------------------------------------------------
create or replace function public.clinic_has_hr_tier(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (not public.tier_enforcement_enabled())
     or exists (
       select 1 from public.clinic_plans cp
       where cp.clinic_id = p_clinic
         and cp.plan_tier = 'clinic_plus'
         and coalesce(cp.status, 'active') = 'active'
     );
$$;

grant execute on function public.clinic_has_hr_tier(uuid) to authenticated;

create or replace function public.hr_can_manage(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.is_clinic_admin(p_clinic) or public.is_manager(p_clinic))
     and public.clinic_has_hr_tier(p_clinic)
     and coalesce((select c.hr_enabled from public.clinics c where c.id = p_clinic), false);
$$;

create or replace function public.hr_assert_admin(p_clinic uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_clinic is null
     or not public.is_clinic_admin(p_clinic)
     or not public.clinic_has_hr_tier(p_clinic)
     or not coalesce((select c.hr_enabled from public.clinics c where c.id = p_clinic), false) then
    raise exception 'Only a clinic admin can do this' using errcode = '42501';
  end if;
end $$;

grant execute on function public.hr_can_manage(uuid) to authenticated;
revoke execute on function public.hr_assert_admin(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Invoice RPCs: allow 'manager' alongside 'admin' and 'front_desk'
--    Explicit definitions matching the latest bodies in:
--      - 20261109120000_separate_department_money.sql (issue_invoice, amend_invoice)
--      - 20261005110000_void_invoice.sql (void_invoice)
--      - 20260827000004_invoice_clinical_edit.sql (update_invoice_clinical_details)
-- ---------------------------------------------------------------------------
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

    if v_plan_tier = 'lite' then
      raise exception 'invoicing is not included in the Lite plan -- upgrade to Solo or above';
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

create or replace function public.amend_invoice(
  p_original_invoice_id uuid,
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
  v_billing_enabled boolean;
  v_invoicing_access text;
  v_caller_role text;
  v_invoice public.invoices;
  v_stamped int;
  v_original_clinic_id uuid;
  v_original_patient uuid;
  v_original_dept text;
begin
  if not is_clinic_member(p_clinic_id) then
    raise exception 'not a member of this clinic';
  end if;

  select clinic_id into v_original_clinic_id from invoices where id = p_original_invoice_id;
  if v_original_clinic_id is null or v_original_clinic_id <> p_clinic_id then
    raise exception 'original invoice not found for this clinic';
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

  -- Read before the visits are re-pointed: who the bill being amended was for and which department it belongs to.
  select
    patient_id,
    case
      when admission_id is not null or location = 'ward' then 'ward'
      when location = 'home' then 'home'
      else 'clinic'
    end
    into v_original_patient, v_original_dept
    from visits
   where invoice_id = p_original_invoice_id and clinic_id = p_clinic_id and not deleted
   limit 1;

  if v_original_dept is null then
    select
      case
        when clinical_snapshot ->> 'placeOfService' in ('ward', 'home') then clinical_snapshot ->> 'placeOfService'
        else 'clinic'
      end
      into v_original_dept
      from invoices
     where id = p_original_invoice_id and clinic_id = p_clinic_id;
  end if;

  if v_original_dept = 'ward' then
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
    total_paise, payment_mode, therapist_id, supersedes_invoice_id, clinical_snapshot
  ) values (
    p_clinic_id,
    v_effective_prefix || '/' || p_fy_label || '/' || lpad(v_seq::text, 4, '0'),
    p_fy_label, v_seq, p_patient_snapshot, p_line_items,
    p_total_paise, p_payment_mode, p_therapist_id, p_original_invoice_id, p_clinical_snapshot
  ) returning * into v_invoice;

  perform set_config('app.allow_invoice_amendment', 'true', true);
  update visits
  set invoice_id = v_invoice.id
  where id = any (p_visit_ids)
    and clinic_id = p_clinic_id
    and (invoice_id is null or invoice_id = p_original_invoice_id)
    and not deleted;
  get diagnostics v_stamped = row_count;
  if v_stamped <> coalesce(array_length(p_visit_ids, 1), 0) then
    raise exception 'one or more visits are missing, deleted, or invoiced elsewhere';
  end if;

  perform public.check_invoice_matches_visits(
    p_clinic_id, p_visit_ids, p_total_paise, p_line_items, p_patient_snapshot, v_original_patient, v_original_dept
  );

  return v_invoice;
end $function$;

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_clinic_id uuid;
  v_billing_enabled boolean;
  v_caller_role text;
  v_status text;
  v_row_id uuid;
begin
  select clinic_id into v_clinic_id from invoices where id = p_invoice_id;
  if v_clinic_id is null then
    raise exception 'invoice not found';
  end if;
  if not is_clinic_member(v_clinic_id) then
    raise exception 'not a member of this clinic';
  end if;

  if not coalesce(
    (select entitled from clinic_entitlements
     where clinic_id = v_clinic_id and module_key = 'invoicing'),
    true
  ) then
    raise exception 'clinic is not entitled to invoicing';
  end if;
  select billing_enabled into v_billing_enabled from clinics where id = v_clinic_id;
  if not v_billing_enabled then
    raise exception 'billing is turned off for this clinic';
  end if;

  select role into v_caller_role from clinic_members
    where clinic_id = v_clinic_id and user_id = auth.uid();
  if v_caller_role is null or v_caller_role not in ('admin', 'front_desk', 'manager') then
    raise exception 'only front desk, a manager, or an admin can void invoices';
  end if;

  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'a reason is required to void an invoice';
  end if;
  if exists (select 1 from invoices where supersedes_invoice_id = p_invoice_id) then
    raise exception 'this invoice was amended; void the latest version instead';
  end if;
  select status into v_status from invoice_payments where invoice_id = p_invoice_id;
  if v_status = 'void' then
    raise exception 'this invoice is already void';
  end if;

  perform set_config('app.allow_invoice_void', 'true', true);
  perform set_config('app.allow_invoice_amendment', 'true', true);

  insert into invoice_payments (clinic_id, invoice_id, status, paid_at, void_reason, voided_at)
  values (v_clinic_id, p_invoice_id, 'void', null, btrim(p_reason), now())
  on conflict (invoice_id) do update
    set status = 'void', paid_at = null,
        void_reason = excluded.void_reason, voided_at = excluded.voided_at
  returning id into v_row_id;

  update visits set invoice_id = null
  where invoice_id = p_invoice_id and clinic_id = v_clinic_id;

  return v_row_id;
end $$;

revoke execute on function public.void_invoice(uuid, text) from public, anon;
grant execute on function public.void_invoice(uuid, text) to authenticated;

create or replace function public.update_invoice_clinical_details(
  p_invoice_id uuid,
  p_clinic_id uuid,
  p_clinical_snapshot jsonb
)
 returns invoices
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_invoicing_access text;
  v_caller_role text;
  v_invoice public.invoices;
begin
  if not is_clinic_member(p_clinic_id) then
    raise exception 'not a member of this clinic';
  end if;

  select invoicing_access into v_invoicing_access from clinics where id = p_clinic_id;

  if v_invoicing_access = 'billing_staff' then
    select role into v_caller_role from clinic_members
      where clinic_id = p_clinic_id and user_id = auth.uid();
    if v_caller_role not in ('admin', 'front_desk', 'manager') then
      raise exception 'only front desk, a manager, or an admin can edit invoice details at this clinic';
    end if;
  end if;

  perform set_config('app.allow_invoice_clinical_edit', 'true', true);
  update invoices
  set clinical_snapshot = p_clinical_snapshot
  where id = p_invoice_id and clinic_id = p_clinic_id
  returning * into v_invoice;

  if v_invoice.id is null then
    raise exception 'invoice not found for this clinic';
  end if;

  return v_invoice;
end $function$;

revoke execute on function public.update_invoice_clinical_details(uuid, uuid, jsonb) from anon;
