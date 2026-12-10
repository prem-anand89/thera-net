# Plan: revenue by place, and therapist pay (2026-12-10)

Owner decisions (2026-12-10, from the home-visit revenue review):
- A clinic with a hospital partner may keep 100% of home visits, or use a different % for Home and for Inpatient than for OP.
- Services stay one shared list for simple clinics; a clinic that wants it can price a service differently per place. No separate catalogs.
- Therapist pay is a mix: a monthly salary and/or a % of revenue, or a flat amount per visit; visiting consultants get their own %. Home visits can pay differently from OP (e.g. salary covers OP, home is a %).
- The % is never taken from the gross bill (confusing when another therapist delivers the rest of a package). Two bases only: **clinic share** ("what the clinic earns after the partner's cut"; equals the bill when there is no partner) and **after tax** ("what the clinic actually keeps").

Builder: Claude, inline in the chat. One commit per part, explicit paths only, no push without the owner confirming the list of unpushed commits (the Sports session commits to the same `main`).

Reviewed 2026-12-10 against the code and a Gemini review; every point below was checked in the source.

## Part 1. Split rates per place (built: f10b34cb, not pushed)

- `clinics.place_splits jsonb null`, migration `20261210100000_clinic_place_splits.sql`. **Not applied live yet** (owner's word needed). Must be applied before this app version deploys: every Partner-card save writes the whole clinic row, `place_splits` included.
- `splitRatesFor(settings, place)` in `domain/split.ts` picks a visit's rates (no partner = 100 / 0; OP = clinic rates; Home / Inpatient = their rule). Used by `visitService.create`, `recomputeUninvoicedSplits` and `countUninvoicedSplitChanges` (per visit, by its place).
- Settings partner card: one row per offered extra place (Same / Clinic keeps 100% / A different split). Statement card: "x% of billed (varies by place)".

**Follow-up 1a (built):** the statement is always scoped to one department, but settlement payments are per month, so the settlement card now reads every place and lists each place's share and cut; the department's partner card says its own cut. The PDF (`MonthlyLedgerPrintPage`) has no settlement section, so it is unchanged. Original note: when `placeSplitsVary`, the Monthly statement partner card and its PDF show a compact per-place line, e.g. "OP ₹12,000 (20%) · Home ₹0 (clinic keeps 100%)", from `reportService.monthly(clinic, month, department)` (already per department; the CSV already has department sections). So the owner need not explain to the partner why their share is not a flat % of everything billed.

## Part 2. Price per place on a service (built, not pushed; migration `20261210110000_service_place_prices.sql` not applied live)

- Optional `home_price_paise` and `ward_price_paise` on `service_catalog`. **`null` = same as the OP price; `0` = free at that place** (always `??`, never `||`). Single-session services only; a package keeps one price (the fields are hidden and ignored when `session_count > 1`).
- One pure helper, `priceAt(service, place)` in `domain/`, is the only place that reads them.
- `ServiceRows.tsx` reads `basePricePaise` directly in four places (price of a row, the new line's `catalogPricePaise`, the dropdown label and price, the free-service check). It takes the visit's place and uses `priceAt` in all four. ServiceRows serves **both New Visit and Edit visit**: adding a line while editing a Home / Inpatient visit takes that place's price; lines already saved keep their snapshot.
- New Visit: flipping Clinic / Home re-prices lines that still carry the catalog price for the old place; a line whose price was changed by hand, or a bill with an adjustment, is left alone.
- "Booking" in the first draft meant nothing real: `BookingFormPage` (public booking) shows no prices, and an appointment already carries its place into New Visit. No booking change.
- Services form: two optional price boxes ("Price at home", "Price on the ward"), shown only for places the clinic offers and only for single-session services; the Services list shows them under the OP price.
- Migration + FEATURES_AND_SCHEMA.md.

## Part 3. Therapist pay rules and the monthly earnings statement (built, not pushed; migration `20261210120000_therapist_pay.sql` not applied live)

Not built yet: a CSV / PDF of the earnings, a therapist's own read-only view, and a screen to edit or delete a recorded payment (the service has `removePayment`).

**Rule shape.** Table `therapist_pay_rules`: `therapist_id`, `effective_from` (always the 1st of a month, see below), optional `monthly_salary_paise`, and per place (clinic / home / ward) one component: `covered` (salary covers it) / `percent` (+ basis: `clinic_share` | `post_tax`) / `per_visit` (+ amount).

**payBase by place.** `payBaseByTherapist` returns one total per therapist. Add `payBaseByTherapistAndPlace` beside it, built from the same visits and the same `attributionMovements`, so the two always agree (Σ over places = today's total):
- A visit's own amounts count in its place (`departmentOf`).
- `line_share` and `manual_split` moves stay inside the visit's place (both sides are the same visit).
- `package_attribution`: the delivering therapist is credited in the **session's** place; the biller is debited in the **billing visit's** place. The movement carries `visitId` = the session today; it gains a `fromVisitId` (the billing visit) so the debit knows its place.

**A package stays in its place** (owner, 2026-12-10, after the Opus review): an OP package cannot be continued at Home or IP, or the other way round (charges and splits differ). New Visit already offered only same-place packages; `visitService.create` now refuses it too. So the review's "a biller's own package run at home stays counted at OP" cannot happen.

**Flat amount per visit.**
- Counts delivered visits, not bills: every package session counts once (the billing visit's own session included), so ₹0 package sessions count.
- A shared visit or shared session splits the flat amount by the same share the pay base uses (line shares / `sharedPct` / package session share). Stated on the statement. A ₹0 shared visit has no money shares to split by: it falls back to `sharedPct` when set, else 100% to the primary.
- A ₹0 visit that is not a package session (complimentary) counts, and is marked "Complimentary" in the visit list behind the line. Package follow-up sessions are labelled "Package session", never "Complimentary". (Owner, 2026-12-10.)

**Salary and dates.** Per-visit parts (% and flat) use the rule in force on the visit's date. A salary change takes effect from the 1st of a month (the form only offers month starts), so there is no proration. (Owner, 2026-12-10.)

**Negative months.** A % therapist who billed a package last month, while a colleague runs its sessions this month, has a negative pay base this month (`payBase.ts` documents this on purpose). The statement shows it as its own line, "Package sessions run by colleagues: −₹x", never floored to ₹0 (flooring would pay the session twice). (Owner, 2026-12-10.)

**Statement.** Monthly **Therapist earnings**: per therapist salary + OP + Home + Inpatient + adjustments = total, with the visits behind each line; CSV and PDF; admins record payments, as for the partner settlement. Not payroll: no deductions, payslips or tax.

**Security and backup.**
- RLS on `therapist_pay_rules` and the payments table: admin (`is_clinic_admin`) reads and writes all of the clinic's rows; a therapist reads only rows for the therapist row linked to their login; nobody else reads them. Enforced in the database, not only in the UI.
- Not synced to non-admin devices beyond their own rows.
- `backupService` already exports settlements and settlement payments; pay rules and pay payments are added to the backup the same way.

Later, only if asked: tiers or minimums, a % per service, a mid-month salary proration option.
