-- Reminders to finish setting up, until the first visit: an alert on the phone the day after joining, an email on day 3 that
-- says what is still to do, and one on day 7 that offers a call. Each has its own switch in the owner's panel (Messages,
-- Automatic) and starts off; only what falls due after the switch went on is sent.
--
-- Order: apply this, deploy send-push, then release the app. brevo-mailer does not change.

alter table platform_admin.auto_emails drop constraint auto_emails_kind_check;
alter table platform_admin.auto_emails add constraint auto_emails_kind_check check (kind in ('welcome', 'alert', 'start', 'call', 'quiet', 'upgrade'));
insert into platform_admin.auto_emails (kind, subject, body) values
  -- The words themselves are in send-push (buildSetupReminderPayload); these are for the panel to show.
  ('alert', 'Ready for your first visit?', 'Finish setting up, or log a visit now. It takes a minute.'),
  ('call', 'Shall we set up {clinic} together?',
   E'Hi {name},\n\n{clinic} is almost ready on TheraNet. Still to do:\n{pending}\n\nWe can do this with you on a short call. Reply with a good time and your number.\n\nOr carry on yourself: https://thera-net-three.vercel.app/setup\n\nTheraNet');
-- The day 3 email now says what is left. Wording the owner has changed stays.
update platform_admin.auto_emails
   set body = E'Hi {name},\n\nYou set up {clinic} on TheraNet and have not logged a visit yet. Still to do:\n{pending}\n\nCarry on here: https://thera-net-three.vercel.app/setup\n\nIf you like, we can show you in a short call. Just reply with a good time.\n\nTheraNet'
 where kind = 'start'
   and body = E'Hi {name},\n\nYou set up {clinic} on TheraNet and have not logged a visit yet.\n\nStart by adding one patient and logging one visit. If you like, we can show you in a short call. Just tell us a good time.\n\nTheraNet';

-- What a clinic without a visit has left, one line each, in the order of its setup card. Always ends with the visit.
create function platform_admin.setup_pending(p_clinic uuid) returns text language sql stable set search_path = '' as $$
  select concat_ws(E'\n',
    case when nullif(trim(k.address), '') is null or nullif(trim(k.phone), '') is null then '- Add your clinic''s address and phone' end,
    case when not exists (select 1 from public.service_catalog s where s.clinic_id = k.id and s.active and (s.base_price_paise > 0 or not k.charges_patients)) then '- Add your services and prices' end,
    case when k.hours_confirmed_at is null then '- Check your clinic hours' end,
    case when k.charges_patients and k.default_country_code = '+91' and not (k.upi_qr_enabled and (nullif(trim(k.upi_vpa), '') is not null or k.upi_qr_path is not null)) then '- Let patients pay by UPI' end,
    '- Log your first visit')
    from public.clinics k where k.id = p_clinic;
$$;

