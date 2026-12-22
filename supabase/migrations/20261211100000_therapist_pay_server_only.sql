-- Therapist pay becomes server-only (owner, 2026-12-11): several admins handle it today and a manager role is coming,
-- so pay rows must never sit in a device's offline cache, sync queue or backup file. The client now reads and writes
-- these tables directly through PostgREST (src/repositories/payRemote.ts) and no longer syncs them.
--
-- * A therapist no longer reads their own rows over the table: "My pay" will come through one RPC that returns locked
--   months only (spec 2026-10-12-hr-module-design.md §0.2). Until then only a clinic admin reads or writes.
-- * The tables leave the realtime publication and lose their sync tombstone triggers (nothing pulls them any more).
-- Live data on 2026-12-11: 0 pay rules, 0 payments, so nothing is lost.

drop policy if exists therapist_pay_rules_own_read on public.therapist_pay_rules;
drop policy if exists therapist_pay_payments_own_read on public.therapist_pay_payments;

alter publication supabase_realtime drop table public.therapist_pay_rules;
alter publication supabase_realtime drop table public.therapist_pay_payments;

drop trigger if exists therapist_pay_rules_tombstone on public.therapist_pay_rules;
drop trigger if exists therapist_pay_payments_tombstone on public.therapist_pay_payments;

-- Writers are recorded by the server (the client never sends these columns), and a row's therapist must belong to
-- the row's clinic (an admin of clinic A cannot file pay against clinic B's therapist; Opus review item #10).
create or replace function public.therapist_pay_stamp_actor()
returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from therapists t where t.id = new.therapist_id and t.clinic_id = new.clinic_id) then
    raise exception 'This therapist is not in this clinic' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and (new.clinic_id <> old.clinic_id or new.therapist_id <> old.therapist_id) then
    raise exception 'A pay row cannot move to another clinic or therapist' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
  end if;
  new.updated_by := auth.uid();
  return new;
end $$;

create trigger therapist_pay_rules_actor before insert or update on public.therapist_pay_rules
  for each row execute function public.therapist_pay_stamp_actor();
create trigger therapist_pay_payments_actor before insert or update on public.therapist_pay_payments
  for each row execute function public.therapist_pay_stamp_actor();
