-- Payslips on request (step 2 of the 2026-12-14 pay work).
--
-- Until now a therapist saw every locked month under "My pay" (clinics.therapists_see_own_pay). Now a payslip is
-- issued on request: the therapist asks for a locked month, a clinic admin issues or declines it, and only an issued
-- month is returned by list_my_pay. No stored PDF: issuing unlocks that month's view; the slip is drawn from the
-- locked snapshot, as before. The old column clinics.therapists_see_own_pay stays but is no longer read.
-- A clinic admin who is also a therapist keeps seeing their own locked months without a request.

create table if not exists public.payslip_requests (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  therapist_id uuid not null references public.therapists(id) on delete cascade,
  year int not null,
  month int not null check (month between 1 and 12),
  status text not null default 'pending' check (status in ('pending', 'issued', 'declined')),
  requested_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decline_note text,
  unique (clinic_id, therapist_id, year, month)
);

alter table public.payslip_requests enable row level security;

-- Admins read; nobody writes directly (the RPCs below are the only door, so a therapist cannot issue their own slip).
drop policy if exists payslip_requests_admin_read on public.payslip_requests;
create policy payslip_requests_admin_read on public.payslip_requests
  for select using (public.is_clinic_admin(clinic_id));

-- Push categories: one new switch for payslip requests and replies.
alter table public.user_push_preferences drop constraint if exists user_push_preferences_category_check;
alter table public.user_push_preferences add constraint user_push_preferences_category_check
  check (category in ('booking_request','appointment_changes','low_rating_feedback','hide_patient_names','hep_high_pain','payslip'));

-- A therapist asks for a locked month's payslip. Asking again after a decline puts it back to pending.
create or replace function public.request_payslip(p_clinic uuid, p_year int, p_month int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_therapist uuid;
  v_id uuid;
  v_status text;
begin
  if auth.uid() is null or not is_clinic_member(p_clinic) then
    raise exception 'Not available.' using errcode = '42501';
  end if;
  select l.therapist_id into v_therapist
  from pay_month_lines l
  join pay_months pm on pm.clinic_id = l.clinic_id and pm.year = l.year and pm.month = l.month
  join therapists t on t.id = l.therapist_id and t.clinic_id = l.clinic_id
  where l.clinic_id = p_clinic and l.year = p_year and l.month = p_month
    and pm.status = 'locked' and t.user_id = auth.uid()
  limit 1;
  if v_therapist is null then
    raise exception 'That month has no payslip to request yet.';
  end if;

  select id, status into v_id, v_status from payslip_requests
  where clinic_id = p_clinic and therapist_id = v_therapist and year = p_year and month = p_month;
  if v_id is not null and v_status in ('pending', 'issued') then
    return; -- already asked, or already issued: nothing to do
  end if;
  if v_id is null then
    insert into payslip_requests (clinic_id, therapist_id, year, month)
    values (p_clinic, v_therapist, p_year, p_month)
    returning id into v_id;
  else
    update payslip_requests
    set status = 'pending', requested_at = now(), decided_by = null, decided_at = null, decline_note = null
    where id = v_id;
  end if;
  perform notify_push('payslip_request', p_clinic, v_id);
end;
$$;

-- An admin issues or declines a pending request. Only a pending one can be decided.
create or replace function public.decide_payslip_request(p_request uuid, p_issue boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic uuid;
  v_status text;
begin
  select clinic_id, status into v_clinic, v_status from payslip_requests where id = p_request;
  if v_clinic is null or auth.uid() is null or not is_clinic_admin(v_clinic) then
    raise exception 'Not available.' using errcode = '42501';
  end if;
  if v_status <> 'pending' then
    raise exception 'This request has already been answered.';
  end if;
  update payslip_requests
  set status = case when p_issue then 'issued' else 'declined' end,
      decided_by = auth.uid(),
      decided_at = now(),
      decline_note = case when p_issue then null else nullif(left(trim(coalesce(p_note, '')), 300), '') end
  where id = p_request;
  perform notify_push('payslip_decision', v_clinic, p_request);
end;
$$;

-- The admin's inbox: pending requests, oldest first.
create or replace function public.list_payslip_requests(p_clinic uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not is_clinic_admin(p_clinic) then
    raise exception 'Not available.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'therapist_id', r.therapist_id, 'therapist_name', t.name,
      'year', r.year, 'month', r.month, 'requested_at', r.requested_at
    ) order by r.requested_at)
    from payslip_requests r
    join therapists t on t.id = r.therapist_id
    where r.clinic_id = p_clinic and r.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

-- The caller's own locked months with where each request stands (admins: every locked month counts as issued).
create or replace function public.list_my_payslips(p_clinic uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_admin boolean;
begin
  if auth.uid() is null or not is_clinic_member(p_clinic) then
    raise exception 'Not available.' using errcode = '42501';
  end if;
  v_admin := is_clinic_admin(p_clinic);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'year', l.year, 'month', l.month,
      'status', case when v_admin then 'issued' else coalesce(r.status, 'none') end,
      'decline_note', r.decline_note,
      'net_pay_paise', l.net_pay_paise
    ) order by l.year desc, l.month desc)
    from pay_month_lines l
    join pay_months pm on pm.clinic_id = l.clinic_id and pm.year = l.year and pm.month = l.month
    join therapists t on t.id = l.therapist_id and t.clinic_id = l.clinic_id
    left join payslip_requests r on r.clinic_id = l.clinic_id and r.therapist_id = l.therapist_id
      and r.year = l.year and r.month = l.month
    where l.clinic_id = p_clinic and pm.status = 'locked' and t.user_id = auth.uid()
  ), '[]'::jsonb);
