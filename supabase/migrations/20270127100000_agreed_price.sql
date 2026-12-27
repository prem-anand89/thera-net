-- The agreed price per clinic, and recording a payment in the owner's panel.
--
-- The Terms (27 December 2026) this keeps: a clinic on the yearly launch price keeps it while it renews on time; anyone else
-- gets at least 30 days' notice before a higher price; the unused part of what was paid becomes credit, with no end date.
-- On time: up to 7 days after the paid time ends.

-- ---------- what a payment keeps ----------
alter table platform_admin.subscription_payments
  add column period text check (period in ('year', 'month')),
  add column starts_on date,
  add column price_paise bigint check (price_paise > 0),
  add column launch boolean not null default false,
  -- Credit used up by this payment. What the time is worth later: the money and the credit together.
  add column credit_paise bigint not null default 0 check (credit_paise >= 0),
  -- Ended early (another plan, or Starter): its unused part became credit. `valid_until` is then the day before.
  add column ended_at timestamptz,
  add column ended_by uuid references platform_admin.subscription_payments (id),
  add column bought_until date,
  add column credited_paise bigint not null default 0 check (credited_paise >= 0),
  -- The plan, limits and agreed price from before it, for Undo.
  add column before jsonb,
  add column recorded_by uuid;
alter table platform_admin.subscription_payments drop constraint subscription_payments_payment_method_check;
alter table platform_admin.subscription_payments add constraint subscription_payments_payment_method_check
  check (payment_method in ('upi', 'card', 'bank_transfer', 'cash', 'waived', 'credit'));

-- What a clinic pays each time for the plan it bought. A new price list never changes it by itself.
create table platform_admin.agreed_prices (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  plan_tier text not null check (plan_tier in ('solo', 'clinic', 'clinic_plus')),
  period text not null check (period in ('year', 'month')),
  price_paise bigint not null check (price_paise > 0),
  launch boolean not null,
  since date not null
);

-- Notice of a higher price. It counts once emailed, for renewals from `effective_from` on: never under 30 days after the email.
create table platform_admin.price_notices (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  plan_tier text not null,
  period text not null,
  old_paise bigint not null,
  new_paise bigint not null,
  effective_from date not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  tried_at timestamptz,
  attempts int not null default 0,
  emailed_at timestamptz
);
create index price_notices_clinic on platform_admin.price_notices (clinic_id, created_at desc);
revoke all on platform_admin.agreed_prices, platform_admin.price_notices from public, anon, authenticated, service_role;

-- ---------- one price ----------
-- In paise, whole rupees. Null when the plan is not sold that way on that day.
create function platform_admin.list_price(p_tier text, p_period text, p_on date, p_extra boolean) returns bigint
language sql stable set search_path = '' as $$
  select (ceil(x.paise * case when p_extra then t.extra_clinic_percent / 100.0 else 1 end / 100.0) * 100)::bigint
    from platform_admin.plan_version(p_tier, p_on) v, platform_admin.plan_terms_on(p_on) t,
         lateral (select case p_period when 'month' then v.monthly_paise::bigint
                                       when 'year' then case when t.launch_until is null or p_on <= t.launch_until then v.yearly_per_month_paise::bigint * 12 end end as paise) x;
$$;

