-- Lock the month, and pay adjustments (plan 2026-12-11-payouts-and-therapist-pay.md, step 3).
--
-- * pay_adjustments: a bonus, reimbursement or deduction against one therapist's month. Admin only, server-only (like
--   therapist_pay_rules): never in Dexie, sync or backups.
-- * pay_months: one row per clinic month; status 'locked' freezes the earnings and adjustments, 'open' is a month that
--   was unlocked again (its old lines stay until the next lock so the admin can see what changed).
-- * pay_month_lines: the snapshot, one row per therapist: earnings lines (sent by the app), adjustments (copied here,
--   on the server, from pay_adjustments) and the totals (worked out here; a CHECK holds net = earnings - deductions).
--   Payments are NOT part of the snapshot: they stay writable and are read live, so a payslip can go to "Paid"
--   without unlocking.
-- * pay_audit: who locked or unlocked which month, and why.
-- * lock_pay_month / unlock_pay_month: admin only, security definer. Locking needs a plan with team pay (not Lite or
--   Solo), refuses a future month, an already-locked month and a therapist who is not in the clinic.
-- * A trigger refuses any change to pay_adjustments while its month is locked.
-- Nothing here is written by the client directly except pay_adjustments (admin RLS).

create table public.pay_adjustments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  therapist_id uuid not null references public.therapists (id) on delete cascade,
  year int not null,
  month int not null check (month between 1 and 12),
  -- bonus and reimbursement add to the pay; the rest are deducted.
  kind text not null check (kind in ('bonus', 'reimbursement', 'advance_recovery', 'professional_tax', 'tds', 'loss_of_pay', 'other_deduction')),
  amount_paise bigint not null check (amount_paise > 0),
  note text,
  deleted boolean not null default false,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
create index pay_adjustments_clinic_period_idx on public.pay_adjustments (clinic_id, year, month);

create table public.pay_months (
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  year int not null,
  month int not null check (month between 1 and 12),
  status text not null check (status in ('locked', 'open')),
  locked_at timestamptz,
  locked_by uuid references auth.users (id),
  unlocked_at timestamptz,
  unlocked_by uuid references auth.users (id),
  unlock_reason text,
  primary key (clinic_id, year, month)
);

create table public.pay_month_lines (
  clinic_id uuid not null,
  year int not null,
  month int not null,
  therapist_id uuid not null references public.therapists (id) on delete cascade,
  therapist_name text not null,
  plan_text text,
  visit_counts jsonb not null default '{}'::jsonb,
  earnings jsonb not null default '[]'::jsonb check (jsonb_typeof(earnings) = 'array'),
  adjustments jsonb not null default '[]'::jsonb check (jsonb_typeof(adjustments) = 'array'),
  total_earnings_paise bigint not null,
  total_deductions_paise bigint not null check (total_deductions_paise >= 0),
  net_pay_paise bigint not null,
  primary key (clinic_id, year, month, therapist_id),
  foreign key (clinic_id, year, month) references public.pay_months (clinic_id, year, month) on delete cascade,
  constraint pay_month_lines_net_check check (net_pay_paise = total_earnings_paise - total_deductions_paise)
);

create table public.pay_audit (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  year int not null,
  month int not null,
  action text not null check (action in ('lock', 'unlock')),
  reason text,
  detail jsonb,
  by_user uuid references auth.users (id),
  at timestamptz not null default now()
);
create index pay_audit_clinic_period_idx on public.pay_audit (clinic_id, year, month);

alter table public.pay_adjustments enable row level security;
alter table public.pay_months enable row level security;
alter table public.pay_month_lines enable row level security;
alter table public.pay_audit enable row level security;

create policy pay_adjustments_admin on public.pay_adjustments
  for all using (is_clinic_admin(clinic_id)) with check (is_clinic_admin(clinic_id));
-- The snapshot tables are read by an admin and written only by the two functions below.
create policy pay_months_admin_read on public.pay_months for select using (is_clinic_admin(clinic_id));
create policy pay_month_lines_admin_read on public.pay_month_lines for select using (is_clinic_admin(clinic_id));
create policy pay_audit_admin_read on public.pay_audit for select using (is_clinic_admin(clinic_id));

create trigger pay_adjustments_updated before insert or update on public.pay_adjustments
  for each row execute function public.set_updated_at();
-- Same actor stamp and therapist-in-clinic check as the other pay rows.
create trigger pay_adjustments_actor before insert or update on public.pay_adjustments
  for each row execute function public.therapist_pay_stamp_actor();

-- A locked month's adjustments cannot be added, changed, moved out of the month or deleted.
create or replace function public.pay_adjustments_guard_lock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and exists (
    select 1 from pay_months where clinic_id = old.clinic_id and year = old.year and month = old.month and status = 'locked'
  ) then
    raise exception 'This month is locked; unlock it to change adjustments.' using errcode = '23514';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and exists (
    select 1 from pay_months where clinic_id = new.clinic_id and year = new.year and month = new.month and status = 'locked'
  ) then
    raise exception 'This month is locked; unlock it to change adjustments.' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger pay_adjustments_lock_guard before insert or update or delete on public.pay_adjustments
  for each row execute function public.pay_adjustments_guard_lock();

-- p_lines: [{ therapistId, name, planText, visitCounts, earnings: [ {kind, amountPaise, ...} ] }]. Only the earnings
-- come from the app; adjustments and every total are worked out here.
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
    if v_tier in ('lite', 'solo') then
      raise exception 'Locking a pay month is not included in the % plan; upgrade to Clinic or above.', initcap(v_tier) using errcode = '42501';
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

create or replace function public.unlock_pay_month(p_clinic uuid, p_year int, p_month int, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_clinic_admin(p_clinic) then
    raise exception 'Only a clinic admin can unlock a month.' using errcode = '42501';
  end if;
  -- NULL-safe: a missing reason is refused like a blank one.
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Give a reason for unlocking this month.' using errcode = '22023';
  end if;
  if not exists (select 1 from pay_months where clinic_id = p_clinic and year = p_year and month = p_month and status = 'locked') then
    raise exception 'This month is not locked.' using errcode = '23514';
  end if;
  update pay_months
     set status = 'open', unlocked_at = now(), unlocked_by = auth.uid(), unlock_reason = btrim(p_reason)
   where clinic_id = p_clinic and year = p_year and month = p_month;
  insert into pay_audit (clinic_id, year, month, action, reason, by_user)
  values (p_clinic, p_year, p_month, 'unlock', btrim(p_reason), auth.uid());
end $$;

revoke all on function public.lock_pay_month(uuid, int, int, jsonb) from public;
revoke all on function public.unlock_pay_month(uuid, int, int, text) from public;
grant execute on function public.lock_pay_month(uuid, int, int, jsonb) to authenticated;
grant execute on function public.unlock_pay_month(uuid, int, int, text) to authenticated;
