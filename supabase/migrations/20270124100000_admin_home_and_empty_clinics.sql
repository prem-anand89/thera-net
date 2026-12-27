-- The owner's admin page: Home (how the last weeks went, and what happened lately), and deleting a clinic that was never used.
-- Clinic names and counts only; the activity log is read for its table, clinic and time, never its old_data or new_data.

-- `weeks`: eight times seven days, oldest first, the last one ending now. Test clinics are left out of everything.
create function public.admin_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
end $$;

-- Only a clinic with no records at all, and only with its name typed. One with records is deleted by its own admin, in Settings.
-- Its people keep their logins. Deleted patients count as records too.
create function public.admin_remove_empty_clinic(p_clinic uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
  v_table text;
  v_has boolean;
begin
  perform platform_admin.assert_owner();
  select name into v_name from public.clinics where id = p_clinic for update;
  if v_name is null then raise exception 'No such clinic'; end if;
  if lower(trim(coalesce(p_name, ''))) <> lower(trim(v_name)) then raise exception 'The name you typed is not this clinic''s name.'; end if;
  foreach v_table in array array['public.patients', 'public.visits', 'public.invoices', 'public.payments', 'public.patient_advances', 'public.consultation_notes',
                                 'public.admissions', 'public.appointments', 'public.programs', 'public.clinic_expenses', 'public.pay_months', 'public.therapist_pay_payments', 'public.attendance_sessions', 'public.leave_requests', 'public.appointment_requests', 'platform_admin.subscription_payments'] loop
    execute format('select exists (select 1 from %s where clinic_id = $1)', v_table) into v_has using p_clinic;
    if v_has then raise exception 'This clinic has records, so it cannot be deleted from here. Its own admin can delete it in Settings.'; end if;
  end loop;
  -- As in admin_delete_clinic(): these would stop the cascade.
  delete from public.consents where clinic_id = p_clinic;
  delete from public.therapist_shift_assignments where clinic_id = p_clinic;
  delete from public.clinics where id = p_clinic;
  perform platform_admin.log_action(null, 'clinic_deleted', jsonb_build_object('id', p_clinic, 'name', v_name));
end $$;

revoke all on function public.admin_home() from public, anon, service_role;
revoke all on function public.admin_remove_empty_clinic(uuid, text) from public, anon, service_role;
grant execute on function public.admin_home() to authenticated;
grant execute on function public.admin_remove_empty_clinic(uuid, text) to authenticated;