end;
$$;

-- list_my_pay now returns only ISSUED months (an admin keeps every locked month of their own).
create or replace function public.list_my_pay(p_clinic uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_admin boolean;
begin
  if auth.uid() is null or not is_clinic_member(p_clinic) then
    raise exception 'Not available.' using errcode = '42501';
  end if;
  v_admin := is_clinic_admin(p_clinic);
  return coalesce((
    select jsonb_agg(m.item order by m.year desc, m.month desc)
    from (
      select l.year, l.month, jsonb_build_object(
        'year', l.year,
        'month', l.month,
        'therapist_id', l.therapist_id,
        'therapist_name', l.therapist_name,
        'plan_text', l.plan_text,
        'visit_counts', l.visit_counts,
        'earnings', l.earnings,
        'adjustments', l.adjustments,
        'total_earnings_paise', l.total_earnings_paise,
        'total_deductions_paise', l.total_deductions_paise,
        'net_pay_paise', l.net_pay_paise,
        'payments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', p.id, 'amount_paise', p.amount_paise, 'paid_date', p.paid_date, 'method', p.method, 'reference', p.reference
          ) order by p.paid_date, p.updated_at)
          from therapist_pay_payments p
          where p.clinic_id = l.clinic_id and p.therapist_id = l.therapist_id
            and p.year = l.year and p.month = l.month and not p.deleted
        ), '[]'::jsonb)
      ) as item
      from pay_month_lines l
      join pay_months pm on pm.clinic_id = l.clinic_id and pm.year = l.year and pm.month = l.month
      join therapists t on t.id = l.therapist_id and t.clinic_id = l.clinic_id
      where l.clinic_id = p_clinic
        and pm.status = 'locked'
        and t.user_id = auth.uid()
        and (v_admin or exists (
          select 1 from payslip_requests r
          where r.clinic_id = l.clinic_id and r.therapist_id = l.therapist_id
            and r.year = l.year and r.month = l.month and r.status = 'issued'
        ))
    ) m
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.request_payslip(uuid, int, int) from public, anon;
revoke execute on function public.decide_payslip_request(uuid, boolean, text) from public, anon;
revoke execute on function public.list_payslip_requests(uuid) from public, anon;
revoke execute on function public.list_my_payslips(uuid) from public, anon;
revoke execute on function public.list_my_pay(uuid) from public, anon;
grant execute on function public.request_payslip(uuid, int, int) to authenticated;
grant execute on function public.decide_payslip_request(uuid, boolean, text) to authenticated;
grant execute on function public.list_payslip_requests(uuid) to authenticated;
grant execute on function public.list_my_payslips(uuid) to authenticated;
grant execute on function public.list_my_pay(uuid) to authenticated;
