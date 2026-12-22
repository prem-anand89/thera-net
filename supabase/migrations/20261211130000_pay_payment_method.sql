-- How a therapist's pay was paid (owner review, 2026-12-11): the method and a reference (UTR, cheque number, note)
-- on each payment, so the month's payments can be matched to a bank statement. Both are optional; older payments
-- have neither. Adds columns only; RLS, triggers and the lock rules are unchanged (payments stay writable on a
-- locked month).
alter table public.therapist_pay_payments
  add column if not exists method text null check (method is null or method in ('cash', 'bank', 'upi', 'cheque', 'other')),
  add column if not exists reference text null;
