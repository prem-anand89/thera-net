-- Early access: which clinics see features still being tested (Sports, Exercises, Inpatient; the list is in
-- src/domain/earlyAccess.ts). Replaces the clinic-name checks in the app. Given only by running SQL here.

alter table public.clinics
  add column if not exists early_access boolean not null default false;
comment on column public.clinics.early_access is
  'Sees features still being tested. Changed only by SQL on the database; saves from the app keep the stored value.';

-- Anyone signed in keeps the stored value. It does not raise an error: the app saves the whole clinic row, so an older
-- app version would send this column back and its settings saves would fail.
create or replace function public.clinics_keep_early_access()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if current_user in ('authenticated', 'anon') or auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.early_access := false;
    else
      new.early_access := old.early_access;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_clinics_keep_early_access on public.clinics;
create trigger trg_clinics_keep_early_access
  before insert or update on public.clinics
  for each row execute function public.clinics_keep_early_access();

-- One-off: the three clinics testing now (Beyond Mechanics and Physio Clinic are the two curator clinics). Not a runtime
-- check. Not matched by name alone: an unrelated clinic is also called "Physio clinic".
do $$
declare
  n int;
begin
  update public.clinics
     set early_access = true
   where starter_curator or lower(btrim(name)) = 'neoflex physiotherapy & sports fitness';
  get diagnostics n = row_count;
  -- A fresh database has none of them; more than three means a clinic was matched by mistake.
  if n > 3 then
    raise exception 'early_access: expected at most 3 clinics, matched %', n;
  end if;
end;
$$;
