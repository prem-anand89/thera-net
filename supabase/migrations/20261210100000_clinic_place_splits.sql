-- Split rates per place (plan 2026-12-10, part 1). A clinic with a partner may keep 100% of home visits, or use its
-- own percentages for Home and for Inpatient. Shape (read by `splitRatesFor` in src/domain/split.ts):
--   { "home": { "mode": "same" | "keep_all" | "own", "clinicSplitPct": n, "taxPct": n, "tdsBasis": "gross_bill" | "clinic_share" },
--     "ward": { ... } }
-- Null (the default) means every place uses the clinic's own split, so a clinic that does nothing sees no change.
-- Each visit already stores the rates it was billed under, so no visit, invoice or report changes with this column.
alter table public.clinics
  add column if not exists place_splits jsonb null
    check (place_splits is null or jsonb_typeof(place_splits) = 'object');
