-- Putting a patient's payment right: correct it, move it to another visit, remove one that was never received, refund it.
-- The same for an advance (correct, remove, refund what is left).
--
-- * A refund is its own row with a negative amount that names the payment (or advance) it gives back (`refund_of`), dated
--   the day the money went out. Every total that adds up payments is then right by itself, in older copies of the app too.
-- * A correction changes the row in place. What it was before, why it changed and who did it go into `payment_changes`,
--   which nobody can edit.
-- * Admin and front desk only, always with a reason, and only through the functions here. A device that still holds the
--   old version of a corrected payment can no longer write it back.
--
-- Additive: no existing row is changed.

-- ---- refunds ---------------------------------------------------------------------------------------------------------
alter table public.payments
  add column if not exists refund_of uuid references public.payments (id) on delete cascade;
alter table public.payments drop constraint if exists payments_amount_paise_check;
alter table public.payments add constraint payments_amount_paise_check
  check ((refund_of is null and amount_paise >= 0) or (refund_of is not null and amount_paise < 0 and advance_id is null));
create index if not exists payments_refund_of_idx on public.payments (refund_of) where refund_of is not null;

alter table public.patient_advances
  add column if not exists refund_of uuid references public.patient_advances (id) on delete cascade;
alter table public.patient_advances drop constraint if exists patient_advances_amount_paise_check;
alter table public.patient_advances add constraint patient_advances_amount_paise_check
  check ((refund_of is null and amount_paise > 0) or (refund_of is not null and amount_paise < 0));
create index if not exists patient_advances_refund_of_idx on public.patient_advances (refund_of) where refund_of is not null;

-- ---- the record of changes -------------------------------------------------------------------------------------------
-- Goes with the visit or the patient when they are erased, like the payments themselves.
create table if not exists public.payment_changes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  patient_id uuid not null references public.patients (id) on delete cascade,
  visit_id uuid references public.visits (id) on delete cascade,
  payment_id uuid,
  advance_id uuid,
  kind text not null check (kind in ('corrected', 'moved', 'removed', 'refunded')),
  before jsonb not null,
  after jsonb,
  reason text not null check (btrim(reason) <> ''),
  by_user uuid,
  by_name text,
  at timestamptz not null default now(),
  check ((payment_id is null) <> (advance_id is null))
);
create index if not exists payment_changes_visit_idx on public.payment_changes (visit_id);
create index if not exists payment_changes_patient_idx on public.payment_changes (patient_id);
create index if not exists payment_changes_payment_idx on public.payment_changes (payment_id) where payment_id is not null;
create index if not exists payment_changes_advance_idx on public.payment_changes (advance_id) where advance_id is not null;
create index if not exists payment_changes_request_idx on public.payment_changes (request_id);
create index if not exists payment_changes_clinic_idx on public.payment_changes (clinic_id);
alter table public.payment_changes enable row level security;
revoke all on public.payment_changes from public, anon, authenticated;
grant select on public.payment_changes to authenticated;

