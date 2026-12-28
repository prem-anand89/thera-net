-- The payment page works out the price of an upgrade: the new plan's list price, less the unused part of what the clinic has
-- paid and any credit it already had. Until now a clinic on a paid plan was told "We'll confirm your price".
--
-- Order: apply this, deploy plan-payment and brevo-mailer, then release the app. The versions before them show the right
-- amount, without the line about the credit.

-- Credit on a day, with what would become credit if the running plan ended then. platform_admin.quote() has the same for today.
create function platform_admin.credit_on(p_clinic uuid, p_on date) returns bigint language sql stable set search_path = '' as $$
  select platform_admin.credit_balance(p_clinic) + coalesce((select sum(platform_admin.unused_paise(p, p_on)) from platform_admin.subscription_payments p
                                                              where p.clinic_id = p_clinic and p.voided_at is null and p.ended_at is null), 0)::bigint;
$$;
revoke all on function platform_admin.credit_on(uuid, date) from public, anon, authenticated, service_role;

-- As before, and: `amount` is what is left to pay; `price` and `credit` are there when credit comes off. Holds: `paying` is now
-- only a paid plan with no payment recorded; `unchecked`, an "I have paid" that nobody has checked; `covered`, credit pays for it all.
create or replace function public.plan_request_price(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.plan_requests;
  k public.clinics;
  v_extra boolean;
  v_year bigint;
  v_month bigint;
  v_choices jsonb := '[]';
  v_hold text;
  v_tier text;
  v_credit bigint;
begin
  select * into r from public.plan_requests where id = p_request;
  if not found then return null; end if;
  select * into k from public.clinics where id = r.clinic_id;
  v_extra := public.is_extra_clinic(k.id);
  v_year := platform_admin.list_price(r.requested_tier, 'year', r.priced_on, coalesce(v_extra, false));
  v_month := platform_admin.list_price(r.requested_tier, 'month', r.priced_on, coalesce(v_extra, false));
  select coalesce((select plan_tier from public.clinic_plans where clinic_id = k.id), 'lite') into v_tier;
  -- Held for 7 days from the request, so an email and its QR code keep the right amount; then it is today's, a little less each day.
  v_credit := platform_admin.credit_on(k.id, greatest(r.priced_on, platform_admin.clinic_today(k.id) - 7));
  v_hold := case
    when coalesce(k.currency_code, 'INR') <> 'INR' then 'currency'
    when exists (select 1 from platform_admin.subscription_payments p where p.clinic_id = k.id and platform_admin.is_unchecked(p)) then 'unchecked'
    when v_tier <> 'lite' and not exists (select 1 from platform_admin.subscription_payments p where p.clinic_id = k.id and p.voided_at is null and p.ended_at is null) then 'paying'
    when v_extra is null then 'creator'
    when v_month is null then 'no_price'
    when r.billing = 'yearly' and v_year is null then 'yearly_ended' end;
  if v_hold is null then
    select coalesce(jsonb_agg(jsonb_build_object('period', x.period, 'amount', ((x.paise - v_credit) / 100)::int)
             || case when v_credit > 0 then jsonb_build_object('price', (x.paise / 100)::int, 'credit', (v_credit / 100)::int) else '{}' end order by x.period desc) filter (where x.paise > v_credit), '[]') into v_choices
      from (values ('year', v_year, r.billing is distinct from 'monthly'), ('month', v_month, r.billing is distinct from 'yearly')) x (period, paise, offered)
     where x.offered and x.paise is not null;
    if jsonb_array_length(v_choices) = 0 then v_hold := 'covered'; end if;
  end if;
  return jsonb_build_object('hold', v_hold, 'extraClinicPercent', case when v_extra then (platform_admin.plan_terms_on(r.priced_on)).extra_clinic_percent end, 'choices', v_choices);
end $$;

-- As before, but a request's price and what is left to pay can now differ.
create or replace function public.say_paid(p_link uuid, p_period text, p_amount int, p_reference text) returns text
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
    select coalesce(x ->> 'price', x ->> 'amount')::bigint * 100 into v_price from jsonb_array_elements(j -> 'choices') x where x ->> 'period' = p_period and (x ->> 'amount')::int = p_amount;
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