-- As before; the amounts now come from list_price().
create or replace function public.plan_request_price(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.plan_requests;
  k public.clinics;
  v_extra boolean;
  v_year bigint;
  v_month bigint;
  v_choices jsonb := '[]';
  v_hold text;
begin
  select * into r from public.plan_requests where id = p_request;
  if not found then return null; end if;
  select * into k from public.clinics where id = r.clinic_id;
  v_extra := public.is_extra_clinic(k.id);
  v_year := platform_admin.list_price(r.requested_tier, 'year', r.priced_on, coalesce(v_extra, false));
  v_month := platform_admin.list_price(r.requested_tier, 'month', r.priced_on, coalesce(v_extra, false));
  v_hold := case
    when coalesce(k.currency_code, 'INR') <> 'INR' then 'currency'
    when coalesce((select plan_tier from public.clinic_plans where clinic_id = k.id), 'lite') <> 'lite' then 'paying'
    when v_extra is null then 'creator'
    when v_month is null then 'no_price'
    when r.billing = 'yearly' and v_year is null then 'yearly_ended' end;
  if v_hold is null then
    select jsonb_agg(jsonb_build_object('period', x.period, 'amount', (x.paise / 100)::int) order by x.period desc) into v_choices
      from (values ('year', v_year, r.billing is distinct from 'monthly'), ('month', v_month, r.billing is distinct from 'yearly')) x (period, paise, offered)
     where x.offered and x.paise is not null;
  end if;
  return jsonb_build_object('hold', v_hold, 'extraClinicPercent', case when v_extra then (platform_admin.plan_terms_on(r.priced_on)).extra_clinic_percent end, 'choices', v_choices);
end $$;

-- ---------- credit ----------
create function platform_admin.unused_paise(p platform_admin.subscription_payments, p_on date) returns bigint
language sql immutable set search_path = '' as $$
  select least(p.amount_paise + p.credit_paise,
    (ceil((p.amount_paise + p.credit_paise) * least(greatest(p.valid_until - greatest(p_on, coalesce(p.starts_on, p.paid_on)), 0), p.duration_days)::numeric / p.duration_days / 100) * 100)::bigint);
$$;
-- Left over from what ended early, less what later payments used. In rupees, with no end date.
create function platform_admin.credit_balance(p_clinic uuid) returns bigint
language sql stable set search_path = '' as $$
  select greatest(coalesce(sum(credited_paise - credit_paise), 0), 0)::bigint from platform_admin.subscription_payments where clinic_id = p_clinic and voided_at is null;
$$;
-- Ends what is still running and turns the unused part into credit.
create function platform_admin.credit_unused(p_clinic uuid, p_by uuid default null) returns bigint
language plpgsql set search_path = '' as $$
declare
  v_today date := platform_admin.clinic_today(p_clinic);
  v_sum bigint;
begin
  with gone as (
    update platform_admin.subscription_payments p set ended_at = now(), ended_by = p_by, bought_until = p.valid_until,
           credited_paise = platform_admin.unused_paise(p, v_today), valid_until = least(p.valid_until, v_today - 1)
     where p.clinic_id = p_clinic and p.voided_at is null and p.ended_at is null and p.id is distinct from p_by
    returning p.credited_paise)
  select coalesce(sum(credited_paise), 0) into v_sum from gone;
  return v_sum;
end $$;

-- A clinic that goes to Starter has no paid time: what is left of it becomes credit. Otherwise as before.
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

  if p_tier = 'lite' then perform platform_admin.credit_unused(p_clinic_id); end if;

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

-- As before, without payments that ended early.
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
   where sp.clinic_id = c.id and sp.voided_at is null and sp.ended_at is null order by sp.valid_until desc limit 1
) pay on true;

-- ---------- what the next payment costs ----------
-- For the plan it has: its agreed price, unless the list is cheaper, a notice has run its 30 days, or a clinic on the launch
-- price pays late. For another plan or period: the list of today, or of the day it asked (for 30 days).
-- `p_paid_on` decides "on time"; `price` null: nobody knows it, so the owner types it. `hold` says why.
create function platform_admin.quote(p_clinic uuid, p_tier text, p_period text, p_paid_on date default null) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  a platform_admin.agreed_prices;
  v_today date := platform_admin.clinic_today(p_clinic);
  v_paid_on date := coalesce(p_paid_on, v_today);
  v_until date;
  v_extra boolean := public.is_extra_clinic(p_clinic);
  v_now text;
  v_list bigint;
  v_asked date;
  v_same boolean;
  v_on_time boolean;
  v_start date;
  v_price bigint;
  v_notice bigint;
  v_launch boolean := false;
  v_why text;
  v_hold text;
  v_credit bigint;
  v_terms platform_admin.plan_terms;
