-- Step 9 of the workflow plan, the parts that need the database. No row is changed.
--  1. Home programs that have ended no longer count toward the plan's limit of active programs (C11).
--  2. Withdrawing leave that was already approved tells those who decide leave (C22).
--  3. Close the day: the cash counted at the end of a day, beside what was expected (I3).
--  4. The two columns behind Settings > General > Inpatient. Migration 20261110010000 never reached the live database, so
--     what a clinic saved on that card could not be stored.

-- ---- Inpatient settings ----------------------------------------------------------------------------------------------------------
alter table public.clinics
  add column if not exists wards text[] null,
  add column if not exists ip_billed_by_partner boolean null;

-- ---- Ended programs ------------------------------------------------------------------------------------------------------------
-- C11: home programs that have ended no longer count toward the plan's limit of active programs.
-- "Active" already leaves out an ended program on every screen (its last day has passed); the limit now counts the
-- same way. A program that comes back to life (extended, given a later end, or made active again) needs room, so the
-- limit cannot be passed by letting programs end and extending them. No row is changed.

create or replace function public.hep_program_live(p_status text, p_start date, p_days smallint, p_today date)
returns boolean language sql immutable set search_path to 'pg_catalog'
as $$ select p_status = 'active' and (p_days is null or p_today < p_start + p_days) $$;

-- Raises when the clinic's plan has no room for one more live program (the one named is left out of the count).
create or replace function public.hep_check_program_room(p_clinic_id uuid, p_except uuid, p_today date)
returns void language plpgsql stable security definer set search_path to 'pg_catalog', 'public'
as $$
declare
  v_limit int;
begin
  if public.clinic_has_unlimited_hep(p_clinic_id) then return; end if;
  select l.active_programs into v_limit from public.hep_tier_limits('lite') l;
  if (select count(*) from public.programs p
       where p.clinic_id = p_clinic_id and p.id is distinct from p_except
         and public.hep_program_live(p.status, p.start_date, p.duration_days, p_today)) >= v_limit then
    raise exception 'You have reached the free-plan limit of % active programs. Visit theranet.in to upgrade.', v_limit;
  end if;
