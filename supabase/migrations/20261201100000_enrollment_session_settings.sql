-- Episode-level session note defaults: care setting (clinic / home / rehab) and
-- progress-review cadence (visits/days or 'off'; NULL = default 6 sessions / 14 days).
ALTER TABLE public.patient_module_enrollments
  ADD COLUMN IF NOT EXISTS care_setting text
    CHECK (care_setting IS NULL OR care_setting IN ('clinic', 'home', 'rehab')),
  ADD COLUMN IF NOT EXISTS progress_every jsonb;
