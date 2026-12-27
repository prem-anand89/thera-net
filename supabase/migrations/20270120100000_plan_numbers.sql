-- Plan prices, plan limits, the launch price end date and the extra clinic's share, in one place. The app, the payment
-- emails, the payment page and the website's list all read them from here; nothing is typed in anywhere else. Which
-- features a plan has, and what it is called, stay in the code: they are what the app does.
--
-- Also: every clinic after a person's first is half price, whatever plan the first is on, as the Terms say.
--
-- Order: apply this, deploy plans, plan-payment and brevo-mailer, then release the app. The versions before them keep working.

-- ---------- the numbers ----------
-- One row per plan and start day. The newest row that has started is the one in force; older ones are the history.
create table platform_admin.plan_versions (
  plan_tier text not null check (plan_tier in ('lite', 'solo', 'clinic', 'clinic_plus')),
  starts_on date not null,
  -- Null for the free plan. The yearly price is kept per month, as it is shown, and paid as twelve of them.
  monthly_paise int check (monthly_paise > 0),
  yearly_per_month_paise int check (yearly_per_month_paise > 0),
  -- Null = unlimited.
  therapists int check (therapists >= 1),
  front_desk int check (front_desk >= 0),
  other_logins int not null check (other_logins >= 1),
  visits_per_month int check (visits_per_month >= 1),
  exercises int check (exercises >= 0),
  active_programs int check (active_programs >= 0),
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (plan_tier, starts_on)
);
create table platform_admin.plan_terms (
  starts_on date primary key,
  -- The yearly price is for clinics that join by this day. Null = no end.
  launch_until date,
  extra_clinic_percent int not null check (extra_clinic_percent between 1 and 100),
  created_at timestamptz not null default now(),
  created_by uuid
);
insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, front_desk, other_logins, visits_per_month, exercises, active_programs) values
  ('lite',        '2026-01-01', null,   null,   1,  0,    1,  50,   10,   5),
  ('solo',        '2026-01-01', 39900,  29900,  1,  2,    1,  null, null, null),
  ('clinic',      '2026-01-01', 129900, 99900,  5,  null, 8,  null, null, null),
  ('clinic_plus', '2026-01-01', 209900, 159900, 10, null, 15, null, null, null);
insert into platform_admin.plan_terms (starts_on, launch_until, extra_clinic_percent) values ('2026-01-01', '2027-06-30', 50);

-- TheraNet's own day: a price starts at midnight in India.
create function platform_admin.today() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- What has started is history: what a clinic was charged, and why, must stay readable.
create function platform_admin.keep_started_numbers() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.starts_on <= platform_admin.today() then raise exception 'These numbers have started, so they cannot be changed or removed. Add new ones with a later start day.'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger keep_started before update or delete on platform_admin.plan_versions for each row execute function platform_admin.keep_started_numbers();
create trigger keep_started before update or delete on platform_admin.plan_terms for each row execute function platform_admin.keep_started_numbers();

create function platform_admin.plan_version(p_tier text, p_on date default null) returns platform_admin.plan_versions
language sql stable set search_path = '' as $$
  select v from platform_admin.plan_versions v where v.plan_tier = p_tier and v.starts_on <= coalesce(p_on, platform_admin.today()) order by v.starts_on desc limit 1;
$$;
create function platform_admin.plan_terms_on(p_on date default null) returns platform_admin.plan_terms
language sql stable set search_path = '' as $$
  select t from platform_admin.plan_terms t where t.starts_on <= coalesce(p_on, platform_admin.today()) order by t.starts_on desc limit 1;
$$;

-- Everything in force today, for the app and the website. Public: it is the price list.
create function public.plan_numbers() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('launchUntil', t.launch_until, 'extraClinicPercent', t.extra_clinic_percent, 'plans', (
    select jsonb_object_agg(v.plan_tier, jsonb_build_object(
      'monthlyPaise', v.monthly_paise, 'yearlyPerMonthPaise', v.yearly_per_month_paise,
      'therapists', v.therapists, 'frontDesk', v.front_desk, 'otherLogins', v.other_logins,
      'visitsPerMonth', v.visits_per_month, 'exercises', v.exercises, 'activePrograms', v.active_programs))
      from unnest(array['lite', 'solo', 'clinic', 'clinic_plus']) x, platform_admin.plan_version(x) v))
    from platform_admin.plan_terms_on() t;
$$;
revoke all on function public.plan_numbers() from public;
grant execute on function public.plan_numbers() to anon, authenticated, service_role;

-- The two functions the server's limits come from. Same results as before; the numbers are no longer typed in here.
create or replace function public.plan_tier_defaults(p_tier text)
returns table (max_members int, visit_cap_per_month int, max_therapists int, max_front_desk int)
language sql stable security definer set search_path = '' as $$
  select v.other_logins, v.visits_per_month, v.therapists, v.front_desk from platform_admin.plan_version(p_tier) v where v.plan_tier is not null;
$$;
create or replace function public.hep_tier_limits(p_tier text)
returns table (exercises int, active_programs int)
language sql stable security definer set search_path = '' as $$
  select v.exercises, v.active_programs from platform_admin.plan_version(p_tier) v where v.plan_tier is not null;
$$;

