-- Upgrade requests: a clinic admin taps "Request upgrade" and Thera.Net answers by hand (there is no payment in the app).
-- One open request per clinic and plan. Admins read their own clinic's; only request_plan() writes.

create table public.plan_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  requested_tier text not null check (requested_tier in ('solo', 'clinic', 'clinic_plus')),
  -- locked: from a feature the plan does not have. limit: from a used-up limit. account: from Settings > Account.
  source text not null check (source in ('signup', 'locked', 'limit', 'second_clinic', 'account')),
  feature text check (char_length(feature) <= 40),
  note text check (char_length(note) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Set when the clinic reaches the plan (trigger below), or by platform_admin.close_plan_request().
  handled_at timestamptz
);
create unique index plan_requests_one_open on public.plan_requests (clinic_id, requested_tier) where handled_at is null;

alter table public.plan_requests enable row level security;
revoke all on public.plan_requests from public, anon, authenticated;
grant select on public.plan_requests to authenticated;
create policy plan_requests_select on public.plan_requests for select to authenticated using (public.is_clinic_admin(clinic_id));

create or replace function public.plan_tier_rank(p_tier text) returns int
language sql immutable set search_path = '' as $$
  select array_position(array['lite', 'solo', 'clinic', 'clinic_plus'], p_tier);
$$;

-- Asking again for the same plan keeps the first request and its date, and notes the latest thing tapped.
create or replace function public.request_plan(p_clinic uuid, p_tier text, p_source text, p_feature text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_current text;
  v_id uuid;
begin
  if not is_clinic_admin(p_clinic) then
    raise exception 'Only a clinic admin can request an upgrade.';
  end if;
  if plan_tier_rank(p_tier) is null then
    raise exception 'Unknown plan.';
  end if;
  select plan_tier into v_current from clinic_plans where clinic_id = p_clinic;
  if plan_tier_rank(p_tier) <= plan_tier_rank(coalesce(v_current, 'lite')) then
    raise exception 'This clinic already has that plan.';
  end if;
  insert into plan_requests (clinic_id, requested_tier, source, feature, created_by)
  values (p_clinic, p_tier, p_source, p_feature, auth.uid())
  on conflict (clinic_id, requested_tier) where handled_at is null
    do update set source = excluded.source, feature = excluded.feature
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_plan(uuid, text, text, text) from public, anon;
grant execute on function public.request_plan(uuid, text, text, text) to authenticated;

-- A clinic that has reached the plan it asked for (or a bigger one) has no open request for it.
create or replace function public.close_reached_plan_requests() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update plan_requests set handled_at = now()
   where clinic_id = new.clinic_id and handled_at is null
     and plan_tier_rank(requested_tier) <= plan_tier_rank(new.plan_tier);
  return null;
end $$;
revoke all on function public.close_reached_plan_requests() from public, anon, authenticated;
create trigger clinic_plans_close_requests after update of plan_tier on public.clinic_plans
  for each row execute function public.close_reached_plan_requests();

-- For the owner of Thera.Net, in Supabase Studio.
create or replace view platform_admin.open_plan_requests as
select r.id as request_id, r.created_at, o.clinic_id, o.clinic_name, o.clinic_phone, o.admin_email,
       public.plan_tier_label(o.plan_tier) as current_plan, public.plan_tier_label(r.requested_tier) as wants_plan,
       r.source, r.feature as tapped, r.note,
       o.visits_this_month, o.visit_cap_per_month, o.therapists_used, o.max_therapists,
       o.front_desk_logins, o.max_front_desk, o.other_logins, o.max_team_seats
  from public.plan_requests r
  join platform_admin.clinics_overview o on o.clinic_id = r.clinic_id
 where r.handled_at is null
 order by r.created_at;

-- For a request that is answered without a plan change.
create or replace function platform_admin.close_plan_request(p_request uuid, p_note text default null) returns void
language plpgsql set search_path = pg_catalog, public, platform_admin as $$
begin
  update public.plan_requests set handled_at = now(), note = coalesce(p_note, note) where id = p_request and handled_at is null;
  if not found then
    raise exception 'No open request with that id.';
  end if;
end $$;

revoke all on platform_admin.open_plan_requests from public, anon, authenticated, service_role;
revoke all on function platform_admin.close_plan_request(uuid, text) from public, anon, authenticated, service_role;
