-- ---------------------------------------------------------------------------
-- R1: "Word of mouth" can point at the patient who referred this one.
--
-- * patients.referred_by_patient_id: the referring patient (same clinic only).
--   ON DELETE SET NULL covers a hard delete; soft deletes (deleted_at) keep the
--   link and the app shows the referrer as archived.
-- * Same-clinic rule in the database: RLS alone would let a forged id link
--   across clinics. A composite FK is not used because ON DELETE SET NULL on
--   (clinic_id, referred_by_patient_id) would try to null the NOT NULL clinic_id.
-- * No self-referral.
-- * referring_source_catalog.is_patient_referral: a per-row flag instead of
--   matching the name "Word of mouth", which an admin can rename (same reason
--   no_return_reason_catalog has is_closed). Backfilled for existing rows; a
--   BEFORE INSERT trigger sets it for any new "Word of mouth" row, so every
--   seeding path (create_clinic_with_admin and the onboarding RPCs) is covered
--   without redefining those functions.
-- ---------------------------------------------------------------------------
alter table public.patients
  add column referred_by_patient_id uuid references public.patients (id) on delete set null;

alter table public.patients
  add constraint patients_no_self_referral
  check (referred_by_patient_id is null or referred_by_patient_id <> id);

create index idx_patients_referred_by_patient
  on public.patients (clinic_id, referred_by_patient_id)
  where referred_by_patient_id is not null;

create or replace function public.patients_check_referrer_clinic()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.referred_by_patient_id is not null
     and not exists (
       select 1 from public.patients r
       where r.id = new.referred_by_patient_id and r.clinic_id = new.clinic_id
     ) then
    raise exception 'referring patient must belong to the same clinic'
      using errcode = '23514';
  end if;
  return new;
end $$;

create trigger patients_referrer_same_clinic
  before insert or update of referred_by_patient_id, clinic_id on public.patients
  for each row execute function public.patients_check_referrer_clinic();

alter table public.referring_source_catalog
  add column is_patient_referral boolean not null default false;

update public.referring_source_catalog
   set is_patient_referral = true
 where lower(btrim(name)) = 'word of mouth';

create or replace function public.referring_source_flag_patient_referral()
returns trigger
language plpgsql
as $$
begin
  if lower(btrim(new.name)) = 'word of mouth' then
    new.is_patient_referral := true;
  end if;
  return new;
end $$;

create trigger referring_source_catalog_patient_referral
  before insert on public.referring_source_catalog
  for each row execute function public.referring_source_flag_patient_referral();
