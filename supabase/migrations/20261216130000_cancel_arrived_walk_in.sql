-- Remove a walk-in from the queue.
--
-- A walk-in is created already 'arrived' (start_walk_in) and restore_arrived_appointment refuses walk-ins (there is no
-- booked status to go back to), so until now a walk-in who left before treatment could not be taken off the list at all:
-- cancel_appointment only accepted 'confirmed' / 'rescheduled'. It now also accepts an 'arrived' walk-in that has no
-- visit yet. A booked appointment that arrived still needs Undo arrived first, as before; one with a visit never cancels.

create or replace function public.cancel_appointment(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_appt record;
begin
  select clinic_id, therapist_id, status, source, visit_id into v_appt
    from appointments where id = p_appointment_id for update;
  if not found then raise exception 'Appointment not found.'; end if;
  if not can_manage_appointment(v_appt.clinic_id, v_appt.therapist_id) then
    raise exception 'Not authorized.';
  end if;
  if not (
    v_appt.status in ('confirmed', 'rescheduled')
    or (v_appt.status = 'arrived' and v_appt.source = 'walk_in' and v_appt.visit_id is null)
  ) then
    raise exception 'This appointment can no longer be cancelled.';
  end if;
  update appointments set status = 'cancelled' where id = p_appointment_id;
end $function$;
