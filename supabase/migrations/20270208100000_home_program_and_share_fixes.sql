-- Home programs: copies keep the chosen frequency, extending an ended program restarts it; partner rates stay 0 to 100.
--
-- 1. A new "times a day" starts the next day, so program_items.sessions_per_day keeps the number from before the change and
--    the last sessions_schedule entry is the chosen one. duplicate_program and save_program_as_template read the column, so a
--    copy went back to the old frequency. They read the schedule now. A duplicate also keeps the note to the patient; a
--    template still leaves it out, because the note was written for one patient.
-- 2. extend_program added days to a last day that had already passed, so a program that ended three weeks ago stayed ended
--    after "Extend 14 days", and at the 90-day limit it did nothing and said nothing. An ended program now gets the days
--    from today, and a length that does not fit in 90 days from the start is refused with the reason.
-- 3. clinics.clinic_split_pct and tax_pct can only be 0 to 100.
--
-- No existing row is changed. The function signatures and grants are the same, so an older copy of the app keeps working.

create or replace function public.duplicate_program(p_program_id uuid, p_new_title text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_prog public.programs;
  v_items jsonb;
  v_title text;
begin
  select * into v_prog from public.programs where id = p_program_id;
  if not found or not public.is_hep_staff(v_prog.clinic_id) then
    raise exception 'Program not found.';
  end if;

  v_title := coalesce(p_new_title, v_prog.title || ' (Copy)');

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'sourceExerciseId', pi.source_exercise_id,
        'title', pi.title,
        'bodyRegion', pi.body_region,
        'phase', pi.phase,
        'instructions', pi.instructions,
        'mediaType', pi.media_type,
        'mediaKeys', to_jsonb(pi.media_keys),
        'sets', pi.sets,
        'doseType', pi.dose_type,
        'reps', pi.reps,
        'holdSeconds', pi.hold_seconds,
        'durationSeconds', pi.duration_seconds,
        'restSeconds', pi.rest_seconds,
        'equipment', to_jsonb(pi.equipment),
        'mediaCaptions', to_jsonb(pi.media_captions),
        'optional', pi.optional,
        'sessionsPerDay', coalesce(
          (select (e->>'sessionsPerDay')::smallint
             from jsonb_array_elements(coalesce(pi.sessions_schedule, '[]'::jsonb)) with ordinality as t(e, ord)
            order by (e->>'from') desc, ord desc
            limit 1),
          pi.sessions_per_day),
        'specialInstructions', pi.special_instructions,
        'side', pi.side,
        'stopIf', pi.stop_if
      ) order by pi.sort_order
    ),
    '[]'::jsonb
  ) into v_items
  from public.program_items pi
  where pi.program_id = p_program_id and pi.removed_on is null;

  return public.create_program(
    v_prog.clinic_id,
    v_prog.patient_id,
    v_prog.therapist_id,
    v_title,
    v_items,
    null,                                            -- p_custom_pin: keep the patient's PIN
    v_prog.source_template_id,
    platform_admin.clinic_today(v_prog.clinic_id),   -- the clinic's day, not the server's
    jsonb_build_object(
      'durationDays', v_prog.duration_days,
      'targetPct', v_prog.target_pct,
      'checkinDays', case when v_prog.checkin_on is null then null else v_prog.checkin_on - v_prog.start_date end,
      'feedbackDefault', v_prog.feedback_default,
      'sessionsPerDay', v_prog.sessions_per_day
    )
  );
end;
$function$;

create or replace function public.save_program_as_template(p_program_id uuid, p_title text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_prog public.programs;
  v_items jsonb;
begin
  select * into v_prog from public.programs where id = p_program_id;
  if not found or not public.is_hep_staff(v_prog.clinic_id) then
    raise exception 'Program not found.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'sourceExerciseId', pi.source_exercise_id,
        'title', pi.title,
        'bodyRegion', pi.body_region,
        'phase', pi.phase,
        'instructions', pi.instructions,
        'mediaType', pi.media_type,
        'mediaKeys', to_jsonb(pi.media_keys),
        'sets', pi.sets,
        'doseType', pi.dose_type,
        'reps', pi.reps,
        'holdSeconds', pi.hold_seconds,
        'durationSeconds', pi.duration_seconds,
        'restSeconds', pi.rest_seconds,
        'equipment', to_jsonb(pi.equipment),
        'mediaCaptions', to_jsonb(pi.media_captions),
        'optional', pi.optional,
        'sessionsPerDay', coalesce(
          (select (e->>'sessionsPerDay')::smallint
             from jsonb_array_elements(coalesce(pi.sessions_schedule, '[]'::jsonb)) with ordinality as t(e, ord)
            order by (e->>'from') desc, ord desc
            limit 1),
          pi.sessions_per_day),
        'side', pi.side,
        'stopIf', pi.stop_if
      ) order by pi.sort_order
    ),
    '[]'::jsonb
  ) into v_items
  from public.program_items pi
  where pi.program_id = p_program_id and pi.removed_on is null;

  return public.save_template(v_prog.clinic_id, null, p_title, v_items, false);
end;
$function$;

create or replace function public.extend_program(p_program_id uuid, p_extra_days integer)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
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
  update public.programs
     set duration_days = v_used + p_extra_days, updated_at = now()
   where id = p_program_id;
end;
$function$;

alter table public.clinics drop constraint if exists clinics_clinic_split_pct_range;
alter table public.clinics add constraint clinics_clinic_split_pct_range check (clinic_split_pct between 0 and 100);
alter table public.clinics drop constraint if exists clinics_tax_pct_range;
alter table public.clinics add constraint clinics_tax_pct_range check (tax_pct between 0 and 100);
