-- Everyone in a clinic counts once (owner, 27 Dec 2026): a therapist, whose login is included; an office login (an admin or
-- manager who does not treat patients); or a front desk login. Before, a therapist with a login counted twice.
--
-- `clinic_plans.max_members` / `plan_versions.other_logins` stay what they were: every login that is not front desk. The
-- office logins are what is left after the therapists: other_logins - therapists. `enforce_member_seat_cap` keeps that total,
-- which never refuses a login that is allowed. The exact office limit is checked by the invite-therapist function: a login is
-- saved before its therapist entry, so only the invite knows whether an admin will treat patients.
--
-- Starter and Solo get one office login, for an owner who does not treat. Solo has one front desk login instead of two.

-- Corrects the numbers of the day they were set, before any clinic was on Solo; that is why the guard is lifted once.
alter table platform_admin.plan_versions disable trigger keep_started;
insert into platform_admin.plan_versions (plan_tier, starts_on, monthly_paise, yearly_per_month_paise, therapists, front_desk, other_logins, visits_per_month, exercises, active_programs) values
  ('lite', '2026-12-27', null,  null,  1, 0, 2, 50,   10,   5),
  ('solo', '2026-12-27', 42900, 29900, 1, 1, 2, null, null, null)
on conflict (plan_tier, starts_on) do update set front_desk = excluded.front_desk, other_logins = excluded.other_logins;
alter table platform_admin.plan_versions enable trigger keep_started;

-- Clinics on the old standard numbers move along; numbers set by hand stay.
update public.clinic_plans set max_members = 2 where plan_tier in ('lite', 'solo') and max_members = 1;
update public.clinic_plans set max_front_desk = 1 where plan_tier = 'solo' and max_front_desk = 2;

create or replace function public.admin_clinics() returns jsonb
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
      -- Everyone counts once: a login that is neither front desk nor an active therapist's.
      'officeLogins', (select count(*) from public.clinic_members m where m.clinic_id = c.id and m.role <> 'front_desk'
                         and not exists (select 1 from public.therapists t where t.clinic_id = c.id and t.user_id = m.user_id and t.active)),
      'maxOfficeLogins', greatest(o.max_team_seats - o.max_therapists, 0),
      'therapistsWithoutLogin', (select count(*) from public.therapists t where t.clinic_id = c.id and t.active
                         and not exists (select 1 from public.clinic_members m where m.clinic_id = c.id and m.user_id = t.user_id)),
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
