-- "My pay" (plan 2026-12-11-payouts-and-therapist-pay.md, step 6b).
--
-- Pay tables are admin-only under RLS. This function is the one door a therapist gets: it returns the signed-in
-- user's OWN pay, for LOCKED months only, as one jsonb array (newest month first). It is keyed to auth.uid(): the
-- roster rows linked to that login in this clinic (therapists.user_id). There is no therapist argument, so nobody can
-- ask for another person's pay, and an open (unlocked) month is never returned because its figures are not final.
-- Payments are read live (they are not part of the snapshot) so a slip moves to "Paid in full" without unlocking.
-- Payment notes are admin-private and are not returned. The clinic can switch it off (clinics.therapists_see_own_pay).

-- clinics.therapists_see_own_pay: the clinic's switch for "My pay" (Payouts › Therapist pay). Default on: a locked month is
-- the release gate. When off, list_my_pay returns nothing to anyone except a clinic admin (who can see their own slips).
alter table public.clinics
  add column if not exists therapists_see_own_pay boolean not null default true;

create or replace function public.list_my_pay(p_clinic uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not is_clinic_member(p_clinic) then
    raise exception 'Not available.' using errcode = '42501';
  end if;
  if not is_clinic_admin(p_clinic)
     and not coalesce((select therapists_see_own_pay from clinics where id = p_clinic), true) then
    return '[]'::jsonb;
  end if;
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
    ) m
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.list_my_pay(uuid) from public, anon;
grant execute on function public.list_my_pay(uuid) to authenticated;
