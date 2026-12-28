-- Clinics nobody uses. Nothing here deletes or sends anything by itself: the owner presses each button.
--  * Never added a record, three months after joining, on the free plan: the owner can email a warning. The clinic has 30
--    days; after that the owner may delete it (admin_remove_empty_clinic, as before).
--  * Has records, no visit for six months, not paying: the owner can archive it. That only hides it from the panel's lists
--    and counts, and it comes back by itself when somebody uses it.
--
-- Order: apply this, deploy brevo-mailer, then release the app.

-- The one list of what counts as a record. A new table with clinic records belongs here.
create function platform_admin.has_records(p_clinic uuid) returns boolean language plpgsql stable set search_path = '' as $$
declare
  v_table text;
  v_has boolean;
begin
  foreach v_table in array array['public.patients', 'public.visits', 'public.invoices', 'public.payments', 'public.patient_advances', 'public.consultation_notes',
                                 'public.admissions', 'public.appointments', 'public.programs', 'public.clinic_expenses', 'public.pay_months', 'public.therapist_pay_payments', 'public.attendance_sessions', 'public.leave_requests', 'public.appointment_requests', 'platform_admin.subscription_payments'] loop
    execute format('select exists (select 1 from %s where clinic_id = $1)', v_table) into v_has using p_clinic;
    if v_has then return true; end if;
  end loop;
  return false;
end $$;

-- As before (20270124100000), with that list.
create or replace function public.admin_remove_empty_clinic(p_clinic uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  perform platform_admin.assert_owner();
  select name into v_name from public.clinics where id = p_clinic for update;
  if v_name is null then raise exception 'No such clinic'; end if;
  if lower(trim(coalesce(p_name, ''))) <> lower(trim(v_name)) then raise exception 'The name you typed is not this clinic''s name.'; end if;
  if platform_admin.has_records(p_clinic) then raise exception 'This clinic has records, so it cannot be deleted from here. Its own admin can delete it in Settings.'; end if;
  -- As in admin_delete_clinic(): these would stop the cascade.
  delete from public.consents where clinic_id = p_clinic;
  delete from public.therapist_shift_assignments where clinic_id = p_clinic;
  delete from public.clinics where id = p_clinic;
  perform platform_admin.log_action(null, 'clinic_deleted', jsonb_build_object('id', p_clinic, 'name', v_name));
end $$;

create table platform_admin.empty_warnings (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  -- The day named in the email; deleting is not offered before it.
  delete_from date not null,
  created_at timestamptz not null default now(),
  tried_at timestamptz,
  attempts int not null default 0,
  emailed_at timestamptz
);
revoke all on platform_admin.empty_warnings from public, anon, authenticated, service_role;
alter table platform_admin.clinic_flags add column archived_at timestamptz;

create function platform_admin.can_warn_empty(p_clinic uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.clinics k
      left join public.clinic_plans p on p.clinic_id = k.id
      left join platform_admin.clinic_flags f on f.clinic_id = k.id
     where k.id = p_clinic and coalesce(p.plan_tier, 'lite') = 'lite' and coalesce(f.billing_mark, 'normal') = 'normal'
       and k.onboarding_completed_at < now() - interval '3 months')
    -- Somebody waiting for a paid plan is not somebody who left.
    and not exists (select 1 from public.plan_requests r where r.clinic_id = p_clinic and r.handled_at is null)
    and platform_admin.contact_email(p_clinic) is not null
    and not platform_admin.has_records(p_clinic);
$$;
-- The last time anybody saved a visit or opened the app there.
create function platform_admin.last_used(p_clinic uuid) returns timestamptz language sql stable set search_path = '' as $$
  select greatest((select max(v.updated_at) from public.visits v where v.clinic_id = p_clinic and not v.deleted),
                  (select max(m.last_active_at) from public.clinic_members m where m.clinic_id = p_clinic),
                  (select k.onboarding_completed_at from public.clinics k where k.id = p_clinic));
$$;
create function platform_admin.can_archive(p_clinic uuid) returns boolean language sql stable set search_path = '' as $$
  select platform_admin.last_used(p_clinic) < now() - interval '6 months'
     and platform_admin.has_records(p_clinic)
     and coalesce((select billing_mark from platform_admin.clinic_flags where clinic_id = p_clinic), 'normal') <> 'test'
     and not exists (select 1 from platform_admin.subscription_payments s where s.clinic_id = p_clinic and s.voided_at is null and s.ended_at is null
                       and s.valid_until >= platform_admin.clinic_today(p_clinic));
$$;

-- ---------- the panel ----------
-- Only the clinics there is something to say about.
create function public.admin_quiet() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select coalesce(jsonb_agg(x.row), '[]') from (
      select jsonb_build_object('id', k.id,
               'canWarn', w.clinic_id is null and platform_admin.can_warn_empty(k.id),
               'warnedAt', w.emailed_at, 'warningWaiting', w.clinic_id is not null and w.emailed_at is null,
               'deleteFrom', case when w.emailed_at is not null and not platform_admin.has_records(k.id) then w.delete_from end,
               'canArchive', f.archived_at is null and platform_admin.can_archive(k.id),
               -- Used again since: it is back by itself.
               'archived', f.archived_at is not null and coalesce(platform_admin.last_used(k.id), f.archived_at) <= f.archived_at) as row
        from public.clinics k
        left join platform_admin.empty_warnings w on w.clinic_id = k.id
        left join platform_admin.clinic_flags f on f.clinic_id = k.id) x
     where (x.row ->> 'canWarn')::boolean or (x.row ->> 'canArchive')::boolean or (x.row ->> 'archived')::boolean
        or (x.row ->> 'warnedAt') is not null or (x.row ->> 'warningWaiting')::boolean);
