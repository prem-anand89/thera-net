-- One email to many clinics, from the admin panel: an important notice, or product news a person can stop.
--
-- The page chooses the clinics. The server chooses the people (their admins, confirmed addresses, one email each), leaves
-- out test and archived clinics, fills in {name} and {clinic}, and sends at most 200 of these a day, so sign-in emails
-- and receipts always have room.
--
-- Order: apply this, deploy brevo-mailer, then release the app.

create table platform_admin.broadcasts (
  -- Made by the page, so pressing twice sends one.
  id uuid primary key,
  kind text not null check (kind in ('notice', 'news')),
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  created_by uuid
);
create table platform_admin.news_optouts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
revoke all on platform_admin.broadcasts, platform_admin.news_optouts from public, anon, authenticated, service_role;
alter table platform_admin.messages
  add column broadcast_id uuid references platform_admin.broadcasts (id) on delete cascade,
  -- Whose address it is, for stopping product news; set for bulk and test emails.
  add column user_id uuid references auth.users (id) on delete set null,
  add column news boolean not null default false;
create index messages_bulk on platform_admin.messages (emailed_at) where broadcast_id is not null;

-- A job title saved as a name is not a name.
create function platform_admin.person_name(p_name text) returns text language sql immutable set search_path = '' as $$
  select case when nullif(trim(p_name), '') !~* '^(therapist|admin|administrator|owner|user|clinic|doctor|physio|physiotherapist)$' then trim(p_name) end;
$$;
-- Everyone who would get it, once each, named with one of the chosen clinics (the one they are the contact of, if any).
create function platform_admin.audience(p_clinics uuid[]) returns table (user_id uuid, email text, name text, clinic_id uuid, clinic_name text, stopped boolean)
language sql stable set search_path = '' as $$
  select distinct on (u.id) u.id, u.email::text,
         coalesce(platform_admin.person_name(u.raw_user_meta_data ->> 'display_name'), platform_admin.person_name(m.display_name)), k.id, k.name,
         exists (select 1 from platform_admin.news_optouts o where o.user_id = u.id)
    from public.clinics k
    join public.clinic_members m on m.clinic_id = k.id and m.role = 'admin'
    join auth.users u on u.id = m.user_id and u.email_confirmed_at is not null
    left join platform_admin.clinic_flags f on f.clinic_id = k.id
   where k.id = any (p_clinics) and coalesce(f.billing_mark, 'normal') <> 'test' and f.archived_at is null
   order by u.id, (u.id = platform_admin.billing_contact(k.id)) desc, k.onboarding_completed_at, k.id;
$$;
create function platform_admin.fill(p_text text, p_name text, p_clinic text) returns text language sql immutable set search_path = '' as $$
  select replace(replace(p_text, '{name}', coalesce(platform_admin.person_name(p_name), 'there')), '{clinic}', coalesce(p_clinic, 'your clinic'));
$$;
create function platform_admin.assert_message(p_kind text, inout p_subject text, inout p_body text) language plpgsql set search_path = '' as $$
begin
  if p_kind is null or p_kind not in ('notice', 'news') then raise exception 'Choose the kind of email.'; end if;
  p_subject := trim(regexp_replace(coalesce(p_subject, ''), '\s+', ' ', 'g'));
  p_body := trim(coalesce(p_body, ''));
  if char_length(p_subject) not between 1 and 150 then raise exception 'Write a subject, of 150 characters at most.'; end if;
  if char_length(p_body) not between 1 and 5000 then raise exception 'Write a message, of 5000 characters at most.'; end if;
end $$;

create function public.admin_audience(p_clinics uuid[], p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select jsonb_build_object(
      'people', coalesce(jsonb_agg(jsonb_build_object('email', a.email, 'name', a.name, 'clinic', a.clinic_name) order by a.clinic_name, a.email) filter (where not (p_kind = 'news' and a.stopped)), '[]'),
      'stopped', count(*) filter (where p_kind = 'news' and a.stopped))
      from platform_admin.audience(p_clinics) a
  );
end $$;

