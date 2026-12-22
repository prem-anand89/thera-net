-- Review fix for 20261214120000_payslip_requests.sql: list_my_payslips returned net_pay_paise for every locked month,
-- so a therapist could read the amount (by calling the RPC) before the clinic had issued the payslip. The app never used
-- it. A payslip's figures now come only from list_my_pay, which returns issued months only.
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
      'decline_note', r.decline_note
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
revoke execute on function public.list_my_payslips(uuid) from public, anon;
grant execute on function public.list_my_payslips(uuid) to authenticated;
