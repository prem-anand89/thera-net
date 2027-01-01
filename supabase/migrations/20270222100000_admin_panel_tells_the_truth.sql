-- The admin panel shows what is true (review of Jan 1, 2027, sections 41 and 42):
--  - an email the owner sends says what became of it: delivered, opened, bounced or blocked (the mailer asks Brevo);
--  - last month's visits beside this month's, which start again on the 1st;
--  - "last visit recorded", Active and Inactive, and the "We haven't seen you" email go by the last visit ADDED, not edited;
--  - what was added in 30 days leaves out what was deleted since;
--  - the note on a plan change, and a new main contact, show in the history as what they are.
--
-- No clinic's or patient's record changes. Order: apply this, deploy brevo-mailer, then release the app. Each works with the
-- older version of the next.

-- ---------- what became of an email ----------
alter table platform_admin.messages
  -- Brevo's own id for it. Null for one sent before this.
  add column brevo_id text,
  -- Null: gone out, and nothing heard yet.
  add column outcome text check (outcome in ('delivered', 'opened', 'delayed', 'bounced', 'blocked', 'spam')),
  add column outcome_reason text,
  add column checked_at timestamptz,
  add column checks int not null default 0;
create index messages_to_check on platform_admin.messages (emailed_at) where brevo_id is not null and (outcome is null or outcome in ('delivered', 'delayed'));

-- Asked after a minute, then less and less often, for a week or until there is nothing more to hear.
create function platform_admin.messages_to_ask() returns setof uuid language sql stable set search_path = '' as $$
  select m.id from platform_admin.messages m
   where m.brevo_id is not null and (m.outcome is null or m.outcome in ('delivered', 'delayed'))
     and m.emailed_at between now() - interval '7 days' and now() - interval '1 minute'
     and (m.checked_at is null or m.checked_at < now() - case when m.checks < 3 then interval '9 minutes' when m.checks < 6 then interval '1 hour' else interval '12 hours' end);
$$;
create function public.claim_message_checks() returns table (message_id uuid, brevo_id text)
language sql security definer set search_path = '' as $$
  with due as (
    select m.id from platform_admin.messages m where m.id in (select platform_admin.messages_to_ask()) order by m.emailed_at desc limit 20 for update skip locked
  )
  update platform_admin.messages m set checked_at = now(), checks = m.checks + 1 from due where m.id = due.id returning m.id, m.brevo_id;
$$;
create function public.save_message_outcome(p_message uuid, p_outcome text, p_reason text default null) returns void
language sql security definer set search_path = '' as $$
  update platform_admin.messages set outcome = p_outcome, outcome_reason = left(nullif(trim(p_reason), ''), 300) where id = p_message;
$$;

-- Takes Brevo's id too. One with a default, so the mailer before this still works.
drop function public.mark_owner_message_emailed(uuid);
CREATE OR REPLACE FUNCTION public.mark_owner_message_emailed(p_message uuid, p_brevo_id text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m platform_admin.messages;
begin
  update platform_admin.messages set emailed_at = now(), brevo_id = p_brevo_id where id = p_message and emailed_at is null returning * into m;
  if m.clinic_id is not null then
    insert into platform_admin.actions (clinic_id, action, details, actor) values (m.clinic_id, 'message', jsonb_build_object('subject', m.subject, 'to', m.to_email), m.created_by);
  end if;
end $function$;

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

CREATE OR REPLACE FUNCTION public.admin_broadcasts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform platform_admin.assert_owner();
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
      select b.id, b.kind, b.subject, b.created_at as at, count(m.id) as total, count(m.emailed_at) as sent,
             count(*) filter (where m.emailed_at is null and m.attempts > 0) as failing,
             count(*) filter (where m.outcome in ('bounced', 'blocked')) as "notDelivered"
        from platform_admin.broadcasts b left join platform_admin.messages m on m.broadcast_id = b.id
       group by b.id order by b.created_at desc limit 30
    ) x
  );
end $function$;

