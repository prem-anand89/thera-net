-- The payment page (/pay/<request id>): what one plan request has to pay, for the plan-payment function. The id is a random
-- uuid that only the clinic's admins and TheraNet have, so the link is the key. The function adds the price and the UPI ID.
--
-- Order: apply this, deploy plan-payment and release the app, then deploy brevo-mailer, which starts to send the link.

-- An extra clinic is half price: the person asking, or who made this clinic, has another on a paid plan or asking for one.
create function public.plan_request_has_other_clinic(p_clinic uuid, p_requester uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.clinics k2
     where k2.id <> p_clinic
       and (k2.created_by in (p_requester, (select k.created_by from public.clinics k where k.id = p_clinic))
            or exists (select 1 from public.clinic_members m where m.clinic_id = k2.id and m.user_id = p_requester and m.role = 'admin'))
       and (exists (select 1 from public.clinic_plans p where p.clinic_id = k2.id and p.plan_tier <> 'lite')
            or exists (select 1 from public.plan_requests r2 where r2.clinic_id = k2.id and r2.handled_at is null)));
$$;

-- Same as 20270117100000, with that check moved out so the page uses the same one.
create or replace function public.claim_plan_request_emails() returns table (
  request_id uuid, clinic_name text, clinic_phone text, admin_name text, admin_email text, current_tier text, requested_tier text,
  billing text, source text, feature text, visits_this_month bigint, visit_cap int, attempt int,
  currency_code text, clinic_today date, has_other_clinic boolean, payment_emailed_at timestamptz, default_country_code text)
language sql security definer set search_path = '' as $$
  with due as (
    select r.id from public.plan_requests r
     where r.emailed_at is null and r.handled_at is null
       and (r.email_tried_at is null or r.email_tried_at < now() - least(r.email_attempts * interval '10 minutes', interval '6 hours'))
     order by r.created_at limit 20
       for update skip locked
  ), claimed as (
    update public.plan_requests r set email_tried_at = now(), email_attempts = r.email_attempts + 1
      from due where r.id = due.id returning r.*
  )
  select c.id, o.clinic_name, nullif(trim(o.clinic_phone), ''), nullif(trim(u.raw_user_meta_data ->> 'display_name'), ''),
         -- Only an address its owner has confirmed: Reply and the payment details go there.
         case when u.email_confirmed_at is not null then u.email end,
         coalesce(o.plan_tier, 'lite'), c.requested_tier, c.billing, c.source, c.feature,
         o.visits_this_month, o.visit_cap_per_month, c.email_attempts,
         k.currency_code, (now() at time zone coalesce(k.timezone, 'Asia/Kolkata'))::date,
         public.plan_request_has_other_clinic(k.id, c.created_by),
         c.payment_emailed_at, k.default_country_code
    from claimed c
    join platform_admin.clinics_overview o on o.clinic_id = c.clinic_id
    join public.clinics k on k.id = c.clinic_id
    left join auth.users u on u.id = c.created_by;
$$;

-- No name, email or phone of a person: whoever has the link sees this.
create function public.plan_request_payment(p_request uuid) returns table (
  clinic_name text, requested_tier text, billing text, current_tier text, currency_code text, clinic_today date,
  has_other_clinic boolean, closed boolean)
language sql stable security definer set search_path = '' as $$
  select k.name, r.requested_tier, r.billing, coalesce(p.plan_tier, 'lite'), k.currency_code,
         (now() at time zone coalesce(k.timezone, 'Asia/Kolkata'))::date,
         public.plan_request_has_other_clinic(k.id, r.created_by), r.handled_at is not null
    from public.plan_requests r
    join public.clinics k on k.id = r.clinic_id
    left join public.clinic_plans p on p.clinic_id = k.id
   where r.id = p_request;
$$;
revoke all on function public.plan_request_has_other_clinic(uuid, uuid) from public, anon, authenticated;
revoke all on function public.plan_request_payment(uuid) from public, anon, authenticated;
grant execute on function public.plan_request_payment(uuid) to service_role;
