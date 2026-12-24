-- Loss of pay remembers its days (plan 2026-12-24-loss-of-pay.md, task 1).
--
-- * pay_adjustments.days: the days a loss_of_pay row stands for, [{ "date": "2026-11-12", "part": "full" | "am" | "pm",
--   "why": "unpaid" | "absent" }]. Null for every other kind, and for loss of pay typed by hand.
-- * A day is deducted once: a trigger refuses a day already on another live row of the same therapist, whichever month
--   that row sits in (unpaid leave added after a month is locked is deducted in a later month). Removing a row frees its days.
-- * The trigger runs with the caller's own rights, so someone who cannot read pay learns nothing from it (RLS then refuses the write).

alter table public.pay_adjustments
  add column if not exists days jsonb,
  add constraint pay_adjustments_days_check check (
    days is null or (kind = 'loss_of_pay' and case when jsonb_typeof(days) = 'array' then jsonb_array_length(days) > 0 else false end)
  );

create or replace function public.pay_adjustments_check_days() returns trigger
language plpgsql set search_path = public as $$
declare
  v_bad date;
begin
  if new.deleted or new.days is null or jsonb_typeof(new.days) <> 'array' then
    return new;
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.days) e
     where coalesce(e ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
        or coalesce(e ->> 'part', '') not in ('full', 'am', 'pm')
        or coalesce(e ->> 'why', '') not in ('unpaid', 'absent')
  ) then
    raise exception 'This list of days is not valid.' using errcode = '22023';
  end if;

  -- Two people deducting at the same moment: the second waits here, then sees the first one's row.
  perform pg_advisory_xact_lock(hashtextextended('loss_of_pay:' || new.therapist_id::text, 0));

  with mine as (
    select (e ->> 'date')::date as d, e ->> 'part' as part, n
      from jsonb_array_elements(new.days) with ordinality x(e, n)
  ), others as (
    select (e ->> 'date')::date as d, e ->> 'part' as part
      from pay_adjustments o, jsonb_array_elements(o.days) e
     where o.clinic_id = new.clinic_id and o.therapist_id = new.therapist_id and o.id <> new.id
       and not o.deleted and o.days is not null
  )
  select m.d into v_bad
    from mine m
   where exists (select 1 from others o where o.d = m.d and (o.part = m.part or 'full' in (o.part, m.part)))
      or exists (select 1 from mine s where s.n <> m.n and s.d = m.d and (s.part = m.part or 'full' in (s.part, m.part)))
   order by m.d limit 1;
  if v_bad is not null then
    raise exception '% is already deducted.', to_char(v_bad, 'FMDD Mon') using errcode = '23514';
  end if;
  return new;
end $$;

revoke all on function public.pay_adjustments_check_days() from public, anon, authenticated;

drop trigger if exists pay_adjustments_days on public.pay_adjustments;
create trigger pay_adjustments_days before insert or update on public.pay_adjustments
  for each row execute function public.pay_adjustments_check_days();
