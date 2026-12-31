-- "Google" and "Social media" among every clinic's referral sources, so an enquiry from there can be recorded as such.
--
-- 1. Added once to each clinic that has no source of that name yet (whatever the capitals; hidden ones count, so a source a
--    clinic hid stays hidden). Nothing already in a clinic's list, or on a patient or enquiry, is changed.
-- 2. New clinics start with them too, through a trigger, so create_clinic_with_admin() stays as it is.
-- "Online" stays: the public booking page uses it.
--
-- Safe to run again, but a clinic that renamed one of them would then get it back.

create or replace function public.seed_google_and_social_sources() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into referring_source_catalog (clinic_id, name, detail_label) values
    (new.id, 'Google', null),
    (new.id, 'Social media', 'Which one (e.g. Instagram, Facebook)')
  on conflict (clinic_id, name) do nothing;
  return new;
end $$;
revoke all on function public.seed_google_and_social_sources() from public, anon, authenticated;

drop trigger if exists clinics_seed_google_and_social_sources on public.clinics;
create trigger clinics_seed_google_and_social_sources
  after insert on public.clinics
  for each row execute function public.seed_google_and_social_sources();

insert into public.referring_source_catalog (clinic_id, name, detail_label)
select c.id, s.name, s.detail_label
from public.clinics c
cross join (values ('Google', null), ('Social media', 'Which one (e.g. Instagram, Facebook)')) as s (name, detail_label)
where not exists (
  select 1 from public.referring_source_catalog r where r.clinic_id = c.id and lower(trim(r.name)) = lower(s.name)
);
