-- The owner's admin page (/platform-admin), first part: who may enter, the list of clinics, and changing a plan.
--
-- Every admin_* function starts with platform_admin.assert_owner(): the login must be on the owner list AND have given an
-- authenticator code in the last 12 hours. Counts only: nothing here reads or returns a patient's details.

-- ---------- who may enter ----------
create table platform_admin.owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create function platform_admin.assert_owner() returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_code_at timestamptz;
begin
  if not exists (select 1 from platform_admin.owners where user_id = auth.uid()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  -- A signed-in phone stays signed in for months, so an old code is not enough.
  select max(to_timestamp((a ->> 'timestamp')::double precision)) into v_code_at
    from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]' end) a
   where a ->> 'method' = 'totp';
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' or v_code_at is null or v_code_at < now() - interval '12 hours' then
    raise exception 'Enter your code' using errcode = '42501', hint = 'second_step';
  end if;
end $$;

-- Run by hand in the SQL editor, never from the app. It refuses a login without a confirmed authenticator: until there is
-- one, whoever knows the password could add their own.
create function platform_admin.make_owner(p_email text) returns text
language plpgsql set search_path = '' as $$
declare
  v_user uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then raise exception 'No login with that email'; end if;
  if not exists (select 1 from auth.mfa_factors where user_id = v_user and factor_type = 'totp' and status = 'verified') then
    raise exception 'Set up the authenticator app on this login first';
  end if;
  insert into platform_admin.owners (user_id) values (v_user) on conflict do nothing;
  -- Only shows the menu link. What may be read is decided by the table above.
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || '{"platform_owner": true}' where id = v_user;
  return 'Done. Sign out and in again to see the link.';
end $$;

-- ---------- what the page keeps ----------
create table platform_admin.actions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references public.clinics (id) on delete cascade,
  action text not null,
  details jsonb not null default '{}',
  note text,
  actor uuid,
  created_at timestamptz not null default now()
);
create index actions_clinic on platform_admin.actions (clinic_id, created_at desc);

create table platform_admin.clinic_flags (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  billing_mark text not null default 'normal' check (billing_mark in ('normal', 'free', 'test')),
  billing_contact uuid references auth.users (id) on delete set null
);

create table platform_admin.scheduled_plan_changes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  from_tier text not null,
  to_tier text not null,
  on_date date not null,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  cancelled_at timestamptz
);
create unique index one_open_plan_change on platform_admin.scheduled_plan_changes (clinic_id) where done_at is null and cancelled_at is null;

create function platform_admin.log_action(p_clinic uuid, p_action text, p_details jsonb default '{}', p_note text default null) returns void
language sql set search_path = '' as $$
  insert into platform_admin.actions (clinic_id, action, details, note, actor) values (p_clinic, p_action, p_details, nullif(trim(p_note), ''), auth.uid());
$$;

-- Who to write to: the one chosen on the page, else who made the clinic, else the earliest admin. Always someone who is an admin now.
create function platform_admin.billing_contact(p_clinic uuid) returns uuid
language sql stable set search_path = '' as $$
  select m.user_id
    from public.clinic_members m
    join public.clinics c on c.id = m.clinic_id
    left join platform_admin.clinic_flags f on f.clinic_id = m.clinic_id
   where m.clinic_id = p_clinic and m.role = 'admin'
   order by (m.user_id = f.billing_contact) desc nulls last, (m.user_id = c.created_by) desc nulls last, m.updated_at, m.user_id
   limit 1;
$$;

-- ---------- reading ----------
create function public.admin_clinics() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.clinic_id, 'name', o.clinic_name, 'phone', nullif(trim(o.clinic_phone), ''), 'countryCode', c.default_country_code,
      'joinedAt', o.onboarding_completed_at, 'tier', coalesce(o.plan_tier, 'lite'), 'status', coalesce(o.plan_status, 'active'),
      'mark', coalesce(f.billing_mark, 'normal'),
      'visitsThisMonth', o.visits_this_month, 'visitCap', o.visit_cap_per_month,
      'therapists', o.therapists_used, 'maxTherapists', o.max_therapists,
      'frontDesk', o.front_desk_logins, 'maxFrontDesk', o.max_front_desk,
      'otherLogins', o.other_logins, 'maxOtherLogins', o.max_team_seats,
      'services', (select count(*) from public.service_catalog s where s.clinic_id = c.id and s.active),
      'patients', (select count(*) from public.patients p where p.clinic_id = c.id and p.deleted_at is null),
      'visits', (select count(*) from public.visits v where v.clinic_id = c.id and not v.deleted),
      'lastVisitSavedAt', o.latest_visit_change,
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
end $$;

