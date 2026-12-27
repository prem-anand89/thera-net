-- The owner's Prices screen: change prices, limits and launch terms from a day on, see what is planned and what was, and have
-- the website rebuilt on the day. Numbers that have started stay as history (20270120100000); one change is planned at a time.

-- When a row's day has come and what follows from it is done (higher limits for the clinics on the plan, the website).
alter table platform_admin.plan_versions add column applied_at timestamptz;
alter table platform_admin.plan_terms add column applied_at timestamptz;
create or replace function platform_admin.keep_started_numbers() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(old) - 'applied_at' = to_jsonb(new) - 'applied_at' then return new; end if;
  if old.starts_on <= platform_admin.today() then raise exception 'These numbers have started, so they cannot be changed or removed. Add new ones with a later start day.'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
update platform_admin.plan_versions set applied_at = created_at where starts_on <= platform_admin.today();
update platform_admin.plan_terms set applied_at = created_at where starts_on <= platform_admin.today();

-- ---------- the website ----------
-- One row each time a rebuild is asked for. `ok` null = no answer yet.
create table platform_admin.website_rebuilds (
  id bigint generated always as identity primary key,
  asked_at timestamptz not null default now(),
  answered_at timestamptz,
  ok boolean,
  message text
);
revoke all on platform_admin.website_rebuilds from public, anon, authenticated, service_role;

create function platform_admin.ask_website_rebuild() returns void
language plpgsql set search_path = '' as $$
declare
  v_id bigint;
begin
  insert into platform_admin.website_rebuilds default values returning id into v_id;
  -- The prices are what counts: a website that could not be told never undoes them, and the screen offers "Try again".
  begin
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/website-rebuild',
      headers := public.edge_hook_headers(),
      body := jsonb_build_object('id', v_id),
      timeout_milliseconds := 30000);
  exception when others then
    update platform_admin.website_rebuilds set answered_at = now(), ok = false, message = 'The request could not be sent.' where id = v_id;
    raise warning 'website rebuild: %', sqlerrm;
  end;
end $$;

create function public.mark_website_rebuild(p_id bigint, p_ok boolean, p_message text) returns void
language sql security definer set search_path = '' as $$
  update platform_admin.website_rebuilds set answered_at = now(), ok = p_ok, message = left(p_message, 300) where id = p_id;
$$;

-- ---------- the day a change starts ----------
-- A higher limit reaches every clinic on the plan that has the standard number; one set by hand stays. A lower limit reaches
-- only clinics that get the plan from then on: the Terms promise notice first. (Exercises and home programs have no number
-- per clinic, so those limits are the same for everyone at once.)
create function platform_admin.start_numbers() returns int
language plpgsql set search_path = '' as $$
declare
  v platform_admin.plan_versions;
  o platform_admin.plan_versions;
  v_done int := 0;
  v_more int;
begin
  for v in select * from platform_admin.plan_versions where applied_at is null and starts_on <= platform_admin.today() order by starts_on for update loop
    o := platform_admin.plan_version(v.plan_tier, v.starts_on - 1);
    update public.clinic_plans p set
      max_members = case when p.max_members = o.other_logins and v.other_logins > o.other_logins then v.other_logins else p.max_members end,
      max_therapists = case when p.max_therapists = o.therapists and (v.therapists is null or v.therapists > o.therapists) then v.therapists else p.max_therapists end,
      max_front_desk = case when p.max_front_desk = o.front_desk and (v.front_desk is null or v.front_desk > o.front_desk) then v.front_desk else p.max_front_desk end,
      visit_cap_per_month = case when p.visit_cap_per_month = o.visits_per_month and (v.visits_per_month is null or v.visits_per_month > o.visits_per_month) then v.visits_per_month else p.visit_cap_per_month end
     where p.plan_tier = v.plan_tier
       and ((p.max_members = o.other_logins and v.other_logins > o.other_logins)
         or (p.max_therapists = o.therapists and (v.therapists is null or v.therapists > o.therapists))
         or (p.max_front_desk = o.front_desk and (v.front_desk is null or v.front_desk > o.front_desk))
         or (p.visit_cap_per_month = o.visits_per_month and (v.visits_per_month is null or v.visits_per_month > o.visits_per_month)));
    update platform_admin.plan_versions set applied_at = now() where plan_tier = v.plan_tier and starts_on = v.starts_on;
    v_done := v_done + 1;
  end loop;
  update platform_admin.plan_terms set applied_at = now() where applied_at is null and starts_on <= platform_admin.today();
  get diagnostics v_more = row_count;
  v_done := v_done + v_more;
  if v_done > 0 then perform platform_admin.ask_website_rebuild(); end if;
  return v_done;
end $$;
-- Two minutes past midnight in India, and every half hour in case that one was missed.
select cron.schedule('start-plan-numbers', '2,32 * * * *', 'select platform_admin.start_numbers()');

