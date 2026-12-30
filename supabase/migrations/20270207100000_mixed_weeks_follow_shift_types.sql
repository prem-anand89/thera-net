-- Days on a shift type in a mixed week follow that shift type.
--
-- A week that mixes shift types with Custom or clinic-hours days is one custom row holding the whole week's times, so new
-- times on a shift type never reached it. The row now also remembers which days are on which shift type:
--   day_shifts = {"1": {"templateId": "<shift_templates.id>", "breakStartMinute": 780 | null}, ...}   (0 = Sunday)
-- NULL = a row saved before this, or by an older copy of the app: times only, as before.
--
-- Additive. No existing row is changed, and an older copy of the app, which sends no day shifts and does not read the
-- column, keeps working. custom_hours still holds the whole week's times and stays what everything else reads.

alter table public.therapist_shift_assignments
  add column if not exists day_shifts jsonb;

alter table public.therapist_shift_assignments
  drop constraint if exists therapist_shift_assignments_day_shifts_check;
alter table public.therapist_shift_assignments
  add constraint therapist_shift_assignments_day_shifts_check
  check (day_shifts is null or (custom_hours is not null and jsonb_typeof(day_shifts) = 'object'));

-- The week's times and day shifts with every named day set from its shift type as it stands now. A moved lunch that no
-- longer fits goes back to the type's own, as update_shift_template does for shift rows.
create or replace function public.resolve_day_shifts(p_clinic_id uuid, p_hours jsonb, p_day_shifts jsonb)
returns table (hours jsonb, day_shifts jsonb)
language plpgsql security definer set search_path to 'public' as $$
declare
  v_day text;
  v_entry jsonb;
  v_shift record;
  v_break integer;
begin
  hours := p_hours;
  day_shifts := '{}'::jsonb;
  if jsonb_typeof(p_day_shifts) <> 'object' then raise exception 'Invalid shift days.'; end if;
  for v_day, v_entry in select key, value from jsonb_each(p_day_shifts) loop
    if v_day !~ '^[0-6]$' then raise exception 'Invalid shift days.'; end if;
    select * into v_shift from shift_templates
      where id::text = v_entry ->> 'templateId' and clinic_id = p_clinic_id and removed_at is null;
    if not found then raise exception 'Shift template no longer available.'; end if;
    v_break := (v_entry ->> 'breakStartMinute')::integer;
    if v_break <= v_shift.start_minute or v_break + v_shift.break_duration_minutes >= v_shift.end_minute then
      v_break := null;
    end if;
    hours := derive_working_hours(
      hours, array[v_day::integer], v_shift.start_minute, v_shift.end_minute,
      coalesce(v_break, v_shift.default_break_start_minute), v_shift.break_duration_minutes
    );
    day_shifts := day_shifts || jsonb_build_object(
      v_day, jsonb_build_object('templateId', v_shift.id, 'breakStartMinute', v_break)
    );
  end loop;
  return next;
end $$;

revoke execute on function public.resolve_day_shifts(uuid, jsonb, jsonb) from public, anon, authenticated;

