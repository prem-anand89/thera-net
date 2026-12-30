-- Working hours keep the date they start on, so changing someone's days no longer changes their past absences.
--
-- The month register, the leave calendar and loss of pay used to judge every past day by today's hours. From now on every
-- change of hours leaves the OLD value here, with the first day it no longer applies (`applies_before`). To know what
-- applied on a day, take the row with the earliest `applies_before` after that day; with none, the live value applied.
--
--   kind       subject_id             value
--   clinic     clinics.id             opening hours, closed weekdays, department hours
--   therapist  therapists.id          own hours and places of work
--   staff      clinic_staff.id        the week (it names shift types by id)
--   shift      shift_templates.id     start and end (support staff follow the type, so its old times are kept too)
--
-- Triggers write it, so every way of changing hours is covered, older copies of the app included. A change counts from the
-- clinic's today; set_hours_start moves that date back (or forward again). Nothing is deleted: a row that no longer holds
-- gets `replaced_at`.
--
-- Additive. No existing row is changed, and there is nothing to fill in: no old hours were kept before this, so days before
-- it goes live keep today's reading until the first change.

create table if not exists public.work_hours_history (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  kind text not null check (kind in ('clinic', 'therapist', 'staff', 'shift')),
  subject_id uuid not null,
  value jsonb not null check (jsonb_typeof(value) = 'object'),
  applies_before date not null,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  replaced_at timestamptz
);
create unique index if not exists work_hours_history_live_idx on public.work_hours_history (subject_id, kind, applies_before) where replaced_at is null;
create index if not exists work_hours_history_clinic_idx on public.work_hours_history (clinic_id) where replaced_at is null;

-- Read and written through the functions below only.
alter table public.work_hours_history enable row level security;
revoke all on public.work_hours_history from anon, authenticated;

create or replace function public.clinic_day(p_clinic uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select nullif(c.timezone, '') from public.clinics c where c.id = p_clinic), 'Asia/Kolkata'))::date
$$;
revoke all on function public.clinic_day(uuid) from public, anon, authenticated;

-- The first change of a day keeps what applied until yesterday; later changes that day have nothing more to keep.
create or replace function public.keep_old_hours(p_clinic uuid, p_kind text, p_subject uuid, p_value jsonb, p_before date) returns void
language sql security definer set search_path = public as $$
  insert into public.work_hours_history (clinic_id, kind, subject_id, value, applies_before, created_by)
  values (p_clinic, p_kind, p_subject, p_value, p_before, auth.uid())
  on conflict (subject_id, kind, applies_before) where replaced_at is null do nothing
$$;
revoke all on function public.keep_old_hours(uuid, text, uuid, jsonb, date) from public, anon, authenticated;

create or replace function public.hours_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'therapists' then
    perform keep_old_hours(old.clinic_id, 'therapist', old.id,
      jsonb_build_object('workingHours', old.working_hours, 'careLocations', old.care_locations), clinic_day(old.clinic_id));
  elsif tg_table_name = 'clinic_staff' then
    perform keep_old_hours(old.clinic_id, 'staff', old.id, jsonb_build_object('shiftSchedule', old.shift_schedule), clinic_day(old.clinic_id));
  elsif tg_table_name = 'shift_templates' then
    -- A deleted type no longer reaches the app, but someone's old week can still name it: its last times stay for good.
    perform keep_old_hours(old.clinic_id, 'shift', old.id, jsonb_build_object('startMinute', old.start_minute, 'endMinute', old.end_minute),
      case when old.removed_at is null and new.removed_at is not null then date '9999-12-31' else clinic_day(old.clinic_id) end);
  else
    perform keep_old_hours(old.id, 'clinic', old.id, jsonb_build_object(
      'bookingStartHour', old.booking_start_hour, 'bookingEndHour', old.booking_end_hour, 'operatingHours', old.operating_hours,
      'closedWeekdays', old.closed_weekdays, 'departmentHours', old.department_hours), clinic_day(old.id));
  end if;
  return null;
end $$;
revoke all on function public.hours_changed() from public, anon, authenticated;

drop trigger if exists therapists_keep_old_hours on public.therapists;
create trigger therapists_keep_old_hours after update on public.therapists for each row
  when (old.working_hours is distinct from new.working_hours or old.care_locations is distinct from new.care_locations)
  execute function public.hours_changed();
drop trigger if exists clinic_staff_keep_old_hours on public.clinic_staff;
create trigger clinic_staff_keep_old_hours after update on public.clinic_staff for each row
  when (old.shift_schedule is distinct from new.shift_schedule)
  execute function public.hours_changed();
drop trigger if exists shift_templates_keep_old_hours on public.shift_templates;
create trigger shift_templates_keep_old_hours after update on public.shift_templates for each row
  when (old.start_minute is distinct from new.start_minute or old.end_minute is distinct from new.end_minute
        or (old.removed_at is null and new.removed_at is not null))
  execute function public.hours_changed();
drop trigger if exists clinics_keep_old_hours on public.clinics;
create trigger clinics_keep_old_hours after update on public.clinics for each row
  when (old.booking_start_hour is distinct from new.booking_start_hour or old.booking_end_hour is distinct from new.booking_end_hour
        or old.operating_hours is distinct from new.operating_hours or old.closed_weekdays is distinct from new.closed_weekdays
        or old.department_hours is distinct from new.department_hours)
  execute function public.hours_changed();

