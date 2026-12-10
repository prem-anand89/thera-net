# Plan: Payouts page, therapist pay and payslips (2026-12-11)

Follows `2026-12-10-place-splits-prices-therapist-pay.md` (built and pushed). This is the first part of the HR
module program. The spec `docs/superpowers/specs/2026-10-12-hr-module-design.md` §0 says how it replaces the
spec's own compensation and payroll design.

Mockups: the claude.ai artifact "Payouts, therapist pay and services redesign", v3. It holds 8 boards:
- overview;
- therapist pay for the year;
- one month;
- the pay plan sheet;
- the partner month;
- the service form;
- the services list;
- a payslip.

The mockups use sample figures.

Builder: Claude, inline. One commit per step, explicit paths only. No push until the owner confirms the list. The
Sports session commits to the same `main`, so those commits are left out of pushes.

## Owner decisions (2026-12-11)

- **Wording.**
  - **Net revenue** is the bill after discounts, minus the hospital's share. Say what it is, not what it is not.
  - **Net revenue after TDS**: only shown when a partner deducts tax. Other regimes say "tax".
  - Pay plan parts are **Fixed pay (salary) · Commission · Fee per visit**. A place covered by the salary is
    "Included in fixed pay". The total is **Net pay**. On screen it is a **pay plan**, not a "pay rule".
  - Never "what the clinic keeps": to a clinic without a partner that reads as profit.
- **Pay data is server-only**, from step 1 on.
- **A manager may see the Hospital partner tab.**
- **Expenses: no receipt photos for now.** They can be added later if asked.
- **Services list: one price column.** A place-specific price or a place where the service isn't offered shows as a
  tag ("Home ₹1,200", "OP only", "Not at IP"). A service priced the same everywhere shows nothing extra. A clinic
  with only OP sees today's list.

## Review (UX/UI and architecture) of the mockups, 2026-12-11

**Applied to the v3 mockups:**
- **Overview:** the 4 summary tiles and the "To pay now" list said the same thing twice. Now there are two summary
  rows (Hospital partner, Therapists: year to date · paid · owed) next to the action list.
- **Therapist pay, year:** the "Status" row is gone; lock marks sit in the month headers instead.
- **Month sheet:**
  - The month's state is at the top ("Open · 1 person still to pay · Lock month"), not buried at the bottom.
  - It has a "Payslips (PDF)" button.
  - A "figures as of the last sync" stamp shows, because earnings are computed from this device's visits.
- **Pay plan sheet** (now 1180 px, was 1500):
  - The start month is three compact choices (this month / next month / earlier…).
  - "Same for every place" switch, off by default when places differ. A clinic with one place sees one row.
  - Places are collapsed rows; only the one being edited opens.
  - A sticky footer holds the summary sentence, the worked example and Save.
  - Earlier plans sit under a disclosure.
- **Net revenue explanation:** one line.

**Still to decide while building:**
- On a phone, the overview year table becomes one card per month.
- The month sheet for 10+ therapists needs collapsed rows: name, net pay and a status chip, expanding on tap.

**Architecture findings:**
1. **Earnings are computed on the device from Dexie visits** (`therapistEarnings` + `payBase`). Two admins whose
   devices are synced to different points can see different open-month figures. Three things handle this:
   - Locking a month stores the figures (`pay_month_lines`), so the lock is the record.
   - Lock is refused while this device has unsynced visit changes or a pull older than a few minutes.
   - The sheet shows "as of the last sync".
2. **The year view must not recompute 12 months live.** Locked months read their snapshot. Only open months (normally
   one or two) are computed.
3. **The manager needs visits on their device to compute pay.**
   - The HR spec gave the manager the "unresolved therapist" scope, which empties every Dexie query. That would break
     pay.
   - Change it so the manager gets the clinic-wide scope like front desk, with clinical notes hidden the same way.
     Managers already read visits over the wire (spec §3.10).
4. **The net pay formula lives once** (`therapistEarnings` + signed adjustments). The locked snapshot stores the
   result. The payslip and My pay read the snapshot and never recompute.
