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

## Naming and plan tiers (owner, 2026-12-11)

- **Reports is renamed Numbers** (nav, More, title; the route stays `/insights`). Tabs: Trends · Monthly statement ·
  Payouts · Expenses (later). Built with step 2.
- **HR stays a separate area** from Numbers, shown in the account menu and More, not the main bar: leave,
  attendance, reviews and the manager role. Reasons: it is about people, not money; therapists use it too (request
  leave, clock in); it has its own tier; its phases come later. The one crossing is unpaid leave suggesting a
  "loss of pay" deduction on the month sheet.
- **Plan tiers.** Lite and Solo (one login, no team) have no Payouts and no HR. A new plan feature `teamPay`
  (Clinic and Clinic+) gates Numbers › Payouts: partner settlement, therapist pay, month lock and payslips. The
  partner section additionally needs `revenueSplit`. HR will be its own feature, Clinic+ only, added when HR is built.
- Server side, `lock_pay_month` (step 3) refuses a clinic whose plan lacks the feature, so hiding the tab is not
  the only gate.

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

## Gemini review (2026-12-11), checked by Claude: all five points accepted

1. **Locking freezes earnings and adjustments, never payments.**
   - Admins often lock on the 1st and pay on the 3rd–5th, sometimes in two parts. `therapist_pay_payments` stays
     writable for a locked month.
   - The payslip, the month sheet and `list_my_pay` read payments **live**. They are never copied into
     `pay_month_lines`, so a slip moves to "Paid · balance ₹0" without an unlock.
2. **Re-lock drift.** Visits stay editable after a month is locked, so a back-dated edit can change a therapist's
   recomputed figures.
   - After a lock, the sheet shows the snapshot, never live figures.
   - A small "N visits changed since the lock" note compares live figures with the snapshot.
   - Re-locking an unlocked month shows a per-therapist diff ("Dr Sneha: +₹400 since the last lock") before it saves.
   - The server refuses any insert, update or delete of `pay_adjustments` while the month is locked: a trigger
     checks `pay_months.status`.
3. **The snapshot shape is fixed once, in step 3.**
   - `pay_adjustments` moves **into step 3** (it was step 6), so the first locked month is already complete.
   - `pay_month_lines` holds:
     - `earnings jsonb` (the earnings lines);
     - `adjustments jsonb` (a copy of the month's adjustments, read **server-side** from `pay_adjustments` inside
       `lock_pay_month`, never sent by the client);
     - `total_earnings_paise`, `total_deductions_paise`, `net_pay_paise`, with a CHECK that net = earnings −
       deductions;
     - plus visit counts and the snapshot of the name and plan text.
   - `lock_pay_month(clinic, month, lines)`:
     - is admin only;
     - refuses a month that is already locked, a month in the future, and any therapist not in the clinic;
     - refuses a line whose sums don't add up;
     - writes `pay_audit`.
4. **Per-place package prices (step 5).**
   - `servicePrice.ts` returns the OP price for any package (`sessionCount > 1`).
   - `ServiceFormSheet.tsx:331` and `ServiceRows.tsx:264/505` call `perSessionLabel` with the OP price.
   - When packages get place prices, `priceAt` drops the package exception, and every per-session label divides the
     **place's** price by `sessionCount` (`perSessionLabel` takes a price, not the item). There will be a test per
     place.
5. **Payslip printing.**
   - "Payslips (PDF)" skips a therapist with ₹0 net pay, no visits and no adjustments that month.
   - The print route fetches through `list_my_pay` for anyone who isn't an admin or manager. That RPC is keyed to
     `auth.uid()` and returns locked months only, so typing another therapist's ID or an open month into the URL
     shows "Not available". Admins read under RLS.

## Payslips: how they are made

