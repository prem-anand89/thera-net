-- A plan request keeps the price list of the day it was made. Without this, a request emailed at one price showed another on
-- its payment page once a new price started: the email, its QR code and the WhatsApp message are already with the customer.
-- Asking again when the emails go out again (an hour or more after the last) takes the prices of that day.
alter table public.plan_requests add column priced_on date;
update public.plan_requests set priced_on = (created_at at time zone 'Asia/Kolkata')::date;
alter table public.plan_requests alter column priced_on set not null;

create function platform_admin.set_priced_on() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (old.emailed_at is not null and new.emailed_at is null) then
    new.priced_on := (now() at time zone 'Asia/Kolkata')::date;
  end if;
  return new;
end $$;
revoke all on function platform_admin.set_priced_on() from public, anon, authenticated, service_role;
create trigger plan_requests_priced_on before insert or update of emailed_at on public.plan_requests for each row execute function platform_admin.set_priced_on();

-- As before, but by that day instead of today: the prices, the launch price end date and the extra clinic's share.
create or replace function public.plan_request_price(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r public.plan_requests;
  k public.clinics;
  v platform_admin.plan_versions;
  t platform_admin.plan_terms;
  v_extra boolean;
  v_yearly boolean;
  v_choices jsonb := '[]';
  v_hold text;
begin
  select * into r from public.plan_requests where id = p_request;
  if not found then return null; end if;
  select * into k from public.clinics where id = r.clinic_id;
  v := platform_admin.plan_version(r.requested_tier, r.priced_on);
  t := platform_admin.plan_terms_on(r.priced_on);
  v_extra := public.is_extra_clinic(k.id);
  v_yearly := v.yearly_per_month_paise is not null and (t.launch_until is null or r.priced_on <= t.launch_until);
  v_hold := case
    when coalesce(k.currency_code, 'INR') <> 'INR' then 'currency'
    when coalesce((select plan_tier from public.clinic_plans where clinic_id = k.id), 'lite') <> 'lite' then 'paying'
    when v_extra is null then 'creator'
    when v.monthly_paise is null then 'no_price'
    when r.billing = 'yearly' and not v_yearly then 'yearly_ended' end;
  if v_hold is null then
    select jsonb_agg(jsonb_build_object('period', x.period, 'amount', ceil(x.paise * case when v_extra then t.extra_clinic_percent / 100.0 else 1 end / 100.0)::int) order by x.period desc) into v_choices
      from (values ('year', v.yearly_per_month_paise * 12, v_yearly and r.billing is distinct from 'monthly'), ('month', v.monthly_paise, r.billing is distinct from 'yearly')) x (period, paise, offered)
     where x.offered;
  end if;
  return jsonb_build_object('hold', v_hold, 'extraClinicPercent', case when v_extra then t.extra_clinic_percent end, 'choices', v_choices);
end $$;
