-- Each clinic chooses the refund line its bills print (Settings > Payments & billing > Invoicing).
--
-- clinics.refund_policy — 'none' (the default: "All payments are final and non-refundable.", what every bill printed so far),
--                         'allowed' ("Refunds are given at the clinic's discretion.") or
--                         'no_line' (nothing about refunds is printed).
-- It changes only the printed line. Who may record a refund stays as it is.
--
-- Every clinic keeps today's line. Safe to run again.

alter table public.clinics
  add column if not exists refund_policy text not null default 'none';

alter table public.clinics
  drop constraint if exists clinics_refund_policy_check,
  add constraint clinics_refund_policy_check
    check (refund_policy in ('none', 'allowed', 'no_line'));