CREATE OR REPLACE FUNCTION platform_admin.auto_due(p_now timestamp with time zone)
 RETURNS TABLE(kind text, clinic_id uuid, key text, due_at timestamp with time zone, request_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with clinics as (
    select k.id, k.onboarding_completed_at as joined,
           platform_admin.last_visit_added(k.id) as last_visit
      from public.clinics k
      left join platform_admin.clinic_flags f on f.clinic_id = k.id
     where k.onboarding_completed_at is not null and coalesce(f.billing_mark, 'normal') <> 'test' and f.archived_at is null
  )
  select 'welcome', c.id, '', c.joined, null::uuid from clinics c
  union all
  select 'start', c.id, '', c.joined + interval '3 days', null from clinics c where c.last_visit is null
  union all
  select 'call', c.id, '', c.joined + interval '7 days', null from clinics c where c.last_visit is null
  union all
  select 'quiet', c.id, to_char(c.last_visit at time zone 'UTC', 'YYYY-MM-DD'), c.last_visit + interval '14 days', null from clinics c where c.last_visit is not null
  union all
  select 'upgrade', r.clinic_id, r.id::text, r.created_at + interval '3 days', r.id
    from public.plan_requests r join clinics c on c.id = r.clinic_id where r.handled_at is null;
$function$;

create or replace function platform_admin.queue_auto_emails(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = '' as $$
declare
  d record;
  u auth.users;
  v_name text;
  v_clinic text;
  v_news boolean;
  v_id uuid;
  n int := 0;
begin
  for d in
    select a.kind, x.clinic_id, x.key, x.request_id, a.subject, a.body
      from platform_admin.auto_emails a
      join platform_admin.auto_due(p_now) x on x.kind = a.kind
     where a.on_at is not null and x.due_at <= p_now and x.due_at >= a.on_at
     -- Where two are due at once, money first, then the welcome.
     order by array_position(array['upgrade', 'welcome', 'start', 'call', 'quiet'], a.kind), x.due_at
  loop
    exit when n >= 20;
    continue when exists (select 1 from platform_admin.messages m where m.clinic_id = d.clinic_id and m.auto_kind = d.kind and m.auto_key = d.key);
    -- One nudge a week at most for a clinic; the welcome does not count, and the second setup email needs only three days.
    continue when d.kind <> 'welcome' and exists (select 1 from platform_admin.messages m
      where m.clinic_id = d.clinic_id and m.auto_kind <> 'welcome' and m.created_at > p_now - case d.kind when 'call' then interval '3 days' else interval '7 days' end);
    select * into u from auth.users where id = platform_admin.billing_contact(d.clinic_id) and email_confirmed_at is not null;
    continue when u.id is null;
    -- The nudges are product news: they can be stopped.
    v_news := d.kind in ('start', 'call', 'quiet');
    continue when v_news and exists (select 1 from platform_admin.news_optouts o where o.user_id = u.id);
    select name into v_clinic from public.clinics where id = d.clinic_id;
    v_name := platform_admin.person_name(u.raw_user_meta_data ->> 'display_name');
    v_id := gen_random_uuid();
    insert into platform_admin.messages (id, clinic_id, user_id, news, auto_kind, auto_key, to_email, to_name, subject, body, created_at)
      values (v_id, d.clinic_id, u.id, v_news, d.kind, d.key, u.email, v_name,
              left(platform_admin.fill(d.subject, v_name, v_clinic), 150),
              left(replace(replace(platform_admin.fill(d.body, v_name, v_clinic), '{paylink}', coalesce('https://thera-net-three.vercel.app/pay/' || d.request_id::text, '')),
                           '{pending}', platform_admin.setup_pending(d.clinic_id)), 5000),
              p_now)
      on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- the alert ----------
create table platform_admin.setup_alerts (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table platform_admin.setup_alerts enable row level security;
revoke all on platform_admin.setup_alerts from public, anon, authenticated, service_role;

-- Once per clinic, from the day after joining, between 10 am and 6 pm there, and only where an admin has alerts on. Three days
-- later it is too late to be of use: the emails have taken over.
create function platform_admin.send_setup_alerts(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_on timestamptz := (select on_at from platform_admin.auto_emails where kind = 'alert');
  v_clinic uuid;
  n int := 0;
begin
  if v_on is null then return 0; end if;
  for v_clinic in
    insert into platform_admin.setup_alerts (clinic_id, sent_at)
    select k.id, p_now
      from public.clinics k
      left join platform_admin.clinic_flags f on f.clinic_id = k.id
     where k.onboarding_completed_at + interval '1 day' between greatest(v_on, p_now - interval '3 days') and p_now
       and coalesce(f.billing_mark, 'normal') <> 'test' and f.archived_at is null
       and extract(hour from p_now at time zone k.timezone) between 10 and 17
       and not exists (select 1 from public.visits v where v.clinic_id = k.id and not v.deleted)
       and exists (select 1 from public.clinic_members m join public.push_subscriptions s on s.user_id = m.user_id where m.clinic_id = k.id and m.role = 'admin')
    on conflict do nothing
    returning clinic_id
  loop
    perform public.notify_push('setup_reminder', v_clinic, v_clinic);
    n := n + 1;
  end loop;
  return n;
end $$;

-- As before, plus the alert. A fault in either must never stop receipts and the rest.
CREATE OR REPLACE FUNCTION public.send_plan_request_emails()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  begin
    perform platform_admin.queue_auto_emails();
  exception when others then
    raise warning 'automatic emails: %', sqlerrm;
  end;
  begin
    perform platform_admin.send_setup_alerts();
  exception when others then
    raise warning 'setup alerts: %', sqlerrm;
  end;
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) or platform_admin.has_price_notices_due()
     or platform_admin.has_receipts_due() or platform_admin.has_reminders_due() or platform_admin.has_check_mails_due()
     or platform_admin.has_empty_warnings_due() or platform_admin.has_messages_due()
     or exists (select 1 from platform_admin.messages_to_ask()) then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $function$;

-- ---------- the panel ----------
create or replace function public.admin_auto_emails() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select jsonb_agg(jsonb_build_object('kind', a.kind, 'on', a.on_at is not null, 'subject', a.subject, 'body', a.body,
             'sent', case a.kind when 'alert' then (select count(*) from platform_admin.setup_alerts s where s.sent_at > now() - interval '30 days')
                                 else (select count(*) from platform_admin.messages m where m.auto_kind = a.kind and m.emailed_at > now() - interval '30 days') end)
           order by array_position(array['welcome', 'alert', 'start', 'call', 'quiet', 'upgrade'], a.kind))
      from platform_admin.auto_emails a
  );
end $$;
create or replace function public.admin_save_auto_email(p_kind text, p_on boolean, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  select m.p_subject, m.p_body into p_subject, p_body from platform_admin.assert_message('notice', p_subject, p_body) m;
  if p_kind = 'upgrade' and position('{paylink}' in p_body) = 0 then raise exception 'Keep {paylink} in the message: it is the link to pay.'; end if;
  update platform_admin.auto_emails
     set on_at = case when not p_on then null else coalesce(on_at, now()) end,
         -- The alert's words are fixed.
         subject = case kind when 'alert' then subject else p_subject end, body = case kind when 'alert' then body else p_body end
   where kind = p_kind;
  if not found then raise exception 'There is no such email.'; end if;
  -- Switched off: what is still waiting does not go.
  if not p_on then delete from platform_admin.messages where auto_kind = p_kind and emailed_at is null; end if;
end $$;

revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
