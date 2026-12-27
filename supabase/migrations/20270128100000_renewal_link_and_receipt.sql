-- A payment link for renewals, and a receipt by email when a payment is recorded.
--
-- Order: apply this, deploy plan-payment and brevo-mailer, then release the app. The versions before them keep working.

-- ---------- the link ----------
-- One per clinic, for good: /pay/<id>. The page works the amount out each time it is opened, so an old message is never
-- wrong. It outlives an undone payment, so a link already sent stays the clinic's own.
create table platform_admin.renewal_links (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  id uuid not null unique default gen_random_uuid()
);
revoke all on platform_admin.renewal_links from public, anon, authenticated, service_role;
insert into platform_admin.renewal_links (clinic_id) select clinic_id from platform_admin.agreed_prices;
create function platform_admin.make_renewal_link() returns trigger language plpgsql set search_path = '' as $$
begin
  insert into platform_admin.renewal_links (clinic_id) values (new.clinic_id) on conflict do nothing;
  return null;
end $$;
create trigger agreed_prices_link after insert on platform_admin.agreed_prices for each row execute function platform_admin.make_renewal_link();

-- What the page shows for it. Like plan_request_payment(): the clinic's name, its plan and the money, nothing about a person.
-- `state`: `pay`; `paid` (more than 30 days left, so nobody pays twice by an old link); `covered` by credit; `ask` (the
-- price needs a person); `closed` (no longer on the plan it paid for). Null: no such link.
create function public.plan_renewal_payment(p_link uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  k public.clinics;
  a platform_admin.agreed_prices;
  q jsonb;
  v_until date;
  v_price bigint;
  v_credit bigint;
begin
  select c.* into k from platform_admin.renewal_links l join public.clinics c on c.id = l.clinic_id where l.id = p_link;
  if k.id is null then return null; end if;
  select g.* into a from platform_admin.agreed_prices g join public.clinic_plans p on p.clinic_id = g.clinic_id and p.plan_tier = g.plan_tier where g.clinic_id = k.id;
  select max(valid_until) into v_until from platform_admin.subscription_payments where clinic_id = k.id and voided_at is null and ended_at is null;
  if a.clinic_id is null or v_until is null then return jsonb_build_object('state', 'closed'); end if;
  q := platform_admin.quote(k.id, a.plan_tier, a.period);
  v_price := (q ->> 'pricePaise')::bigint;
  v_credit := (q ->> 'creditPaise')::bigint;
  return jsonb_build_object(
    'state', case when v_until > platform_admin.clinic_today(k.id) + 30 then 'paid'
                  when v_price is null or coalesce(k.currency_code, 'INR') <> 'INR' then 'ask'
                  when v_credit >= v_price then 'covered' else 'pay' end,
    'clinic', k.name, 'tier', a.plan_tier, 'period', a.period, 'until', v_until,
    -- Rupees, as in plan_request_price().
    'price', v_price / 100, 'credit', least(v_credit, v_price) / 100, 'amount', greatest(v_price - v_credit, 0) / 100);
end $$;

-- ---------- the receipt ----------
alter table platform_admin.subscription_payments
  add column receipt_wanted boolean not null default false,
  add column receipt_tried_at timestamptz,
  add column receipt_attempts int not null default 0,
  add column receipt_emailed_at timestamptz;

create function platform_admin.has_receipts_due() returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from platform_admin.subscription_payments where receipt_wanted and receipt_emailed_at is null and voided_at is null and receipt_attempts < 30);
$$;
create or replace function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) or platform_admin.has_price_notices_due() or platform_admin.has_receipts_due() then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $$;

-- For the mailer. A payment that was undone before its receipt went out gets none.
create function public.claim_payment_receipts() returns table (
  payment_id uuid, clinic_name text, admin_name text, admin_email text, plan_tier text, period text, amount_paise bigint, credit_paise bigint, credit_left_paise bigint,
  method text, reference text, paid_on date, starts_on date, valid_until date, price_paise bigint, attempt int)
language sql security definer set search_path = '' as $$
  with due as (
    select p.id from platform_admin.subscription_payments p
     where p.receipt_wanted and p.receipt_emailed_at is null and p.voided_at is null and p.receipt_attempts < 30
       and (p.receipt_tried_at is null or p.receipt_tried_at < now() - least(p.receipt_attempts * interval '10 minutes', interval '6 hours'))
     order by p.created_at limit 20 for update skip locked
  ), claimed as (
    update platform_admin.subscription_payments p set receipt_tried_at = now(), receipt_attempts = p.receipt_attempts + 1 from due where p.id = due.id returning p.*
  )
  select c.id, k.name, nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), u.email, c.plan_tier, c.period, c.amount_paise, c.credit_paise, platform_admin.credit_balance(c.clinic_id),
         c.payment_method, c.payment_reference, c.paid_on, c.starts_on, coalesce(c.bought_until, c.valid_until), c.price_paise, c.receipt_attempts
    from claimed c join public.clinics k on k.id = c.clinic_id join auth.users u on u.id = platform_admin.billing_contact(c.clinic_id) and u.email_confirmed_at is not null;
