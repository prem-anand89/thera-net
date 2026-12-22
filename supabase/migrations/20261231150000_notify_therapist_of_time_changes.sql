-- A therapist hears about a booking (push and email) when it is new to them or its date/time changes, and not when only
-- its length changes. Before this, both triggers looked for status = 'confirmed', so a move (which sets 'rescheduled')
-- told nobody, and the email also went out again for a change of length because reschedule_appointment always writes
-- scheduled_at.
--
-- appointment_notice() is the one place that decides, so push and email cannot disagree:
--   'new'   the booking is new to its therapist (booked, handed over, rebooked after a cancellation or no-show)
--   'moved' same therapist, still to come, different date/time (an undo back to the old time counts too)
--   null    nothing to tell: length only, or undoing "arrived" / "no-show" at the same time

create or replace function public.appointment_notice(p_old public.appointments, p_new public.appointments)
returns text language sql immutable set search_path = public as $$
  select case
    when p_new.therapist_id is null or p_new.status not in ('confirmed', 'rescheduled') then null
    when p_old.id is null then 'new'
    when p_new.therapist_id is distinct from p_old.therapist_id then 'new'
    when p_old.status in ('confirmed', 'rescheduled') then
      case when p_new.scheduled_at is distinct from p_old.scheduled_at then 'moved' end
    when p_old.status in ('arrived', 'no_show') and p_new.scheduled_at = p_old.scheduled_at then null
    else 'new'
  end
$$;
revoke all on function public.appointment_notice(public.appointments, public.appointments) from public, anon, authenticated;

create or replace function public.appointments_push_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_notice text := appointment_notice(case when tg_op = 'UPDATE' then old end, new);
begin
  if tg_op = 'UPDATE' and new.therapist_id is distinct from old.therapist_id
     and old.therapist_id is not null and old.status in ('confirmed', 'rescheduled') then
    perform notify_push_reassigned(new.clinic_id, new.id, old.therapist_id);
  end if;
  if v_notice is not null then
    perform notify_push(
      case v_notice when 'moved' then 'appointment_rescheduled' else 'appointment_confirmed' end,
      new.clinic_id, new.id);
  elsif tg_op = 'UPDATE' and new.therapist_id is not null and new.therapist_id is not distinct from old.therapist_id
        and new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform notify_push('appointment_cancelled', new.clinic_id, new.id);
  end if;
  return new;
end $$;

create or replace function public.trigger_notify_therapist() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_base_url text := coalesce(
    current_setting('app.edge_function_base_url', true),
    'https://ajzcfbgjvnxgpebowwqc.supabase.co'
  );
  v_notice text := appointment_notice(case when tg_op = 'UPDATE' then old end, new);
begin
  if v_notice is null then
    return new;
  end if;
  -- `notice` lets the email say "moved" instead of "new".
  perform net.http_post(
    url := v_base_url || '/functions/v1/notify-therapist',
    headers := edge_hook_headers(),
    body := to_jsonb(new) || jsonb_build_object('notice', v_notice)
  );
  return new;
end $$;

drop trigger if exists on_appointment_confirmed on public.appointments;
create trigger on_appointment_confirmed
  after insert or update of status, scheduled_at, therapist_id on public.appointments
  for each row
  when (new.status in ('confirmed', 'rescheduled') and new.therapist_id is not null)
  execute function public.trigger_notify_therapist();
