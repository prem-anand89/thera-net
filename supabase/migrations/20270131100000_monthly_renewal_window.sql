-- A monthly clinic's renewal page asks for payment only in the last 7 days, not the last 30, which was almost the whole
-- month: a clinic that had just paid could be asked again. A yearly one is asked from 30 days before, as before.
-- The same function as 20270128100000 but for that line; it keeps its rights (service_role only).

create or replace function public.plan_renewal_payment(p_link uuid) returns jsonb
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
    'state', case when v_until > platform_admin.clinic_today(k.id) + case a.period when 'month' then 7 else 30 end then 'paid'
                  when v_price is null or coalesce(k.currency_code, 'INR') <> 'INR' then 'ask'
                  when v_credit >= v_price then 'covered' else 'pay' end,
    'clinic', k.name, 'tier', a.plan_tier, 'period', a.period, 'until', v_until,
    -- Rupees, as in plan_request_price().
    'price', v_price / 100, 'credit', least(v_credit, v_price) / 100, 'amount', greatest(v_price - v_credit, 0) / 100);
end $$;
