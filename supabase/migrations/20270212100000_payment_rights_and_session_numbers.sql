-- Who may change money that is already recorded, and one number per package session.
--
-- 1. Any staff login could change or delete another person's payment through the API, though no screen offers it.
--    Taking a payment stays open to everyone the clinic lets collect. Changing a recorded one is left to the correction
--    functions (20270211100000), which are for an admin or the front desk. A change from anyone else is not refused: the
--    recorded values simply stay. A phone sends a payment again when it never heard that the first try arrived, and an
--    older copy of the app must not read that as a failure.
-- 2. What the partner paid the clinic (settlements) is read and kept by an admin or a manager, the two roles whose
--    screens show it. Until now every login received it.
-- 3. Two devices could both log "session 5 of 10" while offline. The visit that arrives second now takes the next number.
--
-- No existing row is changed. Safe to run again.

-- ---- 1. recorded money -------------------------------------------------------------------------------------------------
-- Runs as the caller, so current_user tells a write straight from the app from one made inside a server function.
create or replace function public.keep_recorded_payment() returns trigger
language plpgsql set search_path = public as $$
declare
  v_updated timestamptz := new.updated_at;
begin
  if current_user <> 'authenticated' or can_change_payments(old.clinic_id) then return new; end if;
  new := old;
  new.updated_at := v_updated;
  return new;
end $$;
revoke all on function public.keep_recorded_payment() from public, anon;
grant execute on function public.keep_recorded_payment() to authenticated;
drop trigger if exists payments_ab_keep_recorded on public.payments;
create trigger payments_ab_keep_recorded before update on public.payments
  for each row execute function public.keep_recorded_payment();

-- The same for an advance, but using it up on a visit marks it finished, which anyone who may collect does.
create or replace function public.keep_recorded_advance() returns trigger
language plpgsql set search_path = public as $$
declare
  v_updated timestamptz := new.updated_at;
  v_status text := new.status;
begin
  if current_user <> 'authenticated' or can_change_payments(old.clinic_id) then return new; end if;
  new := old;
  new.updated_at := v_updated;
  if old.status = 'open' and v_status = 'exhausted' then new.status := v_status; end if;
  return new;
end $$;
revoke all on function public.keep_recorded_advance() from public, anon;
grant execute on function public.keep_recorded_advance() to authenticated;
drop trigger if exists patient_advances_ab_keep_recorded on public.patient_advances;
create trigger patient_advances_ab_keep_recorded before update on public.patient_advances
  for each row execute function public.keep_recorded_advance();

-- Reading, adding and the update the triggers above judge stay with every member; deleting does not. (A deleted visit, an
-- erased patient and "remove payment" go through server functions, which these rules do not touch.)
do $$
declare
  t text;
begin
  foreach t in array array['payments', 'patient_advances', 'invoice_payments'] loop
    execute format('drop policy if exists %I on public.%I', t || '_all', t);
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for select using (is_clinic_member(clinic_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert with check (is_clinic_member(clinic_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update using (is_clinic_member(clinic_id)) with check (is_clinic_member(clinic_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete using (can_change_payments(clinic_id))', t || '_delete', t);
  end loop;
end $$;

-- ---- 2. partner settlements ----------------------------------------------------------------------------------------------
drop policy if exists settlements_all on public.settlements;
create policy settlements_all on public.settlements for all
  using (is_clinic_admin(clinic_id) or is_manager(clinic_id)) with check (is_clinic_admin(clinic_id) or is_manager(clinic_id));
drop policy if exists settlement_payments_all on public.settlement_payments;
create policy settlement_payments_all on public.settlement_payments for all
  using (is_clinic_admin(clinic_id) or is_manager(clinic_id)) with check (is_clinic_admin(clinic_id) or is_manager(clinic_id));

-- ---- 3. one number per package session -----------------------------------------------------------------------------------
create or replace function public.number_package_session() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_old visits;
  v_next int;
begin
  if new.package_group_id is null or new.session_index is null or new.deleted then return new; end if;
  if tg_op = 'INSERT' then
    -- An upsert of a visit that is already here is judged by its update.
    if exists (select 1 from visits where id = new.id) then return new; end if;
  else
    v_old := old;
    if v_old.package_group_id is not distinct from new.package_group_id
       and v_old.session_index is not distinct from new.session_index and not v_old.deleted then
      return new;
    end if;
  end if;
  -- Two devices sending at the same moment take turns.
  perform pg_advisory_xact_lock(hashtextextended('package:' || new.package_group_id::text, 0));
  if not exists (select 1 from visits where package_group_id = new.package_group_id and session_index = new.session_index and id <> new.id and not deleted) then
    return new;
  end if;
  -- An older copy sending the number this visit had before it was given its own.
  if tg_op = 'UPDATE' and v_old.package_group_id = new.package_group_id and v_old.session_index is not null and not v_old.deleted then
    new.session_index := v_old.session_index;
    return new;
  end if;
  select max(session_index) + 1 into v_next from visits where package_group_id = new.package_group_id and id <> new.id and not deleted;
  if v_next > coalesce(new.package_total, v_next) then
    -- The numbers ran on past a removed session: take the first one free.
    select min(n) into v_next from generate_series(1, new.package_total) n
     where not exists (select 1 from visits where package_group_id = new.package_group_id and session_index = n and id <> new.id and not deleted);
  end if;
  new.session_index := coalesce(v_next, new.session_index);
  return new;
end $$;
revoke all on function public.number_package_session() from public, anon, authenticated;
drop trigger if exists visits_number_session on public.visits;
create trigger visits_number_session before insert or update of session_index, package_group_id, deleted on public.visits
  for each row execute function public.number_package_session();
