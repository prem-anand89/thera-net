-- Emails that go by themselves: a welcome, two nudges and an unfinished upgrade. Each is off until the owner switches it
-- on, and only what falls due after that counts, so switching one on never writes to everybody who qualified before.
-- They join the queue of the owner's own emails, so nothing else changes in the mailer.
--
-- Order: apply this, then release the app.

create table platform_admin.auto_emails (
  kind text primary key check (kind in ('welcome', 'start', 'quiet', 'upgrade')),
  -- When it was switched on; null while off.
  on_at timestamptz,
  subject text not null check (char_length(subject) between 1 and 150),
  body text not null check (char_length(body) between 1 and 5000)
);
revoke all on platform_admin.auto_emails from public, anon, authenticated, service_role;
alter table platform_admin.messages add column auto_kind text, add column auto_key text;
-- Never twice for the same thing, however often the timer runs.
create unique index messages_auto_once on platform_admin.messages (clinic_id, auto_kind, auto_key) where auto_kind is not null;

insert into platform_admin.auto_emails (kind, subject, body) values
  ('welcome', 'Welcome to TheraNet, {clinic}',
   E'Hi {name},\n\nThank you for setting up {clinic} on TheraNet.\n\nThe quickest way to get going: add one patient and log one visit. Your bills, notes and schedule follow from there.\n\nReply here if you need help.\nTheraNet'),
  ('start', 'Can we help you set up {clinic}?',
   E'Hi {name},\n\nYou set up {clinic} on TheraNet and have not logged a visit yet.\n\nStart by adding one patient and logging one visit. If you like, we can show you in a short call. Just tell us a good time.\n\nTheraNet'),
  ('quiet', 'Is anything in the way at {clinic}?',
   E'Hi {name},\n\nWe have not seen a visit logged at {clinic} for two weeks.\n\nIf something is not working or is slowing you down, reply with a line or two. We read every answer.\n\nTheraNet'),
  ('upgrade', 'Your TheraNet upgrade is waiting',
   E'Hi {name},\n\nYou asked for a bigger plan for {clinic}. You can see how to pay here:\n{paylink}\n\nIf you have already paid, or changed your mind, you do not need to do anything.\n\nReply here if you have a question.\nTheraNet');

-- Who is due, and why. `due_at`: the moment it became due; `key`: what makes it a new occasion.
create function platform_admin.auto_due(p_now timestamptz) returns table (kind text, clinic_id uuid, key text, due_at timestamptz, request_id uuid)
language sql stable set search_path = '' as $$
  with clinics as (
    select k.id, k.onboarding_completed_at as joined,
           (select max(v.updated_at) from public.visits v where v.clinic_id = k.id and not v.deleted) as last_visit
      from public.clinics k
      left join platform_admin.clinic_flags f on f.clinic_id = k.id
     where k.onboarding_completed_at is not null and coalesce(f.billing_mark, 'normal') <> 'test' and f.archived_at is null
  )
  select 'welcome', c.id, '', c.joined, null::uuid from clinics c
  union all
  select 'start', c.id, '', c.joined + interval '3 days', null from clinics c where c.last_visit is null
  union all
  select 'quiet', c.id, to_char(c.last_visit at time zone 'UTC', 'YYYY-MM-DD'), c.last_visit + interval '14 days', null from clinics c where c.last_visit is not null
  union all
  select 'upgrade', r.clinic_id, r.id::text, r.created_at + interval '3 days', r.id
    from public.plan_requests r join clinics c on c.id = r.clinic_id where r.handled_at is null;
$$;

create function platform_admin.queue_auto_emails(p_now timestamptz default now()) returns int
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
     order by array_position(array['upgrade', 'welcome', 'start', 'quiet'], a.kind), x.due_at
  loop
    exit when n >= 20;
    continue when exists (select 1 from platform_admin.messages m where m.clinic_id = d.clinic_id and m.auto_kind = d.kind and m.auto_key = d.key);
    -- One nudge a week at most for a clinic; the welcome does not count.
    continue when d.kind <> 'welcome' and exists (select 1 from platform_admin.messages m
      where m.clinic_id = d.clinic_id and m.auto_kind <> 'welcome' and m.created_at > p_now - interval '7 days');
    select * into u from auth.users where id = platform_admin.billing_contact(d.clinic_id) and email_confirmed_at is not null;
    continue when u.id is null;
    -- The two nudges are product news: they can be stopped.
    v_news := d.kind in ('start', 'quiet');
    continue when v_news and exists (select 1 from platform_admin.news_optouts o where o.user_id = u.id);
    select name into v_clinic from public.clinics where id = d.clinic_id;
    v_name := platform_admin.person_name(u.raw_user_meta_data ->> 'display_name');
    v_id := gen_random_uuid();
    insert into platform_admin.messages (id, clinic_id, user_id, news, auto_kind, auto_key, to_email, to_name, subject, body, created_at)
      values (v_id, d.clinic_id, u.id, v_news, d.kind, d.key, u.email, v_name,
              left(platform_admin.fill(d.subject, v_name, v_clinic), 150),
              left(replace(platform_admin.fill(d.body, v_name, v_clinic), '{paylink}', coalesce('https://thera-net-three.vercel.app/pay/' || d.request_id::text, '')), 5000),
              p_now)
      on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

-- As before, plus queueing what has fallen due. A fault there must never stop receipts and the rest.
create or replace function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform platform_admin.queue_auto_emails();
  exception when others then
    raise warning 'automatic emails: %', sqlerrm;
  end;
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) or platform_admin.has_price_notices_due()
     or platform_admin.has_receipts_due() or platform_admin.has_reminders_due() or platform_admin.has_check_mails_due()
     or platform_admin.has_empty_warnings_due() or platform_admin.has_messages_due() then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $$;

create function public.admin_auto_emails() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select jsonb_agg(jsonb_build_object('kind', a.kind, 'on', a.on_at is not null, 'subject', a.subject, 'body', a.body,
             'sent', (select count(*) from platform_admin.messages m where m.auto_kind = a.kind and m.emailed_at > now() - interval '30 days'))
           order by array_position(array['welcome', 'start', 'quiet', 'upgrade'], a.kind))
      from platform_admin.auto_emails a
  );
end $$;

create function public.admin_save_auto_email(p_kind text, p_on boolean, p_subject text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  select m.p_subject, m.p_body into p_subject, p_body from platform_admin.assert_message('notice', p_subject, p_body) m;
  if p_kind = 'upgrade' and position('{paylink}' in p_body) = 0 then raise exception 'Keep {paylink} in the message: it is the link to pay.'; end if;
  update platform_admin.auto_emails
     set on_at = case when not p_on then null else coalesce(on_at, now()) end, subject = p_subject, body = p_body
   where kind = p_kind;
  if not found then raise exception 'There is no such email.'; end if;
  -- Switched off: what is still waiting does not go.
  if not p_on then delete from platform_admin.messages where auto_kind = p_kind and emailed_at is null; end if;
end $$;

revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
revoke all on function public.admin_auto_emails(), public.admin_save_auto_email(text, boolean, text, text) from public, anon, service_role;
grant execute on function public.admin_auto_emails(), public.admin_save_auto_email(text, boolean, text, text) to authenticated;
