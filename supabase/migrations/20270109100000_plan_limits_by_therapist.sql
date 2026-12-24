-- Plan limits by therapist (owner's decisions, 24 and 25 Dec 2026).
--
-- Before: one number for all logins, plus one for team members without a login.
-- Now: active therapists (with or without a login), front desk logins, and every other login (admin, therapist, manager).
-- Front desk logins are free from Practice up. Solo has no monthly visit limit any more.
-- Nothing is taken away: a clinic already over a limit keeps everyone, it only can't add more.
--
-- `max_members` keeps its column name but now means "logins that are not front desk".

alter table public.clinic_plans
  add column if not exists max_therapists integer check (max_therapists >= 0),
  add column if not exists max_front_desk integer check (max_front_desk >= 0);

comment on column public.clinic_plans.max_members is 'Logins that are not front desk (admin, therapist, manager).';
comment on column public.clinic_plans.max_therapists is 'Active therapists, with or without a login. Null = unlimited.';
comment on column public.clinic_plans.max_front_desk is 'Front desk logins. Null = unlimited.';
comment on column public.clinic_plans.max_roster_therapists is
  'Not enforced since 20270109100000. Kept equal to max_therapists for older app versions still open on a device; drop it later.';

-- 1. The numbers for each plan. The app's copy is TIER_LIMITS in src/domain/plans.ts (planLimits.parity.test.ts compares).
drop function public.plan_tier_defaults(text);
create function public.plan_tier_defaults(p_tier text)
returns table (max_members int, visit_cap_per_month int, max_therapists int, max_front_desk int)
language sql immutable set search_path = '' as $$
  select v.m, v.c, v.t, v.f
  from (values
    -- tier,       other logins, visits a month, therapists, front desk logins
    ('lite',        1,  50,        1,  0),
    ('solo',        1,  null::int, 1,  2),
    ('clinic',      8,  null::int, 5,  null::int),
    ('clinic_plus', 15, null::int, 10, null::int)
  ) as v (tier, m, c, t, f)
  where v.tier = p_tier;
$$;

-- 2. The names people see, for messages. Same as PLAN_TIER_LABELS in the app.
create or replace function public.plan_tier_label(p_tier text) returns text
language sql immutable set search_path = '' as $$
  select case p_tier when 'lite' then 'Starter' when 'solo' then 'Solo' when 'clinic' then 'Practice'
                     when 'clinic_plus' then 'Practice Pro' else 'current' end;
$$;

-- 3. The clinics there are today. A number moves only where it still is the old default for its plan, so a clinic
--    with its own limit (one has 100 logins) keeps it.
update public.clinic_plans cp set
  max_members = case when cp.max_members = o.m then d.max_members else cp.max_members end,
  visit_cap_per_month = case when cp.visit_cap_per_month is not distinct from o.c then d.visit_cap_per_month else cp.visit_cap_per_month end,
  max_therapists = d.max_therapists,
  max_front_desk = d.max_front_desk,
  max_roster_therapists = d.max_therapists
from (values ('lite', 1, 50), ('solo', 1, 200), ('clinic', 5, null::int), ('clinic_plus', 10, null::int)) as o (tier, m, c)
cross join lateral public.plan_tier_defaults(o.tier) d
where o.tier = cp.plan_tier;

-- 4. New clinics and plan changes use the new numbers.
create or replace function public.seed_default_clinic_plan()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  d record;
begin
  select * into d from plan_tier_defaults('lite');
  insert into clinic_plans (clinic_id, plan_tier, status, max_members, visit_cap_per_month, max_therapists, max_front_desk, max_roster_therapists)
  values (new.id, 'lite', 'active', d.max_members, d.visit_cap_per_month, d.max_therapists, d.max_front_desk, d.max_therapists)
  on conflict (clinic_id) do nothing;
  return new;
end $$;

create or replace function platform_admin.set_clinic_tier(
  p_clinic_id uuid,
  p_tier text,
  p_status text default null,
  p_preserve_custom_limits boolean default true
) returns void
language plpgsql set search_path = pg_catalog, public, platform_admin as $$
declare
  nd record; od record; cur public.clinic_plans;
begin
  select * into nd from public.plan_tier_defaults(p_tier);
  if not found then raise exception 'Unknown tier "%"', p_tier; end if;
  if not exists (select 1 from public.clinics where id = p_clinic_id) then
    raise exception 'No clinic with id %', p_clinic_id;
  end if;

  select * into cur from public.clinic_plans where clinic_id = p_clinic_id for update;
  if not found then
    insert into public.clinic_plans (clinic_id, plan_tier, status, max_members, visit_cap_per_month, max_therapists, max_front_desk, max_roster_therapists)
    values (p_clinic_id, p_tier, coalesce(p_status, 'active'), nd.max_members, nd.visit_cap_per_month, nd.max_therapists, nd.max_front_desk, nd.max_therapists);
    return;
  end if;

  select * into od from public.plan_tier_defaults(cur.plan_tier);
  update public.clinic_plans set
    plan_tier = p_tier,
    status = coalesce(p_status, cur.status),
    max_members = case when p_preserve_custom_limits and cur.max_members is distinct from od.max_members
                       then cur.max_members else nd.max_members end,
    visit_cap_per_month = case when p_preserve_custom_limits and cur.visit_cap_per_month is distinct from od.visit_cap_per_month
                       then cur.visit_cap_per_month else nd.visit_cap_per_month end,
    max_therapists = case when p_preserve_custom_limits and cur.max_therapists is distinct from od.max_therapists
                       then cur.max_therapists else nd.max_therapists end,
    max_front_desk = case when p_preserve_custom_limits and cur.max_front_desk is distinct from od.max_front_desk
                       then cur.max_front_desk else nd.max_front_desk end,
    max_roster_therapists = case when p_preserve_custom_limits and cur.max_therapists is distinct from od.max_therapists
                       then cur.max_therapists else nd.max_therapists end
  where clinic_id = p_clinic_id;
end $$;

create or replace function platform_admin.log_clinic_plan_change() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, platform_admin as $$
declare
  o public.clinic_plans := case when tg_op = 'INSERT' then null else old end;
  n public.clinic_plans := case when tg_op = 'DELETE' then null else new end;
begin
  insert into platform_admin.clinic_plans_audit (
    clinic_id, operation, old_tier, new_tier, old_status, new_status, old_limits, new_limits,
    changed_by_user, changed_by_role
  ) values (
    coalesce(n.clinic_id, o.clinic_id), tg_op, o.plan_tier, n.plan_tier, o.status, n.status,
    case when o.clinic_id is null then null else jsonb_build_object(
      'max_members', o.max_members, 'visit_cap_per_month', o.visit_cap_per_month,
      'max_roster_therapists', o.max_roster_therapists,
      'max_therapists', o.max_therapists, 'max_front_desk', o.max_front_desk) end,
    case when n.clinic_id is null then null else jsonb_build_object(
      'max_members', n.max_members, 'visit_cap_per_month', n.visit_cap_per_month,
      'max_roster_therapists', n.max_roster_therapists,
      'max_therapists', n.max_therapists, 'max_front_desk', n.max_front_desk) end,
    auth.uid(), session_user
  );
  return null; -- AFTER trigger
end $$;

-- 5. The owner's overview: the new counts are added at the end (a view can only gain columns there).
create or replace view platform_admin.clinics_overview as
select
  c.id as clinic_id, c.name as clinic_name, c.phone as clinic_phone, c.email as clinic_email,
  c.onboarding_completed_at,
  owner.email as admin_email,
  cp.plan_tier, cp.status as plan_status,
  coalesce(v.visits_this_month, 0) as visits_this_month,
  cp.visit_cap_per_month,
  coalesce(cp.visit_cap_per_month > 0 and coalesce(v.visits_this_month, 0) >= 0.8 * cp.visit_cap_per_month, false) as near_visit_cap,
  m.team_seats_used, cp.max_members as max_team_seats,
  t.roster_therapists_used, cp.max_roster_therapists,
  pay.last_paid_on, pay.valid_until,
  pay.valid_until - today.d as days_remaining,
  case
    when pay.valid_until is null then 'exempt_unpaid'
    when pay.valid_until - today.d > 7 then 'active'
    when pay.valid_until - today.d >= 0 then 'renewal_due_soon'
    when pay.valid_until - today.d >= -7 then 'in_grace_period'
    else 'overdue'
  end as renewal_status,
  v.latest_visit_date, v.latest_visit_change,
  t.therapists_used, cp.max_therapists,
  m.front_desk_logins, cp.max_front_desk, m.other_logins
from public.clinics c
cross join lateral (select (now() at time zone c.timezone)::date as d) today
left join public.clinic_plans cp on cp.clinic_id = c.id
left join lateral (
  select u.email from public.clinic_members cm join auth.users u on u.id = cm.user_id
   where cm.clinic_id = c.id and cm.role = 'admin' order by cm.updated_at limit 1
) owner on true
left join lateral (
  select count(*) filter (where date_trunc('month', x.visit_date) = date_trunc('month', today.d)) as visits_this_month,
         max(x.visit_date) as latest_visit_date, max(x.updated_at) as latest_visit_change
    from public.visits x where x.clinic_id = c.id and not x.deleted
) v on true
left join lateral (
  select count(*) as team_seats_used,
         count(*) filter (where cm.role = 'front_desk') as front_desk_logins,
         count(*) filter (where cm.role <> 'front_desk') as other_logins
    from public.clinic_members cm where cm.clinic_id = c.id
) m on true
left join lateral (
  select count(*) filter (where th.user_id is null) as roster_therapists_used, count(*) as therapists_used
    from public.therapists th
   where th.clinic_id = c.id and th.active
) t on true
left join lateral (
  select sp.paid_on as last_paid_on, sp.valid_until from platform_admin.subscription_payments sp
   where sp.clinic_id = c.id and sp.voided_at is null order by sp.valid_until desc limit 1
) pay on true;

-- 6. Active therapists, with or without a login. (The function keeps its name so the trigger stays as it is.)
create or replace function public.enforce_roster_cap() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cap int;
  v_others int;
begin
  if not tier_enforcement_enabled() or not new.active then
    return new;
  end if;
  -- An edit of a therapist who is already active changes nothing about the count. (The sync saves with an upsert:
  -- Postgres fires BEFORE INSERT on the proposed row even when the id already exists, and only then the UPDATE. So both
  -- paths must let an already-counted row through; otherwise, in a clinic over its limit, every edit of a therapist
  -- would be refused and stick in the sync queue.)
  if tg_op = 'UPDATE' and old.active then
    return new;
  end if;
  if tg_op = 'INSERT' and exists (select 1 from therapists where id = new.id and active) then
    return new;
  end if;

  select max_therapists into v_cap from clinic_plans where clinic_id = new.clinic_id;
  if v_cap is null then
    return new;
  end if;

  select count(*) into v_others from therapists where clinic_id = new.clinic_id and active and id <> new.id;
  if v_others >= v_cap then
    raise exception 'Your plan includes % therapist%, and all are in use. To add another, upgrade or stop treating patients for someone.',
      v_cap, case when v_cap = 1 then '' else 's' end;
  end if;
  return new;
end $$;

-- 7. Logins: front desk on their own, everyone else together. It now also runs when a login changes role, so a front
--    desk login cannot be turned into an extra therapist or admin.
create or replace function public.enforce_member_seat_cap() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_desk boolean := new.role = 'front_desk';
  v_cap int;
  v_used int;
begin
  if not tier_enforcement_enabled() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if (old.role = 'front_desk') = v_desk then
      return new;
    end if;
  elsif exists (select 1 from clinic_members where clinic_id = new.clinic_id and user_id = new.user_id) then
    return new;
  end if;

  select case when v_desk then max_front_desk else max_members end into v_cap
    from clinic_plans where clinic_id = new.clinic_id;
  if v_cap is null then
    return new;
  end if;

  select count(*) into v_used
    from clinic_members
   where clinic_id = new.clinic_id and user_id <> new.user_id and (role = 'front_desk') = v_desk;
  if v_used >= v_cap then
    if v_desk and v_cap = 0 then
      raise exception 'Your plan does not include front desk logins. Upgrade to add one.';
    end if;
    raise exception 'Your plan includes % %login%, and all are in use. Upgrade to add more.',
      v_cap, case when v_desk then 'front desk ' else '' end, case when v_cap = 1 then '' else 's' end;
  end if;
  return new;
end $$;

drop trigger if exists clinic_members_enforce_seat_cap on public.clinic_members;
create trigger clinic_members_enforce_seat_cap
  before insert or update of role on public.clinic_members
  for each row execute function public.enforce_member_seat_cap();
