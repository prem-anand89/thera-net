-- "I have paid" on the payment page. The clinic types its UPI reference and its plan is on at once; the owner checks the bank
-- and presses Received or Not received. The plan stays on until then: it never ends by itself.
--
-- It is an ordinary payment, recorded by the page instead of the owner, with `said_paid_at` set and `checked_at` empty.
-- Received fills `checked_at` and sends the receipt. Not received undoes it, like Undo.
--
-- Order: apply this, deploy plan-payment and brevo-mailer, then release the app. The versions before them keep working.

alter table platform_admin.subscription_payments
  add column said_paid_at timestamptz,
  add column checked_at timestamptz,
  -- The plan request it answered; it opens again when the money never came.
  add column said_paid_request uuid references public.plan_requests (id) on delete set null;
create unique index one_unchecked_payment on platform_admin.subscription_payments (clinic_id) where said_paid_at is not null and checked_at is null and voided_at is null;

create function platform_admin.is_unchecked(p platform_admin.subscription_payments) returns boolean language sql immutable set search_path = '' as $$
  select p.said_paid_at is not null and p.checked_at is null and p.voided_at is null;
$$;

-- One at a time. And once one was not received, not again until the owner has recorded or confirmed a payment: for this
-- clinic, and for the others of the person who made it.
create function platform_admin.can_say_paid(p_clinic uuid) returns boolean language sql stable set search_path = '' as $$
  with mine as (select k.id from public.clinics k where k.id = p_clinic or k.created_by = (select c.created_by from public.clinics c where c.id = p_clinic)),
       pays as (select p.* from platform_admin.subscription_payments p join mine on mine.id = p.clinic_id),
       refused as (select max(voided_at) as at from pays where said_paid_at is not null and checked_at is null and voided_at is not null)
  select not exists (select 1 from pays p where p.clinic_id = p_clinic and platform_admin.is_unchecked(p))
     and ((select at from refused) is null
          or exists (select 1 from pays p, refused where p.voided_at is null and not platform_admin.is_unchecked(p) and coalesce(p.checked_at, p.created_at) >= refused.at));
$$;

-- ---------- the emails ----------
-- The main contact's address, when its owner has confirmed it.
create function platform_admin.contact_email(p_clinic uuid) returns text language sql stable set search_path = '' as $$
  select u.email from auth.users u where u.id = platform_admin.billing_contact(p_clinic) and u.email_confirmed_at is not null;
$$;

-- To support: `said_paid`, and `still_open` each morning until it is answered. To the clinic: `not_received`.
create table platform_admin.check_mails (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references platform_admin.subscription_payments (id) on delete cascade,
  kind text not null check (kind in ('said_paid', 'still_open', 'not_received')),
  created_at timestamptz not null default now(),
  tried_at timestamptz,
  attempts int not null default 0,
  emailed_at timestamptz
);
create index check_mails_waiting on platform_admin.check_mails (created_at) where emailed_at is null;
revoke all on platform_admin.check_mails from public, anon, authenticated, service_role;

-- Only what is still true: answered means no more mail about it, and yesterday's reminder is not sent on top of today's.
create function platform_admin.check_mails_now() returns setof platform_admin.check_mails language sql stable set search_path = '' as $$
  select m.* from platform_admin.check_mails m join platform_admin.subscription_payments p on p.id = m.payment_id
   where m.emailed_at is null and m.attempts < 30
     and case m.kind when 'not_received' then p.voided_at is not null and platform_admin.contact_email(p.clinic_id) is not null
                     when 'still_open' then platform_admin.is_unchecked(p) and m.created_at > now() - interval '20 hours'
                     else platform_admin.is_unchecked(p) end;
$$;
create function platform_admin.has_check_mails_due() returns boolean language sql stable set search_path = '' as $$ select exists (select 1 from platform_admin.check_mails_now()); $$;
create or replace function public.send_plan_request_emails() returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from plan_requests where emailed_at is null and handled_at is null) or platform_admin.has_price_notices_due()
     or platform_admin.has_receipts_due() or platform_admin.has_reminders_due() or platform_admin.has_check_mails_due() then
    perform net.http_post(
      url := coalesce(nullif(current_setting('app.edge_function_base_url', true), ''), 'https://ajzcfbgjvnxgpebowwqc.supabase.co') || '/functions/v1/brevo-mailer',
      headers := edge_hook_headers(),
      body := '{"type":"plan_requests"}'::jsonb,
      -- Long enough for the mailer's own second and third try.
      timeout_milliseconds := 60000
    );
  end if;
end $$;
create function platform_admin.write_open_checks() returns int language plpgsql set search_path = '' as $$
declare
  v_n int;