-- ---------- the screen ----------
create function public.admin_prices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return jsonb_build_object(
    'today', platform_admin.today(),
    'versions', (select jsonb_agg(jsonb_build_object('tier', v.plan_tier, 'startsOn', v.starts_on, 'monthlyPaise', v.monthly_paise, 'yearlyPerMonthPaise', v.yearly_per_month_paise,
        'therapists', v.therapists, 'frontDesk', v.front_desk, 'otherLogins', v.other_logins, 'visitsPerMonth', v.visits_per_month, 'exercises', v.exercises, 'activePrograms', v.active_programs)
        order by v.starts_on, v.plan_tier) from platform_admin.plan_versions v),
    'terms', (select jsonb_agg(jsonb_build_object('startsOn', t.starts_on, 'launchUntil', t.launch_until, 'extraClinicPercent', t.extra_clinic_percent) order by t.starts_on) from platform_admin.plan_terms t),
    'notes', (select coalesce(jsonb_object_agg(a.details ->> 'startsOn', a.note), '{}') from platform_admin.actions a where a.action = 'prices' and a.note is not null and a.details ? 'startsOn'),
    'clinics', (select coalesce(jsonb_object_agg(x.tier, x.n), '{}') from (select coalesce(p.plan_tier, 'lite') as tier, count(*) n from public.clinics c left join public.clinic_plans p on p.clinic_id = c.id group by 1) x),
    'paying', (select count(distinct s.clinic_id) from platform_admin.subscription_payments s where s.voided_at is null and s.valid_until >= platform_admin.today()),
    'website', (select jsonb_build_object('askedAt', w.asked_at, 'answeredAt', w.answered_at, 'ok', w.ok, 'message', w.message) from platform_admin.website_rebuilds w order by w.id desc limit 1));
end $$;

-- `p_plans`: only the plans that change, each with all its numbers; `p_terms`: null when they stay. From today or later.
create function public.admin_save_prices(p_starts_on date, p_plans jsonb, p_terms jsonb default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tier text;
  n jsonb;
  v_today date := platform_admin.today();
begin
  perform platform_admin.assert_owner();
  lock table platform_admin.plan_versions, platform_admin.plan_terms in share row exclusive mode;
  if p_starts_on is null or p_starts_on < v_today then raise exception 'Choose today or a later day.'; end if;
  if p_starts_on > v_today + 365 then raise exception 'Choose a day within a year.'; end if;
  if coalesce(p_plans, '{}') = '{}' and p_terms is null then raise exception 'Nothing has changed.'; end if;
  if exists (select 1 from platform_admin.plan_versions where starts_on > v_today) or exists (select 1 from platform_admin.plan_terms where starts_on > v_today) then
    raise exception 'A change is already scheduled. Cancel it first.';
  end if;
  for v_tier, n in select * from jsonb_each(coalesce(p_plans, '{}')) loop
    if public.plan_tier_rank(v_tier) is null then raise exception 'Unknown plan.'; end if;
    if (v_tier = 'lite') <> ((n ->> 'monthlyPaise') is null) then raise exception 'Every plan but Starter needs a monthly price.'; end if;
    if (n ->> 'yearlyPerMonthPaise')::int > (n ->> 'monthlyPaise')::int then raise exception 'The yearly price per month cannot be more than the monthly price.'; end if;
    if (n ->> 'monthlyPaise')::int % 100 <> 0 or (n ->> 'yearlyPerMonthPaise')::int % 100 <> 0 then raise exception 'Prices are in whole rupees.'; end if;
    if (n ->> 'therapists') is not null and (n ->> 'otherLogins')::int < (n ->> 'therapists')::int then raise exception 'Office logins cannot be less than 0.'; end if;
    if exists (select 1 from platform_admin.plan_versions where plan_tier = v_tier and starts_on = p_starts_on) then
      raise exception 'This plan has already changed today. Choose tomorrow or later.';
    end if;
    insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, front_desk, other_logins, visits_per_month, exercises, active_programs, created_by)
    values (v_tier, p_starts_on, (n ->> 'monthlyPaise')::int, (n ->> 'yearlyPerMonthPaise')::int, (n ->> 'therapists')::int, (n ->> 'frontDesk')::int, (n ->> 'otherLogins')::int,
            (n ->> 'visitsPerMonth')::int, (n ->> 'exercises')::int, (n ->> 'activePrograms')::int, auth.uid());
  end loop;
  if p_terms is not null then
    if exists (select 1 from platform_admin.plan_terms where starts_on = p_starts_on) then raise exception 'The offers have already changed today. Choose tomorrow or later.'; end if;
    insert into platform_admin.plan_terms (starts_on, launch_until, extra_clinic_percent, created_by)
    values (p_starts_on, (p_terms ->> 'launchUntil')::date, (p_terms ->> 'extraClinicPercent')::int, auth.uid());
  end if;
  perform platform_admin.log_action(null, 'prices', jsonb_build_object('startsOn', p_starts_on, 'plans', p_plans, 'terms', p_terms), p_note);
  perform platform_admin.start_numbers();
end $$;

create function public.admin_cancel_prices() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := platform_admin.today();
  v_plans int;
  v_terms int;
begin
  perform platform_admin.assert_owner();
  delete from platform_admin.plan_versions where starts_on > v_today;
  get diagnostics v_plans = row_count;
  delete from platform_admin.plan_terms where starts_on > v_today;
  get diagnostics v_terms = row_count;
  if v_plans + v_terms = 0 then raise exception 'Nothing is scheduled.'; end if;
  perform platform_admin.log_action(null, 'prices_cancelled');
end $$;

create function public.admin_rebuild_website() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  if exists (select 1 from platform_admin.website_rebuilds where asked_at > now() - interval '1 minute') then raise exception 'A rebuild was requested a moment ago. Please wait a minute.'; end if;
  perform platform_admin.ask_website_rebuild();
end $$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
revoke all on function public.mark_website_rebuild(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.mark_website_rebuild(bigint, boolean, text) to service_role;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_prices', 'admin_save_prices', 'admin_cancel_prices', 'admin_rebuild_website') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
