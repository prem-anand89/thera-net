-- The support inbox always hears about a plan request. The app used to send that email from the browser after saving the
-- request, so a closed tab, a lost connection or a failed send left a saved request nobody was told about. Now saving it
-- calls brevo-mailer from here, and a timer tries again until the email has gone out.
--
-- Order: apply this, deploy brevo-mailer, then release the app. A request saved in between waits and is sent by the timer.

alter table public.plan_requests
  add column emailed_at timestamptz,       -- the support email went out; null = still to send
  add column email_tried_at timestamptz,   -- last try, and the claim that stops two runs sending the same one
  add column email_attempts int not null default 0;

-- Requests from before this were emailed by the browser.
update public.plan_requests set emailed_at = created_at;

create index plan_requests_to_email on public.plan_requests (created_at) where emailed_at is null and handled_at is null;

-- ---------- asking ----------
-- Same as 20270111100000, but asking again (an hour or more after the last email) sends a new email.
create or replace function public.request_plan(p_clinic uuid, p_tier text, p_source text, p_feature text default null, p_billing text default null) returns uuid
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
    do update set source = excluded.source, feature = excluded.feature, billing = coalesce(excluded.billing, plan_requests.billing),
      emailed_at = case when plan_requests.emailed_at < now() - interval '1 hour' then null else plan_requests.emailed_at end,
      email_tried_at = case when plan_requests.emailed_at < now() - interval '1 hour' then null else plan_requests.email_tried_at end,
      email_attempts = case when plan_requests.emailed_at < now() - interval '1 hour' then 0 else plan_requests.email_attempts end
  returning id into v_id;
  return v_id;
end $$;

-- ---------- sending ----------
-- Hands the mailer every request that is due, with what the email says, and marks it tried so a second run skips it.
-- The wait grows with each try: 10 minutes, 20, 30 ... up to 6 hours, for as long as the request is open.
create function public.claim_plan_request_emails() returns table (
  request_id uuid, clinic_name text, clinic_phone text, admin_name text, admin_email text, current_tier text, requested_tier text,
  billing text, source text, feature text, visits_this_month bigint, visit_cap int, attempt int)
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
         -- Only an address its owner has confirmed: Reply goes there.
         case when u.email_confirmed_at is not null then u.email end,
         coalesce(o.plan_tier, 'lite'), c.requested_tier, c.billing, c.source, c.feature,
         o.visits_this_month, o.visit_cap_per_month, c.email_attempts
    from claimed c
    join platform_admin.clinics_overview o on o.clinic_id = c.clinic_id
    left join auth.users u on u.id = c.created_by;
$$;
create function public.mark_plan_request_emailed(p_request uuid) returns void
language sql security definer set search_path = '' as $$
  update public.plan_requests set emailed_at = now() where id = p_request and emailed_at is null;
$$;
revoke all on function public.claim_plan_request_emails() from public, anon, authenticated;
revoke all on function public.mark_plan_request_emailed(uuid) from public, anon, authenticated;
grant execute on function public.claim_plan_request_emails() to service_role;
grant execute on function public.mark_plan_request_emailed(uuid) to service_role;

create function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $$;
revoke all on function public.send_plan_request_emails() from public, anon, authenticated;

create function public.plan_request_email_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- The request is what counts: if the call cannot be made, the timer below sends the email.
  begin
    perform send_plan_request_emails();
  exception when others then
    raise warning 'plan request email: %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.plan_request_email_trigger() from public, anon, authenticated;
create trigger plan_requests_email after insert or update of source on public.plan_requests
  for each row when (new.emailed_at is null) execute function public.plan_request_email_trigger();

select cron.schedule('plan-request-emails', '*/10 * * * *', 'select public.send_plan_request_emails()');

-- ---------- the owner's list ----------
-- Same view, with the email added at the end: an empty emailed_at with several attempts is an email that is failing.
create or replace view platform_admin.open_plan_requests as
select r.id as request_id, r.created_at, o.clinic_id, o.clinic_name, o.clinic_phone, o.admin_email,
       public.plan_tier_label(o.plan_tier) as current_plan, public.plan_tier_label(r.requested_tier) as wants_plan,
       r.source, r.feature as tapped, r.note,
       o.visits_this_month, o.visit_cap_per_month, o.therapists_used, o.max_therapists,
       o.front_desk_logins, o.max_front_desk, o.other_logins, o.max_team_seats,
       r.billing, r.emailed_at, r.email_attempts
  from public.plan_requests r
  join platform_admin.clinics_overview o on o.clinic_id = r.clinic_id
 where r.handled_at is null
 order by r.created_at;