begin
  insert into platform_admin.check_mails (payment_id, kind)
    select p.id, 'still_open' from platform_admin.subscription_payments p join public.clinics c on c.id = p.clinic_id
     where platform_admin.is_unchecked(p) and p.said_paid_at < now() - interval '20 hours';
  get diagnostics v_n = row_count;
  return v_n;
end $$;
-- 9:11 in India, where the owner is.
select cron.schedule('payments-to-check', '41 3 * * *', 'select platform_admin.write_open_checks()');

-- For the mailer. `now_tier` and `paid_until`: what the clinic has now, for the one that says the money did not come.
create function public.claim_payment_check_mails() returns table (
  mail_id uuid, kind text, clinic_id uuid, clinic_name text, contact_name text, contact_email text, plan_tier text, period text, amount_paise bigint, reference text,
  said_paid_at timestamptz, now_tier text, paid_until date, attempt int)
language sql security definer set search_path = '' as $$
  with due as (
    select m.id from platform_admin.check_mails m where m.id in (select n.id from platform_admin.check_mails_now() n)
       and (m.tried_at is null or m.tried_at < now() - least(m.attempts * interval '10 minutes', interval '6 hours'))
     order by m.created_at limit 20 for update skip locked
  ), claimed as (
    update platform_admin.check_mails m set tried_at = now(), attempts = m.attempts + 1 from due where m.id = due.id returning m.*
  )
  select c.id, c.kind, k.id, k.name, nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''), platform_admin.contact_email(k.id), p.plan_tier, p.period, p.amount_paise, p.payment_reference,
         p.said_paid_at, coalesce(n.plan_tier, 'lite'),
         (select max(x.valid_until) from platform_admin.subscription_payments x where x.clinic_id = k.id and x.voided_at is null and x.ended_at is null), c.attempts
    from claimed c join platform_admin.subscription_payments p on p.id = c.payment_id join public.clinics k on k.id = p.clinic_id
    left join public.clinic_plans n on n.clinic_id = k.id left join auth.users u on u.id = platform_admin.billing_contact(k.id);
$$;
create function public.mark_payment_check_mail_emailed(p_mail uuid) returns void
language sql security definer set search_path = '' as $$ update platform_admin.check_mails set emailed_at = now() where id = p_mail and emailed_at is null; $$;

-- The one place that sends now; the timer does it within 10 minutes when the call cannot be made.
create function platform_admin.send_mail_now() returns void language plpgsql set search_path = '' as $$
begin
  perform public.send_plan_request_emails();
exception when others then
  raise warning 'mail: %', sqlerrm;
end $$;

-- ---------- recording and undoing, now shared ----------
-- As admin_record_payment was (20270128100000), without the check of who asks: its callers do that.
create function platform_admin.record_payment(p_id uuid, p_clinic uuid, p_tier text, p_period text, p_price bigint, p_amount bigint, p_credit bigint,
  p_method text, p_paid_on date, p_reference text default null, p_note text default null, p_receipt boolean default false, p_said_paid boolean default false) returns void
language plpgsql set search_path = '' as $$
declare
  q jsonb;
  v_today date;
  v_name text;
  v_used bigint;
  v_other text;
  v_before jsonb;
begin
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
  perform platform_admin.log_action(p_clinic, case when p_said_paid then 'said_paid' else 'payment' end, jsonb_build_object('id', p_id, 'tier', p_tier, 'period', p_period, 'amountPaise', p_amount, 'creditPaise', v_used), p_note);
  -- The timer sends the receipt within 10 minutes if this call cannot be made. The payment is what counts.
  if p_receipt then
    begin perform public.send_plan_request_emails(); exception when others then raise warning 'payment receipt: %', sqlerrm; end;
  end if;
