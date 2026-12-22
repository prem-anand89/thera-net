-- Handing a "rescheduled" booking to another therapist told the old therapist but not the new one.
create or replace function public.appointments_push_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.therapist_id is distinct from old.therapist_id then
    if old.therapist_id is not null and old.status in ('confirmed', 'rescheduled') then
      perform notify_push_reassigned(new.clinic_id, new.id, old.therapist_id);
    end if;
    -- A booking already marked rescheduled is just as new to the person receiving it.
    if new.therapist_id is not null and new.status in ('confirmed', 'rescheduled') then
      perform notify_push('appointment_confirmed', new.clinic_id, new.id);
    end if;
    return new;
  end if;
  if new.therapist_id is null then
    return new;
  end if;
  -- Undoing "arrived" or "no-show" (same time, back to confirmed) is not a new appointment.
  if tg_op = 'UPDATE' and old.status in ('arrived', 'no_show') and new.status in ('confirmed', 'rescheduled')
     and new.scheduled_at = old.scheduled_at then
    return new;
  end if;
  if tg_op = 'INSERT' and new.status = 'confirmed' then
    perform notify_push('appointment_confirmed', new.clinic_id, new.id);
  elsif tg_op = 'UPDATE' and new.status = 'confirmed'
        and (old.status is distinct from 'confirmed' or old.scheduled_at is distinct from new.scheduled_at) then
    perform notify_push(
      case when old.status = 'confirmed' and old.scheduled_at is distinct from new.scheduled_at
           then 'appointment_rescheduled' else 'appointment_confirmed' end,
      new.clinic_id, new.id);
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    perform notify_push('appointment_cancelled', new.clinic_id, new.id);
  end if;
  return new;
end $$;