create function public.admin_send_broadcast(p_id uuid, p_subject text, p_body text, p_kind text, p_clinics uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  perform platform_admin.assert_owner();
  if p_id is null then raise exception 'Who is it for?'; end if;
  if exists (select 1 from platform_admin.broadcasts where id = p_id) then
    return (select count(*) from platform_admin.messages where broadcast_id = p_id);
  end if;
  select m.p_subject, m.p_body into p_subject, p_body from platform_admin.assert_message(p_kind, p_subject, p_body) m;
  insert into platform_admin.broadcasts (id, kind, subject, body, created_by) values (p_id, p_kind, p_subject, p_body, auth.uid());
  insert into platform_admin.messages (id, broadcast_id, user_id, news, clinic_id, to_email, to_name, subject, body, created_by)
    select gen_random_uuid(), p_id, a.user_id, p_kind = 'news', a.clinic_id, a.email, a.name,
           left(platform_admin.fill(p_subject, a.name, a.clinic_name), 150), left(platform_admin.fill(p_body, a.name, a.clinic_name), 5000), auth.uid()
      from platform_admin.audience(p_clinics) a
     where not (p_kind = 'news' and a.stopped);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'There is nobody to send it to.'; end if;
  perform platform_admin.send_mail_now();
  return n;
end $$;

-- The same email to the owner's own address, to see it as it arrives.
create function public.admin_send_test(p_id uuid, p_subject text, p_body text, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u auth.users;
  v_name text;
begin
  perform platform_admin.assert_owner();
  if p_id is null then raise exception 'Who is it for?'; end if;
  if exists (select 1 from platform_admin.messages where id = p_id) then return; end if;
  select m.p_subject, m.p_body into p_subject, p_body from platform_admin.assert_message(p_kind, p_subject, p_body) m;
  select * into u from auth.users where id = auth.uid();
  v_name := nullif(trim(u.raw_user_meta_data ->> 'display_name'), '');
  insert into platform_admin.messages (id, user_id, news, to_email, to_name, subject, body, created_by)
    values (p_id, u.id, p_kind = 'news', u.email, v_name,
            left(platform_admin.fill(p_subject, v_name, null), 150), left(platform_admin.fill(p_body, v_name, null), 5000), u.id);
  perform platform_admin.send_mail_now();
end $$;

create function public.admin_broadcasts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
      select b.id, b.kind, b.subject, b.created_at as at, count(m.id) as total, count(m.emailed_at) as sent,
             count(*) filter (where m.emailed_at is null and m.attempts > 0) as failing
        from platform_admin.broadcasts b left join platform_admin.messages m on m.broadcast_id = b.id
       group by b.id order by b.created_at desc limit 30
    ) x
  );
end $$;

-- From the link in product news; the email's own id is the key to it. `p_stop` false starts them again.
create function public.set_product_news(p_message uuid, p_stop boolean default true) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  select user_id into v_user from platform_admin.messages where id = p_message and news and user_id is not null;
  if v_user is null then return false; end if;
  if p_stop then
    insert into platform_admin.news_optouts (user_id) values (v_user) on conflict (user_id) do nothing;
    -- Anything still waiting for them does not go.
    delete from platform_admin.messages where user_id = v_user and news and emailed_at is null;
  else
    delete from platform_admin.news_optouts where user_id = v_user;
  end if;
  return true;
end $$;

-- As before, plus `unsubscribe` (the email's id, for product news) and the daily room for bulk emails.
drop function public.claim_owner_messages();
create function public.claim_owner_messages() returns table (message_id uuid, clinic_name text, to_email text, to_name text, subject text, body text, attempt int, unsubscribe uuid)
language sql security definer set search_path = '' as $$
  with waiting as (
    select m.id, m.broadcast_id is not null as bulk, m.created_at from platform_admin.messages m
     where m.emailed_at is null and m.attempts < 30 and (m.tried_at is null or m.tried_at < now() - least(m.attempts * interval '10 minutes', interval '6 hours'))
  ), room as (
    select greatest(200 - count(*), 0)::int as n from platform_admin.messages where broadcast_id is not null and emailed_at > now() - interval '24 hours'
  ), pick as (
    -- One written to one clinic goes first.
    (select id from waiting where not bulk order by created_at, id limit 20)
    union all
    (select id from waiting where bulk order by created_at, id limit least(20, (select n from room)))
    limit 20
  ), due as (
    select m.id from platform_admin.messages m where m.id in (select id from pick) for update skip locked
  ), claimed as (
    update platform_admin.messages m set tried_at = now(), attempts = m.attempts + 1 from due where m.id = due.id returning m.*
  )
  select c.id, k.name, c.to_email, c.to_name, c.subject, c.body, c.attempts, case when c.news then c.id end
    from claimed c left join public.clinics k on k.id = c.clinic_id;
$$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
revoke all on function public.admin_audience(uuid[], text), public.admin_send_broadcast(uuid, text, text, text, uuid[]), public.admin_send_test(uuid, text, text, text), public.admin_broadcasts() from public, anon, service_role;
grant execute on function public.admin_audience(uuid[], text), public.admin_send_broadcast(uuid, text, text, text, uuid[]), public.admin_send_test(uuid, text, text, text), public.admin_broadcasts() to authenticated;
revoke all on function public.set_product_news(uuid, boolean) from public, service_role;
grant execute on function public.set_product_news(uuid, boolean) to anon, authenticated;
revoke all on function public.claim_owner_messages() from public, anon, authenticated;
grant execute on function public.claim_owner_messages() to service_role;