end $$;
create or replace function public.admin_record_payment(p_id uuid, p_clinic uuid, p_tier text, p_period text, p_price bigint, p_amount bigint, p_credit bigint,
  p_method text, p_paid_on date, p_reference text default null, p_note text default null, p_receipt boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  -- Otherwise the same money is recorded twice.
  if exists (select 1 from platform_admin.subscription_payments p where p.clinic_id = p_clinic and platform_admin.is_unchecked(p)) then
    raise exception 'This clinic says it has paid. Press Received or Not received first.';
  end if;
  perform platform_admin.record_payment(p_id, p_clinic, p_tier, p_period, p_price, p_amount, p_credit, p_method, p_paid_on, p_reference, p_note, p_receipt);
end $$;

-- As admin_undo_payment was (20270127100000), without the check of who asks.
create function platform_admin.undo_payment(p_payment uuid, p_reason text, p_action text) returns void
language plpgsql set search_path = '' as $$
declare
  p platform_admin.subscription_payments;
  v_now public.clinic_plans;
  b public.clinic_plans;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Write why.'; end if;
  select * into p from platform_admin.subscription_payments where id = p_payment;
  if p.id is null then raise exception 'No such payment'; end if;
  perform 1 from public.clinics where id = p.clinic_id for update;
  select * into p from platform_admin.subscription_payments where id = p_payment for update;
  if p.voided_at is not null then raise exception 'This payment is already undone.'; end if;
  if exists (select 1 from platform_admin.subscription_payments x where x.clinic_id = p.clinic_id and x.voided_at is null and x.created_at > p.created_at) then
    raise exception 'Undo the later payment first.';
  end if;
  select * into v_now from public.clinic_plans where clinic_id = p.clinic_id;
  if p.ended_at is not null or v_now.plan_tier is distinct from p.plan_tier then raise exception 'The plan has changed since this payment. Change it back first.'; end if;
  update platform_admin.subscription_payments set voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p.id;
  update platform_admin.subscription_payments set valid_until = bought_until, bought_until = null, ended_at = null, ended_by = null, credited_paise = 0 where ended_by = p.id;
  b := jsonb_populate_record(null::public.clinic_plans, p.before -> 'plan');
  if b.plan_tier <> v_now.plan_tier then
    update public.clinic_plans set plan_tier = b.plan_tier, status = b.status, max_members = b.max_members, visit_cap_per_month = b.visit_cap_per_month,
           max_therapists = b.max_therapists, max_front_desk = b.max_front_desk, max_roster_therapists = b.max_roster_therapists where clinic_id = p.clinic_id;
  elsif b.status <> v_now.status then
    update public.clinic_plans set status = b.status where clinic_id = p.clinic_id;
  end if;
  delete from platform_admin.agreed_prices where clinic_id = p.clinic_id;
  insert into platform_admin.agreed_prices select (jsonb_populate_record(null::platform_admin.agreed_prices, p.before -> 'agreed')).* where jsonb_typeof(p.before -> 'agreed') = 'object';
  perform platform_admin.log_action(p.clinic_id, p_action, jsonb_build_object('id', p.id, 'amountPaise', p.amount_paise), p_reason);
end $$;
create or replace function public.admin_undo_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  if exists (select 1 from platform_admin.subscription_payments p where p.id = p_payment and platform_admin.is_unchecked(p)) then raise exception 'Press Received or Not received instead.'; end if;
  perform platform_admin.undo_payment(p_payment, p_reason, 'payment_undone');
end $$;

-- ---------- the page ----------
create function platform_admin.link_clinic(p_link uuid) returns uuid language sql stable set search_path = '' as $$
  select coalesce((select clinic_id from public.plan_requests where id = p_link), (select clinic_id from platform_admin.renewal_links where id = p_link));
$$;
-- For either kind of link: a payment of this clinic is being checked, or whether the page may offer "I have paid".
create function public.payment_check_state(p_link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('state', 'checking', 'clinic', k.name, 'tier', p.plan_tier, 'until', coalesce(p.bought_until, p.valid_until)) from platform_admin.subscription_payments p where p.clinic_id = k.id and platform_admin.is_unchecked(p)),
    jsonb_build_object('canSayPaid', platform_admin.can_say_paid(k.id)))
    from public.clinics k where k.id = platform_admin.link_clinic(p_link);
$$;