-- One clinic: what it did in the last 30 days, who its admins are, and what happened to its plan.
create function public.admin_clinic(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
           and a.table_name in ('patients', 'visits', 'consultation_notes', 'invoices', 'payments', 'admissions')
         group by 1) x)
      || jsonb_build_object(
        'appointments', (select count(*) from public.appointments where clinic_id = p_clinic and created_at > v_since),
        'enquiries', (select count(*) from public.appointment_requests where clinic_id = p_clinic and created_at > v_since),
        'leave', (select count(*) from public.leave_requests where clinic_id = p_clinic and created_at > v_since),
        'attendance', (select count(*) from public.attendance_sessions where clinic_id = p_clinic and started_at > v_since),
        'homePrograms', (select count(*) from public.programs where clinic_id = p_clinic and created_at > v_since)),
    'admins', (select coalesce(jsonb_agg(jsonb_build_object('userId', m.user_id, 'email', u.email, 'contact', m.user_id = platform_admin.billing_contact(p_clinic),
                        'name', coalesce(nullif(trim(m.display_name), ''), nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''))) order by m.updated_at), '[]')
                 from public.clinic_members m join auth.users u on u.id = m.user_id where m.clinic_id = p_clinic and m.role = 'admin'),
    'history', (select coalesce(jsonb_agg(h.row order by h.at desc), '[]') from (
        select a.changed_at at, jsonb_build_object('at', a.changed_at, 'action', 'plan', 'from', a.old_tier, 'to', a.new_tier) as row
          from platform_admin.clinic_plans_audit a where a.clinic_id = p_clinic and a.old_tier is distinct from a.new_tier
        union all
        select x.created_at, jsonb_build_object('at', x.created_at, 'action', x.action, 'details', x.details, 'note', x.note)
          from platform_admin.actions x where x.clinic_id = p_clinic and x.action <> 'change_plan'
        order by 1 desc limit 50) h)
  );
end $$;

-- Logins that belong to no clinic: signed up and stopped, or their clinic was deleted.
create function public.admin_people_without_clinic() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'email', u.email, 'name', coalesce(u.raw_user_meta_data ->> 'display_name', u.raw_user_meta_data ->> 'full_name'),
             'signedUpAt', u.created_at, 'lastSignInAt', u.last_sign_in_at, 'invited', u.invited_at is not null, 'confirmed', u.email_confirmed_at is not null,
             'chosePlan', u.raw_user_meta_data ->> 'chosen_plan') order by u.created_at desc), '[]')
      from auth.users u
     where not exists (select 1 from public.clinic_members m where m.user_id = u.id) and u.created_at < now() - interval '1 hour'
  );
end $$;