-- What applied before. Any member may read a therapist's, a shift type's and the clinic's (as they may the live ones);
-- support staff's hours only an admin or manager, and each person their own.
create or replace function public.work_hours_history_read(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_all boolean;
begin
  if auth.uid() is null or not is_clinic_member(p_clinic) then raise exception 'Not authorized.' using errcode = '42501'; end if;
  v_all := hr_can_manage(p_clinic);
  return coalesce((
    select jsonb_agg(jsonb_build_object('kind', h.kind, 'subjectId', h.subject_id, 'value', h.value, 'before', h.applies_before) order by h.applies_before)
    from work_hours_history h
    where h.clinic_id = p_clinic and h.replaced_at is null
      and (h.kind <> 'staff' or v_all or is_own_staff(p_clinic, h.subject_id))
  ), '[]'::jsonb);
end $$;
revoke all on function public.work_hours_history_read(uuid) from public, anon;
grant execute on function public.work_hours_history_read(uuid) to authenticated;

-- Makes the hours someone has now count from p_from. Changes dated after it are replaced. With p_keep_earlier it goes back
-- no further than the change before the last one, and only when the last one was made today. False: no earlier hours are kept,
-- so there is no start to move.
create or replace function public.move_hours_start(p_clinic uuid, p_kind text, p_subject uuid, p_from date, p_keep_earlier boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_from date := p_from;
  v_last date;
  v_earlier date;
  v_keep record;
begin
  select max(applies_before) into v_last from work_hours_history
    where subject_id = p_subject and kind = p_kind and replaced_at is null and applies_before < date '9999-12-31';
  if v_last is null then return false; end if;
  if p_keep_earlier then
    if v_last <> clinic_day(p_clinic) then return false; end if;
    select max(applies_before) into v_earlier from work_hours_history
      where subject_id = p_subject and kind = p_kind and replaced_at is null and applies_before < v_last;
    v_from := greatest(v_from, coalesce(v_earlier, v_from));
  end if;
  -- What applied the day before v_from: that value now ends there.
  select * into v_keep from work_hours_history
    where subject_id = p_subject and kind = p_kind and replaced_at is null and applies_before >= least(v_from, v_last) and applies_before <= v_last
    order by applies_before limit 1;
  if v_keep.applies_before = v_from then
    update work_hours_history set replaced_at = now()
      where subject_id = p_subject and kind = p_kind and replaced_at is null and applies_before > v_from and applies_before <= v_last;
    return true;
  end if;
  update work_hours_history set replaced_at = now()
    where subject_id = p_subject and kind = p_kind and replaced_at is null and applies_before >= least(v_from, v_last) and applies_before <= v_last;
  perform keep_old_hours(p_clinic, p_kind, p_subject, v_keep.value, v_from);
  return true;
end $$;
revoke all on function public.move_hours_start(uuid, text, uuid, date, boolean) from public, anon, authenticated;

-- "These hours count from …", asked when hours are saved. Admin or manager, up to a year back, never ahead; a manager not
-- for themselves, as with fixing times (it changes their own past absences).
create or replace function public.set_hours_start(p_clinic uuid, p_kind text, p_subject uuid, p_from date) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_today date := clinic_day(p_clinic);
  v_ids uuid[];
  v_id uuid;
  v_moved boolean;
begin
  if auth.uid() is null or not hr_is_on(p_clinic) or not hr_can_manage(p_clinic) then
    raise exception 'Not authorized.' using errcode = '42501';
  end if;
  if p_from is null or p_from > v_today then raise exception 'New hours can start today or earlier, not later.'; end if;
  if p_from < v_today - 366 then raise exception 'New hours can start up to a year back.'; end if;

  if p_kind = 'therapist' then
    perform 1 from therapists where id = p_subject and clinic_id = p_clinic for update;
  elsif p_kind = 'staff' then
    perform 1 from clinic_staff where id = p_subject and clinic_id = p_clinic for update;
  elsif p_kind = 'shift' then
    perform 1 from shift_templates where id = p_subject and clinic_id = p_clinic for update;
  else
    raise exception 'Unknown kind of hours.';
  end if;
  if not found then raise exception 'Not found.'; end if;

  if p_kind = 'shift' then
    -- The therapists on the type, whose own hours were rewritten with it.
    select coalesce(array_agg(distinct a.therapist_id), '{}') into v_ids from therapist_shift_assignments a
      where a.clinic_id = p_clinic and a.status = 'approved'
        and (a.shift_template_id = p_subject
          or exists (select 1 from jsonb_each(a.day_shifts) d where d.value ->> 'templateId' = p_subject::text));
  end if;

  if not is_clinic_admin(p_clinic) and (
       exists (select 1 from therapists t where t.user_id = auth.uid() and t.clinic_id = p_clinic and (t.id = p_subject or t.id = any (v_ids)))
    or exists (select 1 from clinic_staff s where s.user_id = auth.uid() and s.clinic_id = p_clinic and not s.deleted
         and (s.id = p_subject or exists (select 1 from jsonb_each(s.shift_schedule) d where d.value ->> 'templateId' = p_subject::text)))) then
    raise exception 'Ask an admin to change your own past days.';
  end if;

  v_moved := move_hours_start(p_clinic, p_kind, p_subject, p_from, false);
  if p_kind = 'shift' then
    foreach v_id in array v_ids loop
      perform move_hours_start(p_clinic, 'therapist', v_id, p_from, true);
    end loop;
  end if;
  return v_moved;
end $$;
revoke all on function public.set_hours_start(uuid, text, uuid, date) from public, anon;
grant execute on function public.set_hours_start(uuid, text, uuid, date) to authenticated;