begin
  select * into a from platform_admin.agreed_prices where clinic_id = p_clinic;
  select plan_tier into v_now from public.clinic_plans where clinic_id = p_clinic;
  select max(valid_until) into v_until from platform_admin.subscription_payments where clinic_id = p_clinic and voided_at is null and ended_at is null;
  v_same := a.plan_tier is not null and a.plan_tier = p_tier and v_now = p_tier and v_until is not null;
  v_on_time := v_same and v_paid_on <= v_until + 7;
  -- Time already used in the 7 days is part of what they pay for.
  v_start := case when v_on_time then v_until else v_today end;

  -- A request keeps its day's prices for 30 days.
  if not (v_same and a.period = p_period) then
    select max(r.priced_on) into v_asked from public.plan_requests r
     where r.clinic_id = p_clinic and r.handled_at is null and r.requested_tier = p_tier and r.priced_on > v_today - 30;
  end if;
  v_hold := case when coalesce((select currency_code from public.clinics where id = p_clinic), 'INR') <> 'INR' then 'currency' when v_extra is null then 'creator' end;
  if v_hold is null then
    v_list := platform_admin.list_price(p_tier, p_period, coalesce(v_asked, v_paid_on), v_extra);
    if v_list is null then v_hold := case when p_period = 'year' then 'yearly_ended' else 'no_price' end; end if;
  end if;
  v_terms := platform_admin.plan_terms_on(coalesce(v_asked, v_paid_on));

  if v_same and a.period = p_period then
    if a.launch and v_on_time then
      v_price := least(a.price_paise, v_list); v_launch := true; v_why := 'launch';
    elsif a.launch then
      v_price := v_list; v_launch := v_list is not null; v_why := 'late';
    elsif v_list is null or v_list <= a.price_paise then
      v_price := coalesce(v_list, a.price_paise); v_why := case when v_list < a.price_paise then 'cheaper' else 'agreed' end;
    else
      select max(n.new_paise) into v_notice from platform_admin.price_notices n
       where n.clinic_id = p_clinic and n.plan_tier = p_tier and n.period = p_period and n.emailed_at is not null
         and n.created_at::date >= a.since and n.effective_from <= v_start and n.new_paise > a.price_paise;
      v_price := least(v_list, coalesce(v_notice, a.price_paise)); v_why := case when v_notice is null then 'agreed' else 'notice' end;
    end if;
    if v_price is not null then v_hold := null; end if;
  else
    v_price := v_list; v_why := case when v_asked is null then 'list' else 'request' end;
    v_launch := v_list is not null and p_period = 'year' and (v_terms.launch_until is null or coalesce(v_asked, v_paid_on) <= v_terms.launch_until);
  end if;

  v_credit := platform_admin.credit_balance(p_clinic);
  if not v_on_time then
    v_credit := v_credit + coalesce((select sum(platform_admin.unused_paise(p, v_today)) from platform_admin.subscription_payments p
                                      where p.clinic_id = p_clinic and p.voided_at is null and p.ended_at is null), 0);
  end if;
  return jsonb_build_object('pricePaise', v_price, 'hold', v_hold, 'why', v_why, 'launch', v_launch, 'creditPaise', v_credit,
    'startsOn', v_start, 'validUntil', v_start + case p_period when 'year' then 365 else 30 end, 'renewal', v_on_time);
end $$;

