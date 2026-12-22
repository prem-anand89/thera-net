-- HR Phase 1 (Step 1C): server-only `clinic_expenses` table for Clinic+ HR & Expenses.
--
-- * Never synced to Dexie, never in realtime publication, never in backup export (Invariant P1).
-- * Gated strictly by `hr_can_manage(clinic_id)` (admin or manager while `clinics.hr_enabled = true`).
-- * Equipment purchases are derived from `category = 'equipment'` (no duplicate class column).
-- * No receipt photos in Phase 1.
-- * Idempotent: safe to re-run.

create table if not exists public.clinic_expenses (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics(id) on delete cascade,
  expense_date date not null,
  category     text not null check (
    category in ('rent', 'utilities', 'supplies', 'equipment', 'marketing', 'software', 'maintenance', 'housekeeping', 'other')
  ),
  amount_paise bigint not null check (amount_paise > 0),
  vendor       text,
  payment_mode text check (
    payment_mode is null or payment_mode in ('bank', 'upi', 'cash', 'card', 'cheque', 'other')
  ),
  note         text,
  deleted      boolean not null default false,
  created_by   uuid references auth.users(id),
  updated_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists clinic_expenses_clinic_date_idx
  on public.clinic_expenses (clinic_id, expense_date desc)
  where not deleted;

create or replace function public.clinic_expenses_stamp_actor()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.clinic_id <> old.clinic_id then
    raise exception 'An expense cannot move to another clinic' using errcode = '23514';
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

drop trigger if exists clinic_expenses_actor on public.clinic_expenses;
create trigger clinic_expenses_actor
  before insert or update on public.clinic_expenses
  for each row execute function public.clinic_expenses_stamp_actor();

alter table public.clinic_expenses enable row level security;

drop policy if exists clinic_expenses_select on public.clinic_expenses;
create policy clinic_expenses_select on public.clinic_expenses
  for select using (public.hr_can_manage(clinic_id));

drop policy if exists clinic_expenses_insert on public.clinic_expenses;
create policy clinic_expenses_insert on public.clinic_expenses
  for insert with check (public.hr_can_manage(clinic_id));

drop policy if exists clinic_expenses_update on public.clinic_expenses;
create policy clinic_expenses_update on public.clinic_expenses
  for update using (public.hr_can_manage(clinic_id))
  with check (public.hr_can_manage(clinic_id));
