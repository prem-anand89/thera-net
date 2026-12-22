-- HR Phase 1.5:
-- 1. therapists.joined_date (for onboarding, Phase 2a leave proration, and Phase 3 utilisation).
-- 2. Server-only public.clinic_staff (non-clinical support roster + weekly shift_schedule jsonb).
-- 3. Widen clinic_expenses.category with 'staff_salaries' (strictly Admin-only in RLS).
-- 4. Server-only public.clinic_recurring_expenses + SECURITY DEFINER public.post_recurring_expenses RPC.
-- 5. Versioned statutory defaults (default_pt_paise, default_tds_pct) on public.therapist_pay_rules.
--
-- Idempotent: safe to re-run. Never adds HR/payroll/expense tables to realtime or sync outbox (Invariant P1).

alter table public.therapists
  add column if not exists joined_date date;

-- Non-clinical staff roster (Clinic+ HR, server-only; never in therapists or clinical seat caps).
create table if not exists public.clinic_staff (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references public.clinics(id) on delete cascade,
  user_id        uuid references auth.users(id) on delete set null,
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  role_kind      text not null check (role_kind in ('front_desk', 'manager', 'housekeeping', 'attendant', 'other')),
  phone          text,
  joined_date    date,
  shift_schedule jsonb not null default '{}'::jsonb check (jsonb_typeof(shift_schedule) = 'object'),
  active         boolean not null default true,
  deleted        boolean not null default false,
  created_by     uuid references auth.users(id),
  updated_by     uuid references auth.users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists clinic_staff_clinic_active_idx
  on public.clinic_staff (clinic_id, active)
  where not deleted;

create unique index if not exists clinic_staff_clinic_user_uniq
  on public.clinic_staff (clinic_id, user_id)
  where not deleted and user_id is not null;

create or replace function public.is_own_staff(p_clinic uuid, p_staff uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_staff s
    where s.id = p_staff
      and s.clinic_id = p_clinic
      and s.user_id = auth.uid()
      and not s.deleted
  );
$$;

revoke all on function public.is_own_staff(uuid, uuid) from public;
revoke all on function public.is_own_staff(uuid, uuid) from anon;
grant execute on function public.is_own_staff(uuid, uuid) to authenticated;

create or replace function public.clinic_staff_before_write()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.clinic_id <> old.clinic_id then
    raise exception 'A staff record cannot move to another clinic' using errcode = '23514';
  end if;
  -- A signed-in non-admin may not re-link a login. System paths (auth.uid() is null: dashboard / service role user
  -- deletion, FK set-null, clinic_members cleanup trigger) must still be able to clear it.
  if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id and auth.uid() is not null
     and not public.is_clinic_admin(new.clinic_id) then
    raise exception 'Only clinic admins can change staff login links' using errcode = '42501';
  end if;
  -- Enforce membership only when inserting or assigning a new non-null user_id,
  -- so editing or soft-deleting a row whose login was revoked never bricks the row.
  if new.user_id is not null and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id) and not exists (
    select 1 from public.clinic_members cm
    where cm.clinic_id = new.clinic_id and cm.user_id = new.user_id
  ) then
    raise exception 'Linked login must belong to this clinic' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;

-- Automatically unlink clinic_staff.user_id when a login is revoked from clinic_members.
create or replace function public.unlink_clinic_staff_on_member_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.clinic_staff
     set user_id = null,
         updated_at = now()
   where clinic_id = old.clinic_id
     and user_id = old.user_id;
  return old;
end $$;

drop trigger if exists clinic_members_unlink_staff on public.clinic_members;
create trigger clinic_members_unlink_staff
  after delete on public.clinic_members
  for each row execute function public.unlink_clinic_staff_on_member_delete();

drop trigger if exists clinic_staff_actor on public.clinic_staff;
create trigger clinic_staff_actor
  before insert or update on public.clinic_staff
  for each row execute function public.clinic_staff_before_write();

alter table public.clinic_staff enable row level security;

drop policy if exists clinic_staff_select on public.clinic_staff;
create policy clinic_staff_select on public.clinic_staff
  for select using (public.hr_can_manage(clinic_id));