end $$;

create function public.admin_warn_empty_clinic(p_clinic uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  perform 1 from public.clinics where id = p_clinic for update;
  if exists (select 1 from platform_admin.empty_warnings where clinic_id = p_clinic) then raise exception 'The warning has been sent already.'; end if;
  if not platform_admin.can_warn_empty(p_clinic) then raise exception 'Only a free clinic without any record, three months old, with a confirmed email can be warned.'; end if;
  insert into platform_admin.empty_warnings (clinic_id, delete_from) values (p_clinic, platform_admin.clinic_today(p_clinic) + 30);
  perform platform_admin.log_action(p_clinic, 'empty_warning', jsonb_build_object('deleteFrom', platform_admin.clinic_today(p_clinic) + 30));
  perform platform_admin.send_mail_now();
end $$;

create function public.admin_set_archived(p_clinic uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  if p_on is null then raise exception 'Archive or bring back?'; end if;
  if p_on and not platform_admin.can_archive(p_clinic) then raise exception 'Only a clinic with records, unused for six months and not paying, can be archived.'; end if;
  insert into platform_admin.clinic_flags (clinic_id, archived_at) values (p_clinic, case when p_on then now() end)
    on conflict (clinic_id) do update set archived_at = excluded.archived_at;
  perform platform_admin.log_action(p_clinic, case when p_on then 'archived' else 'unarchived' end);
end $$;

-- ---------- the warning email ----------
-- Only while it is still true: a clinic that has added something since is not written to.
create function platform_admin.has_empty_warnings_due() returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from platform_admin.empty_warnings w where w.emailed_at is null and w.attempts < 30 and platform_admin.can_warn_empty(w.clinic_id));
$$;
create or replace function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) or platform_admin.has_price_notices_due()
     or platform_admin.has_receipts_due() or platform_admin.has_reminders_due() or platform_admin.has_check_mails_due()
     or platform_admin.has_empty_warnings_due() then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $$;

-- The 30 days count from the try that sends it.
create function public.claim_empty_warnings() returns table (
  clinic_id uuid, clinic_name text, contact_name text, contact_email text, joined_on date, delete_from date, attempt int)
language sql security definer set search_path = '' as $$
  with due as (
    select w.clinic_id from platform_admin.empty_warnings w
     where w.emailed_at is null and w.attempts < 30 and platform_admin.can_warn_empty(w.clinic_id)
       and (w.tried_at is null or w.tried_at < now() - least(w.attempts * interval '10 minutes', interval '6 hours'))
     order by w.created_at limit 20 for update skip locked
  ), claimed as (
    update platform_admin.empty_warnings w set tried_at = now(), attempts = w.attempts + 1, delete_from = platform_admin.clinic_today(w.clinic_id) + 30
      from due where w.clinic_id = due.clinic_id returning w.*
  )
  select k.id, k.name, nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), platform_admin.contact_email(k.id),
         (k.onboarding_completed_at at time zone k.timezone)::date, c.delete_from, c.attempts
    from claimed c join public.clinics k on k.id = c.clinic_id left join auth.users u on u.id = platform_admin.billing_contact(k.id);
$$;
create function public.mark_empty_warning_emailed(p_clinic uuid) returns void
language sql security definer set search_path = '' as $$ update platform_admin.empty_warnings set emailed_at = now() where clinic_id = p_clinic and emailed_at is null; $$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_quiet', 'admin_warn_empty_clinic', 'admin_set_archived') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('claim_empty_warnings', 'mark_empty_warning_emailed') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
