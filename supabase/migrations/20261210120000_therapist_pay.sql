-- Therapist pay (plan 2026-12-10, part 3). Not payroll: rules that say how each therapist is paid, and the
-- payments recorded against a month's earnings. Private: an admin reads and writes every row of the clinic;
-- a therapist reads only the rows of their own therapist profile (therapists.user_id = their login); nobody else.
create table public.therapist_pay_rules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  therapist_id uuid not null references public.therapists (id) on delete cascade,
  -- Always the 1st of a month: a change applies from then, never part-way through a month.
  effective_from date not null check (extract(day from effective_from) = 1),
  monthly_salary_paise bigint null check (monthly_salary_paise is null or monthly_salary_paise >= 0),
  -- { clinic|home|ward: {kind:'covered'} | {kind:'percent', basis:'clinic_share'|'post_tax', pct} | {kind:'per_visit', amountPaise} }
  components jsonb not null default '{}'::jsonb check (jsonb_typeof(components) = 'object'),
  deleted boolean not null default false,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
-- One live rule per therapist and start month (a removed one may be started again).
create unique index therapist_pay_rules_one_per_month on public.therapist_pay_rules (therapist_id, effective_from) where not deleted;
create index therapist_pay_rules_clinic_updated_idx on public.therapist_pay_rules (clinic_id, updated_at);

create table public.therapist_pay_payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  therapist_id uuid not null references public.therapists (id) on delete cascade,
  year int not null,
  month int not null check (month between 1 and 12),
  amount_paise bigint not null check (amount_paise > 0),
  paid_date date,
  notes text,
  deleted boolean not null default false,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
create index therapist_pay_payments_clinic_period_idx on public.therapist_pay_payments (clinic_id, year, month);
create index therapist_pay_payments_clinic_updated_idx on public.therapist_pay_payments (clinic_id, updated_at);

create trigger therapist_pay_rules_updated before insert or update on public.therapist_pay_rules
  for each row execute function public.set_updated_at();
create trigger therapist_pay_payments_updated before insert or update on public.therapist_pay_payments
  for each row execute function public.set_updated_at();

alter table public.therapist_pay_rules enable row level security;
alter table public.therapist_pay_payments enable row level security;

create policy therapist_pay_rules_admin on public.therapist_pay_rules
  for all using (is_clinic_admin(clinic_id)) with check (is_clinic_admin(clinic_id));
create policy therapist_pay_rules_own_read on public.therapist_pay_rules
  for select using (
    is_clinic_member(clinic_id)
    and exists (select 1 from public.therapists t where t.id = therapist_id and t.user_id = auth.uid())
  );
create policy therapist_pay_payments_admin on public.therapist_pay_payments
  for all using (is_clinic_admin(clinic_id)) with check (is_clinic_admin(clinic_id));
create policy therapist_pay_payments_own_read on public.therapist_pay_payments
  for select using (
    is_clinic_member(clinic_id)
    and exists (select 1 from public.therapists t where t.id = therapist_id and t.user_id = auth.uid())
  );

alter publication supabase_realtime add table public.therapist_pay_rules;
alter publication supabase_realtime add table public.therapist_pay_payments;

create trigger therapist_pay_rules_tombstone after delete on public.therapist_pay_rules
  for each row execute function public.record_sync_tombstone();
create trigger therapist_pay_payments_tombstone after delete on public.therapist_pay_payments
  for each row execute function public.record_sync_tombstone();