/** Who may put a payment right. */
create or replace function public.can_change_payments(p_clinic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (
    select 1 from clinic_members where clinic_id = p_clinic and user_id = auth.uid() and role in ('admin', 'front_desk'))
$$;
revoke execute on function public.can_change_payments(uuid) from public, anon;
grant execute on function public.can_change_payments(uuid) to authenticated;

drop policy if exists payment_changes_read on public.payment_changes;
create policy payment_changes_read on public.payment_changes for select using (public.can_change_payments(clinic_id));

-- ---- a correction can't be undone by an older copy ---------------------------------------------------------------------
-- The sync sends whole rows, so a device that had not yet heard of a correction could write the old amount back. The
-- functions below set app.payment_change; every other write from the app keeps the money on a row that was changed here.
-- Named to run before the other triggers. Fires for the proposed row of an upsert too, which is judged by its update.
create or replace function public.keep_payment_corrections() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_left bigint;
begin
  if coalesce(current_setting('app.payment_change', true), '') = 'on' or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if exists (select 1 from payment_changes where payment_id = old.id) or old.refund_of is not null or new.refund_of is not null then
      new.visit_id := old.visit_id; new.amount_paise := old.amount_paise; new.method := old.method;
      new.received_date := old.received_date; new.notes := old.notes; new.advance_id := old.advance_id;
      new.refund_of := old.refund_of;
    end if;
    return new;
  end if;
  if exists (select 1 from payments where id = new.id) then return new; end if;
  -- Removed as never received: an earlier copy of it that arrives now is not taken again.
  if exists (select 1 from payment_changes where payment_id = new.id and kind = 'removed') then return null; end if;
  -- A refund row comes from the functions below. The one other way in is restoring a backup.
  if new.refund_of is not null then
    if not can_change_payments(new.clinic_id) then raise exception 'only an admin or the front desk can refund a payment' using errcode = '42501'; end if;
    select p.amount_paise + coalesce((select sum(r.amount_paise) from payments r where r.refund_of = p.id), 0) into v_left
      from payments p where p.id = new.refund_of and p.clinic_id = new.clinic_id and p.visit_id = new.visit_id and p.refund_of is null;
    if v_left is null or -new.amount_paise > v_left then raise exception 'this refund is more than what is left of the payment'; end if;
  end if;
  return new;
end $$;
revoke all on function public.keep_payment_corrections() from public, anon, authenticated;
drop trigger if exists payments_aa_keep_corrections on public.payments;
create trigger payments_aa_keep_corrections before insert or update on public.payments
  for each row execute function public.keep_payment_corrections();

create or replace function public.keep_advance_corrections() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_left bigint;
begin
  if coalesce(current_setting('app.payment_change', true), '') = 'on' or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if exists (select 1 from payment_changes where advance_id = old.id) or old.refund_of is not null or new.refund_of is not null then
      new.amount_paise := old.amount_paise; new.method := old.method; new.received_date := old.received_date;
      new.notes := old.notes; new.department := old.department; new.refund_of := old.refund_of;
      if old.status in ('void', 'refunded') then new.status := old.status; new.deleted := old.deleted; end if;
    end if;
    return new;
  end if;
  if exists (select 1 from patient_advances where id = new.id) then return new; end if;
  if new.refund_of is not null then
    if not can_change_payments(new.clinic_id) then raise exception 'only an admin or the front desk can refund an advance' using errcode = '42501'; end if;
    v_left := advance_left(new.refund_of);
    if v_left is null or -new.amount_paise > v_left
       or not exists (select 1 from patient_advances a where a.id = new.refund_of and a.clinic_id = new.clinic_id and a.patient_id = new.patient_id) then
      raise exception 'this refund is more than what is left of the advance';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.keep_advance_corrections() from public, anon, authenticated;
drop trigger if exists patient_advances_aa_keep_corrections on public.patient_advances;
create trigger patient_advances_aa_keep_corrections before insert or update on public.patient_advances
  for each row execute function public.keep_advance_corrections();

/** What is left of an advance: what came in, minus what visits used, minus what was given back. */
create or replace function public.advance_left(p_advance uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select a.amount_paise
       - coalesce((select sum(p.amount_paise) from payments p where p.advance_id = a.id), 0)
       + coalesce((select sum(r.amount_paise) from patient_advances r where r.refund_of = a.id and not r.deleted), 0)
    from patient_advances a where a.id = p_advance and a.refund_of is null and not a.deleted
$$;
revoke all on function public.advance_left(uuid) from public, anon, authenticated;

-- As before, and what was refunded can no longer be used on a visit.
create or replace function public.enforce_advance_balance()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_advance_amount bigint;
  v_advance_dept text;
  v_visit_dept text;
  v_drawn_down bigint;
begin
  if new.advance_id is not null then
    select a.amount_paise + coalesce((select sum(r.amount_paise) from patient_advances r where r.refund_of = a.id and not r.deleted), 0),
           coalesce(a.department, 'clinic')
      into v_advance_amount, v_advance_dept
      from patient_advances a where a.id = new.advance_id;
    if v_advance_amount is null then
      raise exception 'Advance not found for this payment.';
    end if;

    if new.visit_id is not null then
      select
        case
          when admission_id is not null or location = 'ward' then 'ward'
          when location = 'home' then 'home'
          else 'clinic'
        end
        into v_visit_dept
        from visits where id = new.visit_id;
      if v_visit_dept is not null and v_visit_dept <> v_advance_dept then
        raise exception 'Advance belongs to a different department (%) than this visit (%).',
          v_advance_dept, v_visit_dept;
      end if;
    end if;

    select coalesce(sum(amount_paise), 0) into v_drawn_down
      from payments
      where advance_id = new.advance_id and id <> new.id;

    if v_drawn_down + new.amount_paise > v_advance_amount then
      raise exception 'This payment (paise: %) would draw down more than the advance''s remaining balance (paise: % of % already used).',
        new.amount_paise, v_drawn_down, v_advance_amount;
    end if;
  end if;
  return new;
end $$;

-- ---- helpers (server only) -------------------------------------------------------------------------------------------
create or replace function public.payment_change_guard(p_clinic uuid, p_reason text, p_request uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_clinic is null then raise exception 'this payment is not on the server any more'; end if;
  if not can_change_payments(p_clinic) then
    raise exception 'only an admin or the front desk can change a payment' using errcode = '42501';
  end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'a reason is required to change a payment'; end if;
  if p_request is null then raise exception 'request id missing'; end if;
end $$;
revoke all on function public.payment_change_guard(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.check_payment_day(p_clinic uuid, p_day date) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_day is null or p_day > (now() at time zone coalesce((select timezone from clinics where id = p_clinic), 'Asia/Kolkata'))::date then
    raise exception 'the payment date cannot be in the future';
  end if;
end $$;
revoke all on function public.check_payment_day(uuid, date) from public, anon, authenticated;

/** Sets a bill's paid / outstanding flag from the money on its visits. A void bill stays void. */
create or replace function public.settle_invoice_status(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid; v_total bigint; v_paid bigint; v_status text;
begin
  if p_invoice is null then return; end if;
  select clinic_id, total_paise into v_clinic, v_total from invoices where id = p_invoice;
  if v_clinic is null or exists (select 1 from invoice_payments where invoice_id = p_invoice and status = 'void') then return; end if;
  select coalesce(sum(p.amount_paise), 0) into v_paid
    from visits v join payments p on p.visit_id = v.id where v.invoice_id = p_invoice and not v.deleted;
  v_status := case when v_paid >= v_total then 'paid' else 'outstanding' end;
  insert into invoice_payments (clinic_id, invoice_id, status, paid_at)
    values (v_clinic, p_invoice, v_status, case when v_status = 'paid' then now() end)
    on conflict (invoice_id) do update set status = excluded.status,
      paid_at = case when excluded.status = 'paid' then coalesce(invoice_payments.paid_at, excluded.paid_at) end;
end $$;
revoke all on function public.settle_invoice_status(uuid) from public, anon, authenticated;

/**
 * What the app stores after a change, so the screen is right at once: the rows as they now are, and what is gone. The
 * visits and advances come from the record of this request in this clinic, never from what the caller sent.
 */
create or replace function public.payment_change_result(p_request uuid, p_clinic uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with c as (select * from payment_changes where request_id = p_request and clinic_id = p_clinic),
  v as (select id, invoice_id from visits where clinic_id = p_clinic
         and id in (select visit_id from c union select (after ->> 'visitId')::uuid from c)),
  a as (select id from patient_advances where clinic_id = p_clinic
         and id in (select advance_id from c union select (before ->> 'advanceId')::uuid from c))
  select jsonb_build_object(
    'removed', coalesce((select jsonb_agg(c.payment_id) from c where c.kind = 'removed' and c.payment_id is not null), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from payments p where p.clinic_id = p_clinic and p.visit_id in (select id from v)), '[]'::jsonb),
    'advances', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from patient_advances x where x.clinic_id = p_clinic and (x.id in (select id from a) or x.refund_of in (select id from a))), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from invoice_payments i where i.clinic_id = p_clinic and i.invoice_id in (select invoice_id from v)), '[]'::jsonb))
$$;
revoke all on function public.payment_change_result(uuid, uuid) from public, anon, authenticated;

/** The one clinic these payments belong to; null when none is left on the server. */
create or replace function public.payments_clinic(p_ids uuid[]) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  v_clinics uuid[];
begin
  select array_agg(distinct clinic_id) into v_clinics from payments where id = any (p_ids);
  if cardinality(v_clinics) > 1 then raise exception 'payments of one clinic only'; end if;
  return v_clinics[1];
end $$;
revoke all on function public.payments_clinic(uuid[]) from public, anon, authenticated;

create or replace function public.payment_as_json(p public.payments) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('amountPaise', p.amount_paise, 'method', p.method, 'receivedDate', p.received_date, 'notes', p.notes,
    'visitId', p.visit_id, 'visitDate', v.visit_date, 'refund', p.refund_of is not null, 'advance', p.advance_id is not null, 'advanceId', p.advance_id)
  from visits v where v.id = p.visit_id
$$;
revoke all on function public.payment_as_json(public.payments) from public, anon, authenticated;

/** Locks the payments of one change and checks they are what the person saw. Money taken across a bill's visits is several rows. */
create or replace function public.lock_payments(p_ids uuid[], p_seen_paise bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid; v_clinics int; v_count int; v_sum bigint;
begin
  perform 1 from payments where id = any (p_ids) order by id for update;
  select count(*), count(distinct clinic_id), min(clinic_id::text)::uuid, sum(amount_paise) into v_count, v_clinics, v_clinic, v_sum
    from payments where id = any (p_ids);
  if v_count = 0 or v_count <> cardinality(p_ids) then raise exception 'this payment is not on the server any more'; end if;
  if v_clinics <> 1 then raise exception 'payments of one clinic only'; end if;
  if v_sum is distinct from p_seen_paise then raise exception 'this payment was changed by someone else'; end if;
  return v_clinic;
end $$;
revoke all on function public.lock_payments(uuid[], bigint) from public, anon, authenticated;

-- ---- payments --------------------------------------------------------------------------------------------------------

/** Corrects how much, how or when. A payment spread over several visits keeps its amount. */
create or replace function public.correct_payment(p_request uuid, p_ids uuid[], p_seen_paise bigint, p_amount_paise bigint,
  p_method text, p_received_date date, p_notes text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid; v_old payments%rowtype; v_new payments%rowtype; v_visits uuid[]; v_due bigint; v_back bigint;
begin
  select array_agg(distinct visit_id) into v_visits from payments where id = any (p_ids);
  v_clinic := payments_clinic(p_ids);
  perform payment_change_guard(v_clinic, p_reason, p_request);
  if exists (select 1 from payment_changes where request_id = p_request and clinic_id = v_clinic) then return payment_change_result(p_request, v_clinic); end if;
  v_clinic := lock_payments(p_ids, p_seen_paise);
  perform check_payment_day(v_clinic, p_received_date);
  if exists (select 1 from payments where id = any (p_ids) and advance_id is not null) then
    raise exception 'this came from an advance; correct the advance, or put it back on the advance';
  end if;
  if exists (select 1 from payments where id = any (p_ids) and refund_of is not null) then
    raise exception 'a refund cannot be edited; remove it and record it again';
  end if;
  if p_amount_paise <> p_seen_paise and cardinality(p_ids) <> 1 then
    raise exception 'this payment covers several visits; remove it and take it again to change the amount';
  end if;
  if p_amount_paise <= 0 then raise exception 'enter an amount above zero, or remove the payment'; end if;
  perform set_config('app.payment_change', 'on', true);
  for v_old in select * from payments where id = any (p_ids) order by id loop
    if p_amount_paise <> p_seen_paise then
      select -coalesce(sum(amount_paise), 0) into v_back from payments where refund_of = v_old.id;
      if p_amount_paise < v_back then raise exception 'more than this was already refunded from the payment'; end if;
      if p_amount_paise > v_old.amount_paise then
        perform 1 from visits where id = v_old.visit_id for update;
        select v.actual_bill_paise - coalesce((select sum(amount_paise) from payments where visit_id = v.id and id <> v_old.id), 0)
          into v_due from visits v where v.id = v_old.visit_id;
        if p_amount_paise > v_due then raise exception 'the amount is more than this visit''s bill'; end if;
      end if;
    end if;
    update payments set amount_paise = case when p_amount_paise <> p_seen_paise then p_amount_paise else amount_paise end,
      method = p_method, received_date = p_received_date, notes = nullif(btrim(p_notes), '')
      where id = v_old.id returning * into v_new;
    insert into payment_changes (request_id, clinic_id, patient_id, visit_id, payment_id, kind, before, after, reason, by_user, by_name)
      select p_request, v_clinic, v.patient_id, v.id, v_old.id, 'corrected', payment_as_json(v_old), payment_as_json(v_new), btrim(p_reason),
             auth.uid(), attendance_user_name(v_clinic, auth.uid()) from visits v where v.id = v_old.visit_id;
  end loop;
  if p_amount_paise <> p_seen_paise then
    perform settle_invoice_status(i) from (select distinct invoice_id i from visits where id = any (v_visits)) x;
  end if;
  perform set_config('app.payment_change', '', true);
  return payment_change_result(p_request, v_clinic);
end $$;

/** Moves a payment to the visit it was really for (this patient's or another's). */
create or replace function public.move_payment(p_request uuid, p_id uuid, p_seen_paise bigint, p_visit uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid; v_old payments%rowtype; v_new payments%rowtype; v_to visits%rowtype; v_due bigint;
begin
  select clinic_id into v_clinic from payments where id = p_id;
  perform payment_change_guard(v_clinic, p_reason, p_request);
  if exists (select 1 from payment_changes where request_id = p_request and clinic_id = v_clinic) then return payment_change_result(p_request, v_clinic); end if;
  v_clinic := lock_payments(array[p_id], p_seen_paise);
  select * into v_old from payments where id = p_id;
  if v_old.refund_of is not null or exists (select 1 from payments where refund_of = p_id) then
    raise exception 'part of this payment was refunded, so it cannot be moved';
  end if;
  if v_old.advance_id is not null then raise exception 'this came from an advance; put it back on the advance instead'; end if;
  select * into v_to from visits where id = p_visit and clinic_id = v_clinic and not deleted for update;
  if not found then raise exception 'choose a visit of this clinic'; end if;
  if v_to.id = v_old.visit_id then raise exception 'the payment is already on this visit'; end if;
  v_due := v_to.actual_bill_paise - coalesce((select sum(amount_paise) from payments where visit_id = v_to.id), 0);
  if v_old.amount_paise > v_due then raise exception 'the amount is more than what is due on that visit'; end if;
  perform set_config('app.payment_change', 'on', true);
  update payments set visit_id = p_visit where id = p_id returning * into v_new;
  insert into payment_changes (request_id, clinic_id, patient_id, visit_id, payment_id, kind, before, after, reason, by_user, by_name)
    select p_request, v_clinic, v.patient_id, v.id, p_id, 'moved', payment_as_json(v_old), payment_as_json(v_new), btrim(p_reason),
           auth.uid(), attendance_user_name(v_clinic, auth.uid()) from visits v where v.id = v_old.visit_id;
  perform settle_invoice_status((select invoice_id from visits where id = v_old.visit_id));
  perform settle_invoice_status(v_to.invoice_id);
  perform set_config('app.payment_change', '', true);
  return payment_change_result(p_request, v_clinic);
end $$;

/** Takes out a payment (or a refund) that never happened. What came from an advance goes back on it. */
create or replace function public.remove_payment(p_request uuid, p_ids uuid[], p_seen_paise bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid; v_visits uuid[]; v_advances uuid[];
begin
  -- The payments are gone after the first time, so a repeat is known by its own record.
  select c.clinic_id into v_clinic from payment_changes c where c.request_id = p_request and can_change_payments(c.clinic_id) limit 1;
  if v_clinic is not null then return payment_change_result(p_request, v_clinic); end if;
  v_clinic := payments_clinic(p_ids);
  perform payment_change_guard(v_clinic, p_reason, p_request);
  v_clinic := lock_payments(p_ids, p_seen_paise);
  if exists (select 1 from payments where refund_of = any (p_ids)) then
    raise exception 'part of this payment was refunded; remove the refund first';
  end if;
  select array_agg(distinct visit_id), coalesce(array_agg(distinct advance_id) filter (where advance_id is not null), '{}')
    into v_visits, v_advances from payments where id = any (p_ids);
  perform set_config('app.payment_change', 'on', true);
  insert into payment_changes (request_id, clinic_id, patient_id, visit_id, payment_id, kind, before, after, reason, by_user, by_name)
    select p_request, v_clinic, v.patient_id, v.id, p.id, 'removed', payment_as_json(p), null, btrim(p_reason),
           auth.uid(), attendance_user_name(v_clinic, auth.uid()) from payments p join visits v on v.id = p.visit_id where p.id = any (p_ids);
  delete from payments where id = any (p_ids);
  update patient_advances set status = 'open' where id = any (v_advances) and status = 'exhausted' and advance_left(id) > 0;
  perform settle_invoice_status(i) from (select distinct invoice_id i from visits where id = any (v_visits)) x;
  perform set_config('app.payment_change', '', true);
  return payment_change_result(p_request, v_clinic);
end $$;

/** Gives money back. Spread over several visits, it comes off the latest visit first. */
create or replace function public.refund_payment(p_request uuid, p_ids uuid[], p_seen_paise bigint, p_amount_paise bigint,
  p_method text, p_refund_date date, p_notes text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_clinic uuid; v_visits uuid[]; v_p payments%rowtype; v_r payments%rowtype; v_left bigint; v_todo bigint := p_amount_paise; v_slice bigint;
begin
  select array_agg(distinct visit_id) into v_visits from payments where id = any (p_ids);
  v_clinic := payments_clinic(p_ids);
  perform payment_change_guard(v_clinic, p_reason, p_request);
  if exists (select 1 from payment_changes where request_id = p_request and clinic_id = v_clinic) then return payment_change_result(p_request, v_clinic); end if;
  v_clinic := lock_payments(p_ids, p_seen_paise);
  perform check_payment_day(v_clinic, p_refund_date);
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'enter an amount above zero'; end if;
  if exists (select 1 from payments where id = any (p_ids) and (refund_of is not null or advance_id is not null)) then
    raise exception 'this came from an advance; put it back on the advance, then refund the advance';
  end if;
  if p_refund_date < (select max(received_date) from payments where id = any (p_ids)) then
    raise exception 'the refund date is before the payment';
  end if;
  perform set_config('app.payment_change', 'on', true);
  for v_p in select p.* from payments p join visits v on v.id = p.visit_id where p.id = any (p_ids) order by v.visit_date desc, p.id loop
    exit when v_todo = 0;
    select v_p.amount_paise + coalesce(sum(amount_paise), 0) into v_left from payments where refund_of = v_p.id;
    v_slice := least(v_left, v_todo);
    continue when v_slice <= 0;
    insert into payments (clinic_id, visit_id, amount_paise, method, received_date, notes, refund_of)
      values (v_clinic, v_p.visit_id, -v_slice, p_method, p_refund_date, nullif(btrim(p_notes), ''), v_p.id) returning * into v_r;
    insert into payment_changes (request_id, clinic_id, patient_id, visit_id, payment_id, kind, before, after, reason, by_user, by_name)
      select p_request, v_clinic, v.patient_id, v.id, v_p.id, 'refunded', payment_as_json(v_p), payment_as_json(v_r), btrim(p_reason),
             auth.uid(), attendance_user_name(v_clinic, auth.uid()) from visits v where v.id = v_p.visit_id;
    v_todo := v_todo - v_slice;
  end loop;
  if v_todo > 0 then raise exception 'this refund is more than what is left of the payment'; end if;
  perform settle_invoice_status(i) from (select distinct invoice_id i from visits where id = any (v_visits)) x;
  perform set_config('app.payment_change', '', true);
  return payment_change_result(p_request, v_clinic);
end $$;

-- ---- advances --------------------------------------------------------------------------------------------------------

/** Corrects, removes or refunds an advance. Never below what visits already used. */
create or replace function public.change_advance(p_request uuid, p_advance uuid, p_seen_paise bigint, p_action text, p_amount_paise bigint,
  p_method text, p_date date, p_notes text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_a patient_advances%rowtype; v_left bigint; v_used bigint; v_kind text; v_after jsonb; v_before jsonb;
begin
  select * into v_a from patient_advances where id = p_advance for update;
  if not found then raise exception 'this advance is not on the server any more'; end if;
  perform payment_change_guard(v_a.clinic_id, p_reason, p_request);
  if exists (select 1 from payment_changes where request_id = p_request and clinic_id = v_a.clinic_id) then return payment_change_result(p_request, v_a.clinic_id); end if;
  if v_a.deleted or v_a.refund_of is not null then raise exception 'this advance can no longer be changed'; end if;
  if v_a.amount_paise <> p_seen_paise then raise exception 'this advance was changed by someone else'; end if;
  v_left := advance_left(p_advance);
  v_used := v_a.amount_paise - v_left;
  v_before := jsonb_build_object('amountPaise', v_a.amount_paise, 'method', v_a.method, 'receivedDate', v_a.received_date, 'notes', v_a.notes);
  perform set_config('app.payment_change', 'on', true);
  if p_action = 'correct' then
    perform check_payment_day(v_a.clinic_id, p_date);
    if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'enter an amount above zero, or remove the advance'; end if;
    if p_amount_paise < v_used then raise exception 'more than this was already used or refunded from the advance'; end if;
    update patient_advances set amount_paise = p_amount_paise, method = p_method, received_date = p_date, notes = nullif(btrim(p_notes), ''),
      status = case when p_amount_paise > v_used then 'open' else 'exhausted' end where id = p_advance;
    v_kind := 'corrected';
    v_after := jsonb_build_object('amountPaise', p_amount_paise, 'method', p_method, 'receivedDate', p_date, 'notes', nullif(btrim(p_notes), ''));
  elsif p_action = 'remove' then
    if v_used > 0 then raise exception 'part of this advance was already used or refunded, so it cannot be removed'; end if;
    update patient_advances set deleted = true, status = 'void' where id = p_advance;
    v_kind := 'removed';
  elsif p_action = 'refund' then
    perform check_payment_day(v_a.clinic_id, p_date);
    if p_date < v_a.received_date then raise exception 'the refund date is before the payment'; end if;
    if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'enter an amount above zero'; end if;
    if p_amount_paise > v_left then raise exception 'this refund is more than what is left of the advance'; end if;
    insert into patient_advances (clinic_id, patient_id, amount_paise, method, received_date, notes, status, department, refund_of)
      values (v_a.clinic_id, v_a.patient_id, -p_amount_paise, p_method, p_date, nullif(btrim(p_notes), ''), 'refunded', v_a.department, p_advance);
    update patient_advances set status = case when p_amount_paise < v_left then 'open' else 'exhausted' end where id = p_advance;
    v_kind := 'refunded';
    v_after := jsonb_build_object('amountPaise', -p_amount_paise, 'method', p_method, 'receivedDate', p_date, 'notes', nullif(btrim(p_notes), ''));
  else
    raise exception 'unknown change';
  end if;
  insert into payment_changes (request_id, clinic_id, patient_id, advance_id, kind, before, after, reason, by_user, by_name)
    values (p_request, v_a.clinic_id, v_a.patient_id, p_advance, v_kind, v_before, v_after, btrim(p_reason), auth.uid(), attendance_user_name(v_a.clinic_id, auth.uid()));
  perform set_config('app.payment_change', '', true);
  return payment_change_result(p_request, v_a.clinic_id);
end $$;

revoke execute on function public.correct_payment(uuid, uuid[], bigint, bigint, text, date, text, text) from public, anon;
revoke execute on function public.move_payment(uuid, uuid, bigint, uuid, text) from public, anon;
revoke execute on function public.remove_payment(uuid, uuid[], bigint, text) from public, anon;
revoke execute on function public.refund_payment(uuid, uuid[], bigint, bigint, text, date, text, text) from public, anon;
revoke execute on function public.change_advance(uuid, uuid, bigint, text, bigint, text, date, text, text) from public, anon;
grant execute on function public.correct_payment(uuid, uuid[], bigint, bigint, text, date, text, text) to authenticated;
grant execute on function public.move_payment(uuid, uuid, bigint, uuid, text) to authenticated;
grant execute on function public.remove_payment(uuid, uuid[], bigint, text) to authenticated;
grant execute on function public.refund_payment(uuid, uuid[], bigint, bigint, text, date, text, text) to authenticated;
grant execute on function public.change_advance(uuid, uuid, bigint, text, bigint, text, date, text, text) to authenticated;
