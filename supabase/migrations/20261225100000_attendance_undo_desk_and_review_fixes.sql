-- Review fixes for 20261224100000 (2026-12-19):
--   * Undo at the shared desk puts a front desk person back at the desk (the clock out had cleared at_desk, so the
--     desk bar showed nobody), when nobody else has taken the desk since.
--   * A person's own undo is not an admin fix: `edited` in attendance_day / my_attendance ignores kind 'undo'.
--   * Admins still see untracked people in desk_pin_people (to manage their PIN); only the shared desk list hides them.
--   * Adding a past session locks the person's row first, so two adds at once cannot both pass the overlap check.

create or replace function public.desk_undo_clock_out(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.attendance_sessions%rowtype; v_fd boolean;
begin
  r := public.attendance_session_for_caller(p_session);
  if not public.is_shared_desk(r.clinic_id) then raise exception 'Not authorized.'; end if;
  if r.end_kind is distinct from 'clock_out' or r.ended_by is not null or r.ended_at <= now() - interval '2 minutes' then
    return jsonb_build_object('error', 'Too late to undo. Clock in again.');
  end if;
  perform public.attendance_reopen(r);
  select s.role_kind = 'front_desk' into v_fd from public.clinic_staff s where s.id = r.staff_id;
  if coalesce(v_fd, false) and r.source = 'desk_pin'
     and not exists (select 1 from public.attendance_sessions a
                      where a.clinic_id = r.clinic_id and a.ended_at is null and a.at_desk and a.id <> r.id) then
    update public.attendance_sessions set at_desk = true where id = r.id;
  end if;
  return jsonb_build_object('session_id', r.id);
end $$;

create or replace function public.attendance_insert_past(p_clinic uuid, p_therapist uuid, p_staff uuid,
  p_start timestamptz, p_end timestamptz, p_sched_start timestamptz, p_sched_end timestamptz, p_reason text, p_kind text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_reason text;
begin
  if p_end is null then raise exception 'Choose an end time.'; end if;
  perform public.attendance_check_times(p_start, p_end);
  v_reason := public.attendance_clean_reason(p_reason);
  if v_reason is null then raise exception 'Give a reason for the change.'; end if;
  -- Serialise adds for one person so the overlap check below sees any session added at the same moment.
  perform 1 from public.therapists where id = p_therapist for update;
  perform 1 from public.clinic_staff where id = p_staff for update;
  if public.attendance_overlaps(p_therapist, p_staff, null, p_start, p_end) then
    raise exception 'That overlaps another session for this person.';
  end if;
  insert into public.attendance_sessions (clinic_id, therapist_id, staff_id, user_id, source, clocked_by, ended_by,
    started_at, ended_at, end_kind, scheduled_start_at, scheduled_end_at)
  values (p_clinic, p_therapist, p_staff,
    coalesce((select t.user_id from public.therapists t where t.id = p_therapist),
             (select s.user_id from public.clinic_staff s where s.id = p_staff)),
    'admin', auth.uid(), auth.uid(), p_start, p_end, 'clock_out',
    public.attendance_near(p_sched_start, p_start), public.attendance_near(p_sched_end, p_start))
  returning id into v_id;
  insert into public.attendance_edits (session_id, clinic_id, kind, edited_by, new_started_at, new_ended_at, reason)
  values (v_id, p_clinic, p_kind, auth.uid(), p_start, p_end, v_reason);
  return v_id;
end $$;
revoke all on function public.attendance_insert_past(uuid, uuid, uuid, timestamptz, timestamptz, timestamptz, timestamptz, text, text)
  from public, anon, authenticated;

create or replace function public.attendance_day(p_clinic uuid, p_from timestamptz, p_to timestamptz)
returns table(session_id uuid, kind text, person_id uuid, name text, source text, at_desk boolean,
              started_at timestamptz, ended_at timestamptz, end_kind text, needs_check boolean, off_day boolean,
              scheduled_start_at timestamptz, scheduled_end_at timestamptz,
              clocked_by_name text, ended_by_name text, edited boolean, pending_request uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.hr_can_manage(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Choose up to 62 days.';
  end if;
  return query
    select a.id,
           case when a.therapist_id is not null then 'therapist' when a.staff_id is not null then 'staff' end,
           coalesce(a.therapist_id, a.staff_id),
           coalesce(t.name, s.name, a.person_name),
           a.source, a.at_desk, a.started_at, a.ended_at, a.end_kind, a.needs_check, a.off_day,
           a.scheduled_start_at, a.scheduled_end_at,
           public.attendance_user_name(p_clinic, a.clocked_by),
           public.attendance_user_name(p_clinic, a.ended_by),
           exists (select 1 from public.attendance_edits e where e.session_id = a.id and e.kind <> 'undo'),
           (select q.id from public.attendance_fix_requests q where q.session_id = a.id and q.status = 'pending' limit 1)
      from public.attendance_sessions a
      left join public.therapists t on t.id = a.therapist_id
      left join public.clinic_staff s on s.id = a.staff_id
     where a.clinic_id = p_clinic
       and a.started_at < p_to and coalesce(a.ended_at, 'infinity'::timestamptz) > p_from
     order by a.started_at;
end $$;

create or replace function public.my_attendance(p_clinic uuid, p_from timestamptz, p_to timestamptz)
returns table(session_id uuid, source text, started_at timestamptz, ended_at timestamptz, end_kind text,
              needs_check boolean, off_day boolean, scheduled_start_at timestamptz, scheduled_end_at timestamptz,
              edited boolean, pending_request uuid)
language plpgsql stable security definer set search_path = public as $$
declare v_th uuid; v_st uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or public.is_shared_desk(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Choose up to 62 days.';
  end if;
  select o_therapist, o_staff into v_th, v_st from public.attendance_self_person(p_clinic);
  if v_th is null and v_st is null then return; end if;
  return query
    select a.id, a.source, a.started_at, a.ended_at, a.end_kind, a.needs_check, a.off_day,
           a.scheduled_start_at, a.scheduled_end_at,
           exists (select 1 from public.attendance_edits e where e.session_id = a.id and e.kind <> 'undo'),
           (select q.id from public.attendance_fix_requests q where q.session_id = a.id and q.status = 'pending' limit 1)
      from public.attendance_sessions a
     where a.clinic_id = p_clinic and (a.therapist_id = v_th or a.staff_id = v_st)
       and a.started_at < p_to and coalesce(a.ended_at, 'infinity'::timestamptz) > p_from
     order by a.started_at;
end $$;

create or replace function public.desk_pin_people(p_clinic uuid)
returns table(kind text, id uuid, name text, role_kind text, is_front_desk boolean, has_pin boolean,
              pin_set_at timestamptz, code_expires_at timestamptz, shift_schedule jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_desk boolean;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic)
     or not (public.is_shared_desk(p_clinic) or public.is_clinic_admin(p_clinic)) then
    raise exception 'Not authorized.';
  end if;
  v_desk := public.is_shared_desk(p_clinic);
  return query
    select x.kind, x.id, x.name, x.role_kind, x.is_front_desk,
           (p.pin_hash is not null), p.set_at,
           case when p.setup_expires_at > now() then p.setup_expires_at end,
           x.shift_schedule
    from (
      select 'therapist'::text as kind, t.id, t.name, null::text as role_kind, false as is_front_desk,
             null::jsonb as shift_schedule
        from public.therapists t
       where t.clinic_id = p_clinic and t.active and (t.user_id is null or t.desk_pin_only)
         and (not v_desk or public.attendance_tracked(p_clinic, t.id, null))
      union all
      select 'staff'::text, s.id, s.name, s.role_kind, s.role_kind = 'front_desk', s.shift_schedule
        from public.clinic_staff s
       where s.clinic_id = p_clinic and s.active and not s.deleted and (s.user_id is null or s.desk_pin_only)
         and (not v_desk or public.attendance_tracked(p_clinic, null, s.id))
    ) x
    left join public.desk_pins p
      on p.clinic_id = p_clinic
     and ((x.kind = 'therapist' and p.therapist_id = x.id) or (x.kind = 'staff' and p.staff_id = x.id))
    order by x.is_front_desk desc, x.name;
end $$;