-- assign_custom_hours: unchanged from 20261011094000 but for p_day_shifts.
drop function if exists public.assign_custom_hours(uuid, jsonb);
create function public.assign_custom_hours(p_therapist_id uuid, p_custom_hours jsonb, p_day_shifts jsonb default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_clinic_id uuid;
  v_id uuid;
  v_hours jsonb := p_custom_hours;
  v_days jsonb;
begin
  select clinic_id into v_clinic_id from therapists where id = p_therapist_id for update;
  if not found then raise exception 'Therapist not found.'; end if;
  if not (is_clinic_admin(v_clinic_id) or is_front_desk(v_clinic_id)) then
    raise exception 'Not authorized.';
  end if;

  update therapist_shift_assignments set status = 'superseded', updated_at = now()
    where therapist_id = p_therapist_id and status = 'pending';

  if p_custom_hours is null or p_custom_hours = 'null'::jsonb then
    -- "Clinic hours": zero assignments + working_hours = null.
    perform supersede_all_assignments(p_therapist_id);
    update therapists set working_hours = null, updated_at = now() where id = p_therapist_id;
    return null;
  end if;

  if p_day_shifts is not null and p_day_shifts <> 'null'::jsonb then
    select r.hours, r.day_shifts into v_hours, v_days from resolve_day_shifts(v_clinic_id, p_custom_hours, p_day_shifts) r;
  end if;

  -- Supersede/write BEFORE inserting the new row so
  -- supersede_all_assignments() can't sweep the brand-new row.
  perform apply_custom_hours(p_therapist_id, v_hours);

  insert into therapist_shift_assignments (
    clinic_id, therapist_id, custom_hours, day_shifts, status, decided_by, decided_at
  ) values (
    v_clinic_id, p_therapist_id, v_hours, v_days, 'approved', auth.uid(), now()
  ) returning id into v_id;

  return v_id;
end $$;

revoke execute on function public.assign_custom_hours(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.assign_custom_hours(uuid, jsonb, jsonb) to authenticated;

-- request_custom_hours: unchanged from 20261011094000 but for p_day_shifts.
drop function if exists public.request_custom_hours(uuid, jsonb, text);
create function public.request_custom_hours(p_therapist_id uuid, p_custom_hours jsonb, p_note text default null, p_day_shifts jsonb default null)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare
  v_clinic_id uuid;
  v_id uuid;
  v_hours jsonb := p_custom_hours;
  v_days jsonb;
begin
  select clinic_id into v_clinic_id from therapists where id = p_therapist_id for update;
  if not found then raise exception 'Therapist not found.'; end if;
  if not is_own_therapist(v_clinic_id, p_therapist_id) then
    raise exception 'Not authorized.';
  end if;
  if p_custom_hours is not null and p_custom_hours <> 'null'::jsonb then
    if p_day_shifts is not null and p_day_shifts <> 'null'::jsonb then
      select r.hours, r.day_shifts into v_hours, v_days from resolve_day_shifts(v_clinic_id, p_custom_hours, p_day_shifts) r;
    end if;
    if not working_hours_valid(v_hours) then
      raise exception 'Working hours must be non-overlapping times within the day, earliest first.';
    end if;
  end if;

  update therapist_shift_assignments set status = 'superseded', updated_at = now()
    where therapist_id = p_therapist_id and status = 'pending';

  insert into therapist_shift_assignments (
    clinic_id, therapist_id, custom_hours, day_shifts, note, status, requested_by
  ) values (
    -- SQL NULL ("Clinic hours") is stored as the JSON-null sentinel.
    v_clinic_id, p_therapist_id, coalesce(v_hours, 'null'::jsonb), v_days,
    nullif(trim(both from p_note), ''), 'pending', auth.uid()
  ) returning id into v_id;

  return v_id;
end $$;

revoke execute on function public.request_custom_hours(uuid, jsonb, text, jsonb) from public, anon;
grant execute on function public.request_custom_hours(uuid, jsonb, text, jsonb) to authenticated;

-- update_shift_template: unchanged from 20261011091000 but for the second loop, and a moved lunch that would now start or
-- end the shift goes back to the type's own (it used to refuse the new times with an error).
create or replace function public.update_shift_template(
  p_template_id uuid,
  p_name text,
  p_start_minute integer,
  p_end_minute integer,
  p_break_duration_minutes integer,
  p_default_break_start_minute integer,
  p_active boolean default true
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_clinic_id uuid;
  v_row record;
  v_hours jsonb;
  v_break_start integer;
  v_day text;
  v_entry jsonb;
  v_days jsonb;
begin
  select clinic_id into v_clinic_id from shift_templates where id = p_template_id for update;
  if not found then raise exception 'Shift template not found.'; end if;
  if not (is_clinic_admin(v_clinic_id) or is_front_desk(v_clinic_id)) then
    raise exception 'Not authorized.';
  end if;

  update shift_templates set
    name = trim(p_name),
    start_minute = p_start_minute,
    end_minute = p_end_minute,
    break_duration_minutes = p_break_duration_minutes,
    default_break_start_minute = p_default_break_start_minute,
    active = p_active,
    updated_at = now()
  where id = p_template_id;

  for v_row in
    select therapist_id, id, weekdays, break_start_minute
    from therapist_shift_assignments
    where shift_template_id = p_template_id and status = 'approved'
  loop
    v_break_start := v_row.break_start_minute;
    if v_break_start is not null and (
      v_break_start <= p_start_minute or v_break_start + p_break_duration_minutes >= p_end_minute
    ) then
      v_break_start := null;
      update therapist_shift_assignments set break_start_minute = null, updated_at = now() where id = v_row.id;
    end if;

    select working_hours into v_hours from therapists where id = v_row.therapist_id;
    v_hours := derive_working_hours(
      v_hours, v_row.weekdays, p_start_minute, p_end_minute,
      coalesce(v_break_start, p_default_break_start_minute), p_break_duration_minutes
    );
    if not working_hours_valid(v_hours) then
      raise exception 'Derived working hours are invalid for therapist %.', v_row.therapist_id;
    end if;
    update therapists set working_hours = v_hours, updated_at = now() where id = v_row.therapist_id;
  end loop;

  -- Mixed weeks: only the days on this type take the new times. A request still waiting is brought up to date too, so
  -- approving it gives what the type is now.
  for v_row in
    select a.therapist_id, a.id, a.status, a.custom_hours, a.day_shifts
    from therapist_shift_assignments a
    where a.clinic_id = v_clinic_id and a.status in ('approved', 'pending') and a.day_shifts is not null
      and exists (select 1 from jsonb_each(a.day_shifts) d where d.value ->> 'templateId' = p_template_id::text)
  loop
    v_hours := v_row.custom_hours;
    v_days := v_row.day_shifts;
    for v_day, v_entry in select key, value from jsonb_each(v_row.day_shifts) where value ->> 'templateId' = p_template_id::text loop
      v_break_start := (v_entry ->> 'breakStartMinute')::integer;
      if v_break_start <= p_start_minute or v_break_start + p_break_duration_minutes >= p_end_minute then
        v_break_start := null;
      end if;
      v_hours := derive_working_hours(
        v_hours, array[v_day::integer], p_start_minute, p_end_minute,
        coalesce(v_break_start, p_default_break_start_minute), p_break_duration_minutes
      );
      v_days := v_days || jsonb_build_object(
        v_day, jsonb_build_object('templateId', p_template_id, 'breakStartMinute', v_break_start)
      );
    end loop;
    if not working_hours_valid(v_hours) then
      raise exception 'Derived working hours are invalid for therapist %.', v_row.therapist_id;
    end if;
    update therapist_shift_assignments set custom_hours = v_hours, day_shifts = v_days, updated_at = now() where id = v_row.id;
    if v_row.status = 'approved' then
      update therapists set working_hours = v_hours, updated_at = now() where id = v_row.therapist_id;
    end if;
  end loop;
end $$;

-- delete_shift_template: unchanged from 20261214100000 but for counting days of mixed weeks.
create or replace function public.delete_shift_template(
  p_template_id uuid
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_clinic_id uuid;
  v_active_usage integer;
  v_staff_usage integer;
begin
  select clinic_id into v_clinic_id from shift_templates where id = p_template_id and removed_at is null;
  if not found then raise exception 'Shift template not found.'; end if;
  if not (is_clinic_admin(v_clinic_id) or is_front_desk(v_clinic_id)) then
    raise exception 'Not authorized.';
  end if;

  select count(*) into v_active_usage
  from therapist_shift_assignments
  where status in ('approved', 'pending')
    and (
      shift_template_id = p_template_id
      or exists (select 1 from jsonb_each(day_shifts) d where d.value ->> 'templateId' = p_template_id::text)
    );

  if v_active_usage > 0 then
    raise exception 'Cannot delete template that is currently assigned to staff. Deactivate it or unassign staff first.';
  end if;

  select count(*) into v_staff_usage
  from public.clinic_staff s
  where s.clinic_id = v_clinic_id
    and s.active
    and not s.deleted
    and exists (
      select 1
      from jsonb_each(s.shift_schedule) as day_entry(day_key, day_val)
      where day_val ->> 'kind' = 'template'
        and day_val ->> 'templateId' = p_template_id::text
    );

  if v_staff_usage > 0 then
    raise exception 'Cannot delete template that is assigned to support staff. Unassign them first.';
  end if;

  delete from therapist_shift_assignments where shift_template_id = p_template_id;
  update shift_templates
     set active = false,
         removed_at = now(),
         updated_at = now()
   where id = p_template_id;
end $$;
