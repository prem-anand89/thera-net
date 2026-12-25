-- How someone who chose a plan on the website wants to pay: yearly or monthly. Null when they did not say.
alter table public.plan_requests add column billing text check (billing in ('yearly', 'monthly'));

-- Dropped, not overloaded: with two versions a call without p_billing would be ambiguous. Apps that do not send it still work.
drop function public.request_plan(uuid, text, text, text);
create function public.request_plan(p_clinic uuid, p_tier text, p_source text, p_feature text default null, p_billing text default null) returns uuid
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
  insert into plan_requests (clinic_id, requested_tier, source, feature, billing, created_by)
  values (p_clinic, p_tier, p_source, p_feature, p_billing, auth.uid())
  on conflict (clinic_id, requested_tier) where handled_at is null
    -- Asking again from inside the app does not say how to pay, so it keeps the earlier answer.
    do update set source = excluded.source, feature = excluded.feature, billing = coalesce(excluded.billing, plan_requests.billing)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.request_plan(uuid, text, text, text, text) from public, anon;
grant execute on function public.request_plan(uuid, text, text, text, text) to authenticated;

-- Same view, with billing added at the end.
create or replace view platform_admin.open_plan_requests as
select r.id as request_id, r.created_at, o.clinic_id, o.clinic_name, o.clinic_phone, o.admin_email,
       public.plan_tier_label(o.plan_tier) as current_plan, public.plan_tier_label(r.requested_tier) as wants_plan,
       r.source, r.feature as tapped, r.note,
       o.visits_this_month, o.visit_cap_per_month, o.therapists_used, o.max_therapists,
       o.front_desk_logins, o.max_front_desk, o.other_logins, o.max_team_seats,
       r.billing
  from public.plan_requests r
  join platform_admin.clinics_overview o on o.clinic_id = r.clinic_id
 where r.handled_at is null
 order by r.created_at;
