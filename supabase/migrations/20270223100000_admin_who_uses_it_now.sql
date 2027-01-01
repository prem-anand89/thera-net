-- The admin panel puts the clinics that use TheraNet first: who uses it now, when each was last contacted, and the day the
-- owner wants to come back to one. Counts and times only, never a patient's details.

/** WhatsApp is noted when the owner opens it from the panel; emails are in `messages`. */
create table platform_admin.clinic_contacts (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  whatsapp_at timestamptz,
  follow_up_on date,
  follow_up_note text check (char_length(follow_up_note) <= 500),
  -- When the day was chosen: what the clinic asks for after that is news, and shows at once.
  follow_up_set_at timestamptz,
  -- Set by itself after a message: the clinic is off the list until then, and comes back only if there is still a reason.
  follow_up_auto boolean not null default false
);
/** A clinic's admin opened the list of plans. At most one an hour, kept 90 days. */
create table platform_admin.plan_looks (
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  at timestamptz not null default now()
);
create index plan_looks_clinic on platform_admin.plan_looks (clinic_id, at);
alter table platform_admin.clinic_contacts enable row level security;
alter table platform_admin.plan_looks enable row level security;
revoke all on platform_admin.clinic_contacts, platform_admin.plan_looks from public, anon, authenticated, service_role;

/** One line per clinic, light enough to ask every minute. */
create function public.admin_clinic_activity() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform platform_admin.assert_owner();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id,
      -- The newest thing one of its people saved (not a background job, nor TheraNet's owner), or the app being opened, which is
      -- stamped once a day.
      'lastUsedAt', greatest(
        (select a.changed_at from public.audit_log a where a.clinic_id = c.id and a.changed_at > now() - interval '30 days'
            and exists (select 1 from public.clinic_members w where w.clinic_id = c.id and w.user_id = a.changed_by) order by a.changed_at desc limit 1),
        (select max(m.last_active_at) from public.clinic_members m where m.clinic_id = c.id)),
      'visitsToday', v.today, 'visitsWeek', v.week, 'visitsWeekBefore', v.week_before,
      'planLooks', (select count(*) from platform_admin.plan_looks l where l.clinic_id = c.id and l.at > now() - interval '14 days'),
      'planLookedAt', (select max(l.at) from platform_admin.plan_looks l where l.clinic_id = c.id),
      'whatsappAt', k.whatsapp_at,
      'email', (select jsonb_build_object('at', coalesce(m.emailed_at, m.created_at),
                  'state', case when m.emailed_at is not null then coalesce(m.outcome, 'sent') when m.attempts > 0 then 'failing' else 'waiting' end)
                  from platform_admin.messages m where m.clinic_id = c.id order by m.created_at desc limit 1),
      'followUpOn', k.follow_up_on, 'followUpNote', k.follow_up_note, 'followUpSetAt', k.follow_up_set_at, 'followUpAuto', coalesce(k.follow_up_auto, false))), '[]')
      from public.clinics c
      left join platform_admin.clinic_contacts k on k.clinic_id = c.id
      cross join lateral (select (now() at time zone c.timezone)::date as d) t
      cross join lateral (
        select count(*) filter (where x.visit_date = t.d) as today,
               count(*) filter (where x.visit_date > t.d - 7 and x.visit_date <= t.d) as week,
               count(*) filter (where x.visit_date > t.d - 14 and x.visit_date <= t.d - 7) as week_before
          from public.visits x where x.clinic_id = c.id and not x.deleted and x.visit_date > t.d - 14) v
     where c.onboarding_completed_at is not null);
end $$;

/** Visits by week for one clinic: eight times seven days, oldest first; the last one ends today. */
create function public.admin_clinic_weeks(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_today date := platform_admin.clinic_today(p_clinic);
begin
  perform platform_admin.assert_owner();
  return (select jsonb_agg(jsonb_build_object('from', v_today - w * 7 - 6, 'visits',
            (select count(*) from public.visits v where v.clinic_id = p_clinic and not v.deleted and v.visit_date between v_today - w * 7 - 6 and v_today - w * 7)) order by w desc)
            from generate_series(0, 7) w);
end $$;

/** The owner opened WhatsApp for this clinic. Whether the message was sent is not known. */
create function public.admin_note_whatsapp(p_clinic uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  perform platform_admin.assert_owner();
  insert into platform_admin.clinic_contacts (clinic_id, whatsapp_at) values (p_clinic, now())
  on conflict (clinic_id) do update set whatsapp_at = excluded.whatsapp_at;
  perform platform_admin.log_action(p_clinic, 'whatsapp');
end $$;

/** The day to come back to a clinic; null takes it off. A note is kept in the history too. */
create function public.admin_set_follow_up(p_clinic uuid, p_on date, p_note text default null, p_auto boolean default false) returns void
language plpgsql security definer set search_path to '' as $$
declare
  v_note text := nullif(left(trim(p_note), 500), '');
  v_before text;
begin
  perform platform_admin.assert_owner();
  -- A day's room: where the owner is, it may still be yesterday.
  if p_on < platform_admin.today() - 1 then raise exception 'Choose a later day.'; end if;
  select follow_up_note into v_before from platform_admin.clinic_contacts where clinic_id = p_clinic;
  insert into platform_admin.clinic_contacts (clinic_id, follow_up_on, follow_up_note, follow_up_set_at, follow_up_auto)
    values (p_clinic, p_on, v_note, case when p_on is not null then now() end, p_on is not null and coalesce(p_auto, false))
  on conflict (clinic_id) do update set follow_up_on = excluded.follow_up_on, follow_up_note = excluded.follow_up_note,
    follow_up_set_at = excluded.follow_up_set_at, follow_up_auto = excluded.follow_up_auto;
  if v_note is distinct from v_before and v_note is not null then perform platform_admin.log_action(p_clinic, 'note', '{}', v_note); end if;
end $$;

/** From the app, when a clinic's admin opens the list of plans. */
create function public.note_plan_look(p_clinic uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_clinic_admin(p_clinic) then return; end if;
  if exists (select 1 from platform_admin.plan_looks where clinic_id = p_clinic and at > now() - interval '1 hour') then return; end if;
  delete from platform_admin.plan_looks where clinic_id = p_clinic and at < now() - interval '90 days';
  insert into platform_admin.plan_looks (clinic_id) values (p_clinic);
end $$;

revoke all on function public.admin_clinic_activity(), public.admin_clinic_weeks(uuid), public.admin_note_whatsapp(uuid), public.admin_set_follow_up(uuid, date, text, boolean), public.note_plan_look(uuid) from public, anon;
grant execute on function public.admin_clinic_activity(), public.admin_clinic_weeks(uuid), public.admin_note_whatsapp(uuid), public.admin_set_follow_up(uuid, date, text, boolean), public.note_plan_look(uuid) to authenticated;
notify pgrst, 'reload schema';
