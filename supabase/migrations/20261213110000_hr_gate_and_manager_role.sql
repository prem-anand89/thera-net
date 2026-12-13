-- HR Phase 1 (Step 1A): per-clinic HR opt-in gate (`clinics.hr_enabled`) and the `manager` role.
--
-- * `manager` is an Operations Manager (front-desk operational capabilities + HR/Payouts drafting).
-- * A manager may optionally be linked to an active `therapists` row ("Also treats patients" / Clinical Manager).
-- * Pure Ops Managers (no active linked `therapists` row) are blocked from reading/writing `consultation_notes`
--   at the Postgres RLS layer via `is_non_clinical_member`, matching Front Desk privacy.
-- * `hr_can_manage` embeds `clinics.hr_enabled`, so turning the HR switch off blocks HR reads and writes server-side.
-- * Idempotent: safe to re-run.

alter table public.clinics
  add column if not exists hr_enabled boolean not null default false;

alter table public.clinic_members
  drop constraint if exists clinic_members_role_check;

alter table public.clinic_members
  add constraint clinic_members_role_check
  check (role in ('admin', 'therapist', 'front_desk', 'manager'));

-- Read-only boolean helpers used by RLS policies (must stay executable by authenticated).
create or replace function public.is_manager(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.clinic_members
    where clinic_id = p_clinic and user_id = auth.uid() and role = 'manager'
  );
$$;

create or replace function public.is_non_clinical_member(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_front_desk(p_clinic)
     or (
       public.is_manager(p_clinic)
       and not exists (
         select 1 from public.therapists t
         where t.clinic_id = p_clinic
           and t.user_id = auth.uid()
           and coalesce(t.active, true)
       )
     );
$$;

create or replace function public.hr_can_manage(p_clinic uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.is_clinic_admin(p_clinic) or public.is_manager(p_clinic))
     and coalesce((select c.hr_enabled from public.clinics c where c.id = p_clinic), false);
$$;

grant execute on function public.is_manager(uuid) to authenticated;
grant execute on function public.is_non_clinical_member(uuid) to authenticated;
grant execute on function public.hr_can_manage(uuid) to authenticated;

-- Internal mutator guards for HR RPCs (never directly callable by clients).
create or replace function public.hr_assert_manage(p_clinic uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_clinic is null or not public.hr_can_manage(p_clinic) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end $$;

create or replace function public.hr_assert_admin(p_clinic uuid)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if p_clinic is null
     or not public.is_clinic_admin(p_clinic)
     or not coalesce((select c.hr_enabled from public.clinics c where c.id = p_clinic), false) then
    raise exception 'Only a clinic admin can do this' using errcode = '42501';
  end if;
end $$;

revoke execute on function public.hr_assert_manage(uuid) from public, anon, authenticated;
revoke execute on function public.hr_assert_admin(uuid) from public, anon, authenticated;

-- Pure Ops Managers (no active therapist row) never read or write clinical notes.
-- Clinical Managers (linked to an active therapist row) retain clinical notes access.
drop policy if exists consultation_notes_select on public.consultation_notes;
create policy consultation_notes_select on public.consultation_notes
  for select using (
    public.is_clinic_member(clinic_id) and not public.is_non_clinical_member(clinic_id)
  );

drop policy if exists consultation_notes_insert on public.consultation_notes;
create policy consultation_notes_insert on public.consultation_notes
  for insert with check (
    public.is_clinic_member(clinic_id)
    and not public.is_non_clinical_member(clinic_id)
    and public.can_use_module(clinic_id, 'consultation_notes')
  );

-- Operations Managers can correct visits like Front Desk (soft-delete stays Admin / own-therapist only via guard_visit_soft_delete).
drop policy if exists visits_update on public.visits;
create policy visits_update on public.visits
  for update using (
    public.is_clinic_admin(clinic_id)
    or public.is_front_desk(clinic_id)
    or public.is_manager(clinic_id)
    or public.is_own_therapist(clinic_id, therapist_id)
  );
