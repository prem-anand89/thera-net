-- Whoever asks for a plan is emailed how to pay for it, by the same run of brevo-mailer that tells support. The mailer
-- writes the email and decides when the price needs a person (`_shared/paymentEmail.ts`); this gives it what it needs to know.
-- Nothing is sent to a customer until the PAYMENT_UPI_ID and PAYMENT_UPI_NAME function secrets are set.
--
-- Order: apply this, then deploy brevo-mailer. The version before it ignores the new columns.

alter table public.plan_requests add column payment_emailed_at timestamptz;  -- the customer got the payment details

-- Same as 20270116100000, but asking again later also sends the payment details again.
create or replace function public.request_plan(p_clinic uuid, p_tier text, p_source text, p_feature text default null, p_billing text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_current text;
  v_id uuid;
begin
  if not is_clinic_admin(p_clinic) then
    raise exception 'Only a clinic admin can request an upgrade.';
  end if;
  if plan_tier_rank(p_tier) is null then
    raise exception 'Unknown plan.';
  end if;
  select plan_tier into v_current from clinic_plans where clinic_id = p_clinic;
  if plan_tier_rank(p_tier) <= plan_tier_rank(coalesce(v_current, 'lite')) then
    raise exception 'This clinic already has that plan.';
  end if;
  insert into plan_requests (clinic_id, requested_tier, source, feature, billing, created_by)
  values (p_clinic, p_tier, p_source, p_feature, p_billing, auth.uid())
  on conflict (clinic_id, requested_tier) where handled_at is null
    -- Asking again from inside the app does not say how to pay, so it keeps the earlier answer.
    do update set source = excluded.source, feature = excluded.feature, billing = coalesce(excluded.billing, plan_requests.billing),
      emailed_at = case when plan_requests.emailed_at < now() - interval '1 hour' then null else plan_requests.emailed_at end,
      email_tried_at = case when plan_requests.emailed_at < now() - interval '1 hour' then null else plan_requests.email_tried_at end,
      email_attempts = case when plan_requests.emailed_at < now() - interval '1 hour' then 0 else plan_requests.email_attempts end,
      payment_emailed_at = case when plan_requests.emailed_at < now() - interval '1 hour' then null else plan_requests.payment_emailed_at end
  returning id into v_id;
  return v_id;
end $$;

-- The result has more columns, so it has to be dropped first.
drop function public.claim_plan_request_emails();
create function public.claim_plan_request_emails() returns table (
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
         -- An extra clinic is half price: the person asking, or who made this clinic, has another on a paid plan or asking for one.
         exists (
           select 1 from public.clinics k2
            where k2.id <> k.id
              and (k2.created_by in (c.created_by, k.created_by)
                   or exists (select 1 from public.clinic_members m where m.clinic_id = k2.id and m.user_id = c.created_by and m.role = 'admin'))
              and (exists (select 1 from public.clinic_plans p where p.clinic_id = k2.id and p.plan_tier <> 'lite')
                   or exists (select 1 from public.plan_requests r2 where r2.clinic_id = k2.id and r2.handled_at is null))),
         c.payment_emailed_at, k.default_country_code
    from claimed c
    join platform_admin.clinics_overview o on o.clinic_id = c.clinic_id
    join public.clinics k on k.id = c.clinic_id
    left join auth.users u on u.id = c.created_by;
$$;
create function public.mark_plan_payment_emailed(p_request uuid) returns void
language sql security definer set search_path = '' as $$
  update public.plan_requests set payment_emailed_at = now() where id = p_request;
$$;
revoke all on function public.claim_plan_request_emails() from public, anon, authenticated;
revoke all on function public.mark_plan_payment_emailed(uuid) from public, anon, authenticated;
grant execute on function public.claim_plan_request_emails() to service_role;
grant execute on function public.mark_plan_payment_emailed(uuid) to service_role;

-- The owner's list, with the payment email added at the end.
create or replace view platform_admin.open_plan_requests as
select r.id as request_id, r.created_at, o.clinic_id, o.clinic_name, o.clinic_phone, o.admin_email,
       public.plan_tier_label(o.plan_tier) as current_plan, public.plan_tier_label(r.requested_tier) as wants_plan,
       r.source, r.feature as tapped, r.note,
       o.visits_this_month, o.visit_cap_per_month, o.therapists_used, o.max_therapists,
       o.front_desk_logins, o.max_front_desk, o.other_logins, o.max_team_seats,
       r.billing, r.emailed_at, r.email_attempts, r.payment_emailed_at
  from public.plan_requests r
  join platform_admin.clinics_overview o on o.clinic_id = r.clinic_id
 where r.handled_at is null
 order by r.created_at;