$$;
create function public.mark_payment_receipt_emailed(p_payment uuid) returns void
language sql security definer set search_path = '' as $$ update platform_admin.subscription_payments set receipt_emailed_at = now() where id = p_payment and receipt_emailed_at is null; $$;

-- As before, with `p_receipt`: email it to the clinic's main contact. An app from before this sends no `p_receipt`.
drop function public.admin_record_payment(uuid, uuid, text, text, bigint, bigint, bigint, text, date, text, text);
create function public.admin_record_payment(p_id uuid, p_clinic uuid, p_tier text, p_period text, p_price bigint, p_amount bigint, p_credit bigint,
  p_method text, p_paid_on date, p_reference text default null, p_note text default null, p_receipt boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  q jsonb;
  v_today date;
  v_name text;
  v_used bigint;
  v_other text;
  v_before jsonb;
begin
  perform platform_admin.assert_owner();
  select name into v_name from public.clinics where id = p_clinic for update;
  if v_name is null then raise exception 'No such clinic'; end if;
  if p_id is null then raise exception 'Missing payment id'; end if;
  if exists (select 1 from platform_admin.subscription_payments where id = p_id) then return; end if;
  v_today := platform_admin.clinic_today(p_clinic);
  if p_tier is null or p_tier not in ('solo', 'clinic', 'clinic_plus') or p_period is null or p_period not in ('year', 'month') then raise exception 'Choose a plan, and yearly or monthly.'; end if;
  if p_price is null or p_price <= 0 or p_price % 100 <> 0 then raise exception 'The price must be in whole rupees, above 0.'; end if;
  if p_amount is null or p_amount < 0 or p_amount % 100 <> 0 then raise exception 'The amount received must be in whole rupees.'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 60 then raise exception 'The payment day must be within the last 60 days.'; end if;
  if p_method is null or p_method not in ('upi', 'card', 'bank_transfer', 'cash', 'waived', 'credit') then raise exception 'Choose how it was paid.'; end if;
  if (p_amount = 0) <> (p_method in ('waived', 'credit')) then raise exception 'Choose "Waived" or "Credit only" when no money was received, and only then.'; end if;
  p_reference := nullif(trim(p_reference), '');
  select clinic_name into v_other from platform_admin.subscription_payments where voided_at is null and payment_reference = p_reference and payment_method = p_method limit 1;
  if v_other is not null then raise exception 'That reference is already on a payment from %.', v_other; end if;

  q := platform_admin.quote(p_clinic, p_tier, p_period, p_paid_on);
  if (q ->> 'creditPaise')::bigint is distinct from p_credit then raise exception 'The credit has changed since this was opened. Close this and open it again.'; end if;
  -- Only what the money does not cover. A gift leaves the credit alone.
  v_used := case when p_method = 'waived' then 0 else least(p_credit, greatest(p_price - p_amount, 0)) end;
  if p_method = 'credit' and v_used < p_price then raise exception 'The credit does not cover the price.'; end if;
  v_before := jsonb_build_object('plan', (select to_jsonb(p) from public.clinic_plans p where p.clinic_id = p_clinic),
    'agreed', (select to_jsonb(g) from platform_admin.agreed_prices g where g.clinic_id = p_clinic));

  insert into platform_admin.subscription_payments (id, clinic_id, clinic_name, plan_tier, period, price_paise, launch, amount_paise, credit_paise, payment_method, payment_reference,
      paid_on, starts_on, valid_until, duration_days, notes, before, recorded_by, receipt_wanted)
    values (p_id, p_clinic, v_name, p_tier, p_period, p_price, (q ->> 'launch')::boolean and p_price <= (q ->> 'pricePaise')::bigint, p_amount, v_used, p_method, p_reference,
      p_paid_on, (q ->> 'startsOn')::date, (q ->> 'validUntil')::date, case p_period when 'year' then 365 else 30 end, nullif(trim(p_note), ''), v_before, auth.uid(),
      coalesce(p_receipt, false) and exists (select 1 from auth.users where id = platform_admin.billing_contact(p_clinic) and email_confirmed_at is not null));
  -- Another plan, or late: what ran before ends here. (Late: nothing is left of it.)
  if not (q ->> 'renewal')::boolean then perform platform_admin.credit_unused(p_clinic, p_id); end if;
  insert into platform_admin.agreed_prices (clinic_id, plan_tier, period, price_paise, launch, since)
    select p_clinic, p_tier, p_period, p_price, launch, v_today from platform_admin.subscription_payments where id = p_id
    on conflict (clinic_id) do update set plan_tier = excluded.plan_tier, period = excluded.period, price_paise = excluded.price_paise, launch = excluded.launch,
      -- A notice given for this price still counts at the renewals after this one.
      since = case when (agreed_prices.plan_tier, agreed_prices.period) = (excluded.plan_tier, excluded.period) then agreed_prices.since else excluded.since end;
  update platform_admin.scheduled_plan_changes set cancelled_at = now() where clinic_id = p_clinic and done_at is null and cancelled_at is null;
  if found then perform platform_admin.log_action(p_clinic, 'plan_later_cancelled'); end if;
  perform platform_admin.set_clinic_tier(p_clinic, p_tier, 'active', true);
  update public.plan_requests set handled_at = now() where clinic_id = p_clinic and handled_at is null and requested_tier = p_tier;
  perform platform_admin.log_action(p_clinic, 'payment', jsonb_build_object('id', p_id, 'tier', p_tier, 'period', p_period, 'amountPaise', p_amount, 'creditPaise', v_used), p_note);
  -- The timer sends the receipt within 10 minutes if this call cannot be made. The payment is what counts.
  if p_receipt then
    begin perform public.send_plan_request_emails(); exception when others then raise warning 'payment receipt: %', sqlerrm; end;
  end if;
end $$;

-- As before, with the link and whether each receipt went out.
create or replace function public.admin_clinic_money(p_clinic uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  a platform_admin.agreed_prices;
  v_last uuid;
begin
  perform platform_admin.assert_owner();
  if not exists (select 1 from public.clinics where id = p_clinic) then raise exception 'No such clinic'; end if;
  select g.* into a from platform_admin.agreed_prices g join public.clinic_plans p on p.clinic_id = g.clinic_id and p.plan_tier = g.plan_tier where g.clinic_id = p_clinic;
  select id into v_last from platform_admin.subscription_payments where clinic_id = p_clinic and voided_at is null order by created_at desc limit 1;
  return jsonb_build_object(
    'today', platform_admin.clinic_today(p_clinic),
    'creditPaise', platform_admin.credit_balance(p_clinic),
    'agreed', case when a.clinic_id is not null then jsonb_build_object('tier', a.plan_tier, 'period', a.period, 'pricePaise', a.price_paise, 'launch', a.launch, 'since', a.since) end,
    'renewal', case when a.clinic_id is not null then platform_admin.quote(p_clinic, a.plan_tier, a.period) end,
    'payLink', (select l.id from platform_admin.renewal_links l where l.clinic_id = p_clinic and a.clinic_id is not null),
    'noticeDue', platform_admin.notice_due(p_clinic),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('at', n.created_at, 'emailedAt', n.emailed_at, 'attempts', n.attempts, 'oldPaise', n.old_paise, 'newPaise', n.new_paise, 'from', n.effective_from) order by n.created_at desc), '[]')
                  from platform_admin.price_notices n where n.clinic_id = p_clinic),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'paidOn', p.paid_on, 'tier', p.plan_tier, 'period', p.period, 'amountPaise', p.amount_paise, 'creditPaise', p.credit_paise,
                    'method', p.payment_method, 'reference', p.payment_reference, 'startsOn', p.starts_on, 'validUntil', coalesce(p.bought_until, p.valid_until), 'note', p.notes,
                    'creditedPaise', case when p.ended_at is not null then p.credited_paise end, 'undone', p.void_reason, 'canUndo', p.id = v_last,
                    'receipt', case when p.receipt_emailed_at is not null then 'sent' when p.receipt_wanted and p.voided_at is null then 'waiting' end) order by p.created_at desc), '[]')
                   from platform_admin.subscription_payments p where p.clinic_id = p_clinic));
end $$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
revoke all on function public.admin_record_payment(uuid, uuid, text, text, bigint, bigint, bigint, text, date, text, text, boolean) from public, anon, service_role;
grant execute on function public.admin_record_payment(uuid, uuid, text, text, bigint, bigint, bigint, text, date, text, text, boolean) to authenticated;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('plan_renewal_payment', 'claim_payment_receipts', 'mark_payment_receipt_emailed') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