drop policy if exists clinic_staff_insert on public.clinic_staff;
create policy clinic_staff_insert on public.clinic_staff
  for insert with check (
    public.hr_can_manage(clinic_id)
    and (user_id is null or public.is_clinic_admin(clinic_id))
  );

drop policy if exists clinic_staff_update on public.clinic_staff;
create policy clinic_staff_update on public.clinic_staff
  for update using (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_staff(clinic_id, id))
  )
  with check (
    public.is_clinic_admin(clinic_id)
    or (public.hr_can_manage(clinic_id) and not public.is_own_staff(clinic_id, id))
  );

-- Recurring monthly expense templates (operating categories only; equipment is never auto-recurring).
create table if not exists public.clinic_recurring_expenses (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics(id) on delete cascade,
  staff_id     uuid references public.clinic_staff(id) on delete set null,
  category     text not null check (
    category in ('rent', 'utilities', 'supplies', 'marketing', 'software', 'maintenance', 'housekeeping', 'staff_salaries', 'other')
  ),
  amount_paise bigint not null check (amount_paise > 0),
  vendor       text,
  payment_mode text check (
    payment_mode is null or payment_mode in ('bank', 'upi', 'cash', 'card', 'cheque', 'other')
  ),
  note         text,
  day_of_month smallint not null default 1 check (day_of_month between 1 and 31),
  starts_from  date not null check (extract(day from starts_from) = 1), -- filled by trigger (clinic time zone) when omitted
  active       boolean not null default true,
  deleted      boolean not null default false,
  created_by   uuid references auth.users(id),
  updated_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists clinic_recurring_expenses_clinic_idx
  on public.clinic_recurring_expenses (clinic_id)
  where not deleted;

-- Recurring templates: same-clinic staff link, and starts_from defaults to the first of the clinic's current month.
create or replace function public.clinic_recurring_before_write()
returns trigger language plpgsql set search_path = public as $$
declare
  v_tz text;
begin
  if new.staff_id is not null and not exists (
    select 1 from public.clinic_staff s
    where s.id = new.staff_id and s.clinic_id = new.clinic_id
  ) then
    raise exception 'Staff record does not belong to this clinic' using errcode = '23514';
  end if;
  if new.starts_from is null then
    select coalesce(c.timezone, 'Asia/Kolkata') into v_tz from public.clinics c where c.id = new.clinic_id;
    new.starts_from := date_trunc('month', (now() at time zone coalesce(v_tz, 'Asia/Kolkata'))::date)::date;
  end if;
  return new;
end $$;

-- Posted expenses: same-clinic staff and recurring-template links. (Separate function: the two tables have
-- different columns, and PL/pgSQL fails on a NEW field the table does not have, even behind an AND.)
create or replace function public.clinic_expense_links_same_clinic()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.staff_id is not null and not exists (
    select 1 from public.clinic_staff s
    where s.id = new.staff_id and s.clinic_id = new.clinic_id
  ) then
    raise exception 'Staff record does not belong to this clinic' using errcode = '23514';
  end if;
  if new.recurring_id is not null and not exists (
    select 1 from public.clinic_recurring_expenses r
    where r.id = new.recurring_id and r.clinic_id = new.clinic_id
  ) then
    raise exception 'Recurring template does not belong to this clinic' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists clinic_recurring_expenses_actor on public.clinic_recurring_expenses;
create trigger clinic_recurring_expenses_actor
  before insert or update on public.clinic_recurring_expenses
  for each row execute function public.clinic_expenses_stamp_actor();

drop trigger if exists clinic_recurring_expenses_same_clinic on public.clinic_recurring_expenses;
create trigger clinic_recurring_expenses_same_clinic
  before insert or update on public.clinic_recurring_expenses
  for each row execute function public.clinic_recurring_before_write();

alter table public.clinic_recurring_expenses enable row level security;

-- Privacy rule: 'staff_salaries' is strictly Admin-only; other operating categories allow hr_can_manage.
drop policy if exists clinic_recurring_expenses_select on public.clinic_recurring_expenses;
create policy clinic_recurring_expenses_select on public.clinic_recurring_expenses
  for select using (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  );

drop policy if exists clinic_recurring_expenses_insert on public.clinic_recurring_expenses;
create policy clinic_recurring_expenses_insert on public.clinic_recurring_expenses
  for insert with check (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  );

drop policy if exists clinic_recurring_expenses_update on public.clinic_recurring_expenses;
create policy clinic_recurring_expenses_update on public.clinic_recurring_expenses
  for update using (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  )
  with check (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  );

-- Widen clinic_expenses with 'staff_salaries', link columns, same-clinic check, and Admin-only RLS on 'staff_salaries'.
alter table public.clinic_expenses
  drop constraint if exists clinic_expenses_category_check;

alter table public.clinic_expenses
  add constraint clinic_expenses_category_check check (
    category in ('rent', 'utilities', 'supplies', 'equipment', 'marketing', 'software', 'maintenance', 'housekeeping', 'staff_salaries', 'other')
  );

alter table public.clinic_expenses
  add column if not exists recurring_id uuid references public.clinic_recurring_expenses(id) on delete set null,
  add column if not exists recurring_month text check (recurring_month is null or recurring_month ~ '^\d{4}-\d{2}$'),
  add column if not exists staff_id uuid references public.clinic_staff(id) on delete set null;

create unique index if not exists clinic_expenses_recurring_month_uniq
  on public.clinic_expenses (clinic_id, recurring_id, recurring_month)
  where not deleted and recurring_id is not null and recurring_month is not null;

drop trigger if exists clinic_expenses_same_clinic on public.clinic_expenses;
create trigger clinic_expenses_same_clinic
  before insert or update on public.clinic_expenses
  for each row execute function public.clinic_expense_links_same_clinic();

drop policy if exists clinic_expenses_select on public.clinic_expenses;
create policy clinic_expenses_select on public.clinic_expenses
  for select using (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  );

drop policy if exists clinic_expenses_insert on public.clinic_expenses;
create policy clinic_expenses_insert on public.clinic_expenses
  for insert with check (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  );

drop policy if exists clinic_expenses_update on public.clinic_expenses;
create policy clinic_expenses_update on public.clinic_expenses
  for update using (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  )
  with check (
    public.hr_can_manage(clinic_id)
    and (category <> 'staff_salaries' or public.is_clinic_admin(clinic_id))
  );

-- Atomic, idempotent SECURITY DEFINER RPC to post due recurring templates for a month
-- (supports optional per-template amount overrides for "Pick & edit" variable bills).
create or replace function public.post_recurring_expenses(
  p_clinic uuid,
  p_year int,
  p_month int,
  p_template_ids uuid[] default null,
  p_overrides jsonb default '{}'::jsonb
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean;
  v_tz text;
  v_today date;
  v_month_start date;
  v_last_day int;
  v_ym text;
  v_inserted int := 0;
  v_k text;
  v_v jsonb;
begin
  perform public.hr_assert_manage(p_clinic);
  if p_year < 2000 or p_year > 2100 or p_month < 1 or p_month > 12 then
    raise exception 'Invalid target month' using errcode = '22023';
  end if;
  if p_overrides is null or jsonb_typeof(p_overrides) <> 'object' then
    raise exception 'Overrides must be a JSON object' using errcode = '22023';
  end if;
  for v_k, v_v in select key, value from jsonb_each(p_overrides) loop
    if jsonb_typeof(v_v) <> 'number' or v_v::text !~ '^[0-9]{1,15}$' or (v_v::text)::bigint <= 0 then
      raise exception 'Override amount must be a positive whole number (paise)' using errcode = '22023';
    end if;
  end loop;

  select coalesce(c.timezone, 'Asia/Kolkata') into v_tz
  from public.clinics c
  where c.id = p_clinic;

  v_today := (now() at time zone coalesce(v_tz, 'Asia/Kolkata'))::date;
  v_month_start := make_date(p_year, p_month, 1);
  if v_month_start > date_trunc('month', v_today)::date then
    raise exception 'Cannot post recurring expenses for a future month' using errcode = '22023';
  end if;

  v_is_admin := public.is_clinic_admin(p_clinic);
  v_last_day := extract(day from (v_month_start + interval '1 month - 1 day'))::int;
  v_ym := to_char(v_month_start, 'YYYY-MM');

  with posted as (
    insert into public.clinic_expenses (
      clinic_id,
      expense_date,
      category,
      amount_paise,
      vendor,
      payment_mode,
      note,
      recurring_id,
      recurring_month,
      staff_id
    )
    select
      r.clinic_id,
      make_date(p_year, p_month, least(greatest(r.day_of_month::int, 1), v_last_day)),
      r.category,
      case
        when p_overrides ? r.id::text then (p_overrides ->> r.id::text)::bigint
        else r.amount_paise
      end,
      coalesce(s.name, r.vendor),
      r.payment_mode,
      r.note,
      r.id,
      v_ym,
      r.staff_id
    from public.clinic_recurring_expenses r
    left join public.clinic_staff s on s.id = r.staff_id and not s.deleted
    where r.clinic_id = p_clinic
      and r.active
      and not r.deleted
      and r.starts_from <= v_month_start
      and (r.category <> 'staff_salaries' or v_is_admin)
      and (p_template_ids is null or r.id = any(p_template_ids))
    on conflict (clinic_id, recurring_id, recurring_month)
      where not deleted and recurring_id is not null and recurring_month is not null
      do nothing
    returning 1
  )
  select count(*)::int into v_inserted from posted;

  return v_inserted;
end $$;

revoke all on function public.post_recurring_expenses(uuid, int, int, uuid[], jsonb) from public;
revoke all on function public.post_recurring_expenses(uuid, int, int, uuid[], jsonb) from anon;
grant execute on function public.post_recurring_expenses(uuid, int, int, uuid[], jsonb) to authenticated;

-- Protect shift_templates from removal while referenced by active non-clinical clinic_staff schedules.
-- Body = the live soft-delete version (20261011124500: removed_at, security definer) plus the staff-usage check.
create or replace function public.delete_shift_template(
  p_template_id uuid
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_clinic_id uuid;
  v_active_usage integer;
  v_staff_usage integer;
begin
  select clinic_id into v_clinic_id from shift_templates where id = p_template_id and removed_at is null;
  if not found then raise exception 'Shift template not found.'; end if;
  if not (is_clinic_admin(v_clinic_id) or is_front_desk(v_clinic_id)) then
    raise exception 'Not authorized.';
  end if;

  select count(*) into v_active_usage
  from therapist_shift_assignments
  where shift_template_id = p_template_id and status in ('approved', 'pending');

  if v_active_usage > 0 then
    raise exception 'Cannot delete template that is currently assigned to staff. Deactivate it or unassign staff first.';
  end if;

  select count(*) into v_staff_usage
  from public.clinic_staff s
  where s.clinic_id = v_clinic_id
    and s.active
    and not s.deleted
    and exists (
      select 1
      from jsonb_each(s.shift_schedule) as day_entry(day_key, day_val)
      where day_val ->> 'kind' = 'template'
        and day_val ->> 'templateId' = p_template_id::text
    );

  if v_staff_usage > 0 then
    raise exception 'Cannot delete template that is assigned to support staff. Unassign them first.';
  end if;

  delete from therapist_shift_assignments where shift_template_id = p_template_id;
  update shift_templates
     set active = false,
         removed_at = now(),
         updated_at = now()
   where id = p_template_id;
end $$;

revoke all on function public.delete_shift_template(uuid) from public;
revoke all on function public.delete_shift_template(uuid) from anon;
grant execute on function public.delete_shift_template(uuid) to authenticated;

-- Versioned statutory deduction defaults on therapist_pay_rules (versioned per effective_from row).
alter table public.therapist_pay_rules
  add column if not exists default_pt_paise bigint null check (default_pt_paise is null or default_pt_paise >= 0),
  add column if not exists default_tds_pct numeric(5,2) null check (default_tds_pct is null or (default_tds_pct >= 0 and default_tds_pct <= 100));