end;
$$;
revoke all on function public.hep_program_live(text, date, smallint, date) from public, anon, authenticated;
revoke all on function public.hep_check_program_room(uuid, uuid, date) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_program(p_clinic_id uuid, p_patient_id uuid, p_therapist_id uuid DEFAULT NULL::uuid, p_title text DEFAULT ''::text, p_items jsonb DEFAULT '[]'::jsonb, p_custom_pin text DEFAULT NULL::text, p_source_template_id uuid DEFAULT NULL::uuid, p_today date DEFAULT NULL::date, p_settings jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'platform_admin', 'extensions'
AS $function$
declare
  v_resolved_patient_id uuid := p_patient_id;
  v_pin text;
  v_needs_pin boolean;
  v_revoked boolean;
  v_program_id uuid := gen_random_uuid();
  v_token text;
  v_item jsonb;
  v_idx smallint := 0;
  v_spd smallint;
  v_today date;
begin
  if not public.is_hep_staff(p_clinic_id) then
    raise exception 'Not a member of this clinic.';
  end if;
  v_today := coalesce(p_today, platform_admin.clinic_today(p_clinic_id));

  if p_therapist_id is not null
     and not exists (select 1 from public.therapists t where t.id = p_therapist_id and t.clinic_id = p_clinic_id) then
    raise exception 'Therapist does not belong to this clinic.';
  end if;
  if not public.hep_item_keys_ok(p_clinic_id, p_items) then
    raise exception 'Picture does not belong to this clinic.';
  end if;

  if not exists (
    select 1 from public.patients
     where id = v_resolved_patient_id
       and clinic_id = p_clinic_id
       and deleted_at is null
  ) then
    raise exception 'Patient does not belong to this clinic.';
  end if;

  perform public.hep_check_program_room(p_clinic_id, null, v_today);

  insert into public.programs (
    id, clinic_id, patient_id, therapist_id, source_template_id, title, status, start_date,
    duration_days, target_pct, checkin_on, feedback_default, sessions_per_day
  ) values (
    v_program_id, p_clinic_id, v_resolved_patient_id, p_therapist_id, p_source_template_id,
    btrim(p_title), 'active', v_today,
    case when coalesce(p_settings, '{}'::jsonb) ? 'durationDays' then nullif(p_settings->>'durationDays', '')::smallint else 7 end,
    coalesce(nullif(p_settings->>'targetPct', '')::smallint, 70),
    v_today + case when coalesce(p_settings, '{}'::jsonb) ? 'checkinDays'
      then nullif(p_settings->>'checkinDays', '')::int else 7 end,
    coalesce(nullif(p_settings->>'feedbackDefault', ''), 'pain'),
    coalesce(nullif(p_settings->>'sessionsPerDay', '')::smallint, 1)
  );

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_spd := coalesce((v_item->>'sessionsPerDay')::smallint, 1);
    insert into public.program_items (
      program_id, source_exercise_id, title, body_region, phase, instructions,
      media_type, media_keys, sets, reps, hold_seconds, sessions_per_day,
      sessions_schedule, side, stop_if, special_instructions, sort_order, added_on,
      equipment, dose_type, duration_seconds, rest_seconds, media_captions, optional
    ) values (
      v_program_id,
      nullif(v_item->>'sourceExerciseId', '')::uuid,
      btrim(coalesce(v_item->>'title', '')),
      coalesce(nullif(btrim(v_item->>'bodyRegion'), ''), 'General'),
      coalesce(nullif(btrim(v_item->>'phase'), ''), 'other'),
      coalesce(v_item->>'instructions', ''),
      coalesce(v_item->>'mediaType', 'none'),
      coalesce(array(select jsonb_array_elements_text(coalesce(v_item->'mediaKeys', '[]'::jsonb))), '{}'::text[]),
      coalesce((v_item->>'sets')::smallint, 3),
      nullif(v_item->>'reps', '')::smallint,
      nullif(v_item->>'holdSeconds', '')::smallint,
      v_spd,
      jsonb_build_array(jsonb_build_object('from', v_today::text, 'sessionsPerDay', v_spd)),
      coalesce(v_item->>'side', 'none'),
      coalesce(v_item->>'stopIf', ''),
      coalesce(v_item->>'specialInstructions', ''),
      v_idx,
      v_today,
      coalesce(array(select jsonb_array_elements_text(coalesce(v_item->'equipment', '[]'::jsonb))), '{}'::text[]),
      coalesce(nullif(v_item->>'doseType', ''), 'reps'),
      nullif(v_item->>'durationSeconds', '')::smallint,
      coalesce(nullif(v_item->>'restSeconds', '')::smallint, 30),
      coalesce(array(select jsonb_array_elements_text(coalesce(v_item->'mediaCaptions', '[]'::jsonb))), '{}'::text[]),
      coalesce((v_item->>'optional')::boolean, false)
    );
    v_idx := v_idx + 1;
  end loop;

  if p_custom_pin is not null and btrim(p_custom_pin) <> '' then
    if btrim(p_custom_pin) !~ '^[0-9]{4}$' then
      raise exception 'PIN must be exactly 4 digits.';
    end if;
    v_pin := btrim(p_custom_pin);
  end if;

  insert into public.patient_hep_access (patient_id, clinic_id)
  values (v_resolved_patient_id, p_clinic_id)
  on conflict (patient_id) do nothing;

  select (pin_hash is null), (link_revoked_at is not null) into v_needs_pin, v_revoked
    from public.patient_hep_access where patient_id = v_resolved_patient_id
     for update;

  if v_revoked then
    update public.patient_hep_access
       set token = public.generate_url_safe_token(),
           link_revoked_at = null,
           failed_attempts = 0, locked_until = null,
           updated_at = now()
     where patient_id = v_resolved_patient_id;
    delete from public.hep_device_sessions where patient_id = v_resolved_patient_id;
    v_needs_pin := true;
  end if;

  if v_pin is null and v_needs_pin then
    v_pin := lpad(((get_byte(extensions.gen_random_bytes(2), 0) * 256 + get_byte(extensions.gen_random_bytes(2), 1)) % 10000)::text, 4, '0');
  end if;
  if v_pin is not null then
    update public.patient_hep_access
       set pin_hash = extensions.crypt(v_pin, extensions.gen_salt('bf')),
           pin_code = v_pin,
           failed_attempts = 0, locked_until = null,
           updated_at = now()
     where patient_id = v_resolved_patient_id;
  end if;

  select token into v_token from public.patient_hep_access where patient_id = v_resolved_patient_id;

  return jsonb_build_object('programId', v_program_id, 'patientId', v_resolved_patient_id, 'token', v_token, 'pin', v_pin);
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_program(p_program_id uuid, p_title text, p_status text, p_items jsonb, p_custom_pin text DEFAULT NULL::text, p_today date DEFAULT NULL::date, p_settings jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'platform_admin', 'extensions'
AS $function$
declare
  v_prog public.programs;
  v_item jsonb;
  v_item_id uuid;
  v_existing public.program_items;
  v_kept_ids uuid[] := '{}'::uuid[];
  v_idx smallint := 0;
  v_new_spd smallint;
  v_today_spd smallint;
  v_sched jsonb;
  v_today date;
  v_today_str text;
  v_tomorrow text;
begin
  select * into v_prog from public.programs where id = p_program_id for update;
  if not found then
    raise exception 'Program not found.';
  end if;
  if not public.is_hep_staff(v_prog.clinic_id) then
    raise exception 'Not a member of this clinic.';
  end if;
  if not public.hep_item_keys_ok(v_prog.clinic_id, p_items) then
    raise exception 'Picture does not belong to this clinic.';
  end if;
  v_today := coalesce(p_today, platform_admin.clinic_today(v_prog.clinic_id));
  v_today_str := v_today::text;
  v_tomorrow := (v_today + 1)::text;

  if not public.hep_program_live(v_prog.status, v_prog.start_date, v_prog.duration_days, v_today)
     and public.hep_program_live(p_status, v_prog.start_date,
           case when p_settings ? 'durationDays' then nullif(p_settings->>'durationDays', '')::smallint
                else v_prog.duration_days end, v_today) then
    perform public.hep_check_program_room(v_prog.clinic_id, p_program_id, v_today);
  end if;

  update public.programs
     set title = btrim(p_title),
         status = p_status,
         duration_days = case when p_settings ? 'durationDays'
                              then nullif(p_settings->>'durationDays', '')::smallint else duration_days end,
         target_pct = coalesce(nullif(p_settings->>'targetPct', '')::smallint, target_pct),
         checkin_on = case when p_settings ? 'checkinOn'
                           then nullif(p_settings->>'checkinOn', '')::date else checkin_on end,
         feedback_default = coalesce(nullif(p_settings->>'feedbackDefault', ''), feedback_default),
         sessions_per_day = coalesce(nullif(p_settings->>'sessionsPerDay', '')::smallint, sessions_per_day),
         updated_at = now()
   where id = p_program_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_item_id := nullif(v_item->>'id', '')::uuid;
    v_new_spd := coalesce((v_item->>'sessionsPerDay')::smallint, 1);

    if v_item_id is not null then
      select * into v_existing
        from public.program_items
       where id = v_item_id and program_id = p_program_id;
    else
      v_existing := null;
    end if;

    if v_existing.id is not null then
      select coalesce(
        (
          select (e->>'sessionsPerDay')::smallint
            from jsonb_array_elements(coalesce(v_existing.sessions_schedule, '[]'::jsonb)) with ordinality as t(e, ord)
           where (e->>'from') <= v_today_str
           order by (e->>'from') desc, ord desc
           limit 1
        ),
        v_existing.sessions_per_day
      ) into v_today_spd;

      select coalesce(
        jsonb_agg(e order by (e->>'from') asc, ord asc),
        jsonb_build_array(jsonb_build_object('from', v_existing.added_on::text, 'sessionsPerDay', v_today_spd))
      )
      into v_sched
      from jsonb_array_elements(coalesce(v_existing.sessions_schedule, '[]'::jsonb)) with ordinality as t(e, ord)
      where (e->>'from') <> v_tomorrow;

      if v_new_spd <> v_today_spd then
        v_sched := v_sched || jsonb_build_array(
          jsonb_build_object('from', v_tomorrow, 'sessionsPerDay', v_new_spd)
        );
      end if;

      update public.program_items
         set title = btrim(coalesce(v_item->>'title', v_existing.title)),
             instructions = coalesce(v_item->>'instructions', v_existing.instructions),
             sets = coalesce((v_item->>'sets')::smallint, v_existing.sets),
             dose_type = coalesce(nullif(v_item->>'doseType', ''), v_existing.dose_type),
             reps = nullif(v_item->>'reps', '')::smallint,
             hold_seconds = nullif(v_item->>'holdSeconds', '')::smallint,
             duration_seconds = nullif(v_item->>'durationSeconds', '')::smallint,
             rest_seconds = coalesce(nullif(v_item->>'restSeconds', '')::smallint, v_existing.rest_seconds),
             equipment = case when v_item ? 'equipment'
                              then coalesce(array(select jsonb_array_elements_text(v_item->'equipment')), '{}'::text[])
                              else v_existing.equipment end,
             optional = coalesce((v_item->>'optional')::boolean, v_existing.optional),
             media_captions = case when v_item ? 'mediaCaptions'
                              then coalesce(array(select jsonb_array_elements_text(v_item->'mediaCaptions')), '{}'::text[])
                              else v_existing.media_captions end,
             sessions_per_day = v_today_spd,
             sessions_schedule = v_sched,
             side = coalesce(v_item->>'side', v_existing.side),
             stop_if = coalesce(v_item->>'stopIf', v_existing.stop_if),
             special_instructions = coalesce(v_item->>'specialInstructions', v_existing.special_instructions),
             sort_order = v_idx,
             removed_on = null
       where id = v_existing.id;

      v_kept_ids := array_append(v_kept_ids, v_existing.id);
    else
      v_item_id := gen_random_uuid();
      insert into public.program_items (
        id, program_id, source_exercise_id, title, body_region, phase, instructions,
        media_type, media_keys, sets, reps, hold_seconds, sessions_per_day,
        sessions_schedule, side, stop_if, special_instructions, sort_order, added_on,
        equipment, dose_type, duration_seconds, rest_seconds, media_captions, optional
      ) values (
        v_item_id,
        p_program_id,
        nullif(v_item->>'sourceExerciseId', '')::uuid,
        btrim(coalesce(v_item->>'title', '')),
        coalesce(nullif(btrim(v_item->>'bodyRegion'), ''), 'General'),
        coalesce(nullif(btrim(v_item->>'phase'), ''), 'other'),
        coalesce(v_item->>'instructions', ''),
        coalesce(v_item->>'mediaType', 'none'),
        coalesce(array(select jsonb_array_elements_text(coalesce(v_item->'mediaKeys', '[]'::jsonb))), '{}'::text[]),
        coalesce((v_item->>'sets')::smallint, 3),
        nullif(v_item->>'reps', '')::smallint,
        nullif(v_item->>'holdSeconds', '')::smallint,
        v_new_spd,
        jsonb_build_array(jsonb_build_object('from', v_today::text, 'sessionsPerDay', v_new_spd)),
        coalesce(v_item->>'side', 'none'),
        coalesce(v_item->>'stopIf', ''),
        coalesce(v_item->>'specialInstructions', ''),
        v_idx,
        v_today,
        coalesce(array(select jsonb_array_elements_text(coalesce(v_item->'equipment', '[]'::jsonb))), '{}'::text[]),
        coalesce(nullif(v_item->>'doseType', ''), 'reps'),
        nullif(v_item->>'durationSeconds', '')::smallint,
        coalesce(nullif(v_item->>'restSeconds', '')::smallint, 30),
        coalesce(array(select jsonb_array_elements_text(coalesce(v_item->'mediaCaptions', '[]'::jsonb))), '{}'::text[]),
        coalesce((v_item->>'optional')::boolean, false)
      );
      v_kept_ids := array_append(v_kept_ids, v_item_id);
    end if;

    v_idx := v_idx + 1;
  end loop;

  update public.program_items
     set removed_on = v_today
   where program_id = p_program_id
     and removed_on is null
     and not (id = any(v_kept_ids));

  if p_custom_pin is not null and btrim(p_custom_pin) <> '' then
    if btrim(p_custom_pin) !~ '^[0-9]{4}$' then
      raise exception 'PIN must be exactly 4 digits.';
    end if;
    update public.patient_hep_access
       set pin_hash = extensions.crypt(btrim(p_custom_pin), extensions.gen_salt('bf')),
           pin_code = btrim(p_custom_pin),
           failed_attempts = 0, locked_until = null,
           updated_at = now()
     where patient_id = v_prog.patient_id;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_program_status(p_program_id uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_prog public.programs;
  v_today date;
begin
  if p_status is null or p_status not in ('active', 'paused', 'completed') then
    raise exception 'Unknown status.';
  end if;
  select * into v_prog from public.programs where id = p_program_id for update;
  if not found or not public.is_hep_staff(v_prog.clinic_id) then
    raise exception 'Program not found.';
  end if;
  v_today := platform_admin.clinic_today(v_prog.clinic_id);
  if not public.hep_program_live(v_prog.status, v_prog.start_date, v_prog.duration_days, v_today)
     and public.hep_program_live(p_status, v_prog.start_date, v_prog.duration_days, v_today) then
    perform public.hep_check_program_room(v_prog.clinic_id, p_program_id, v_today);
  end if;
  update public.programs set status = p_status, updated_at = now() where id = p_program_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.extend_program(p_program_id uuid, p_extra_days integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_prog public.programs;
  v_today date;
  v_used int;   -- days of the program that are already spoken for
begin
  if p_extra_days is null or p_extra_days < 1 or p_extra_days > 90 then
    raise exception 'Extend by 1 to 90 days.';
  end if;
  select * into v_prog from public.programs where id = p_program_id for update;
  if not found or not public.is_hep_staff(v_prog.clinic_id) then
    raise exception 'Program not found.';
  end if;
  if v_prog.duration_days is null then
    return;  -- no end date, nothing to extend
  end if;
  v_today := platform_admin.clinic_today(v_prog.clinic_id);
  -- Still running: after its last day. Already ended: today is the first of the added days.
  v_used := greatest(v_prog.duration_days, v_today - v_prog.start_date);
  if v_used + p_extra_days > 90 then
    raise exception 'A program can run for 90 days from its start. %',
      case when v_used >= 90 then 'Prescribe the next program instead.'
           else 'This one has room for ' || (90 - v_used) || ' more day' || case when 90 - v_used = 1 then '' else 's' end || '.' end;
  end if;
  if v_prog.status = 'active' and not public.hep_program_live(v_prog.status, v_prog.start_date, v_prog.duration_days, v_today) then
    perform public.hep_check_program_room(v_prog.clinic_id, p_program_id, v_today);
  end if;
  update public.programs
     set duration_days = v_used + p_extra_days, updated_at = now()
   where id = p_program_id;
end;
$function$;

-- ---- Approved leave withdrawn --------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.end_leave(p_request uuid, p_action text, p_new_end date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.leave_requests%rowtype; v_kept jsonb; v_total numeric; v_today date; v_floor date;
begin
  select * into r from public.leave_requests where id = p_request for update;
  if not found then raise exception 'Leave request not found.'; end if;
  if r.status not in ('pending','approved') then raise exception 'This request is already closed.'; end if;
  v_today := (now() at time zone coalesce((select timezone from public.clinics where id = r.clinic_id), 'Asia/Kolkata'))::date;
  if p_action = 'withdraw' then
    if auth.uid() is null or r.requested_by is distinct from auth.uid() or not public.is_clinic_member(r.clinic_id) then
      raise exception 'Not authorized.';
    end if;
    if r.asked_at_desk then
      raise exception 'Leave asked at the desk is changed by an admin or manager. Ask them.';
    end if;
    if r.start_date <= v_today then
      raise exception 'Leave that has started cannot be withdrawn. Ask an admin or manager to end it early.';
    end if;
    update public.leave_requests set status = 'withdrawn', updated_at = now() where id = p_request;
    perform public.leave_log_event(p_request, 'withdrawn');
    -- Leave that was approved is already in the plan: those who decide leave are told the person is in after all.
    if r.status = 'approved' then perform public.notify_push('leave_request', r.clinic_id, p_request); end if;
  elsif p_action in ('cancel','shorten') then
    if auth.uid() is null or not public.hr_can_manage(r.clinic_id) then raise exception 'Not authorized.'; end if;
    if public.leave_is_own(r) and not public.is_clinic_admin(r.clinic_id) then
      raise exception 'You cannot change your own leave. Another admin or manager has to.';
    end if;
    if p_action = 'cancel' then
      -- Days before today were already taken: cancelling would erase them (and hand back comp-off already used).
      if r.start_date < v_today then
        raise exception 'Part of this leave has already been taken. End it early instead.';
      end if;
      update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = p_request;
      perform public.leave_log_event(p_request, 'cancelled');
      perform public.notify_push('leave_decision', r.clinic_id, p_request);
    else
      if p_new_end is null or p_new_end < r.start_date or p_new_end >= r.end_date then
        raise exception 'Choose a new last day inside the leave.';
      end if;
      -- The last day away may be yesterday (back today) but never earlier than that: the days already taken stay.
      v_floor := v_today - 1;
      if r.start_date < v_today and p_new_end < v_floor then
        raise exception 'Days already taken stay on the record. Choose yesterday or a later day.';
      end if;
      select coalesce(jsonb_agg(d), '[]'::jsonb) into v_kept
        from jsonb_array_elements(r.day_list) d where (d ->> 'date')::date <= p_new_end;
      if jsonb_array_length(v_kept) = 0 then raise exception 'No leave days would be left. Cancel the leave instead.'; end if;
      v_total := public.leave_check_days(r.start_date, p_new_end, v_kept);
      update public.leave_requests set end_date = p_new_end, day_list = v_kept, days = v_total, updated_at = now() where id = p_request;
      perform public.leave_log_event(p_request, 'shortened', 'New last day ' || p_new_end::text);
    end if;
  else
    raise exception 'Unknown action.';
  end if;
  perform public.leave_write_days(p_request);
end $function$;

-- ---- Close the day -----------------------------------------------------------------------------------------------------------
-- At the end of a day the front desk counts the cash and writes it beside what the Daybook says came in. One row per day and
-- per place shown ('all' = every place together). Counting again keeps the earlier counts in `earlier`, so a number is never
-- quietly replaced. The expected amount is what the screen showed at that moment.
create table if not exists public.cash_day_closes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  day date not null,
  place text not null check (place in ('all', 'clinic', 'home', 'ward')),
  expected_paise bigint not null,
  counted_paise bigint not null check (counted_paise >= 0),
  note text check (note is null or length(note) <= 300),
  closed_by uuid,
  closed_at timestamptz not null default now(),
  earlier jsonb not null default '[]'::jsonb,
  unique (clinic_id, day, place)
);
alter table public.cash_day_closes enable row level security;
-- No policies: read and written only through the two functions below.
revoke all on public.cash_day_closes from public, anon, authenticated;

create or replace function public.can_close_day(p_clinic uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select auth.uid() is not null and exists (
    select 1 from clinic_members where clinic_id = p_clinic and user_id = auth.uid() and role in ('admin', 'front_desk', 'manager'))
$$;

create or replace function public.day_close(p_clinic uuid, p_day date, p_place text)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $$
begin
  if not public.can_close_day(p_clinic) then raise exception 'Not authorized.'; end if;
  return (select jsonb_build_object('expectedPaise', c.expected_paise, 'countedPaise', c.counted_paise, 'note', c.note,
            'closedAt', c.closed_at, 'closedByName', public.attendance_user_name(p_clinic, c.closed_by), 'timesCounted', jsonb_array_length(c.earlier) + 1)
            from public.cash_day_closes c where c.clinic_id = p_clinic and c.day = p_day and c.place = p_place);
end;
$$;

create or replace function public.close_day(p_clinic uuid, p_day date, p_place text, p_expected bigint, p_counted bigint, p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public'
as $$
begin
  if not public.can_close_day(p_clinic) then raise exception 'Only an admin, a manager or the front desk can close the day.'; end if;
  if p_day is null or p_day > platform_admin.clinic_today(p_clinic) then raise exception 'That day has not come yet.'; end if;
  if p_place is null or p_place not in ('all', 'clinic', 'home', 'ward') then raise exception 'Unknown place.'; end if;
  if p_expected is null then raise exception 'The expected cash is missing.'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the cash you counted.'; end if;
  insert into public.cash_day_closes as c (clinic_id, day, place, expected_paise, counted_paise, note, closed_by)
  values (p_clinic, p_day, p_place, p_expected, p_counted, nullif(left(btrim(coalesce(p_note, '')), 300), ''), auth.uid())
  on conflict (clinic_id, day, place) do update set
    earlier = c.earlier || jsonb_build_object('expectedPaise', c.expected_paise, 'countedPaise', c.counted_paise, 'note', c.note, 'by', c.closed_by, 'at', c.closed_at),
    expected_paise = excluded.expected_paise, counted_paise = excluded.counted_paise, note = excluded.note,
    closed_by = excluded.closed_by, closed_at = now();
  return public.day_close(p_clinic, p_day, p_place);
end;
$$;
revoke all on function public.can_close_day(uuid) from public, anon;
revoke all on function public.day_close(uuid, date, text) from public, anon;
revoke all on function public.close_day(uuid, date, text, bigint, bigint, text) from public, anon;
grant execute on function public.can_close_day(uuid) to authenticated;
grant execute on function public.day_close(uuid, date, text) to authenticated;
grant execute on function public.close_day(uuid, date, text, bigint, bigint, text) to authenticated;
