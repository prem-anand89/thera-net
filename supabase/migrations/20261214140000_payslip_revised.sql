-- Payslips: a month unlocked and locked again after its payslip was issued (review fix, 2026-12-14).
-- The issued slip is drawn from the new lock, so its figures can change. list_my_payslips now returns `revised_at`
-- (the re-lock time, when it is after the slip was issued) so My payslips can say "Revised", and the therapist is
-- told again through the existing payslip_decision push ("Payslip ready").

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
      'revised_at', case when r.status = 'issued' and pm.locked_at > r.decided_at then pm.locked_at end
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

-- On a re-lock, tell everyone whose slip for that month was already issued.
create or replace function public.pay_month_relock_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if new.status = 'locked' and old.status is distinct from 'locked' then
    for v_id in
      select id from payslip_requests
      where clinic_id = new.clinic_id and year = new.year and month = new.month and status = 'issued'
    loop
      perform notify_push('payslip_decision', new.clinic_id, v_id);
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function public.pay_month_relock_notify() from public, anon, authenticated;

drop trigger if exists pay_month_relock_notify on public.pay_months;
create trigger pay_month_relock_notify
  after update of status on public.pay_months
  for each row execute function public.pay_month_relock_notify();
