-- Renewal reminders by email: 7 days before a paid plan ends, and the day before. Each once per end date, and only while it
-- is still true. The owner can switch them off for everyone.
--
-- Order: apply this, deploy brevo-mailer, then release the app. The mailer from before this simply does not send them.

create table platform_admin.mail_switches (
  one boolean primary key default true check (one),
  renewal_reminders boolean not null default true
);
insert into platform_admin.mail_switches default values;

-- One row per reminder. `days`: which of the two. `valid_until`: the end it is about, so a renewed clinic starts afresh.
create table platform_admin.renewal_reminders (
  id uuid not null unique default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  valid_until date not null,
  days int not null check (days in (7, 1)),
  created_at timestamptz not null default now(),
  tried_at timestamptz,
  attempts int not null default 0,
  emailed_at timestamptz,
  primary key (clinic_id, valid_until, days)
);
revoke all on platform_admin.mail_switches, platform_admin.renewal_reminders from public, anon, authenticated, service_role;

-- The clinics whose paid time ends within a week, and which of the two reminders fits today. Not for a free or test clinic,
-- one that left the plan it paid for, or one with nobody to write to. A day that was missed is made up for: 6 to 2 days
-- before still gets the first one.
create function platform_admin.reminders_now() returns table (clinic_id uuid, valid_until date, days int)
language sql stable set search_path = '' as $$
  select g.clinic_id, e.valid_until, case when e.valid_until - platform_admin.clinic_today(g.clinic_id) <= 1 then 1 else 7 end
    from platform_admin.agreed_prices g
    join public.clinic_plans p on p.clinic_id = g.clinic_id and p.plan_tier = g.plan_tier
    left join platform_admin.clinic_flags f on f.clinic_id = g.clinic_id
    join auth.users u on u.id = platform_admin.billing_contact(g.clinic_id) and u.email_confirmed_at is not null
    cross join lateral (select max(s.valid_until) as valid_until from platform_admin.subscription_payments s
                         where s.clinic_id = g.clinic_id and s.voided_at is null and s.ended_at is null) e
   where coalesce(f.billing_mark, 'normal') = 'normal'
     and e.valid_until - platform_admin.clinic_today(g.clinic_id) between 0 and 7
     and (select renewal_reminders from platform_admin.mail_switches);
$$;

create function platform_admin.has_reminders_due() returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from platform_admin.renewal_reminders r join platform_admin.reminders_now() n using (clinic_id, valid_until, days) where r.emailed_at is null and r.attempts < 30);
$$;
create or replace function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) or platform_admin.has_price_notices_due()
     or platform_admin.has_receipts_due() or platform_admin.has_reminders_due() then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $$;

-- Hourly, and only between 9 and 19 at the clinic: nobody wants this at night. The mailer's timer sends what is written here.
create function platform_admin.write_renewal_reminders() returns int
language plpgsql set search_path = '' as $$
declare
  v_n int;
begin
  insert into platform_admin.renewal_reminders (clinic_id, valid_until, days)
    select n.clinic_id, n.valid_until, n.days from platform_admin.reminders_now() n join public.clinics c on c.id = n.clinic_id
     where extract(hour from now() at time zone c.timezone) between 9 and 18
    on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
select cron.schedule('renewal-reminders', '12 * * * *', 'select platform_admin.write_renewal_reminders()');

-- For the mailer: what is still true now, with the same numbers as the payment page. A clinic that paid in the meantime, or
-- a reminder whose day has passed, is not in reminders_now() and is never sent.
create function public.claim_renewal_reminders() returns table (
  reminder_id uuid, admin_name text, admin_email text, days_left int, launch boolean, link uuid, page jsonb, attempt int)
language sql security definer set search_path = '' as $$
  with due as (
    select r.id from platform_admin.renewal_reminders r join platform_admin.reminders_now() n using (clinic_id, valid_until, days)
     where r.emailed_at is null and r.attempts < 30 and (r.tried_at is null or r.tried_at < now() - least(r.attempts * interval '10 minutes', interval '6 hours'))
     order by r.created_at limit 20 for update of r skip locked
  ), claimed as (
    update platform_admin.renewal_reminders r set tried_at = now(), attempts = r.attempts + 1 from due where r.id = due.id returning r.*
  )
  select c.id, nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), u.email, c.valid_until - platform_admin.clinic_today(c.clinic_id), g.launch, l.id, public.plan_renewal_payment(l.id), c.attempts
    from claimed c
    join platform_admin.agreed_prices g on g.clinic_id = c.clinic_id
    join platform_admin.renewal_links l on l.clinic_id = c.clinic_id
    join auth.users u on u.id = platform_admin.billing_contact(c.clinic_id);
$$;
-- It also goes in the clinic's history, where the owner sees it.
create function public.mark_renewal_reminder_emailed(p_reminder uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r platform_admin.renewal_reminders;
begin
  update platform_admin.renewal_reminders set emailed_at = now() where id = p_reminder and emailed_at is null returning * into r;
  if r.id is not null then perform platform_admin.log_action(r.clinic_id, 'renewal_reminder', jsonb_build_object('until', r.valid_until, 'days', r.days)); end if;
end $$;

-- ---------- the panel ----------
create function public.admin_reminders() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return jsonb_build_object('on', (select renewal_reminders from platform_admin.mail_switches),
    'sent', (select count(*) from platform_admin.renewal_reminders where emailed_at > now() - interval '30 days'),
    'failing', (select count(*) from platform_admin.renewal_reminders r join platform_admin.reminders_now() n using (clinic_id, valid_until, days) where r.emailed_at is null and r.attempts > 0));
end $$;
create function public.admin_set_reminders(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  if p_on is null then raise exception 'Choose on or off.'; end if;
  update platform_admin.mail_switches set renewal_reminders = p_on where renewal_reminders <> p_on;
  if found then perform platform_admin.log_action(null, 'reminders', jsonb_build_object('on', p_on)); end if;
end $$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_reminders', 'admin_set_reminders') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('claim_renewal_reminders', 'mark_renewal_reminder_emailed') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
