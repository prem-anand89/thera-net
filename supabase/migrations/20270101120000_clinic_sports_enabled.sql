-- Sports pathway switch for the whole clinic (Stage B). Off stops new pathways being offered; a patient already on one keeps it.
-- Who may change it: clinics_update (RLS) already allows clinic admins only.

alter table public.clinics
  add column if not exists sports_enabled boolean not null default false;
comment on column public.clinics.sports_enabled is
  'Sports: offer the ACL pathway and sport tests in this clinic. Off hides them for new use only; existing pathways stay visible.';
