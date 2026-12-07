-- Server-side stamp for "Check your clinic hours" in the Finish setting up card.
--
-- Uniform single-shift clinic schedules (e.g. 9 to 6, Mon-Sat) deliberately store
-- operating_hours = null plus default booking_start_hour / booking_end_hour, so no
-- hours value can prove the owner checked them. Stamping hours_confirmed_at on any
-- Settings -> Booking -> Hours save or setup-sheet Save / Done completes the item
-- across all devices without changing operating_hours normalisation. No backfill.

alter table public.clinics
  add column if not exists hours_confirmed_at timestamptz;