1. The admin locks a month on Payouts › Therapist pay. `lock_pay_month(clinic, month, lines jsonb)` stores one
   `pay_month_lines` row per therapist:
   - a snapshot of the name and the pay plan text;
   - visit counts by place;
   - the earnings lines (fixed pay, commission per place with its base, per-visit fees, package adjustments);
   - the adjustments, copied server-side (bonus, reimbursement; deductions: advance recovery, professional tax, TDS,
     loss of pay, other);
   - total earnings, total deductions and net pay.

   Payments are **not** part of the snapshot (Gemini point 1).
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

1. **Pay data server-only, plus pay plan wording and the effective-from choice.** Built 2026-12-11 (41a346dd). The
   migration was applied live by the owner, and the history row was recorded as `20261211100000`.
   - Dexie v30 drops the two stores and their queued pushes.
   - `repositories/payRemote.ts` reads and writes through Supabase.
   - Sync lists, backup and `dropOthersPayRows` are removed.
   - Migration `20261211100000_therapist_pay_server_only.sql` drops the own-read policies, the realtime entries and
     the tombstone triggers, and adds a server-stamped actor plus a therapist-in-clinic check.
   - The card says Pay plan / Net revenue / Included in fixed pay / Commission / Fee per visit, and offers
     This month / Next month / Another month.
2. **Payouts page and earnings layout.** Built so far (2026-12-11): the tab under Numbers, the settlement and pay cards moved off the Monthly statement, the Overview (year table + To pay now) and the therapist year table. The month sheet (collapsed rows, status line) and the pay plan sheet (`PayPlanSheet.tsx`) are built too; the Lock banner, "as of last sync", Payslips button, the worked example in the plan footer, and phone card layouts of the year tables wait for step 3/6. Locked months will read saved figures after step 3.
   - A new `/payouts` route with the tabs Overview · Hospital partner · Therapist pay (Expenses later).
   - The month sheet from the mockup, the year matrix, and the pay plan sheet as designed.
   - The settlement and earnings cards leave the Monthly statement.
   - Reports › Payouts on desktop, More › Payouts on a phone; `canViewPayouts` gates it.
3. **Lock the month, and adjustments.** Built 2026-12-11 (migration `20261211110000_pay_month_lock.sql`, applied live by the owner; review fix `20261211120000_pay_month_lock_grants.sql`). Still to do from this step: the year view's lock marks.
   - Tables `pay_months`, `pay_month_lines`, `pay_adjustments` and `pay_audit`; RPCs `lock_pay_month` and
     `unlock_pay_month` (admin only), with the server checks in Gemini point 3.
   - The adjustments trigger refuses changes to a locked month.
   - A bonus or deduction form on the month sheet.
   - Lock is refused while this device is unsynced or stale. Re-locking shows a diff, and a locked sheet shows the
     "changed since the lock" note.
   - The year view reads snapshots.
4. **Partner settlement redesign** (built 2026-12-12) from the Partner board: the net revenue column, "Pay the balance", earlier months,
   and editing or removing a payment.
5. **Services list and form** (built 2026-12-12; the year tables' lock marks, "as of last sync" and phone cards are built too):
   - one price column plus tags;
   - the per-place tick and price on the form;
   - **per-place package prices**: a package may now have a Home price, since a package stays in its place.
6. **Payslips and My pay** (6a built 2026-12-12: payslip page, all-payslips print, pay register CSV; 6b My pay + `list_my_pay` built 2026-12-12; migration `20261212100000` waits for the owner to apply it): the payslip print page; the "all payslips" print, which skips empty therapists;
   `list_my_pay`; and My pay. Payments are read live (Gemini points 1 and 5).

## What is left for the HR module after this plan

These go in the spec's Phase 1, which still needs a rewrite before anyone builds it:
- the `hr_enabled` gate and the `manager` role, with the scope change in architecture finding 3;
- the pay RLS widened to `hr_can_manage`;
- Expenses as a Payouts tab and in `/hr`, **without receipt photos**. The private bucket waits until someone asks
  for it;
- the expenses P&L uses net revenue;
- Phase 2 (leave and attendance) and Phase 3 (reviews and utilisation) stay as the spec has them.
