-- The owner writes an email in the admin panel and the server sends it, as TheraNet. Until now "Email" opened the mail app
-- on the owner's device, which sent it from a personal address.
--
-- The address is never taken from the page: it is a clinic's main contact, or a login without a clinic, and confirmed.
--
-- Order: apply this, deploy brevo-mailer, then release the app.

create table platform_admin.messages (
  -- Made by the page, so pressing twice sends one.
  id uuid primary key,
  clinic_id uuid references public.clinics (id) on delete cascade,
  to_email text not null,
  to_name text,
  subject text not null check (char_length(subject) between 1 and 150),
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  created_by uuid,
  tried_at timestamptz,
  attempts int not null default 0,
  emailed_at timestamptz
);
create index messages_waiting on platform_admin.messages (created_at) where emailed_at is null;
revoke all on platform_admin.messages from public, anon, authenticated, service_role;

create function platform_admin.has_messages_due() returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from platform_admin.messages where emailed_at is null and attempts < 30);
$$;
create or replace function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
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

-- One of `p_clinic` (its main contact) or `p_user` (a login without a clinic).
create function public.admin_send_message(p_id uuid, p_subject text, p_body text, p_clinic uuid default null, p_user uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
begin
  perform platform_admin.assert_owner();
  if p_id is null or (p_clinic is null) = (p_user is null) then raise exception 'Who is it for?'; end if;
  if exists (select 1 from platform_admin.messages where id = p_id) then return; end if;
  p_subject := trim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  p_body := trim(coalesce(p_body, ''));
  if char_length(p_subject) not between 1 and 150 then raise exception 'Write a subject, of 150 characters at most.'; end if;
  if char_length(p_body) not between 1 and 5000 then raise exception 'Write a message, of 5000 characters at most.'; end if;
  select * into u from auth.users where id = coalesce(p_user, platform_admin.billing_contact(p_clinic)) and email_confirmed_at is not null;
  if u.id is null then raise exception 'There is no confirmed email address to send it to.'; end if;
  if p_user is not null and exists (select 1 from public.clinic_members where user_id = p_user) then raise exception 'This person has a clinic now. Write from its page.'; end if;
  insert into platform_admin.messages (id, clinic_id, to_email, to_name, subject, body, created_by)
    values (p_id, p_clinic, u.email, nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), p_subject, p_body, auth.uid());
  perform platform_admin.send_mail_now();
end $$;

create function public.claim_owner_messages() returns table (message_id uuid, clinic_name text, to_email text, to_name text, subject text, body text, attempt int)
language sql security definer set search_path = '' as $$
  with due as (
    select m.id from platform_admin.messages m
     where m.emailed_at is null and m.attempts < 30 and (m.tried_at is null or m.tried_at < now() - least(m.attempts * interval '10 minutes', interval '6 hours'))
     order by m.created_at limit 20 for update skip locked
  ), claimed as (
    update platform_admin.messages m set tried_at = now(), attempts = m.attempts + 1 from due where m.id = due.id returning m.*
  )
  select c.id, k.name, c.to_email, c.to_name, c.subject, c.body, c.attempts from claimed c left join public.clinics k on k.id = c.clinic_id;
$$;
-- A clinic's history says what was sent, once it has gone.
create function public.mark_owner_message_emailed(p_message uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m platform_admin.messages;
begin
  update platform_admin.messages set emailed_at = now() where id = p_message and emailed_at is null returning * into m;
  if m.clinic_id is not null then
    insert into platform_admin.actions (clinic_id, action, details, actor) values (m.clinic_id, 'message', jsonb_build_object('subject', m.subject, 'to', m.to_email), m.created_by);
  end if;
end $$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
revoke all on function public.admin_send_message(uuid, text, text, uuid, uuid) from public, anon, service_role;
grant execute on function public.admin_send_message(uuid, text, text, uuid, uuid) to authenticated;
revoke all on function public.claim_owner_messages() from public, anon, authenticated;
revoke all on function public.mark_owner_message_emailed(uuid) from public, anon, authenticated;
grant execute on function public.claim_owner_messages() to service_role;
grant execute on function public.mark_owner_message_emailed(uuid) to service_role;
