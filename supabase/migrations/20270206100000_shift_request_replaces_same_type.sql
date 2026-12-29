-- Approving a shift request left a day on that the therapist had asked to drop.
--
-- Someone on Morning Mon-Sat asks for Morning Mon-Fri. apply_shift_hours only trims the old row down to the days the new
-- one does not cover (Sat), so after approval the old row lived on with Saturday, and the day stayed bookable. The same
-- fault was fixed for the admin's own sheet by assign_shift's p_replaces (20261104100000); approving was missed.
--
-- Fix: a request for a shift type the therapist is already on replaces every approved row of THAT type, so a day left out
-- of the request goes off. Rows of another type are still only trimmed where they overlap, exactly as before: a request
-- for Evening on Saturdays must not wipe Morning Mon-Fri. Approvals and the request form say which days stay on the other
-- shift (keptShiftDays in shiftUtils.ts). Everything else in the function is unchanged from 20261217140000.

create or replace function public.approve_shift_assignment(p_request_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $$
declare
  v_req record;
  v_shift record;
begin
  select * into v_req from therapist_shift_assignments where id = p_request_id for update;
  if not found then raise exception 'Request not found.'; end if;
  if not (is_clinic_admin(v_req.clinic_id) or hr_can_manage(v_req.clinic_id)) then
    raise exception 'Not authorized.';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'This request has already been actioned.';
  end if;

  if v_req.shift_template_id is not null then
    select * into v_shift from shift_templates where id = v_req.shift_template_id;
    if not found or not v_shift.active then raise exception 'Shift template no longer available.'; end if;
    if v_req.break_start_minute is not null and (
      v_req.break_start_minute < v_shift.start_minute
      or v_req.break_start_minute + v_shift.break_duration_minutes > v_shift.end_minute
    ) then
      raise exception 'Break placement no longer fits the shift.';
    end if;
    -- The same shift type on other days is what the request replaces.
    update therapist_shift_assignments set status = 'superseded', updated_at = now()
      where therapist_id = v_req.therapist_id
        and status = 'approved'
        and shift_template_id = v_req.shift_template_id;
    perform apply_shift_hours(
      v_req.therapist_id, v_req.weekdays, v_shift.start_minute, v_shift.end_minute,
      coalesce(v_req.break_start_minute, v_shift.default_break_start_minute), v_shift.break_duration_minutes
    );
  elsif v_req.custom_hours = 'null'::jsonb then
    perform supersede_all_assignments(v_req.therapist_id);
    update therapists set working_hours = null, updated_at = now() where id = v_req.therapist_id;
  else
    perform apply_custom_hours(v_req.therapist_id, v_req.custom_hours);
  end if;

  update therapist_shift_assignments
    set status = 'approved', decided_by = auth.uid(), decided_at = now(), updated_at = now()
    where id = p_request_id;
end $$;
