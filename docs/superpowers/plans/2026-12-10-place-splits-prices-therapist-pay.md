# Plan: revenue by place, and therapist pay (2026-12-10)

Owner decisions (2026-12-10, from the home-visit revenue review):
- A clinic with a hospital partner may keep 100% of home visits, or use a different % for Home and for Inpatient than for OP.
- Services stay one shared list for simple clinics; a clinic that wants it can price a service differently per place. No separate catalogs.
- Therapist pay is a mix: a monthly salary and/or a % of revenue, or a flat amount per visit; visiting consultants get their own %. Home visits can pay differently from OP (e.g. salary covers OP, home is a %).
- The % is never taken from the gross bill (confusing when another therapist delivers the rest of a package). Two bases only: **clinic share** ("what the clinic earns after the partner's cut"; equals the bill when there is no partner) and **after tax** ("what the clinic actually keeps").

Builder: Claude, inline in the chat. One commit per part, explicit paths only, no push without the owner confirming the list of unpushed commits.

## Part 1. Split rates per place

- `clinics.place_splits jsonb null` (migration; applied live only with the owner's word). Shape `{ home?: Rule, ward?: Rule }`, `Rule = { mode: 'same' } | { mode: 'keep_all' } | { mode: 'own', clinicSplitPct, taxPct, tdsBasis }`. Absent = same as the clinic rates (nothing changes for any clinic that does nothing).
- `splitRatesFor(settings, place)` in `domain/split.ts` is the one place that picks a visit's rates: no partner = 100 / 0; else the place's rule; OP always uses the clinic rates. `uninvoicedSplitRates` takes the place.
- `visitService.create` uses it for the new visit's place (`ward` when it has an admission). `recomputeUninvoicedSplits` and `countUninvoicedSplitChanges` pick rates per visit by its place. A visit's place is never edited after it is logged, so no re-snapshot on place change is needed. Invoiced visits stay frozen.
- Settings (Billing, partner card): under the partner fields, one row per extra place the clinic offers: Same as above / Clinic keeps 100% / Own rates (clinic %, TDS %, basis). Saving asks the same "N visits will update" question, now counted per place. `partnerSplitChanged` includes the rules.
- Monthly statement: the "x% contractual cut" line shows the real share of the billed amount when the places differ.
- Docs: FEATURES_AND_SCHEMA.md (schema + design pattern "pick the rates in one place").

## Part 2. Price per place on a service

- Optional `home_price_paise` and `ward_price_paise` on `service_catalog` (null = same price). Single-session services only; a package keeps one price.
- New Visit and booking use the visit's place to pick the line price; flipping the place re-prices lines that were not adjusted by hand. Lines keep the catalog price snapshot, so old visits never change.
- Services form: two optional price boxes, shown only when the clinic offers that place. The existing "Offered in" setting stays for clinics that prefer separate services.

## Part 3. Therapist pay rules and the monthly earnings statement

- New table of pay rules per therapist, effective-dated (`effective_from`): optional monthly salary; for each place (OP, Home, Inpatient) one component: covered by salary / % of revenue / flat amount per visit; the % basis is clinic share or after tax.
- Built on `payBase` (the one place that decides how much of each visit counts under each therapist, package attribution and shared lines included). The statement never re-derives amounts.
- Monthly **Therapist earnings** statement: per therapist salary + OP + Home + Inpatient + total, with the visits behind each line; CSV and PDF; admin sees all, a therapist only their own; admins record payments as they do for the partner settlement. Not payroll: no deductions, payslips or tax.
- Later, only if asked: tiers or minimums, a % per service.