-- A higher price waiting for this clinic's next renewal, when nobody has told them yet. Never for one on the launch price.
create function platform_admin.notice_due(p_clinic uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  a platform_admin.agreed_prices;
  v_today date := platform_admin.clinic_today(p_clinic);
  v_until date;
  v_next date;
  v_new bigint;
  v_from date;
begin
  select g.* into a from platform_admin.agreed_prices g join public.clinic_plans p on p.clinic_id = g.clinic_id and p.plan_tier = g.plan_tier where g.clinic_id = p_clinic;
  if a.clinic_id is null or a.launch or public.is_extra_clinic(p_clinic) is null then return null; end if;
  select max(valid_until) into v_until from platform_admin.subscription_payments where clinic_id = p_clinic and voided_at is null and ended_at is null;
  if v_until is null or v_until < v_today - 7 then return null; end if;
  -- The list in force, or the change that is scheduled.
  select greatest(max(x.d), v_today) into v_next from (select starts_on d from platform_admin.plan_versions union all select starts_on from platform_admin.plan_terms) x;
  v_new := platform_admin.list_price(a.plan_tier, a.period, v_next, public.is_extra_clinic(p_clinic));
  -- Already in force: a scheduled change of something else does not put the day off.
  if v_new = platform_admin.list_price(a.plan_tier, a.period, v_today, public.is_extra_clinic(p_clinic)) then v_next := v_today; end if;
  if v_new is null or v_new <= a.price_paise then return null; end if;
  if exists (select 1 from platform_admin.price_notices n where n.clinic_id = p_clinic and n.plan_tier = a.plan_tier and n.period = a.period and n.new_paise = v_new and n.created_at::date >= a.since) then return null; end if;
  v_from := greatest(v_next, v_today + 30);
  return jsonb_build_object('tier', a.plan_tier, 'period', a.period, 'oldPaise', a.price_paise, 'newPaise', v_new, 'from', v_from);
end $$;

-- ---------- the panel ----------
create function public.admin_clinic_money(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  a platform_admin.agreed_prices;
  v_last uuid;
begin
  perform platform_admin.assert_owner();
  if not exists (select 1 from public.clinics where id = p_clinic) then raise exception 'No such clinic'; end if;
  select g.* into a from platform_admin.agreed_prices g join public.clinic_plans p on p.clinic_id = g.clinic_id and p.plan_tier = g.plan_tier where g.clinic_id = p_clinic;
  select id into v_last from platform_admin.subscription_payments where clinic_id = p_clinic and voided_at is null order by created_at desc limit 1;
  return jsonb_build_object(
    'today', platform_admin.clinic_today(p_clinic),
    'creditPaise', platform_admin.credit_balance(p_clinic),
    'agreed', case when a.clinic_id is not null then jsonb_build_object('tier', a.plan_tier, 'period', a.period, 'pricePaise', a.price_paise, 'launch', a.launch, 'since', a.since) end,
    'renewal', case when a.clinic_id is not null then platform_admin.quote(p_clinic, a.plan_tier, a.period) end,
    'noticeDue', platform_admin.notice_due(p_clinic),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('at', n.created_at, 'emailedAt', n.emailed_at, 'attempts', n.attempts, 'oldPaise', n.old_paise, 'newPaise', n.new_paise, 'from', n.effective_from) order by n.created_at desc), '[]')
                  from platform_admin.price_notices n where n.clinic_id = p_clinic),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'paidOn', p.paid_on, 'tier', p.plan_tier, 'period', p.period, 'amountPaise', p.amount_paise, 'creditPaise', p.credit_paise,
                    'method', p.payment_method, 'reference', p.payment_reference, 'startsOn', p.starts_on, 'validUntil', coalesce(p.bought_until, p.valid_until), 'note', p.notes,
                    'creditedPaise', case when p.ended_at is not null then p.credited_paise end, 'undone', p.void_reason, 'canUndo', p.id = v_last) order by p.created_at desc), '[]')
                   from platform_admin.subscription_payments p where p.clinic_id = p_clinic));
end $$;

