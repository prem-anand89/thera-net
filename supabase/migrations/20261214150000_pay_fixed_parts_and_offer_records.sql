-- Salary split and CTC as offered (HR Phase 2c, part D).
-- 1. therapist_pay_rules.fixed_parts: an optional split of the monthly salary into named parts
--    [{ "label": text, "amountPaise": int }], at most 8, adding up exactly to monthly_salary_paise. Display only: it
--    changes no figure. The locked snapshot already stores the salary earnings line as written, so a later plan change
--    never rewrites a locked slip.
-- 2. team_offer_records: the annual CTC a person was offered. Admin-only, server-only, never synced to a device and
--    never calculated with. A separate table (not a column on therapists) because therapists syncs to every device.

alter table public.therapist_pay_rules add column if not exists fixed_parts jsonb null;

create or replace function public.therapist_pay_rules_check_parts()
returns trigger language plpgsql set search_path = public as $$
declare
  v_sum bigint := 0;
  v_part jsonb;
begin
  if new.fixed_parts is null then
    return new;
  end if;
  if jsonb_typeof(new.fixed_parts) <> 'array' or jsonb_array_length(new.fixed_parts) not between 1 and 8 then
    raise exception 'fixed_parts must be a list of 1 to 8 parts' using errcode = '22023';
  end if;
  for v_part in select * from jsonb_array_elements(new.fixed_parts) loop
    if coalesce(btrim(v_part->>'label'), '') = '' or (v_part->>'amountPaise') is null
       or (v_part->>'amountPaise')::bigint < 0 then
      raise exception 'each salary part needs a name and an amount' using errcode = '22023';
    end if;
    v_sum := v_sum + (v_part->>'amountPaise')::bigint;
  end loop;
  if new.monthly_salary_paise is null or v_sum <> new.monthly_salary_paise then
    raise exception 'salary parts must add up to the monthly salary' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists therapist_pay_rules_check_parts on public.therapist_pay_rules;
create trigger therapist_pay_rules_check_parts before insert or update on public.therapist_pay_rules
  for each row execute function public.therapist_pay_rules_check_parts();

create table if not exists public.team_offer_records (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  therapist_id uuid references public.therapists (id) on delete cascade,
  staff_id uuid references public.clinic_staff (id) on delete cascade,
  annual_ctc_paise bigint not null check (annual_ctc_paise > 0),
  offered_on date,
  note text,
  created_by uuid references auth.users (id),
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now(),
  check ((therapist_id is not null) <> (staff_id is not null))
);
create unique index if not exists team_offer_records_therapist_uniq on public.team_offer_records (therapist_id) where therapist_id is not null;
create unique index if not exists team_offer_records_staff_uniq on public.team_offer_records (staff_id) where staff_id is not null;

alter table public.team_offer_records enable row level security;
drop policy if exists team_offer_records_admin on public.team_offer_records;
create policy team_offer_records_admin on public.team_offer_records
  for all to authenticated
  using (public.is_clinic_admin(clinic_id))
  with check (public.is_clinic_admin(clinic_id));
grant select, insert, update, delete on public.team_offer_records to authenticated;

drop trigger if exists team_offer_records_updated on public.team_offer_records;
create trigger team_offer_records_updated before insert or update on public.team_offer_records
  for each row execute function public.set_updated_at();
