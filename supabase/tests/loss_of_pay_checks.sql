-- Checks for loss-of-pay days on pay_adjustments (trigger pay_adjustments_check_days, 20270106100000).
-- Runs in a transaction that is rolled back: nothing is kept. Uses the test clinic "Physio Clinic"; change the ids in `cfg`
-- for another clinic (an admin with a therapist row, and a front-desk login). Months are in 2031. Every row's `ok` must be true.
begin;

create temp table cfg as select
  '11111111-1111-4111-8111-111111111111'::uuid as clinic_id,
  'd5a0dd40-9b84-4a79-87a6-d27bd9954526'::uuid as admin_user,
  'b5ece2ee-4269-4ec2-9df6-7c7ff75bea1e'::uuid as desk_user,
  (select id from public.therapists where user_id = 'd5a0dd40-9b84-4a79-87a6-d27bd9954526' and clinic_id = '11111111-1111-4111-8111-111111111111') as therapist_id;
create temp table res (n serial, name text, expected text, got text, ok boolean);
grant all on cfg, res to authenticated;
grant all on sequence res_n_seq to authenticated;

create function pg_temp.as_user(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;

create function pg_temp.attempt(p_name text, p_expected text, p_sql text) returns void language plpgsql as $$
declare v_got text;
begin
  begin
    execute p_sql;
    v_got := 'ok';
  exception when others then
    v_got := sqlerrm;
  end;
  insert into res (name, expected, got, ok)
    values (p_name, p_expected, v_got, case when p_expected = 'ok' then v_got = 'ok' else position(p_expected in v_got) > 0 end);
end $$;

-- Adds a row for the admin's own therapist record; p_days null = typed by hand.
create function pg_temp.put(p_id int, p_month int, p_kind text, p_days text) returns text language sql as $$
  select format($f$insert into public.pay_adjustments (id, clinic_id, therapist_id, year, month, kind, amount_paise, days)
    select %L::uuid, clinic_id, therapist_id, 2031, %s, %L, 100, %L::jsonb from cfg$f$,
    '00000000-0000-4000-8000-' || lpad(p_id::text, 12, '0'), p_month, p_kind, p_days)
$$;

select pg_temp.as_user((select admin_user from cfg));
set local role authenticated;

select pg_temp.attempt('a day is deducted', 'ok', pg_temp.put(1, 3, 'loss_of_pay', '[{"date":"2031-03-04","part":"full","why":"unpaid"}]'));
select pg_temp.attempt('the same day again is refused', '4 Mar is already deducted.', pg_temp.put(2, 3, 'loss_of_pay', '[{"date":"2031-03-04","part":"full","why":"absent"}]'));
select pg_temp.attempt('the same day in a later month is refused', '4 Mar is already deducted.', pg_temp.put(2, 4, 'loss_of_pay', '[{"date":"2031-03-05","part":"full","why":"unpaid"},{"date":"2031-03-04","part":"am","why":"unpaid"}]'));
select pg_temp.attempt('a morning', 'ok', pg_temp.put(3, 3, 'loss_of_pay', '[{"date":"2031-03-06","part":"am","why":"unpaid"}]'));
select pg_temp.attempt('the afternoon of that day', 'ok', pg_temp.put(4, 3, 'loss_of_pay', '[{"date":"2031-03-06","part":"pm","why":"unpaid"}]'));
select pg_temp.attempt('the full day after its halves is refused', '6 Mar is already deducted.', pg_temp.put(5, 3, 'loss_of_pay', '[{"date":"2031-03-06","part":"full","why":"unpaid"}]'));
select pg_temp.attempt('a day twice in one row is refused', '7 Mar is already deducted.', pg_temp.put(5, 3, 'loss_of_pay', '[{"date":"2031-03-07","part":"full","why":"unpaid"},{"date":"2031-03-07","part":"pm","why":"absent"}]'));
select pg_temp.attempt('saving a row again keeps its own days', 'ok', $$update public.pay_adjustments set note = 'x' where id = '00000000-0000-4000-8000-000000000001'$$);
select pg_temp.attempt('removing a row', 'ok', $$update public.pay_adjustments set deleted = true where id = '00000000-0000-4000-8000-000000000001'$$);
select pg_temp.attempt('frees its day', 'ok', pg_temp.put(6, 4, 'loss_of_pay', '[{"date":"2031-03-04","part":"full","why":"unpaid"}]'));
select pg_temp.attempt('and it cannot be put back over the new one', '4 Mar is already deducted.', $$update public.pay_adjustments set deleted = false where id = '00000000-0000-4000-8000-000000000001'$$);
select pg_temp.attempt('days on a bonus are refused', 'pay_adjustments_days_check', pg_temp.put(7, 3, 'bonus', '[{"date":"2031-03-10","part":"full","why":"unpaid"}]'));
select pg_temp.attempt('an empty list is refused', 'pay_adjustments_days_check', pg_temp.put(7, 3, 'loss_of_pay', '[]'));
select pg_temp.attempt('something that is not a list is refused', 'pay_adjustments_days_check', pg_temp.put(7, 3, 'loss_of_pay', '{"date":"2031-03-10"}'));
select pg_temp.attempt('an unknown part is refused', 'not valid', pg_temp.put(7, 3, 'loss_of_pay', '[{"date":"2031-03-10","part":"noon","why":"unpaid"}]'));
select pg_temp.attempt('a missing reason is refused', 'not valid', pg_temp.put(7, 3, 'loss_of_pay', '[{"date":"2031-03-10","part":"full"}]'));
select pg_temp.attempt('loss of pay typed by hand still saves', 'ok', pg_temp.put(8, 3, 'loss_of_pay', null));
select pg_temp.attempt('a bonus still saves', 'ok', pg_temp.put(9, 3, 'bonus', null));

-- front desk: refused by RLS, and never told which days are deducted
select pg_temp.as_user((select desk_user from cfg));
select pg_temp.attempt('front desk learns nothing about a deducted day', 'row-level security', pg_temp.put(10, 4, 'loss_of_pay', '[{"date":"2031-03-04","part":"full","why":"unpaid"}]'));
reset role;

-- a locked month still refuses
insert into public.pay_months (clinic_id, year, month, status, locked_at) select clinic_id, 2031, 5, 'locked', now() from cfg;
select pg_temp.as_user((select admin_user from cfg));
set local role authenticated;
select pg_temp.attempt('a locked month still refuses', 'month is locked', pg_temp.put(11, 5, 'loss_of_pay', '[{"date":"2031-05-06","part":"full","why":"unpaid"}]'));
reset role;

select n, name, expected, got, ok from res order by n;
rollback;