-- `ok`, or why not: `reference` (not 12 digits), `used` (on another payment), `price` (another amount by now), `blocked`, `closed`.
-- The amount is worked out here; `p_amount` (rupees) is what the page showed, and must be the same.
create function public.say_paid(p_link uuid, p_period text, p_amount int, p_reference text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_clinic uuid := platform_admin.link_clinic(p_link);
  v_ref text := regexp_replace(coalesce(p_reference, ''), '[\s-]', '', 'g');
  v_id uuid := gen_random_uuid();
  r public.plan_requests;
  j jsonb;
  v_tier text;
  v_price bigint;
begin
  if v_ref !~ '^[0-9]{12}$' then return 'reference'; end if;
  if v_clinic is null then return 'closed'; end if;
  -- Two clinics with the same reference, at the same moment.
  perform pg_advisory_xact_lock(hashtextextended('upi ' || v_ref, 0));
  perform 1 from public.clinics where id = v_clinic for update;
  if exists (select 1 from platform_admin.subscription_payments p where p.clinic_id = v_clinic and platform_admin.is_unchecked(p) and p.payment_reference = v_ref) then return 'ok'; end if;  -- pressed twice
  if not platform_admin.can_say_paid(v_clinic) then return 'blocked'; end if;
  -- Also one that was not received: a made-up number does not work a second time.
  if exists (select 1 from platform_admin.subscription_payments where regexp_replace(payment_reference, '[\s-]', '', 'g') = v_ref) then return 'used'; end if;

  select * into r from public.plan_requests where id = p_link;
  if r.id is not null then
    if r.handled_at is not null then return 'closed'; end if;
    j := public.plan_request_price(r.id);
    v_tier := r.requested_tier;
    select (x ->> 'amount')::bigint * 100 into v_price from jsonb_array_elements(j -> 'choices') x where x ->> 'period' = p_period and (x ->> 'amount')::int = p_amount;
  else
    j := public.plan_renewal_payment(p_link);
    if j ->> 'state' in ('closed', 'paid') then return 'closed'; end if;
    v_tier := j ->> 'tier';
    if j ->> 'state' = 'pay' and j ->> 'period' = p_period and (j ->> 'amount')::int = p_amount then v_price := (j ->> 'price')::bigint * 100; end if;
  end if;
  if v_price is null then return 'price'; end if;

  perform platform_admin.record_payment(v_id, v_clinic, v_tier, p_period, v_price, p_amount::bigint * 100, (platform_admin.quote(v_clinic, v_tier, p_period) ->> 'creditPaise')::bigint,
    'upi', platform_admin.clinic_today(v_clinic), v_ref, null, false, true);
  update platform_admin.subscription_payments set said_paid_at = now(), said_paid_request = r.id where id = v_id;
  insert into platform_admin.check_mails (payment_id, kind) values (v_id, 'said_paid');
  perform platform_admin.send_mail_now();
  return 'ok';
end $$;

-- ---------- the panel ----------
create function public.admin_payment_checks() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform platform_admin.assert_owner();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'clinicId', k.id, 'clinic', k.name, 'tier', p.plan_tier, 'period', p.period, 'amountPaise', p.amount_paise,
            'reference', p.payment_reference, 'at', p.said_paid_at, 'renewal', p.said_paid_request is null) order by p.said_paid_at), '[]')
            from platform_admin.subscription_payments p join public.clinics k on k.id = p.clinic_id where platform_admin.is_unchecked(p));
end $$;

create function public.admin_check_payment(p_payment uuid, p_received boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p platform_admin.subscription_payments;
begin
  perform platform_admin.assert_owner();
  if p_received is null then raise exception 'Received or not?'; end if;
  select * into p from platform_admin.subscription_payments where id = p_payment;
  perform 1 from public.clinics where id = p.clinic_id for update;
  select * into p from platform_admin.subscription_payments where id = p_payment for update;
  if p.id is null or not platform_admin.is_unchecked(p) then raise exception 'This payment has been answered already.'; end if;
  if p_received then
    update platform_admin.subscription_payments set checked_at = now(), receipt_wanted = platform_admin.contact_email(p.clinic_id) is not null where id = p.id;
    perform platform_admin.log_action(p.clinic_id, 'payment', jsonb_build_object('id', p.id, 'tier', p.plan_tier, 'period', p.period, 'amountPaise', p.amount_paise, 'creditPaise', p.credit_paise));
  else
    if p.ended_at is not null then
      -- The owner moved the clinic to Starter meanwhile: that plan stays, and the credit from this payment goes with it.
      update platform_admin.subscription_payments set voided_at = now(), void_reason = 'Not received' where id = p.id;
      perform platform_admin.log_action(p.clinic_id, 'payment_not_received', jsonb_build_object('id', p.id, 'amountPaise', p.amount_paise));
    else
      perform platform_admin.undo_payment(p.id, 'Not received', 'payment_not_received');
    end if;
    -- Its page asks for the payment again. `emailed_at`: nobody is written to about the request itself.
    update public.plan_requests q set handled_at = null, emailed_at = coalesce(q.emailed_at, now()) where q.id = p.said_paid_request
       and not exists (select 1 from public.plan_requests o where o.clinic_id = q.clinic_id and o.requested_tier = q.requested_tier and o.handled_at is null);
    insert into platform_admin.check_mails (payment_id, kind) values (p.id, 'not_received');
  end if;
  perform platform_admin.send_mail_now();
end $$;

-- As before, with the payments that wait to be checked. Those have their own two buttons, so no Undo.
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
                    'creditedPaise', case when p.ended_at is not null then p.credited_paise end, 'undone', p.void_reason, 'canUndo', p.id = v_last and not platform_admin.is_unchecked(p), 'checking', platform_admin.is_unchecked(p),
                    'receipt', case when p.receipt_emailed_at is not null then 'sent' when p.receipt_wanted and p.voided_at is null then 'waiting' end) order by p.created_at desc), '[]')
                   from platform_admin.subscription_payments p where p.clinic_id = p_clinic));
end $$;

-- ---------- who may call what ----------
revoke all on all functions in schema platform_admin from public, anon, authenticated, service_role;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_payment_checks', 'admin_check_payment') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('payment_check_state', 'say_paid', 'claim_payment_check_mails', 'mark_payment_check_mail_emailed') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