-- ---------- changing ----------
-- Now, or on a later day (the clinic's own date). Limits set by hand for the clinic are kept, as in the SQL editor.
create function public.admin_change_plan(p_clinic uuid, p_tier text, p_on date default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_now text;
begin
  perform platform_admin.assert_owner();
  if public.plan_tier_rank(p_tier) is null then raise exception 'Unknown plan.'; end if;
  perform 1 from public.clinics where id = p_clinic for update;
  if not found then raise exception 'No such clinic'; end if;
  select plan_tier into v_now from public.clinic_plans where clinic_id = p_clinic;
  v_now := coalesce(v_now, 'lite');
  if v_now = p_tier then raise exception 'This clinic is already on that plan.'; end if;
  -- One planned change at a time: a new decision replaces it.
  update platform_admin.scheduled_plan_changes set cancelled_at = now() where clinic_id = p_clinic and done_at is null and cancelled_at is null;
  if p_on is not null then
    if p_on <= platform_admin.clinic_today(p_clinic) then raise exception 'Choose a later day, or change it now.'; end if;
    insert into platform_admin.scheduled_plan_changes (clinic_id, from_tier, to_tier, on_date) values (p_clinic, v_now, p_tier, p_on);
    perform platform_admin.log_action(p_clinic, 'plan_later', jsonb_build_object('from', v_now, 'to', p_tier, 'on', p_on), p_note);
  else
    perform platform_admin.set_clinic_tier(p_clinic, p_tier, null, true);
    perform platform_admin.log_action(p_clinic, 'change_plan', jsonb_build_object('from', v_now, 'to', p_tier), p_note);
  end if;
end $$;

create function public.admin_cancel_planned_change(p_clinic uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  update platform_admin.scheduled_plan_changes set cancelled_at = now() where clinic_id = p_clinic and done_at is null and cancelled_at is null;
  if found then perform platform_admin.log_action(p_clinic, 'plan_later_cancelled'); end if;
end $$;

-- Normal, free by choice, or a test clinic; and who to write to (null = work it out).
create function public.admin_set_clinic_flags(p_clinic uuid, p_mark text, p_contact uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  if p_contact is not null and not exists (select 1 from public.clinic_members where clinic_id = p_clinic and user_id = p_contact and role = 'admin') then
    raise exception 'That person is not an admin of this clinic.';
  end if;
  insert into platform_admin.clinic_flags (clinic_id, billing_mark, billing_contact) values (p_clinic, p_mark, p_contact)
  on conflict (clinic_id) do update set billing_mark = excluded.billing_mark, billing_contact = excluded.billing_contact;
  perform platform_admin.log_action(p_clinic, 'flags', jsonb_build_object('mark', p_mark));
end $$;

create function public.admin_add_note(p_clinic uuid, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  if coalesce(trim(p_note), '') = '' then raise exception 'Write something first.'; end if;
  perform platform_admin.log_action(p_clinic, 'note', '{}', left(p_note, 2000));
end $$;

create function public.admin_close_request(p_request uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid;
begin
  perform platform_admin.assert_owner();
  update public.plan_requests set handled_at = now(), note = coalesce(nullif(trim(p_note), ''), note)
   where id = p_request and handled_at is null returning clinic_id into v_clinic;
  if v_clinic is null then raise exception 'That request is already closed.'; end if;
  perform platform_admin.log_action(v_clinic, 'request_closed', '{}', p_note);
end $$;

-- ---------- planned changes ----------
-- If the plan has changed since it was planned, the planned change is dropped: the newer decision wins.
create function platform_admin.run_planned_changes() returns int
language plpgsql set search_path = '' as $$
declare
  r record;
  v_done int := 0;
begin
  for r in
    select x.id, x.clinic_id, x.from_tier, x.to_tier, coalesce(p.plan_tier, 'lite') as now_tier
      from platform_admin.scheduled_plan_changes x
      left join public.clinic_plans p on p.clinic_id = x.clinic_id
     where x.done_at is null and x.cancelled_at is null and x.on_date <= platform_admin.clinic_today(x.clinic_id)
       for update of x skip locked
  loop
    begin
      if r.now_tier = r.from_tier then
        perform platform_admin.set_clinic_tier(r.clinic_id, r.to_tier, null, true);
        update platform_admin.scheduled_plan_changes set done_at = now() where id = r.id;
        perform platform_admin.log_action(r.clinic_id, 'change_plan', jsonb_build_object('from', r.from_tier, 'to', r.to_tier, 'planned', true));
        v_done := v_done + 1;
      else
        update platform_admin.scheduled_plan_changes set cancelled_at = now() where id = r.id;
        perform platform_admin.log_action(r.clinic_id, 'plan_later_dropped', jsonb_build_object('to', r.to_tier));
      end if;
    exception when others then
      -- One clinic never holds up the others; it is tried again next hour.
      raise warning 'planned plan change %: %', r.id, sqlerrm;
    end;
  end loop;
  return v_done;
end $$;
select cron.schedule('planned-plan-changes', '7 * * * *', 'select platform_admin.run_planned_changes()');

-- ---------- who may call what ----------
revoke all on all tables in schema platform_admin from public, anon, authenticated, service_role;
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'admin_clinics', 'admin_clinic', 'admin_people_without_clinic', 'admin_change_plan', 'admin_cancel_planned_change',
    'admin_set_clinic_flags', 'admin_add_note', 'admin_close_request')
  loop
    -- Signed-in people may call them; assert_owner() then turns away everyone but the owner.
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