5. **Writes and server checks.**
   - Server-only pay writes go through PostgREST under RLS: admin now, `hr_can_manage` with the manager role later.
   - Lock and unlock are RPCs, admin only, audited, and the unlock reason is NULL-safe.
   - A trigger ties each pay row's therapist to the row's clinic.
6. **Offline.** Pay screens say "needs a connection" instead of failing silently. Everything else in the app stays
   offline-first.

## Payslips: how they are made

1. The admin locks a month on Payouts › Therapist pay. `lock_pay_month(clinic, month, lines jsonb)` stores one
   `pay_month_lines` row per therapist:
   - a snapshot of the name and the pay plan text;
   - visit counts by place;
   - the earnings lines (fixed pay, commission per place with its base, per-visit fees, package adjustments);
   - the adjustments (bonus, reimbursement; deductions: advance recovery, professional tax, TDS, loss of pay, other);
   - total earnings, total deductions and net pay.
2. **Payslip print page** `/payouts/payslip/:therapistId/:month/print`:
   - It reuses `printChrome` (clinic letterhead) and is laid out like the mockup board.
   - It has Earnings and Deductions tables, the net pay box, and the payments made against the month.
   - "Print / Save as PDF" uses the browser. There is also a "Payslips (PDF)" button that prints every therapist's
     slip in one go, one per page.
   - Share on WhatsApp reuses `pdfShare`.
3. **The therapist's My pay** (account menu) calls `list_my_pay(clinic)`. It returns only their own **locked**
   months and opens the same payslip component.
4. **Not statutory.** No PF, ESI or Form 16. The footer says so. Money uses `formatAmount`. The tax labels follow
   `isGstIndia` (India-only surface: add it to FEATURES_AND_SCHEMA §0e).

## Build steps

1. **Pay data server-only, plus pay plan wording and the effective-from choice.** Built 2026-12-11:
   - Dexie v30 drops the two stores and their queued pushes.
   - `repositories/payRemote.ts` reads and writes through Supabase.
   - Sync lists, backup and `dropOthersPayRows` are removed.
   - Migration `20261211100000_therapist_pay_server_only.sql` drops the own-read policies, the realtime entries and
     the tombstone triggers, and adds a server-stamped actor plus a therapist-in-clinic check.
   - The card says Pay plan / Net revenue / Included in fixed pay / Commission / Fee per visit, and offers
     This month / Next month / Another month.
2. **Payouts page and earnings layout.**
   - A new `/payouts` route with the tabs Overview · Hospital partner · Therapist pay (Expenses later).
   - The month sheet from the mockup, the year matrix, and the pay plan sheet as designed.
   - The settlement and earnings cards leave the Monthly statement.
   - Reports › Payouts on desktop, More › Payouts on a phone; `canViewPayouts` gates it.
3. **Lock the month.**
   - Tables `pay_months`, `pay_month_lines` and `pay_audit`; RPCs `lock_pay_month` and `unlock_pay_month` (admin only).
   - Lock is refused while unsynced or stale.
   - The year view reads snapshots.
4. **Partner settlement redesign** from the Partner board: the net revenue column, "Pay the balance", earlier months,
   and editing or removing a payment.
5. **Services list and form:**
   - one price column plus tags;
   - the per-place tick and price on the form;
   - **per-place package prices**: a package may now have a Home price, since a package stays in its place.
6. **Adjustments, payslips and My pay:**
   - the `pay_adjustments` table;
   - the bonus or deduction form on the month sheet;
   - the payslip print page and the "all payslips" print;
   - `list_my_pay` and My pay.

## What is left for the HR module after this plan

These go in the spec's Phase 1, which still needs a rewrite before anyone builds it:
- the `hr_enabled` gate and the `manager` role, with the scope change in architecture finding 3;
- the pay RLS widened to `hr_can_manage`;
- Expenses as a Payouts tab and in `/hr`, **without receipt photos**. The private bucket waits until someone asks
  for it;
- the expenses P&L uses net revenue;
- Phase 2 (leave and attendance) and Phase 3 (reviews and utilisation) stay as the spec has them.