-- ---------- what one request costs ----------
-- Null when nobody knows: the clinic has no recorded creator. A person's first clinic is the one they made earliest.
create function public.is_extra_clinic(p_clinic uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when k.created_by is null then null else exists (
    select 1 from public.clinics k2 where k2.created_by = k.created_by and k2.id <> k.id
       and (coalesce(k2.onboarding_completed_at, '-infinity'), k2.id) < (coalesce(k.onboarding_completed_at, '-infinity'), k.id)) end
    from public.clinics k where k.id = p_clinic;
$$;
-- For the mailer and the page from before this migration: they send no price for an extra clinic. Dropped later.
create or replace function public.plan_request_has_other_clinic(p_clinic uuid, p_requester uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(public.is_extra_clinic(p_clinic), true); $$;

-- The one place a price is worked out. `choices` in rupees: one, or two when they did not say yearly or monthly. `hold`
-- names why the price needs a person instead: `currency`, `paying` (unused days may come off), `creator` (nobody knows
-- whether it is an extra clinic), `yearly_ended`, `no_price`.
create function public.plan_request_price(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.plan_requests;
  k public.clinics;
  v platform_admin.plan_versions;
  t platform_admin.plan_terms;
  v_day date;
  v_extra boolean;
  v_yearly boolean;
  v_choices jsonb := '[]';
  v_hold text;
begin
  select * into r from public.plan_requests where id = p_request;
  if not found then return null; end if;
  select * into k from public.clinics where id = r.clinic_id;
  v_day := (now() at time zone coalesce(k.timezone, 'Asia/Kolkata'))::date;
  v := platform_admin.plan_version(r.requested_tier, v_day);
  t := platform_admin.plan_terms_on(v_day);
  v_extra := public.is_extra_clinic(k.id);
  v_yearly := v.yearly_per_month_paise is not null and (t.launch_until is null or v_day <= t.launch_until);
  v_hold := case
    when coalesce(k.currency_code, 'INR') <> 'INR' then 'currency'
    when coalesce((select plan_tier from public.clinic_plans where clinic_id = k.id), 'lite') <> 'lite' then 'paying'
    when v_extra is null then 'creator'
    when v.monthly_paise is null then 'no_price'
    when r.billing = 'yearly' and not v_yearly then 'yearly_ended' end;
  if v_hold is null then
    select jsonb_agg(jsonb_build_object('period', x.period, 'amount', ceil(x.paise * case when v_extra then t.extra_clinic_percent / 100.0 else 1 end / 100.0)::int) order by x.period desc) into v_choices
      from (values ('year', v.yearly_per_month_paise * 12, v_yearly and r.billing is distinct from 'monthly'), ('month', v.monthly_paise, r.billing is distinct from 'yearly')) x (period, paise, offered)
     where x.offered;
  end if;
  return jsonb_build_object('hold', v_hold, 'extraClinicPercent', case when v_extra then t.extra_clinic_percent end, 'choices', v_choices);
end $$;

drop function public.claim_plan_request_emails();
create function public.claim_plan_request_emails() returns table (
  request_id uuid, clinic_name text, clinic_phone text, admin_name text, admin_email text, current_tier text, requested_tier text,
  billing text, source text, feature text, visits_this_month bigint, visit_cap int, attempt int,
  currency_code text, clinic_today date, has_other_clinic boolean, payment_emailed_at timestamptz, default_country_code text, price jsonb)
language sql security definer set search_path = '' as $$
  with due as (
    select r.id from public.plan_requests r
     where r.emailed_at is null and r.handled_at is null
       and (r.email_tried_at is null or r.email_tried_at < now() - least(r.email_attempts * interval '10 minutes', interval '6 hours'))
     order by r.created_at limit 20
       for update skip locked
  ), claimed as (
    update public.plan_requests r set email_tried_at = now(), email_attempts = r.email_attempts + 1
      from due where r.id = due.id returning r.*
  )
  select c.id, o.clinic_name, nullif(trim(o.clinic_phone), ''), nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''),
         -- Only an address its owner has confirmed: Reply and the payment details go there.
         case when u.email_confirmed_at is not null then u.email end,
         coalesce(o.plan_tier, 'lite'), c.requested_tier, c.billing, c.source, c.feature,
         o.visits_this_month, o.visit_cap_per_month, c.email_attempts,
         k.currency_code, (now() at time zone coalesce(k.timezone, 'Asia/Kolkata'))::date,
         public.plan_request_has_other_clinic(k.id, c.created_by),
         c.payment_emailed_at, k.default_country_code, public.plan_request_price(c.id)
    from claimed c
    join platform_admin.clinics_overview o on o.clinic_id = c.clinic_id
    join public.clinics k on k.id = c.clinic_id
    left join auth.users u on u.id = c.created_by;
$$;

drop function public.plan_request_payment(uuid);
-- No name, email or phone of a person: whoever has the link sees this. The columns from before stay for the page's earlier version.
create function public.plan_request_payment(p_request uuid) returns table (
  clinic_name text, requested_tier text, billing text, current_tier text, currency_code text, clinic_today date,
  has_other_clinic boolean, closed boolean, price jsonb)
language sql stable security definer set search_path = '' as $$
  select k.name, r.requested_tier, r.billing, coalesce(p.plan_tier, 'lite'), k.currency_code,
         (now() at time zone coalesce(k.timezone, 'Asia/Kolkata'))::date,
         public.plan_request_has_other_clinic(k.id, r.created_by), r.handled_at is not null, public.plan_request_price(r.id)
    from public.plan_requests r
    join public.clinics k on k.id = r.clinic_id
    left join public.clinic_plans p on p.clinic_id = k.id
   where r.id = p_request;
$$;

revoke all on function public.is_extra_clinic(uuid) from public, anon, authenticated;
revoke all on function public.plan_request_price(uuid) from public, anon, authenticated;
revoke all on function public.claim_plan_request_emails() from public, anon, authenticated;
revoke all on function public.plan_request_payment(uuid) from public, anon, authenticated;
grant execute on function public.claim_plan_request_emails() to service_role;
grant execute on function public.plan_request_payment(uuid) to service_role;
revoke all on platform_admin.plan_versions, platform_admin.plan_terms from public, anon, authenticated, service_role;
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
