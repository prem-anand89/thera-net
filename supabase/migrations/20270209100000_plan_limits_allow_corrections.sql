-- A plan that is past due or read-only stops new patients and visits, not corrections to the ones already there.
--
-- The sync saves with an upsert (INSERT ... ON CONFLICT DO UPDATE), and Postgres fires a BEFORE INSERT trigger on the
-- proposed row even when the id already exists. So both plan checks judged every edit as a new record: a clinic whose
-- plan had lapsed could not correct a phone number or finish a note's treatments, and the edit stuck in the sync queue.
-- Both now let a row that is already there through, as enforce_roster_cap and check_admission already do.
--
-- Still refused, as before: a new patient or visit, bringing a removed visit back, and moving a visit into a month whose
-- visits are all used. Signatures and grants are unchanged and no row is touched, so any copy of the app keeps working.

create or replace function public.enforce_clinic_plan_on_patient_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if not tier_enforcement_enabled() then
    return new;
  end if;
  -- An edit of a patient this clinic already has: judged by the UPDATE that follows.
  if exists (select 1 from patients where id = new.id and clinic_id = new.clinic_id) then
    return new;
  end if;

  select status into v_status from clinic_plans where clinic_id = new.clinic_id;
  if v_status is not null and v_status <> 'active' then
    raise exception 'this clinic''s plan is read-only -- new patients cannot be added until payment resumes';
  end if;
  return new;
end $$;

create or replace function public.enforce_clinic_plan_on_visit_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_cap int;
  v_month_count int;
  v_buffer int := 20;
  v_old_date date;
  v_there boolean := false;
begin
  if not tier_enforcement_enabled() then
    return new;
  end if;
  -- A visit that is already there and counted. A removed one is not: bringing it back is a new visit for the plan.
  select true, visit_date into v_there, v_old_date
    from visits where id = new.id and clinic_id = new.clinic_id and not deleted;
  v_there := coalesce(v_there, false);
  -- Removing a visit never needs a plan, and an edit within the same month changes no count.
  if v_there and (new.deleted or date_trunc('month', v_old_date) = date_trunc('month', new.visit_date)) then
    return new;
  end if;

  select status, visit_cap_per_month into v_status, v_cap
    from clinic_plans where clinic_id = new.clinic_id;

  if not v_there and v_status is not null and v_status <> 'active' then
    raise exception 'this clinic''s plan is read-only -- new visits cannot be added until payment resumes';
  end if;

  if v_cap is not null then
    select count(*) into v_month_count
      from visits
      where clinic_id = new.clinic_id
        and id <> new.id
        and not deleted
        and date_trunc('month', visit_date) = date_trunc('month', new.visit_date);
    if v_month_count >= v_cap + v_buffer then
      raise exception 'this clinic''s plan allows % visits/month, and the buffer above that is also used up -- upgrade to log more', v_cap;
    end if;
  end if;

  return new;
end $$;