create function public.admin_payment_quote(p_clinic uuid, p_tier text, p_period text, p_paid_on date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return platform_admin.quote(p_clinic, p_tier, p_period, p_paid_on);
end $$;

-- `p_id` is made by the page, so pressing twice records one payment. `p_price`: what they pay each time from now on; `p_amount`:
-- what arrived now. `p_credit`: the credit the page showed; when it is another by now, nothing is saved.
create function public.admin_record_payment(p_id uuid, p_clinic uuid, p_tier text, p_period text, p_price bigint, p_amount bigint, p_credit bigint,
  p_method text, p_paid_on date, p_reference text default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  q jsonb;
  v_today date;
  v_name text;
  v_used bigint;
  v_other text;
  v_before jsonb;
begin
  perform platform_admin.assert_owner();
  select name into v_name from public.clinics where id = p_clinic for update;
  if v_name is null then raise exception 'No such clinic'; end if;
  if p_id is null then raise exception 'Missing payment id'; end if;
  if exists (select 1 from platform_admin.subscription_payments where id = p_id) then return; end if;
  v_today := platform_admin.clinic_today(p_clinic);
  if p_tier is null or p_tier not in ('solo', 'clinic', 'clinic_plus') or p_period is null or p_period not in ('year', 'month') then raise exception 'Choose a plan, and yearly or monthly.'; end if;
  if p_price is null or p_price <= 0 or p_price % 100 <> 0 then raise exception 'The price must be in whole rupees, above 0.'; end if;
  if p_amount is null or p_amount < 0 or p_amount % 100 <> 0 then raise exception 'The amount received must be in whole rupees.'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 60 then raise exception 'The payment day must be within the last 60 days.'; end if;
  if p_method is null or p_method not in ('upi', 'card', 'bank_transfer', 'cash', 'waived', 'credit') then raise exception 'Choose how it was paid.'; end if;
  if (p_amount = 0) <> (p_method in ('waived', 'credit')) then raise exception 'Choose "Waived" or "Credit only" when no money was received, and only then.'; end if;
  p_reference := nullif(trim(p_reference), '');
  select clinic_name into v_other from platform_admin.subscription_payments where voided_at is null and payment_reference = p_reference and payment_method = p_method limit 1;
  if v_other is not null then raise exception 'That reference is already on a payment from %.', v_other; end if;

  q := platform_admin.quote(p_clinic, p_tier, p_period, p_paid_on);
  if (q ->> 'creditPaise')::bigint is distinct from p_credit then raise exception 'The credit has changed since this was opened. Close this and open it again.'; end if;
  -- Only what the money does not cover. A gift leaves the credit alone.
  v_used := case when p_method = 'waived' then 0 else least(p_credit, greatest(p_price - p_amount, 0)) end;
  if p_method = 'credit' and v_used < p_price then raise exception 'The credit does not cover the price.'; end if;
  v_before := jsonb_build_object('plan', (select to_jsonb(p) from public.clinic_plans p where p.clinic_id = p_clinic),
    'agreed', (select to_jsonb(g) from platform_admin.agreed_prices g where g.clinic_id = p_clinic));

  insert into platform_admin.subscription_payments (id, clinic_id, clinic_name, plan_tier, period, price_paise, launch, amount_paise, credit_paise, payment_method, payment_reference,
      paid_on, starts_on, valid_until, duration_days, notes, before, recorded_by)
    values (p_id, p_clinic, v_name, p_tier, p_period, p_price, (q ->> 'launch')::boolean and p_price <= (q ->> 'pricePaise')::bigint, p_amount, v_used, p_method, p_reference,
      p_paid_on, (q ->> 'startsOn')::date, (q ->> 'validUntil')::date, case p_period when 'year' then 365 else 30 end, nullif(trim(p_note), ''), v_before, auth.uid());
  -- Another plan, or late: what ran before ends here. (Late: nothing is left of it.)
  if not (q ->> 'renewal')::boolean then perform platform_admin.credit_unused(p_clinic, p_id); end if;
  insert into platform_admin.agreed_prices (clinic_id, plan_tier, period, price_paise, launch, since)
    select p_clinic, p_tier, p_period, p_price, launch, v_today from platform_admin.subscription_payments where id = p_id
    on conflict (clinic_id) do update set plan_tier = excluded.plan_tier, period = excluded.period, price_paise = excluded.price_paise, launch = excluded.launch,
      -- A notice given for this price still counts at the renewals after this one.
      since = case when (agreed_prices.plan_tier, agreed_prices.period) = (excluded.plan_tier, excluded.period) then agreed_prices.since else excluded.since end;
  update platform_admin.scheduled_plan_changes set cancelled_at = now() where clinic_id = p_clinic and done_at is null and cancelled_at is null;
  if found then perform platform_admin.log_action(p_clinic, 'plan_later_cancelled'); end if;
  perform platform_admin.set_clinic_tier(p_clinic, p_tier, 'active', true);
  update public.plan_requests set handled_at = now() where clinic_id = p_clinic and handled_at is null and requested_tier = p_tier;
  perform platform_admin.log_action(p_clinic, 'payment', jsonb_build_object('id', p_id, 'tier', p_tier, 'period', p_period, 'amountPaise', p_amount, 'creditPaise', v_used), p_note);
end $$;

-- Only the latest: the ones before it are part of what came after. The plan, its limits and the agreed price go back.
create function public.admin_undo_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p platform_admin.subscription_payments;
  v_now public.clinic_plans;
  b public.clinic_plans;
begin
  perform platform_admin.assert_owner();
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write why.'; end if;
  select * into p from platform_admin.subscription_payments where id = p_payment;
  if p.id is null then raise exception 'No such payment'; end if;
  perform 1 from public.clinics where id = p.clinic_id for update;
  select * into p from platform_admin.subscription_payments where id = p_payment for update;
  if p.voided_at is not null then raise exception 'This payment is already undone.'; end if;
  if exists (select 1 from platform_admin.subscription_payments x where x.clinic_id = p.clinic_id and x.voided_at is null and x.created_at > p.created_at) then
    raise exception 'Undo the later payment first.';
  end if;
  select * into v_now from public.clinic_plans where clinic_id = p.clinic_id;
  if p.ended_at is not null or v_now.plan_tier is distinct from p.plan_tier then raise exception 'The plan has changed since this payment. Change it back first.'; end if;
  update platform_admin.subscription_payments set voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p.id;
  update platform_admin.subscription_payments set valid_until = bought_until, bought_until = null, ended_at = null, ended_by = null, credited_paise = 0 where ended_by = p.id;
  b := jsonb_populate_record(null::public.clinic_plans, p.before -> 'plan');
  if b.plan_tier <> v_now.plan_tier then
    update public.clinic_plans set plan_tier = b.plan_tier, status = b.status, max_members = b.max_members, visit_cap_per_month = b.visit_cap_per_month,
           max_therapists = b.max_therapists, max_front_desk = b.max_front_desk, max_roster_therapists = b.max_roster_therapists where clinic_id = p.clinic_id;
  elsif b.status <> v_now.status then
    update public.clinic_plans set status = b.status where clinic_id = p.clinic_id;
  end if;
  delete from platform_admin.agreed_prices where clinic_id = p.clinic_id;
  insert into platform_admin.agreed_prices select (jsonb_populate_record(null::platform_admin.agreed_prices, p.before -> 'agreed')).* where jsonb_typeof(p.before -> 'agreed') = 'object';
  perform platform_admin.log_action(p.clinic_id, 'payment_undone', jsonb_build_object('id', p.id, 'amountPaise', p.amount_paise), p_reason);
end $$;

-- ---------- notices of a higher price ----------
create function public.admin_price_notices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (select coalesce(jsonb_agg(d.due || jsonb_build_object('clinicId', c.id, 'clinic', c.name, 'canEmail', u.email_confirmed_at is not null) order by c.name), '[]')
            from platform_admin.agreed_prices g
            join public.clinics c on c.id = g.clinic_id
            cross join lateral (select platform_admin.notice_due(c.id) as due) d
            left join auth.users u on u.id = platform_admin.billing_contact(c.id)
           where d.due is not null);
end $$;

create function platform_admin.has_price_notices_due() returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from platform_admin.price_notices where emailed_at is null and attempts < 30);
$$;
create or replace function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) or platform_admin.has_price_notices_due() then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $$;

