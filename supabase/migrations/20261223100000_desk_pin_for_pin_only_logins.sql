-- A person with their own login whom an admin made "PIN at the desk only" (desk_pin_only) must be able to get
-- a desk PIN and use the desk like anyone without a login: set up, sign in, clock out, ask for leave.
-- Everyone else with a login stays off the desk, exactly as before.

create or replace function public.desk_person(p_clinic uuid, p_therapist uuid, p_staff uuid,
  out o_name text, out o_front_desk boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null then
    select t.name, false into o_name, o_front_desk from public.therapists t
     where t.id = p_therapist and t.clinic_id = p_clinic and t.active
       and (t.user_id is null or t.desk_pin_only);
  else
    select s.name, s.role_kind = 'front_desk' into o_name, o_front_desk from public.clinic_staff s
     where s.id = p_staff and s.clinic_id = p_clinic and s.active and not s.deleted
       and (s.user_id is null or s.desk_pin_only);
  end if;
  if o_name is null then
    raise exception 'That person uses their own login to clock in.';
  end if;
end $$;
revoke all on function public.desk_person(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.desk_pin_people(p_clinic uuid)
returns table(kind text, id uuid, name text, role_kind text, is_front_desk boolean, has_pin boolean,
              pin_set_at timestamptz, code_expires_at timestamptz, shift_schedule jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic)
     or not (public.is_shared_desk(p_clinic) or public.is_clinic_admin(p_clinic)) then
    raise exception 'Not authorized.';
  end if;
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
      union all
      select 'staff'::text, s.id, s.name, s.role_kind, s.role_kind = 'front_desk', s.shift_schedule
        from public.clinic_staff s
       where s.clinic_id = p_clinic and s.active and not s.deleted and (s.user_id is null or s.desk_pin_only)
    ) x
    left join public.desk_pins p
      on p.clinic_id = p_clinic
     and ((x.kind = 'therapist' and p.therapist_id = x.id) or (x.kind = 'staff' and p.staff_id = x.id))
    order by x.is_front_desk desc, x.name;
end $$;

-- Turning "PIN at the desk only" off for a person with a login also removes their desk PIN, so a forgotten
-- PIN cannot be used later; they go back to clocking in from their own menu.
create or replace function public.set_desk_pin_only(p_clinic uuid, p_therapist uuid, p_staff uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if auth.uid() is null or not public.hr_is_on(p_clinic) or not public.is_clinic_admin(p_clinic) then
    raise exception 'Not authorized.';
  end if;
  if (p_therapist is null) = (p_staff is null) then raise exception 'Choose one person.'; end if;
  if p_therapist is not null then
    update public.therapists set desk_pin_only = coalesce(p_on, false)
     where id = p_therapist and clinic_id = p_clinic returning user_id into v_user;
  else
    update public.clinic_staff set desk_pin_only = coalesce(p_on, false)
     where id = p_staff and clinic_id = p_clinic returning user_id into v_user;
  end if;
  if not found then raise exception 'That person is not on the team.'; end if;
  if not coalesce(p_on, false) and v_user is not null then
    delete from public.desk_pins where clinic_id = p_clinic and (therapist_id = p_therapist or staff_id = p_staff);
  end if;
end $$;