-- ---------- the last visit added ----------
create function platform_admin.last_visit_added(p_clinic uuid) returns timestamptz language sql stable set search_path = '' as $$
  select coalesce(
    (select max(a.changed_at) from public.audit_log a join public.visits v on v.id = a.row_id and not v.deleted
      where a.clinic_id = p_clinic and a.table_name = 'visits' and a.action = 'insert'),
    -- Visits from before the activity log.
    (select max(v.updated_at) from public.visits v where v.clinic_id = p_clinic and not v.deleted));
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
  select 'quiet', c.id, to_char(c.last_visit at time zone 'UTC', 'YYYY-MM-DD'), c.last_visit + interval '14 days', null from clinics c where c.last_visit is not null
  union all
  select 'upgrade', r.clinic_id, r.id::text, r.created_at + interval '3 days', r.id
    from public.plan_requests r join clinics c on c.id = r.clinic_id where r.handled_at is null;
$function$;

CREATE OR REPLACE FUNCTION public.admin_clinics()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform platform_admin.assert_owner();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.clinic_id, 'name', o.clinic_name, 'phone', nullif(trim(o.clinic_phone), ''), 'countryCode', c.default_country_code,
      'joinedAt', o.onboarding_completed_at, 'tier', coalesce(o.plan_tier, 'lite'), 'status', coalesce(o.plan_status, 'active'),
      'mark', coalesce(f.billing_mark, 'normal'),
      'visitsThisMonth', o.visits_this_month,
      'visitsLastMonth', (select count(*) from public.visits v, lateral (select date_trunc('month', now() at time zone c.timezone)::date as first) d
                           where v.clinic_id = c.id and not v.deleted and v.visit_date < d.first and v.visit_date >= (d.first - interval '1 month')::date), 'visitCap', o.visit_cap_per_month,
      'therapists', o.therapists_used, 'maxTherapists', o.max_therapists,
      'frontDesk', o.front_desk_logins, 'maxFrontDesk', o.max_front_desk,
      'otherLogins', o.other_logins, 'maxOtherLogins', o.max_team_seats,
      -- Everyone counts once: a login that is neither front desk nor an active therapist's.
      'officeLogins', (select count(*) from public.clinic_members m where m.clinic_id = c.id and m.role <> 'front_desk'
                         and not exists (select 1 from public.therapists t where t.clinic_id = c.id and t.user_id = m.user_id and t.active)),
      'maxOfficeLogins', greatest(o.max_team_seats - o.max_therapists, 0),
      'therapistsWithoutLogin', (select count(*) from public.therapists t where t.clinic_id = c.id and t.active
                         and not exists (select 1 from public.clinic_members m where m.clinic_id = c.id and m.user_id = t.user_id)),
      'services', (select count(*) from public.service_catalog s where s.clinic_id = c.id and s.active),
      'patients', (select count(*) from public.patients p where p.clinic_id = c.id and p.deleted_at is null),
      'visits', (select count(*) from public.visits v where v.clinic_id = c.id and not v.deleted),
      'lastVisitSavedAt', platform_admin.last_visit_added(c.id),
      'lastActiveAt', (select max(m.last_active_at) from public.clinic_members m where m.clinic_id = c.id),
      'paidUntil', o.valid_until, 'daysLeft', o.days_remaining,
      'waitingInvites', (select count(*) from public.clinic_members m join auth.users u on u.id = m.user_id
                          where m.clinic_id = c.id and u.invited_at is not null and u.last_sign_in_at is null),
      'contactName', coalesce(nullif(trim(cm.display_name), ''), nullif(trim(cu.raw_user_meta_data ->> 'display_name'), ''),
                              (select t.name from public.therapists t where t.clinic_id = c.id and t.user_id = cu.id limit 1)),
      'contactEmail', case when cu.email_confirmed_at is not null then cu.email end,
      'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'tier', r.requested_tier, 'billing', r.billing, 'createdAt', r.created_at) order by r.created_at), '[]')
                     from public.plan_requests r where r.clinic_id = c.id and r.handled_at is null),
      'planned', (select jsonb_build_object('tier', x.to_tier, 'on', x.on_date) from platform_admin.scheduled_plan_changes x
                   where x.clinic_id = c.id and x.done_at is null and x.cancelled_at is null)
    ) order by o.clinic_name), '[]')
      from platform_admin.clinics_overview o
      join public.clinics c on c.id = o.clinic_id
      left join platform_admin.clinic_flags f on f.clinic_id = c.id
      left join auth.users cu on cu.id = platform_admin.billing_contact(c.id)
      left join public.clinic_members cm on cm.clinic_id = c.id and cm.user_id = cu.id
  );