-- `p_paise`: the price the owner saw, by clinic. One that has changed since is refused.
create function public.admin_send_price_notices(p_paise jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic text;
  v_seen text;
  d jsonb;
  v_n int := 0;
begin
  perform platform_admin.assert_owner();
  for v_clinic, v_seen in select * from jsonb_each_text(coalesce(p_paise, '{}')) loop
    perform 1 from public.clinics where id = v_clinic::uuid for update;
    d := platform_admin.notice_due(v_clinic::uuid);
    if d is null or d ->> 'newPaise' <> v_seen then raise exception 'The prices have changed since this was opened. Please look again.'; end if;
    if not exists (select 1 from auth.users where id = platform_admin.billing_contact(v_clinic::uuid) and email_confirmed_at is not null) then
      raise exception 'A clinic has no confirmed email, so its notice cannot be sent.';
    end if;
    insert into platform_admin.price_notices (clinic_id, plan_tier, period, old_paise, new_paise, effective_from, created_by)
      values (v_clinic::uuid, d ->> 'tier', d ->> 'period', (d ->> 'oldPaise')::bigint, (d ->> 'newPaise')::bigint, (d ->> 'from')::date, auth.uid());
    perform platform_admin.log_action(v_clinic::uuid, 'price_notice', d);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'There is no notice to send.'; end if;
  -- The timer sends them within 10 minutes if this call cannot be made.
  begin perform public.send_plan_request_emails(); exception when others then raise warning 'price notices: %', sqlerrm; end;
  return v_n;
end $$;

-- For the mailer. Each try moves the day on, so it is never under 30 days after the email that arrives.
create function public.claim_price_notices() returns table (
  notice_id uuid, clinic_name text, admin_name text, admin_email text, plan_tier text, period text, old_paise bigint, new_paise bigint, effective_from date, attempt int)
language sql security definer set search_path = '' as $$
  with due as (
    select n.id from platform_admin.price_notices n
     where n.emailed_at is null and n.attempts < 30 and (n.tried_at is null or n.tried_at < now() - least(n.attempts * interval '10 minutes', interval '6 hours'))
     order by n.created_at limit 20 for update skip locked
  ), claimed as (
    update platform_admin.price_notices n set tried_at = now(), attempts = n.attempts + 1, effective_from = greatest(n.effective_from, platform_admin.clinic_today(n.clinic_id) + 30)
      from due where n.id = due.id returning n.*
  )
  select c.id, k.name, nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), u.email, c.plan_tier, c.period, c.old_paise, c.new_paise, c.effective_from, c.attempts
    from claimed c join public.clinics k on k.id = c.clinic_id join auth.users u on u.id = platform_admin.billing_contact(c.clinic_id) and u.email_confirmed_at is not null;
$$;
create function public.mark_price_notice_emailed(p_notice uuid) returns void
language sql security definer set search_path = '' as $$ update platform_admin.price_notices set emailed_at = now() where id = p_notice and emailed_at is null; $$;

-- Replaced by the functions above: they added days whatever the plan, and left the plan on when a payment was undone. No payment was ever recorded with them.
drop function platform_admin.record_subscription_payment(uuid, text, bigint, text, text, int, text);
drop function platform_admin.void_subscription_payment(uuid, text);

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_clinic_money', 'admin_payment_quote', 'admin_record_payment', 'admin_undo_payment', 'admin_price_notices', 'admin_send_price_notices') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('claim_price_notices', 'mark_price_notice_emailed') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
