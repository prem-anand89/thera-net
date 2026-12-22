-- Price per place on a service (plan 2026-12-10, part 2). Optional: null = the OP price (base_price_paise),
-- 0 = free at that place. Read only through priceAt() in src/domain/servicePrice.ts; ignored for packages.
alter table public.service_catalog
  add column if not exists home_price_paise bigint null check (home_price_paise is null or home_price_paise >= 0),
  add column if not exists ward_price_paise bigint null check (ward_price_paise is null or ward_price_paise >= 0);
