-- Checks for corrections in a clinic whose plan has lapsed (migration 20270209100000), and for saving notes on a visit that
-- was billed meanwhile. Rolled back: nothing is kept. The last statement raises on purpose, so the results come back as the
-- error text.
begin;
create temp table k as select gen_random_uuid() id;
create temp table ids (k text primary key, id uuid default gen_random_uuid());
insert into ids (k) values ('pt'), ('pt2'), ('th'), ('svc'), ('v'), ('v2'), ('gone'), ('inv');
create function pg_temp.i(x text) returns uuid language sql as $$ select id from ids where k = x $$;
insert into public.clinics (id, name, timezone, onboarding_completed_at) select id, 'Plan corrections checks', 'Asia/Kolkata', now() from k;
insert into public.therapists (id, clinic_id, name) select pg_temp.i('th'), id, 'Check Therapist' from k;
insert into public.service_catalog (id, clinic_id, name, category, base_price_paise) select pg_temp.i('svc'), id, 'Check Service', 'Physio', 50000 from k;
insert into public.patients (id, clinic_id, name, mrno, phone) select pg_temp.i('pt'), id, 'Check Patient', 'PCC-1', '9000000001' from k;

create temp table res (n serial, name text, ok boolean, got text);
create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin execute p_sql; v_got := 'ok'; exception when others then v_got := sqlerrm; end;
  insert into res (name, ok, got) values (p_name, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end, v_got);
end $$;
create function pg_temp.is(p_name text, p_got text, p_want text) returns void language sql as $$
  insert into res (name, ok, got) values (p_name, p_got is not distinct from p_want, coalesce(p_got, 'null') || ' <> ' || coalesce(p_want, 'null')) $$;
-- The whole row, as the sync sends it.
create function pg_temp.visit(x text, p_date date, p_notes text, p_deleted boolean default false, p_invoice uuid default null) returns void language sql as $$
  insert into public.visits (id, clinic_id, patient_id, therapist_id, visit_date, service_catalog_id, catalog_price_paise, actual_bill_paise, clinic_split_pct, tax_pct, tds_basis,
    clinic_share_paise, post_tax_paise, tds_paise, partner_share_paise, treatment_notes, deleted, invoice_id)
  select pg_temp.i(x), k.id, pg_temp.i('pt'), pg_temp.i('th'), p_date, pg_temp.i('svc'), 50000, 50000, 75, 10, 'clinic_share', 37500, 33750, 3750, 12500, p_notes, p_deleted, p_invoice from k
  on conflict (id) do update set visit_date = excluded.visit_date, treatment_notes = excluded.treatment_notes, deleted = excluded.deleted, invoice_id = excluded.invoice_id $$;
create function pg_temp.patient(x text, p_mrno text, p_phone text) returns void language sql as $$
  insert into public.patients (id, clinic_id, name, mrno, phone) select pg_temp.i(x), k.id, 'Check Patient', p_mrno, p_phone from k
  on conflict (id) do update set phone = excluded.phone $$;

select pg_temp.visit('v', '2026-12-10', 'before');
select pg_temp.visit('gone', '2026-12-11', 'removed', true);

update public.clinic_plans set status = 'read_only' where clinic_id = (select id from k);
select pg_temp.is('the plan is read-only', (select status from public.clinic_plans where clinic_id = (select id from k)), 'read_only');
select pg_temp.attempt('a phone number can be corrected', 'ok', $q$select pg_temp.patient('pt', 'PCC-1', '9000000002')$q$);
select pg_temp.is('and is saved', (select phone from public.patients where id = pg_temp.i('pt')), '9000000002');
select pg_temp.attempt('a new patient is refused', 'new patients cannot be added', $q$select pg_temp.patient('pt2', 'PCC-2', null)$q$);
select pg_temp.attempt('a note can be corrected', 'ok', $q$select pg_temp.visit('v', '2026-12-10', 'after')$q$);
select pg_temp.is('and is saved too', (select treatment_notes from public.visits where id = pg_temp.i('v')), 'after');
select pg_temp.attempt('a wrong date can be corrected into another month', 'ok', $q$select pg_temp.visit('v', '2026-11-30', 'after')$q$);
select pg_temp.attempt('and back', 'ok', $q$select pg_temp.visit('v', '2026-12-10', 'after')$q$);
select pg_temp.attempt('a new visit is refused', 'new visits cannot be added', $q$select pg_temp.visit('v2', '2026-12-12', 'x')$q$);
select pg_temp.attempt('a removed visit cannot come back', 'new visits cannot be added', $q$select pg_temp.visit('gone', '2026-12-11', 'x')$q$);
update public.clinic_plans set status = 'past_due' where clinic_id = (select id from k);
select pg_temp.attempt('past due: corrections too', 'ok', $q$select pg_temp.visit('v', '2026-12-10', 'later')$q$);
select pg_temp.attempt('past due: a new visit is refused', 'new visits cannot be added', $q$select pg_temp.visit('v2', '2026-12-12', 'x')$q$);

-- Active again, and every visit of November used (the buffer of 20 included).
update public.clinic_plans set status = 'active', visit_cap_per_month = null where clinic_id = (select id from k);
insert into ids (k) select 'n' || g from generate_series(1, 21) g;
select pg_temp.visit('n' || g, '2026-11-05', 'full') from generate_series(1, 21) g;
update public.clinic_plans set visit_cap_per_month = 0 where clinic_id = (select id from k);
select pg_temp.attempt('over the limit: an edit in the same month goes through', 'ok', $q$select pg_temp.visit('n1', '2026-11-06', 'edited')$q$);
select pg_temp.attempt('over the limit: a visit cannot move into the full month', 'also used up', $q$select pg_temp.visit('v', '2026-11-05', 'later')$q$);
select pg_temp.attempt('over the limit: a new visit is refused', 'also used up', $q$select pg_temp.visit('v2', '2026-11-12', 'x')$q$);
select pg_temp.attempt('over the limit: removing one goes through', 'ok', $q$select pg_temp.visit('n2', '2026-11-05', 'full', true)$q$);

-- Billed on another device: the stale row is refused, the billed row with the new notes is not.
insert into public.invoices (id, clinic_id, invoice_no, fy_label, seq, patient_snapshot, line_items, total_paise, payment_mode) select pg_temp.i('inv'), id, 'PCC/1', '26-27', 1, '{}', '[]', 50000, 'Cash' from k;
update public.visits set invoice_id = pg_temp.i('inv') where id = pg_temp.i('v');
select pg_temp.attempt('a stale edit of a billed visit is refused', 'visit is on issued invoice', $q$select pg_temp.visit('v', '2026-12-10', 'typed offline')$q$);
select pg_temp.attempt('the billed row with those notes is saved', 'ok', $q$select pg_temp.visit('v', '2026-12-10', 'typed offline', false, pg_temp.i('inv'))$q$);
select pg_temp.is('notes in, bill kept', (select treatment_notes || '/' || (invoice_id is not null) from public.visits where id = pg_temp.i('v')), 'typed offline/true');

do $$ begin raise exception '%', (select count(*) filter (where ok) || ' of ' || count(*) || ' passed' || coalesce(string_agg(E'\n FAIL ' || name || ': ' || got, '' order by n) filter (where not ok), '') from res); end $$;
rollback;