end $function$;

CREATE OR REPLACE FUNCTION public.admin_home()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := now();
begin
  perform platform_admin.assert_owner();
  return (
    with test as (select clinic_id from platform_admin.clinic_flags where billing_mark = 'test'),
    weeks as (select n, v_now - (n + 1) * interval '7 days' as from_at, v_now - n * interval '7 days' as to_at from generate_series(0, 7) n),
    added as (
      select a.clinic_id, a.table_name, a.changed_at from public.audit_log a
       where a.action = 'insert' and a.table_name in ('patients', 'visits', 'consultation_notes', 'appointments')
         and (a.table_name <> 'visits' or exists (select 1 from public.visits v where v.id = a.row_id and not v.deleted))
         and a.changed_at > v_now - interval '56 days' and a.clinic_id not in (select clinic_id from test)),
    clinics as (select c.id, c.name, c.onboarding_completed_at as joined from public.clinics c where c.id not in (select clinic_id from test)),
    -- When each clinic saved its first patient and first visit.
    firsts as (
      select a.clinic_id, a.table_name, min(a.changed_at) as at from public.audit_log a
       where a.action = 'insert' and a.table_name in ('patients', 'visits') group by 1, 2),
    events as (
      select c.joined as at, 'joined' as kind, c.id as clinic_id, c.name, null::text as tier from clinics c
      union all select f.at, case f.table_name when 'visits' then 'firstVisit' else 'firstPatient' end, c.id, c.name, null from firsts f join clinics c on c.id = f.clinic_id
      union all select r.created_at, 'asked', c.id, c.name, r.requested_tier from public.plan_requests r join clinics c on c.id = r.clinic_id
      union all select p.changed_at, 'plan', c.id, c.name, p.new_tier from platform_admin.clinic_plans_audit p join clinics c on c.id = p.clinic_id
        where p.old_tier is not null and p.old_tier is distinct from p.new_tier)
    select jsonb_build_object(
      'weeks', (select jsonb_agg(jsonb_build_object(
          'from', w.from_at,
          -- People who signed up themselves; staff invited by a clinic are not counted.
          'signUps', (select count(*) from auth.users u where u.invited_at is null and u.created_at > w.from_at and u.created_at <= w.to_at),
          'clinics', (select count(*) from clinics c where c.joined > w.from_at and c.joined <= w.to_at),
          'inUse', (select count(distinct a.clinic_id) from added a where a.changed_at > w.from_at and a.changed_at <= w.to_at),
          'visits', (select count(*) from added a where a.table_name = 'visits' and a.changed_at > w.from_at and a.changed_at <= w.to_at)) order by w.n desc) from weeks w),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'clinicId', e.clinic_id, 'clinic', e.name, 'tier', e.tier) order by e.at desc), '[]')
                   from (select * from events where at > v_now - interval '30 days' order by at desc limit 20) e))
  );
end $function$;

CREATE OR REPLACE FUNCTION public.admin_clinic(p_clinic uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_since timestamptz := now() - interval '30 days';
begin
  perform platform_admin.assert_owner();
  if not exists (select 1 from public.clinics where id = p_clinic) then raise exception 'No such clinic'; end if;
  return jsonb_build_object(
    -- From the activity log: which table and when. Its old_data and new_data hold patient details and are never read here.
    'used', (select coalesce(jsonb_object_agg(x.table_name, x.n), '{}') from (
        select a.table_name, count(*) n from public.audit_log a
         where a.clinic_id = p_clinic and a.action = 'insert' and a.changed_at > v_since
           -- Only what is still there.
           and case a.table_name
             when 'patients' then exists (select 1 from public.patients p where p.id = a.row_id and p.deleted_at is null)
             when 'visits' then exists (select 1 from public.visits v where v.id = a.row_id and not v.deleted)
             when 'consultation_notes' then exists (select 1 from public.consultation_notes n where n.id = a.row_id)
             when 'invoices' then exists (select 1 from public.invoices i where i.id = a.row_id)
             when 'payments' then exists (select 1 from public.payments y where y.id = a.row_id)
             when 'admissions' then exists (select 1 from public.admissions s where s.id = a.row_id and not s.deleted)
             else false end
         group by 1) x)
      || jsonb_build_object(
        'appointments', (select count(*) from public.appointments where clinic_id = p_clinic and created_at > v_since),
        'enquiries', (select count(*) from public.appointment_requests where clinic_id = p_clinic and created_at > v_since),
        'leave', (select count(*) from public.leave_requests where clinic_id = p_clinic and created_at > v_since),
        'attendance', (select count(*) from public.attendance_sessions where clinic_id = p_clinic and started_at > v_since),
        'homePrograms', (select count(*) from public.programs where clinic_id = p_clinic and created_at > v_since)),
    -- Any record at all: such a clinic can only be deleted by its own admin.
    'hasRecords', platform_admin.has_records(p_clinic),
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('userId', m.user_id, 'email', u.email, 'contact', m.user_id = platform_admin.billing_contact(p_clinic),
                        'name', coalesce(nullif(trim(m.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''))) order by m.updated_at), '[]')
                 from public.clinic_members m join auth.users u on u.id = m.user_id where m.clinic_id = p_clinic and m.role = 'admin'),
    'history', (select coalesce(jsonb_agg(h.row order by h.at desc), '[]') from (
        select a.changed_at at, jsonb_build_object('at', a.changed_at, 'action', 'plan', 'from', a.old_tier, 'to', a.new_tier,
                 -- The note typed with it is saved at the same moment.
                 'note', (select x.note from platform_admin.actions x where x.clinic_id = a.clinic_id and x.action = 'change_plan' and x.created_at = a.changed_at limit 1)) as row
          from platform_admin.clinic_plans_audit a where a.clinic_id = p_clinic and a.old_tier is distinct from a.new_tier
        union all
        select x.created_at, jsonb_build_object('at', x.created_at, 'action', x.action, 'details', x.details, 'note', x.note)
          from platform_admin.actions x where x.clinic_id = p_clinic and x.action not in ('change_plan', 'message')
        union all
        select coalesce(m.emailed_at, m.created_at), jsonb_build_object('at', coalesce(m.emailed_at, m.created_at), 'action', 'message', 'details', jsonb_build_object('subject', m.subject, 'to', m.to_email,
                 'state', case when m.emailed_at is not null then coalesce(m.outcome, 'sent') when m.attempts > 0 then 'failing' else 'waiting' end, 'reason', m.outcome_reason))
          from platform_admin.messages m where m.clinic_id = p_clinic
        order by 1 desc limit 50) h)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.admin_set_clinic_flags(p_clinic uuid, p_mark text, p_contact uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_mark text;
  v_now uuid := platform_admin.billing_contact(p_clinic);
  v_contact uuid;
begin
  perform platform_admin.assert_owner();
  if p_contact is not null and not exists (select 1 from public.clinic_members where clinic_id = p_clinic and user_id = p_contact and role = 'admin') then
    raise exception 'That person is not an admin of this clinic.';
  end if;
  select billing_mark, billing_contact into v_mark, v_contact from platform_admin.clinic_flags where clinic_id = p_clinic;
  -- The one it already goes to is not fixed by changing the account type.
  if p_contact is distinct from v_now then v_contact := p_contact; end if;
  insert into platform_admin.clinic_flags (clinic_id, billing_mark, billing_contact) values (p_clinic, p_mark, v_contact)
  on conflict (clinic_id) do update set billing_mark = excluded.billing_mark, billing_contact = excluded.billing_contact;
  if p_mark is distinct from coalesce(v_mark, 'normal') then perform platform_admin.log_action(p_clinic, 'flags', jsonb_build_object('mark', p_mark)); end if;
  if platform_admin.billing_contact(p_clinic) is distinct from v_now then
    perform platform_admin.log_action(p_clinic, 'contact', (select jsonb_build_object('name', coalesce(nullif(trim(m.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), u.email))
      from public.clinic_members m join auth.users u on u.id = m.user_id where m.clinic_id = p_clinic and m.user_id = platform_admin.billing_contact(p_clinic)));
  end if;
end $function$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
revoke all on function public.mark_owner_message_emailed(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_message_checks() from public, anon, authenticated;
revoke all on function public.save_message_outcome(uuid, text, text) from public, anon, authenticated;
grant execute on function public.mark_owner_message_emailed(uuid, text) to service_role;
grant execute on function public.claim_message_checks() to service_role;
grant execute on function public.save_message_outcome(uuid, text, text) to service_role;
notify pgrst, 'reload schema';
