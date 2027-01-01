# TheraNet — Complete Features & Schema Documentation

## Overview

TheraNet is an offline-first visit ledger, revenue-split tracker, and invoice book for physiotherapy clinics operating inside a partner hospital. Built with React + Vite + TypeScript, Supabase (Postgres/Auth/Realtime/Storage), Dexie (IndexedDB) local-first store with outbox sync, and Tailwind CSS.

**Multi-clinic from day one** with configurable revenue-split models (simple or hospital partnership), enforced server-side role-based access control, and complete offline-first capability.


### Recent Updates (October 2026 Settings Redesign)
- **Settings Architecture**: Transitioned to a 6-tab system (`general`, `team`, `services`, `booking`, `billing`, `account`) with a side-rail navigation layout. Cards have no Edit button: every field is editable on the first click, and a card's Save / Cancel bar appears only while it has unsaved changes (plus "Saved ✓" for 2 s after saving).
- **Account Menu**: Personal settings (Profile, Password, Working Hours, Notifications) moved out of admin Settings into a global "Me" dropdown menu accessible by all roles.
- **Booking & Hours Split**: Online booking configuration moved to `Settings -> Booking`. Clinic working hours and closed days moved to the Schedule tab.
- **Workspace**: Added a notification setup reminder block.
- **Accessibility**: Added bell keyboard support for notifications.
- **Setup & Onboarding**: 
  - **Guided Setup (`/setup`)**: Replaced the "First week checklist" with a dedicated dashboard to track onboarding essentials (Therapist, Pricing, Team invites, Logging first visit) and optional tasks.
  - **Onboarding Polish**: Expanded Team step to side-by-side layout with inline sent-invite chips; simplified the Password step phrasing.

---

## Features

### 1. Visit Management & Ledger

#### Visit Entry & Patient Lookup
- **Patient search** by MRNO or name with create-if-missing capability
- **Walk-in MRNO auto-generation** with sequential format `PREFIXYY-NNNN` (e.g., `W26-0001`, `W26-0002`)
  - Sequential per clinic per calendar year, resetting yearly
  - Auto-widening past 9999 with no configuration needed
  - Fully offline-supported via collision retry loop
  - Prefix configurable per clinic in Settings (defaults to 'W')
- **Visit entry** with catalog price autofill. The New Visit form (`NewVisitPage.tsx`) is three cards:
  **Visit** (date, therapist, condition; treatments sit behind a link for front desk), **Services**, **Payment**.
  - **Change patient** (`requestChangePatient` / `clearPatient`): clears everything that belongs to the patient (condition,
    notes, treatments, discount, payment choice, note and reference, split rows, repeat days), so nothing written for one
    patient is ever saved on another. Date, therapist and services stay. When something had been typed or chosen it asks
    first ("Change patient?": Clear and change / Keep this patient).
  - **An untouched form left open overnight** moves its date to the new day (`useToday`), except when it was opened from an
    appointment.
  - **Layout on every device.** Phones: one column, the fixed bottom save bar (total + "2 services · UPI, collected
    now", Cancel, Save) and no tab bar. Tablet and desktop: Save, Cancel and the same total/summary stick to the bottom
    of the form column (`saveSummary` shared by both bars); from `tab:` the patient panel sits left and, once a
    patient is chosen, stays in view while the form scrolls. Touch sizes on phones: toggles 40px, row pills 40px, the
    row ✕ 40px, "+ Add another service" a 44px dashed button; the small selects/inputs on a service row use 16px text
    on phones so iOS does not zoom. Patient search is a labelled search box; Enter picks the first match.
  - **Edit from the saved screen.** The receipt has an Edit link (only for people who may edit that visit: admin, front
    desk, the visit's own therapist) opening the Edit visit dialog; on close the receipt re-reads the visit. After an
    edit the badge comes from the payments on record ("Payment due · ₹500 (paid ₹1,500)" when the bill rose,
    "✓ collected" otherwise), never from the collected-on-the-form flag. Escape closes an open service picker, not the
    dialog around it.
  - **Date and therapist** share one row on tablets and desktop (`sm:grid-cols-2`), stacked into full-width fields on phones to prevent `DD/MM/YYYY` overflow. The therapist picker features an active therapist badge for instant visual recognition. **After saving**: a visit collected on the
    form shows "✓ ₹2,000 collected · UPI" and never offers "Take payment" (`paymentStillDue`); "Take payment" appears
    only when the choice was "Take payment later", the payment failed to record, or part is still owed.
  - **Start a note first**: for clinics with clinical notes on, a quiet outlined button under the patient's Last visit / Package tiles ("Start a note first — Add the service later"), above "Change patient"; it opens the same start-note flow as before.
  - **Patient search & lookup**: Instant search by Patient ID, name or phone number. Result rows show the patient's name, Patient ID, and a second muted line with masked phone (`••••4821`) and age (`34y`) for clear disambiguation between duplicate names.
  - **Several services per visit.** The Services card is a list of plain service rows (`ServiceRows.tsx`,
    presentational: rows in, changes out, reused by the visit editor) separated by thin dividers rather than per-row cards (a rust border shows only when a row has an error). Each row shows the service name + `▾` (tapping opens the change-service picker), right-aligned `tabular-nums` catalog price, and a `✕` remove button (≥ 44px on phones, 32px from `tab:`). When a search finds no service, an admin sees "+ Add “name”" (New Visit only): it opens the Settings add-service sheet with the name filled in and, once saved, selects the new service on that row with the draft intact; front desk and therapists see "Ask your admin to add it" (the catalog stays admin-only). One visit therapist is chosen once at
    the top; clinics with more than one active therapist get a single unified **`+ Share`** control per row (`RowShareControl`, backed by `src/domain/shareChoice.ts`) replacing the old "Done by" + "Share" pair. Tapping `+ Share` picks a colleague ("With") and either **"Did this service"** (sets `assistingTherapistId`) or **"Helped:"** (`50%`, `30%`, `20%`, or `Custom %`, setting `sessionShare`); once chosen, a chip shows a `ShareRing` (`src/components/ShareRing.tsx`) filled to `pct%` in the colleague's schedule colour (falling back to `--teal`), the colleague name, share detail (`≈ ₹X` preview for paid rows, "of this session's package share" + "Same as last session" on prefilled package rows), and a `×` to remove only that share. Quick-add service chips sit before the dashed **"+ Other service…"** chip on the add-service row; a single row has no ✕, with two or more every row has one and removing the first promotes the next.
    Errors name the service ("Dry needling: only one package per visit.") and show on that row.
  - **Packages are chosen in the service picker** (there is no New/Continuation toggle): open packages
    first ("Continue: Rehab package — session 5 of 10 (₹0)"), then services by category. Exactly one open
    package adds a ₹0 continuation row automatically, once per patient; two or more add nothing. A package row
    reads "Session n of N · package (₹0)" with "Use a different service". Only one package row per visit
    (a continuation or a multi-session service). With an open package and no package row, a note reads
    "{patient} has an open package (session n of N). It isn't used on this visit." with "Add package session";
    it never blocks saving. Save sends `visitService.create({ lines })`.
  - **Rows belong to one patient.** Changing the patient (or clearing it) restarts the rows and the discount
    (one auto continuation row if the new patient has exactly one open package, else one empty row;
    `initialRowsForPatient`). Services chosen before any patient was picked are kept, and the discount with them
    (`rowsForNewPatient`; no continuation is added next to a kept package row). At Save every package row is re-checked against the patient's current open packages
    (`draftLinesToVisitLines`): a package that is no longer open blocks the save on its row ("That package is no
    longer open for this patient. Remove it or pick another service."), and the session number comes from the
    fresh package, not the row. `visitService.create` also refuses a `packageContinuation` whose group has a
    visit for another patient ("That package belongs to another patient."). "Repeat last visit" applies its
    package row once, and pre-fills the discount only when the original visit had a single service. Esc closes
    an opened change-service / assistant picker.
  - **Date hint, treatments, notes label, single total.** Under the date: "Yesterday", "3 days ago", or a red "In 2 days — check
    the date" (`visitDateHint`). Treatments on New Visit stay always open (no fold control), capped at 8 visible chips plus "+ N more", with a dashed **`↺ Same as last visit`** chip first whenever the patient has prior treatments (ticking those treatments only, not services). The free-text box under Treatments is labelled "Other treatments / notes".
    While no discount/extra is set the form shows only the Total box (the Subtotal box appears once it differs; the
    Edit visit dialog keeps its price box).
  - **Bill.** Subtotal = the rows' catalog prices (₹0 for a continuation). The discount / extra control
    (`BillAdjustmentFields`, ₹ or %, reason required whenever the bill differs from the subtotal) starts collapsed
    behind a quiet "+ Discount / Extra" button when no adjustment exists, and starts expanded whenever an adjustment
    is already present (e.g. editing a visit or restoring a draft). Selecting "None" collapses it back and clears the adjustment; with None selected a "Hide" link also closes it.
    The disclosure state does not affect dirty form tracking. It applies to the
    subtotal and **survives row changes**; it is cleared only when a ₹ discount no longer fits the new subtotal
    or the subtotal reaches ₹0, and the control is disabled at ₹0. The UPI QR, the payment amount and the phone
    bar use the total.
  - **Payment method selection** (`PaymentMethodChips.tsx`): fast one-tap radio chips for the clinic's common methods (UPI, Cash, Card) and an "Other ▾" expandable chip for remaining methods (e.g., Bank transfer, Cheque, or "Collected by {partner}"). When the patient has an open advance balance in `visitDept` (`openAdvancesWithBalance(clinic.id, patient.id, visitDept)`), an **Advance** chip appears first and is auto-selected once per patient/department until staff choose another method (re-evaluated on "Another visit" too); saving consumes matching department advances FIFO (`applyAdvance`). Arrow-key navigable with 44px touch targets (keeping the first chip tabbable even if no value matches). Opening "Other" never changes the method; only picking an item does. Selecting UPI reveals the dynamic UPI QR button.
  - **Revenue share** is a read-only line under Total ("Revenue share · from services — Dr A ₹867 (67%) · Dr B
    ₹433 (33%)", `RevenueShareSummary`, from `autoCredits`) shown only when an assistant is tagged and the clinic's
    therapist split is on; a ₹0 package session on the visit therapist adds "Package sessions are credited through
    package attribution." "Edit split" appears only when the caller passes `onEdit` (New Visit does not: an unsaved visit
    has no stored shares to edit; the editor is for saved visits, see below).
    When a package continuation is run by someone other than the package's biller (therapist split on), New Visit adds one muted line: "₹1,000 of Dr A's package moves to Dr B for this session." (`packageMoveNote` in `NewVisitPage.tsx`, from `packageSessionShares`).
    Assistant tagging and the share line are hidden for a clinic with a single active therapist (the old
    Single / Multiple Therapists setting was removed from Settings; `clinicType` is no longer read); with the split off only the share line is hidden. Changing the visit's therapist
    untags that person as an assistant.
  - **Revenue share editor** (`src/components/RevenueShareEditor.tsx`, replaces the old one-assistant
    `SplitModal`; opened by "Edit split"/"Split revenue" on a saved visit in Ledger, Workspace and the visit
    editor via `RevenueShareEditorLoader`). Each non-primary therapist has linked ₹ and % fields (% of the bill,
    rupee-rounded); the visit's therapist is the "(remainder)" so the total always equals the bill; therapists
    are added from a picker of active clinic therapists or removed (their share returns to the primary). Package
    money is read-only ("Package money stays with {name}: ₹X"; the holder is the live package line's deliverer,
    the primary with split off) and no share can go below it. The rules are `rebalanceCredits`; the editor logic
    (package lock, "outdated" test, typed edits, add/remove, last editor) is the pure `features/visits/shareEdit.ts`.
    Errors show inline and Save is disabled while invalid. Save calls `visitService.setShares` (mode becomes
    'manual'); "Last edited by {name} · {when}" comes from the credit rows' `updatedBy`/`updatedAt` (name omitted
    when the login can't be matched to a therapist). The banner "Services changed. Update shares from services?" with "Recalculate from services"
    (`recalculateShares`) shows only for a 'manual' visit that has services and whose services or bill changed
    after the shares were last edited (`sharesAreOutdated`: a line saved later than the newest share row, or
    stored rows that no longer add up to the bill); a hand edit alone never shows it, nor does a visit without
    services. The editor opens with the primary absorbing any difference between the bill and the other stored
    shares (`initialShares`, primary row added if missing); if the bill fell below the other shares it shows the
    stored rows with "The bill is now lower than the shares. Recalculate from services or lower a share." and
    Save disabled. A legacy one-assistant split opens as two rows. Escape closes it, focus starts on the first
    field, and validation and save errors are shown separately. Saving always confirms the shares: `setShares` rewrites every live share row (even unchanged) with an
    `updatedAt` later than the newest service line's, which clears the banner. Shares stay editable after
    invoicing and never
    change the patient's bill. The package holder rule (`packageHolder` in `domain/visitLines.ts`) is shared by
    the editor and `setShares`.
  - **Visit editor** (`EditVisitModal`): structured dialog for correcting visits.
    - Header shows patient name and Patient ID. Accessible dialog behavior (focus trap, Escape, click-outside) with unsaved change confirmation before discarding.
    - Errors render inside the dialog via `<ErrorNote>` with automatic scroll-to-view.
    - For uninvoiced visits: sections for "When & Who" (date with cross-month shift warning and therapist with assistant reassignment alert), "Services & Bill" (reusing `ServiceRows`, payment status badge showing collected vs balance due, single Total box), and "Clinical Notes" (condition and treatments).
    - For invoiced visits: layout inverts to place Clinical Notes first, followed by locked read-only services and bill with invoice badge (`Locked on Invoice #...`).
    - Destructive action: quiet red "Delete this visit" text link at the bottom of the dialog body (gated by `perms.canDelete`), never beside Save in the footer.
    - Footer displays bill amount, payment status, Cancel, and Save.
    - Post-save screen integration: `VisitLoggedCard` includes a quiet `Edit` button in the receipt card header next to patient name to immediately correct the visit just logged.
  - **Who can modify a saved visit** (`features/visits/visitPermissions.ts`, mirrors RLS): admin, front desk, or
    the visit's primary therapist can edit it and its revenue share; delete stays admin or the primary and only
    before invoicing; an assisting therapist who is not the primary sees no edit controls. The share editor is
    offered only when the clinic's therapist split is on and it has more than one active therapist (Ledger and Workspace
    row action `canSplit` included).
  - **Assisted visits inline** (`features/visits/assistedVisits.ts`, `AssistedVisitList.tsx`): a visit where a
    therapist delivered a live service line (`services`) or helped with a percentage (`helped`) on a colleague's
    visit appears inline in chronological date order inside `ResponsiveVisitList` / `VisitTable` on Patient Profile,
    Ledger → Visits (shaded `--paper`, gated by a remembered `"Show assisted"` switch, default on), and Today
    (after the viewer's own visits, collapsed past 5) — replacing the separate boxes. Each read-only row shows
    `Assisted · <service>` / `<service> · Assisted · <pct>%`, a `ShareRing` in the helper's `therapistColor`,
    `with <primaryName>`, `Credit ₹N` (or `revenue not shared` when null; no pronoun copy), Bill `—`, and a dashed
    muted `Assisted` pill — with no Collect, "+ Note", or edit actions. **Money stays with the primary:** assisted
    rows never enter Dues, Collected, filters, or Ledger totals (which show `"Totals: your own visits only · assisted
    rows not counted"` when assisted rows are visible).
  - **Visit details** (Today's visits, Ledger, patient history): the Service column lists service names (two, then
    "+N more") with the assistant's initials as a chip; the Therapist column shows the primary's pill and, when
    the bill is shared, the split ring with the others' combined % (`SharesRing` in
    `components/visit/VisitSharedSplit.tsx`; hover = each therapist's ₹). For anyone who may edit the split the
    ring is a button opening the same share editor as "Edit split"; its hover says whether the split follows the services or was set manually; the share editor opens with a status line ("Automatic" or "Set manually" with a confirmed "Reset to services"); the editor lists the visit's services, shows a stacked share bar, and with exactly one assistant (and no package money) the primary's own amount can be typed, the assistant taking the rest
    (`credits_mode = manual`). Cards keep a text "Share" line for touch (`features/visits/visitDetails.ts`,
    `components/visit/VisitServiceDetails.tsx`). An assisting therapist sees only their own services and share
    in their "Assisted" rows, never the ring or the bill. Share rows rule
    whenever they exist (also for a visit without services, which shows a shares-only line); the old
    `shared_therapist_id`/`shared_pct` line shows only for a visit with no share rows (`splitDisplay`), and the
    row action reads "Edit split" for a shared or legacy-split visit, else "Split revenue".
  - **Done by / Shared with lists** (`PickerMenu.tsx`): the browser's own dropdown (different on every device, unstyleable) is replaced by a small list under the pill — a caption ("Who did this service" / "Share with"), one row per therapist with their schedule colour dot, the current one highlighted with a ✓; arrow keys / Home / End / Enter, Escape closes only the list (also inside Edit visit's dialog), a click outside closes it. The button is named "Done by: Dr Sneha" / "Shared with: Dr Sneha" for screen readers.
- **Field text is 14px on every device** (the `.nv-form` rule in `index.css`, on the New Visit page): Date, Therapist, Condition and the notes box used to be 16px on phones, bigger than everything around them. Because iPhones zoom into any field under 16px, an `@supports (-webkit-touch-callout: none)` rule keeps them 16px on iOS phones only.
- **Save bar**: one bar fixed to the bottom edge at every width (it replaced a floating card on tablet and desktop), its content lined up with the form (same max width). Left: the total and what happens to it ("₹1,300 / 2 services · UPI, collected now"; a ₹0 visit says "1 service · no charge") — tap it to jump to Payment. Right: **Cancel** (from `sm:` up only; on a phone the header's back arrow is the way out, and a Cancel beside Save is one slip away from losing the visit) and a larger **Save visit**. The form has `pb-24` so the bar never covers the last field.
    (`bottom: 0`, padding `env(safe-area-inset-bottom)`), reads line 1 "₹1,300" (or "No service yet" until a service is chosen, disabling Save)
    and line 2 "2 services · UPI, collected now" (or "to collect later"), with Cancel and Save visit buttons; tapping the summary scrolls to Payment.
    The phone app header and bottom tab bar are hidden on `/visits/new` (`phoneChrome.ts`), with top and horizontal safe-area padding (`mainContentTopPadding` / `MAIN_SAFE_HORIZONTAL` in `safeArea.ts`) and a 44px back chevron beside the title so content clears the notch/Dynamic Island. Unsaved edits (anything changed since the page opened, not what the page prefilled itself: a patient from the link, an open package's session, a repeated visit) are guarded by a router blocker so Cancel, the back arrow and browser back prompt once to discard; tablet/desktop keep Save and Cancel together under Payment.
  - Therapist default (`NewVisitPage.tsx`): the clinic's only active therapist is chosen from the start, whoever is logging; with two or more, picking a patient fills in whoever saw them last, else the signed-in therapist, else it asks. An appointment or a repeated visit sets its own.
  - After saving: the "Visit logged" screen (`VisitLoggedCard.tsx`) displays a compact receipt summary (patient, MRN, service, date, therapist, and payment status badge), a 2-column grid of patient-specific actions (Add clinical note, Give bill, Request review, and Another visit for {patient}), and a bottom exit block with "Log visit for next patient" (for fast back-to-back logging) and a clear "Done" dismissal button. One solid button at a time (Take payment if owed, else the note, else Give bill); a visit billed elsewhere reads "Billing handled separately" (never "Settled"). "Another visit" and "next patient" clear everything the last visit filled in (services, condition, treatments, notes, discount, payment choice) and restart the unsaved-changes guard from the blank form; "Another visit" offers the patient's open package again.
- **Discount or extra** on new visits — by fixed amount or percent, with mandatory adjustment reason (stored as `adjustment_paise` on the visit)
- **Package session tracking** (1/3, 2/3, etc.) with ₹0 continuations for subsequent sessions
- **Times done and repeat on other dates (New Visit, 2026-12-11; no migration).** Two optional shortcuts that only produce the visits and lines the form already saved, so billing, shares, invoices and reports are untouched:
  - **`×1` chip on a one-session service row** (`DraftLine.quantity`, `rowQuantity`, 1–`MAX_ROW_QUANTITY` = 10; `QuantityChip`, `allowQuantity` on `ServiceRows`, New Visit only — the visit editor shows saved lines one by one). It sits on the same line as **+ Share**, so rows stay as tall as before: dashed at ×1, teal above it. Tapping it opens "− ×2 +" in its place, which folds back into the chip when focus leaves it, on Escape, or when − brings it to ×1. It is shorthand for repeating the row: the price, "Done by"/Share, the revenue-share preview and `draftLinesToVisitLines` all expand it into that many identical lines (item ids `key`, `key#2`, …), so a visit holds N `visit_items` and the invoice merges them into one row (grouped by service + price + place). When a service is done more than once on each date the count reads "30 sessions (2 a day)" (`sessionCountLabel`), and a condensed date range counts sessions billed, not days. Never on a package row (`changeRows` clears it); different modalities are still separate rows. The footer line and the saved screen read "IFT ×2".
  - **"+ Log on other dates"** (`RepeatOnDates.tsx`, `domain/repeatDates.ts`) copies the whole visit (services, therapist, shares, price/discount, treatments, notes, payment choice) onto earlier days for sessions already done. On the form it is one dashed pill, **+ Log on other dates**, in the same row as **+ Discount / Extra** (`data-testid="visit-extras"`, under the payment controls; `BillAdjustmentFields chip`): both pills open to a full-width block when used, and the summary reads (**"Also on 12 other days · 16/11/26 – 30/11/26 · 1 day changed · 1 skipped"** with Edit); the days are picked in a `SheetDialog` (bottom sheet on phones, centred dialog from `sm:`) on a **calendar**: one month on a phone, two side by side from the iPad breakpoint (`useMediaQuery('(min-width: 46.5rem)')`; the current month is never left of a future one), with ‹ › and "7 days chosen · 10 in all", opening on the month holding most of the chosen days. Teal = logged, a white corner dot = changed, an amber dot = the patient already has a visit that day (dashed = left out), outlined = this visit, future days disabled. A switch above the calendar says what a tap does. **Pick days** (the default): a tap adds a day or takes a chosen one off, and a **drag** across days (mouse or finger: pointer events, `touch-none` on the calendar, the finger's day found with `elementFromPoint`, both months on iPad) adds the days it covers, or takes them off when it starts on a chosen day, shown in a lighter teal / rust while dragging. The chips "A drag takes in: Mon … Sun · Every other day" filter what a drag covers (every other day counts from where the drag starts); a dragged day the patient already has a visit on is added left out, while a tap on it adds it. Up to 59 extra days ("Up to 60 visits can be saved at once."). Keyboard: Enter / Space on a day toggles it. **Change a day**: a tap on a chosen day opens it (teal outline) and scrolls its panel into view; it never adds or removes a day. The panel: Skip / Include this day, **Same as the visit**, that day's treatments and notes (opening pre-filled from the form's, so one tap edits instead of replacing) and therapist (not anyone the visit already shares a service with). The Save button reads "Save 13 visits", the Total shows all of them, and a line under the payment says "Collected now applies to all 13 visits: one payment each, dated on its own day" (or "left to collect later"). Each day is its own ordinary visit (`visitService.create`, oldest first, then its own payment dated that day via `receivedDateAtVisit`; a payment reference is kept on the form's own payment only). At most `MAX_REPEAT_VISITS` = 60 visits per Save, no future days, a day equal to the visit's date is skipped, and the plan's monthly cap counts only the visits dated this month. Not offered for a package (bought or continued) or an inpatient stay. Choosing another patient empties the days, and added days count as unsaved work (`newVisitSignature.repeatDates`). The form's own visit saves first; if a later day fails, the dates after it are not tried and the "Visit logged" screen says how many saved, which days are still unpaid (payment failed) and which were not saved (never re-saves the first visit). Backdated visits take today's split/tax rates (snapshotted at entry) and change that month's totals and any therapist pay worked out for it; the sheet and the form say so when a day is in an earlier month.
- **Department-scoped New Visit (`useDepartment()`)**:
  - The Clinic / Home toggle is removed from the form header. The visit's location is automatically determined by the active department (`'home'` for Home care, `'clinic'` for OP). The header and the `This visit` card display the color-coded `DepartmentPill` (`OP · Outpatient`, `Home · Home care`, `IP · Inpatient`).
  - Inpatient sessions start from "Log session" on an admitted patient stay (`?admissionId=`) OR by picking an admitted patient while in IP (`department === 'ward'`), which automatically attaches their open admission (`activeAdmission`), shows the `Inpatient · Ward · Bed` tag, and saves `location: 'ward'` and `admission_id`. Selecting a non-admitted patient in IP mode displays an inline warning with a one-click option to switch the visit to OP.
  - The therapist picker scopes to therapists assigned to the visit's department (`therapistsInDepartment(visitDept, therapists)`).
  - Opening a visit link for an appointment or repeated visit from another department (e.g. completing a home appointment while active in OP) is allowed and sets the visit's location to match that record.
- **Reference panel** showing patient's last visit (with its place badge `OP` / `Home` / `IP` and IP billing mode `IP Bill` / `Logged`), department-scoped patient balance due (`patientDue` ignores un-invoiced IP stay charges and hospital-billed IP visits), and department-scoped open-package progress
 
#### Edit Visit
- **Missing condition or treatment** (`VisitDetailsSheet.tsx`, `domain/visitDetails.ts`): a visit logged without them (often by the front desk) shows a small teal button in Workspace and Ledger: "+ Condition and treatment", "+ Condition" or "+ Treatment" on the phone card, in the empty column on a computer, "+ Details" under Actions on an upright iPad. Only for someone who may edit the visit and read notes, so not the front desk. The sheet holds the two things only: the condition from the patient's file or earlier visits is already picked, "Same as last visit" copies the treatments, and it also works on a billed visit. No reminder counts these: reminders are for notes only (owner, 2026-12-31).
- Editable fields: condition, treatment notes, and (while not yet invoiced) bill amount, therapist, and date
- **Clinical fields** remain editable after invoicing; only billing locks
- **Scoped access** — therapists can edit only their own visits; admins can edit any visit

#### Today-First Workspace
- **Unified Workspace scope bar** (`features/workspace/workspaceView.ts`, `WorkspaceFilter`, `WorkspacePage.tsx`): one list at the right end of the "Needs you" strip, the last line of the header card, so it takes no row of its own. It holds `All therapists`, `Only mine` (for someone with a therapist record) and each active therapist in the active place (`therapistsInDepartment`). Selecting `Only mine` or a therapist narrows every section below it (`Appointments`, `Home visits today`, `Inpatients`, `Today's visits`, monthly new counts, and `Follow up`). It does **not** change the Collected and Dues tiles: those follow the role (admin and front desk the whole clinic, matching the Daybook; a therapist their own visits). A therapist on **All** sees colleagues' patients and bill amounts (owner decision 2026-11-08; profile history is already clinic-wide).
- **Workspace department scoping** (`useDepartment()`): The header department switch (`OP | Home | IP`, scoped by `clinic_members.departments` or `therapist.careLocations` for non-admins) scopes cards, monthly revenue/visit counts, packages (`dashboardService.openPackages(clinicId, department)`), follow-up reviews (`useFollowUpData(clinicId, therapistId, department)`), and totals on the Workspace:
  - **OP:** Appointments card (`TodayAppointments`: clinic appointments only, full-bleed `-mx-5` synchronized CSS Grid list with `TIME & LENGTH`, `PATIENT`, `CONDITION / NOTES`, `PHONE & COMMS` with call & full `WhatsApp` links, `THERAPIST`, `ACTION`, using `<TherapistPill>` with clean pill-inside truncation and a stacked `mrno` sub-line; switches to table layout at `tab:` / 744px with a single-line `4.25rem` time column, roomier Condition column, `8.5rem` Therapist track, and `6.75rem` wrapping Action column (`10rem` at `desktop:`) inside a `tab:overflow-x-auto` wrapper matching sibling cards so `Undo` + `Complete visit` / `Rebook` wrap without overlapping or clipping, keeping compact card layout below 744px to prevent horizontal collision; in the compact layout the action pill (Arrived, or Undo + Complete) sits on the patient's line, so a row is two lines tall, and it wraps below the name only when it cannot fit, e.g. Undo + Complete at 320px), Today's visits (OP visits only, with `[ OP ]` department badge in the card header and inline row-level place pill), Follow up (OP reviews and OP packages only).
  - **Home care:** **Home visits today** card (`HomeVisitsCard.tsx`: today's home care appointments in scheduled time order, full-bleed synchronized CSS Grid layout with `TIME`, `PATIENT`, `CONDITION / SERVICE`, `ADDRESS`, `CONTACT` with call & `wa.me` links, `THERAPIST` via `<TherapistPill>`, `ACTION`, Copy address button, Call link, and Arrived / Undo / Log visit actions; address and contact split into dedicated columns with auto-proportioned widths so tables fit 100% of card width with zero horizontal scroll on iPad landscape and desktop), Today's visits (home visits only, with `[ Home ]` department badge in header and inline row-level place pill), Follow up (Home reviews and Home packages only).
  - **IP:** `InpatientsCard` (active ward stays grouped by ward; compact mobile card layout below `tab:` putting the round status badge top-right with compact `pillSm*` actions, and full-bleed 5-column synchronized CSS Grid from `tab:` / 744px with headers `PATIENT & BED`, `DOCTOR & CONDITION`, `ROUNDS TODAY`, `UNBILLED`, `ACTIONS`; Doctor and Condition are stacked to eliminate `Condition` and `Rounds Today` collision; action column is 10.5rem on iPad (buttons wrap to two lines) and 15rem from `desktop:` (all three buttons on one line), so buttons never overlap the Unbilled figure; column widths auto-proportioned to eliminate horizontal scroll in iPad landscape and desktop view; buttons unified with app-wide 24px `pillSm*` styling; admission date and total session counts displayed in stay overview), Today's visits (ward sessions only, with `[ IP ]` department badge in header and inline row-level place pill). No Appointments card, no Follow up card, and the header `Book` button is hidden unless `inpatientSchedule` is enabled.
  - **Unified `tab:` Breakpoint Across Workspace Cards:** All tabular workspace sections (`InpatientsCard`, `TodayAppointments`, `HomeVisitsCard`, and `ResponsiveVisitList`) strictly synchronize switching from mobile cards to multi-column desktop tables at the `tab:` breakpoint (`46.5rem` / 744px, iPad Mini portrait). This completely prevents the 640px–743px transition breakdown where 5-to-6 column tables previously collapsed or overflowed.
  - **Care Location Indicators on Today's Visits & Ledger:** When a clinic offers multiple care locations (`offersLocationChoice(clinic)`), `Today's visits` displays the active department tag (`[ OP ]`, `[ Home ]`, `[ IP ]`) directly beside the section header title. Each visit row renders `placeLabel` inline beside the service name via `<VisitPlacePill>` in both `VisitTable` (desktop, including multi-service `<VisitServicesList trailing>` rows) and `VisitCard` (mobile, instead of a separate `Place` row). Long patient names use `truncate` with `break-words` and `title={data.patientName}` to strictly prevent text overflow into the bill amount on mobile screens.
  - **Header Clinic Switcher & Account Trigger:** Clinic switcher renders logo/avatar cleanly without double-borders or aspect-ratio distortion; account trigger is the avatar alone below `sm` (the name and role are the first lines of its dropdown; the clinic pill needs the room), and from `sm` shows first name (or initials if > 8 chars) with the role label below it without heavy border boxes. On phones the clinic pill never shrinks below logo + caret (a squeezed pill spilled over its neighbours) and the TheraNet mark hides below 380px wide. The pill opens a menu for anyone with several clinics and for an admin with one, because **+ Add another clinic** (admins only) is offered nowhere else; a non-admin with one clinic gets a static pill.
  - **Post-Visit Confirmation (`VisitLoggedCard`):** Prominently highlights the `Done` action as a solid primary button (`bg-[var(--teal)] text-white`), paired with an outlined `Log visit for next patient` secondary button.
  - **Patient Profile Improvements (`PatientProfilePage`):** The status strip's **Payments & package** column shows `Billed`, `Collected` and `Outstanding` in soft tinted tiles (Outstanding in rust with a `Collect ₹X` button, where X is the SUM of the dues of the visits the bulk-collect dialog will record; visits whose invoice is marked paid and ₹0 sessions are excluded). With three or more strip columns the tiles stack two-up and the Collect pill wraps.
  - **Stat tiles:** Collected and Dues are scoped to the active department (`paymentsForDepartment`, `duesSummary(clinicId, therapistId, department)`). For IP (`ward`), unbilled live ward sessions are not dues until discharge, so the Dues tile is replaced by **Running charges · N stays** (`runningCharges(visits)`).
  - The legacy `WorkspacePlaceToggle` is removed from the Workspace.
  - The Patients "Home" filter chip is removed (replaced by department-first navigation; patient address line remains for home visits).
  - The Patients toolbar is anchored on FY and Period dropdowns, omitting duplicate preset chips and the redundant `All places` dropdown.
  - The Service catalog form drops the legacy "Usually done at" location selector (replaced by department-first scheduling and visits).
- **Today's visits totals bar** (`TodayVisitsExtras`, `todayTotals.ts`): A footer bar under the list (and its "Show more" footer) sums **all** visits in view, not just the page shown: `Billed`, `Paid` and `Due` (or IP `Logged` / `IP Bill` totals). Because the header badge already carries the visit count, redundant `Visits N` counts and generic `"Total"` labels are omitted; money columns are right-aligned (or split with a filtered therapist name when active) and hidden when `!showMoney && !label`. Money figures can differ from the Collected tile, which counts cash received today including advances and older visit payments.
- **Default landing page** showing:
  - Today's visits with payment state at a glance (Paid / Collect ₹X / Package / No charge) — boxed cards on phone, a table on tablet/desktop
  - **Optional package expiry:** a package service can carry "Valid for (days)" (admin only, `ServiceFormSheet`; blank = never; 30/60/90 or typed, up to 730). The days are copied onto every session (`visits.package_validity_days`), so editing the catalog never changes a package already held; packages sold before this, and imported history, never expire. The date is never stored: `packageExpiresOn` (`packageTracking.ts`) adds the days to the package's first live visit date, so correcting that date moves it and deleting that visit doesn't lose it. The last day still counts as valid. Expiry never blocks: past it the visit row says "This package expired on 12 Dec." and the picker's continue row adds "(expired 12 Dec)", both judged against the date being logged. Workspace → Packages shows "Expiring soon" (within 7 days) or "Expired" with the date; Expired replaces Stale and its reminder button, so a row never shows both. Not on invoices.
  - Packages panel (bottom of page) — **Open** (default: every open package, the ones needing attention sorted first and tagged Expired / Expiring soon / Stale / Renew soon) and **Needs attention (n)** (any of those), plus a "Mine only" checkbox for anyone with a linked therapist record (admin included). "Stale" and "All" were dropped: Stale is a subset of Needs attention, and All only differed from Open by the stale rows
- **Stat strip** (`StatStrip` in `ui.tsx`, inside the Workspace header card) — one row of tinted tiles, no period captions (each label carries its own period). Each tile is lightly tinted in its own hue with a white icon badge (from `sm:`; phones drop the badge so three tiles fit at 390px), the number (`font-num`) over a short label. At every width money tiles **flex** for the spare room (`'money'` fits ₹99,999) and counts stay compact (`kind: 'count'`: as wide as their label on phones, a fixed 9rem from `tab:`); a phone row of one kind only is split evenly. **What it shows is chosen by role, so the header only holds numbers that aren't already one tap away:** Reports (admin / front desk only) already carries the month's revenue, visits, new patients and packages with trends, and the Today card's tabs already count today's appointments and visits. So admin / front desk see **Collected** (today, opens the Ledger daybook) and **Dues** (everything still owed across all visits — `dashboardService.duesSummary`, per visit via `visitDuePaise`: a "Take payment later" visit with no invoice counts, an invoiced-but-unpaid visit counts, a part-paid visit counts only its rest; labelled "Dues · 3" with the visit count; opens the Ledger on the unpaid visits, all dates: `/ledger?tab=visits&filter=not_collected`), followed by one muted line "October: ₹4,82,300 net revenue · 86 visits — Reports ›" linking to `/insights`. That line starts with what the tiles cover ("Whole clinic"; a therapist sees their first name), so there is no separate note row; **front desk sees today's collections instead of net revenue** ("Whole clinic · Today: Cash ₹X · UPI ₹Y · Card ₹Z", `domain/collectionsByMethod.ts`, partner-collected money left out) with a Daybook link. A therapist's Collected tile opens the Ledger on their own visits today (it sets the Ledger's remembered therapist and date first). Therapists (no Reports access, so this is their only view of it) see **Collected** (their own today), **Dues** (what's owed on their own visits, via `duesSummary(clinicId, therapistId)`; opens the Ledger on their unpaid visits) and **Oct visits** — when billing is open to them; otherwise Collected, Oct visits and Oct packages (open packages are listed below on the page). One icon and hue per kind of number (`src/components/StatIcons.tsx`): collected = moss ₹, dues = amber wallet, visits = sky patient-tick, packages = plum stack; `--sky` / `--plum` are tokens for stat icons only. `StatTile` remains for Reports/print
- **Quick actions** — take payment / issue invoice / split revenue / delete directly from each visit row's kebab menu; "Log visit" from a Packages row resumes the right package

#### Ledger & History
- **Packages in Follow up:** a plain list (name and status, package, therapist pill, sessions, start date, last visit, Log visit) wherever the card is narrower than 56rem: phones, iPads and laptops, where Enquiries and Follow up sit side by side, and the side column of a wide screen. The eight-column table shows only when the card has the full page. "Last visit" counts whole days (`daysSince`): today, 1d ago.
- **Arrived row on a phone** (`TodayAppointments`, owner 2026-12-31): two lines, the time (and Walk-in, condition, flags) above the name, and one line of buttons, "+ Note" (or "Draft") and "Complete". Undo is a button only on computers; on phones and iPads tap the name, the appointment panel has "Undo arrived".
- **Find a patient** (`PatientFinder`): the patient page it opens goes back to the screen the search was opened on (Workspace, Schedule or Ledger), else to the patients list.
- **Dense table view** with patient enrichment (last visit + count, treatment, condition, bill amount)
- **Multi-tab interface** (`/ledger` with sub-tabs `visits`, `patients`, `invoices`, `daybook`, `credits`; `/patients` redirects to `/ledger?tab=patients`):
  - **Department scoping (`useDepartment()`):** Tabs are scoped to the active department selected in the header switch (OP | Home care | IP), marked with the prominent `DepartmentPill` in the tab header row.
  - Visits tab — all-time visit history scoped to active department (`inDepartment(department, v)`), URL-addressable (`/ledger?tab=visits`). The legacy `where` place filter dropdown is removed; the header department switch replaces it. The `Columns ▾` picker is positioned inline inside the filter toolbar, removing wasted full-width vertical space above the visits table.
  - Patients tab — patient roster list (`/ledger?tab=patients`), visible to all roles, with All and My patients chips, plus a Home chip (patients with a home address or any home visit) for a clinic that offers home visits (replaces standalone `/patients` route; redundant "Needs invoice" chip removed)
  - Invoices tab — issued invoice records scoped to active department (`invoiceDepartment(inv)`), billing-access-gated, URL-addressable (`/ledger?tab=invoices`). An invoice's department is resolved from `clinicalSnapshot.placeOfService` (`'clinic'` → OP, `'home'` → Home care, `'ward'` → IP; older bills without a snapshot default to OP). "Needs receipt" queue and unbilled totals are also department-scoped.
    A clinic whose plan no longer issues invoices (a downgrade) still gets the tab, read-only, **only when it already has invoices** (`canViewPastInvoices` in `LedgerPage`: `!invoicingOnPlan && invoiceRoleOk && anyInvoices`, with `usePermissions().invoicingOnPlan` / `.invoiceRoleOk`): no "Needs receipt" queue, no badge, no issuing; viewing, printing, collecting payment and reminders stay. `InvoicePrintPage` keeps print/PDF/WhatsApp and adds one quiet line: "Your plan doesn't issue new invoices. Invoices you already issued stay here to print or share." A therapist under `invoicingAccess: 'billing_staff'` still sees no tab.
  - Credits tab (`/ledger?tab=credits`) — `CreditsTab` (`features/visits/`; pure model in `creditsPageModel.ts`, `MonthStepper`), merging the former Credits tab and Reports → Attribution audit into one page. Attribution entries are scoped to the active department (`inDepartment(department, e)`). Shown when therapist revenue sharing is on and more than one therapist is active (`canViewCredits` in `LedgerPage`), to a login linked to a therapist row **and to any admin**. Entries are headed **Credit** with `Credit ₹N` / `Debit ₹N` wording (`creditAmountText`) and colleague schedule-colour dots (`therapistColor`). When filtered to one therapist (a therapist's own view, or an admin picking Me / one colleague), a footer shows `Gave −₹X · Received +₹Y · Net credit ₹Z` (`creditsTotals`; it matches the change in Net in the Monthly statement — post-tax Net minus the therapist's own visits' post-tax — and NOT the statement's Shared column, which is gross and bill-level). Admins with revenue split (`canViewPayouts && therapistSplit`) also get a **Show bill amounts** switch (default off) that reveals per-row audit detail (`mechanismLabel`, `basis`, visit bill, package price, `Repaired` / `Set by hand` flags); when off or for non-admins, no bill or package amounts are rendered. Supports `year`, `month`, `therapist`, and `bill=1` URL search params (the page re-seeds when they change, and `bill=1` applies once entitlements have loaded); old `/insights?tab=audit…` links redirect to `/ledger?tab=credits…&bill=1` (`router.tsx`). `CreditsTab` shows nothing to a non-admin without a therapist row (and `LedgerPage` only renders it when `canViewCredits`). **Download CSV** omits the Basis and Gross columns unless Show bill amounts is on (a bill-free Reason column is used instead). Share dots use `safeRingColor`, falling back to teal for an invalid colour.
  - Daybook tab — end-of-day reconciliation log tracking payments, advances, and discounts (`/ledger?tab=daybook`), scoped to active department (`paymentsForDepartment`, `advancesForDepartment`):
    - **OP:** Front-desk drawer reconciliation for cash, UPI, and card collections.
    - **Home care:** Field collections grouped by therapist under "To hand over", tracking cash/UPI to hand over upon return to the clinic.
    - **IP:** Discharge settlements and deposits. Money collected by the hospital partner counter is rendered as **Hospital partner clearance** (`method === 'partner'`) and never counted into drawer cash.
    - The legacy "Of this, by place" split is removed.
- **Shared Date Preset Bar** — unified `DatePresetBar` control (`This week`, `This month`, `Last month`, `All time`, `Custom`) across Visits and Invoices tabs, preserving tab defaults (Visits = This week, Invoices = This month)
- **Filtering** — therapist dropdown, date range search, consistent segmented control styling
- **Bulk actions** on individual rows — Invoice, Repeat, Edit split (revenue share editor), Delete
- **Only real visits can be invoiced** — no standalone "manual invoice" path

---

### 2. Clinical Assessment & Notes

#### Core Assessment (Initial & Follow-up)
> **Naming note:** "Core Assessment" and "Clinical Note" are older names for **Assessment** (the full initial/re-assessment record, distinct from the daily **Session note**). The v1.4 **Assessment** editor (`src/features/patients/assessment/AssessmentEditorPage.tsx`, payload `AssessmentPayloadV14` in `src/domain/assessment/payload.ts`, saved via `consultationNoteService.saveAssessmentV14` into the same `consultation_notes.assessment_payload` jsonb column with no migration) is the default editor for new notes in every clinic via `NoteEditorDispatch.tsx` (used by both `/patients/$patientId/notes/new` and `/patients/$patientId/notes/$noteId`). The legacy v1.3 editor (`NoteEditorPage.tsx`) is deleted (2026-11-29): every non-session note, including an older v1.3 note or draft, opens in the v1.4 editor, which converts it with `upcastToV14` when it loads (`NoteEditorDispatch.tsx` only separates session notes from assessments). **Built so far (P3, 2026-11-25):** all seven sections (Chief complaint, History, Safety, Objective, Impression, Intervention, Plan & goals) in one continuous sheet with a sticky section strip (no left menu), folded sections showing their printed sentences, sections opening one at a time unless the therapist uses **Expand all** / **Collapse all** (beside the section count; phone: the ⋯ menu); each section's whole header row (number, title, chevron) opens or folds only that section, on drafts and completed notes alike, and on drafts sections 1–6 end with **Next: <section> →**, which folds this section, opens the next and scrolls to it (after Expand all it folds nothing); the body chart / visit snapshot rail docks beside the sheet from 1000 px (`desktop:`, iPad landscape included; open by default from 1200 px when the screen is taller than 500 px, collapsed by default below 1200 px unless saved in localStorage) and is a drawer below that; autosave and carry-forward (History only, never red flags); undo after ✕; read-only "last:" values from the previous completed assessment (v1.3 notes are read through `upcastToV14`, which converts their exam rows); a non-blocking reminder at Complete; Enter / Shift+Enter between number boxes; a phone layout with a bottom action bar. **Colour rules** live in `src/features/patients/assessment/assessmentColours.ts` (concern rust, caution amber, clear moss, neutral `--teal-mid`; tokens in `index.css`). **Body chart** (`SegmentedBodyChart.tsx`; a Both / Front / Back view toggle on desktop and tablet, Front / Back on phones; every view keeps the figures' own proportions so there is no empty band above and below, and a single Front or Back figure fills the rail's width — about twice the size of either figure in Both — up to 520 px or 60% of the screen height; in a single view the other side's button shows its mark count ("Back · 2"); several findings on one segment list as bullets in the details card) draws only what `chartLayers(payload, today)` (`src/domain/assessment/chartLayers.ts`) returns: symptom colour faded by recency, a primary outline, line patterns for past surgery / injury, a count badge for key findings on the region and side each exam row was examined under (rows carry `region`), spine segments on the back view only; the only stored chart data is `bodyChart.segments` ("Mark symptom here"). Functional screening rows can hold movement faults with a side (`faults`): each task row offers its own fault chips (`faultsForTask`: single-leg squat / step-down, squat, single-leg stance, gait, overhead reach) with an R / L / Both toggle and a free "+ fault" box, a **Gait** row is always offered, and removing a fault can be undone. Observation's former "Deformity" pill is **Posture / alignment** (regional chips plus a typed entry; only those items count as posture — `isPostureObservation`). Impression shows a read-only **Observed** line (posture items and movement faults, wording from `movementFaultsText`) that jumps to Objective; neither feeds key findings or the body chart. The printed Objective carries the examination notes text. Shell reads `html[data-editor-focus]` (hides the phone bottom navigation while the Assessment editor is open). **Page width (2026-11-29):** the Shell header is full-width (`w-full`, `desktop:px-6`) and `<main>` gets one of three widths from `src/app/pageWidth.ts` (`pageWidthFor`): `form` (`max-w-5xl` / 1024 px for `/visits/new`, `/setup`, `/setup/import-visits`, `/onboarding*`, `/more`), `standard` (`max-w-[1440px]` default, including Workspace, Patients, Notes/Assessment, Settings, Ledger, Reports, Insights, Invoices, HEP), and `wide` (`max-w-[1920px]` + `desktop:px-6` for `/schedule`); `html[data-wide-main]` is removed, and Assessment multi-line text areas are capped at `max-w-[75ch]`. `PatientFollowUpLine` takes optional `label` / `emptyText` (defaults unchanged). Not yet built: Neuro / Cardio lenses and questionnaires (the Questionnaire pill is hidden), the P5 print layout. A v1.4 note always opens in the v1.4 editor; it prints through its section sentences (`AssessmentPrintBody`, interim until the P5 print layout), and the patient profile reads its safety flags from `screening`. **Batch 1 refinements (2026-11-29):** adding a bilateral special test under a midline primary region infers its bilateral region first (never saving unsided), and any legacy unsided row renders an undoable `Unassigned: <Result> · R · L · ×` chip instead of a third segmented control; a new assessment's attending therapist defaults through `defaultAttendingTherapist` (`src/domain/assessment/attendingTherapist.ts`): a non-admin is always themselves (the field is locked); an admin gets the linked visit's therapist, else the therapist on the appointment the note was opened from (`From the appointment`), else their own therapist profile, else the therapist on the patient's most recent visit, else NOBODY — the field then reads `Choose therapist…` (amber), the status says `Choose the attending therapist to save`, and nothing saves until one is chosen (no more first-in-list default); `reassessmentDue` ignores a review date that is not after the assessment's own date (a late-written note); new-assessment setup (history / complaint / outcomes carry-forward) lives in one `buildFreshAssessment` (`src/domain/assessment/freshAssessment.ts`) shared by opening `/notes/new` and `Start my own assessment`; History timeline rows align on a fixed `tab:` grid (`Type | Date | Region | Side | Detail | Recovery/Status | ✕`) with `Adherent scar` tucked on a sub-line under Detail; `useRevealFocus` scrolls off-screen reveals via `requestAnimationFrame` (`block: 'center'`) and focuses the first control on "+ add row" actions; clicking **Print** flushes any dirty draft first and opens `NotePrintPage` with **← Back to assessment** (plus a quiet `Patient profile` link); tapping the header **←** exit button quietly saves a dirty non-empty draft before leaving (falling back to the leave-without-saving confirm only if saving fails). Section headers stay ≥ 44 px tall, empty folded sections show their hint inline on the header row, and the Next button sits on a slim borderless row. **Batch 3 — merged secondary regions (2026-11-29):** Objective always renders one **Range of motion**, one **Strength / MMT**, and one **Special tests** card (no duplicate per-region cards at the bottom). Adding another region via **Examined regions** (or the **Also assess** strip) shows an **Entering findings for:** switcher that controls which region's suggestions appear and where new rows are added; rows from non-primary regions display their plain name with a muted region pill and can be pinned like primary rows (`makePinId` using the entry's region and plain name). The stored `"<Region> — <Name>"` format (+ `region`) is unchanged (`src/domain/assessment/regionPrefix.ts`), and print output strips the repeated region prefix under region headings. **Batch 2.6 (2026-11-29):** Function & outcomes wraps its add bar in an **Add measure** row, constrains the **Other…** select width, exposes full scale names via `title`/`aria-label`, auto-seeds brand-new **PSFS** rows from Chief Complaint's limited activities (without overwriting carried re-assessment rows), and scrolls added rows into view; Safety wraps Precautions in a **Medical** row with a one-tap **✓ None apply — asked** gate (`statements.noPrecautionsReviewed`, neutral teal when untouched, moss when active — matching the red-flag gate) and scrolls to the disposition block on the first flagged red flag. **Self-lockout client protection (2026-11-29):** in both the Assessment editor (`useAssessmentEditor.ts` / `AssessmentEditorPage.tsx`) and Session note editor (`useSessionNoteEditor.ts` / `SessionNoteEditorBody.tsx`), non-admin therapists always author new notes under `myTherapistId` (ignoring a colleague's linked visit) with the Attending therapist dropdown locked; opening a colleague's draft or signing in as an unlinked therapist opens the note read-only with an explanatory banner (and on `/notes/new` or `/notes/new-session` offers **Start my own assessment** / **Start my own session note**); admins retain the dropdown and changing it autosaves (`isDirty` snapshots `{ payload, therapistId }`, and `readOnly` always disables saving). Any failed `db.outbox` entry for the current note surfaces a rust **Not synced** indicator and plain-English banner (42501 names the note's owner) instead of `✓ Saved`, and `SyncBadge` hides **Try again** when every failed entry is permanent while offering **See details** and **Dismiss notice**. **Opening and saving rules (review fixes, 2026-12-01):** `NoteEditorDispatch` mounts neither editor for a user without `canViewClinicalNotes`; a note id that is not on the device, or whose patient differs from the URL's, shows "This note was not found or has not synced to this device yet" and never writes; a non-admin on `/notes/new` resumes their OWN newest open assessment draft (never a colleague's) and `Start my own assessment` reopens it instead of creating a second; the note id is allocated once and saves are serialised (autosave + Complete cannot create two notes); edits typed while a save is in flight are autosaved afterwards (the indicator never says Saved while newer edits are pending); `upcastToV14` maps a v1.3 note's pain profile into `chiefComplaint.painProfile` (so `nrsScore` survives a re-save) while v1.3 red flags stay legacy-only (`legacy.redFlagsV13`, not asked again); Workspace's `N notes pending` counts a pending visit that already has one of my drafts once, as the draft, and its "today" is the clinic's day. **Post-Complete banner and landing context (2026-11-30) & Reopen completed assessments (2026-12-07):** completing an assessment no longer redirects to the profile: the editor stays on the now read-only note and shows a dismissible **Assessment completed** banner (`AssessmentCompletedBanner.tsx`; only in the session that completed it, never when a completed note is merely opened or while reopened; saving a *draft* still leaves for the profile). A completed assessment stays `status = 'completed'` and is locked until its author or an admin taps **Edit** (one tap, no dialog; shown in the desktop header, iPad portrait row, phone ⋯ menu, and phone bottom bar when `canReopen`, calling `consultationNoteService.reopen`). While reopened (`reopened = isNoteReopened(...)`), `readOnlyReason` clears so sections become editable, the status chip reads **Completed · editing**, a quiet bar says "Editing a completed note. Changes save as you go." with **Finish editing** (replacing **Complete**), and every autosave or in-progress save (`Save now`, Print, Exit) writes `status: 'completed'` carrying `reopenedAt` (never reverting to `'draft'`). **Finish editing** runs the same region and red-flag confirmation checks as Complete, saves with `{ finishEditing: true }` (clearing `reopenedAt`), locks the editor again, and shows the **Assessment completed** banner. Actions on the banner: **Complete visit & payment** (only when `canCollectPayment` and the note's appointment has no visit yet; it links the existing `/visits/new` flow with the appointment's search params, no second flow), **Print / Save PDF** (primary when the first is absent), **Home program** (when `canUseExercises`, opens the profile's home-program view), **Back to Today**, **View patient**. `useAssessmentEditor` exposes `canCollectPayment`, `canUseExercises`, `unvisitedAppointment`, `previousDate`, `reopened`, `canReopen`, `reopen`, and `finishEditing`, and `onSaved` now receives the saved status. Chief complaint offers a one-tap `Use intake: "<primaryCondition>"` chip under an empty Presenting problem (a suggestion, never a silent prefill), and a re-assessment shows a slim dismissible **Last assessment (dd/mm): <Side Region> · Pain n/10 · <first scored outcome>** bar above Section 1 (`AssessmentBaselineBar.tsx`, parts shown only when recorded, dismissal is per session).

**Fascial Manipulation module — release 1 (2026-12-03, no migration; plan `fm-module-plan.md` rev 3.2).** FM data lives in `payload.modules.fm` (`FmModuleV1`, `src/domain/fm/`): `cells` (graded PV points: segment, side Left / Right, plane, `grade` before treatment, optional `post` after-grade, `treated`), `sequence`, `segments` (Int rows and the head refinement CP1–3; older notes may also hold per-segment VRS / painful movements on complaint rows, which are no longer read), `reasoning`, `moVe`, `internalDysfunction`, `notes`; each note holds only its own visit's cells, earlier visits are read from earlier notes (never copied). The editor header offers **Core | FM** tabs (`+ FM` adds it by hand; a note with FM data always shows it; removing FM that holds data asks first, with Undo). **Core is the one home for complaint and history facts** (Card 1's layout below was replaced on 2026-12-03 — see *Card 1 one row per complaint*): Card 1 rows are read from the Chief complaint (`fmSegmentRows`, grouped under compact Primary · SiPa / Concurrent · PaConc / Internal · Int headings; the Chief-complaint columns tinted grey and FM's own columns teal, with no band-title row); **Side** is a quiet dropdown defaulting to what the complaint already holds (`setRowSide`; "Side…" only when none is set) that writes to where Core keeps it — the Chief complaint's side (its radiation side for a radiated-to row), a concurrent complaint's side, or an Int row's own — and carries the row's VRS and painful movements to the new side; midline segments have no side; VRS and Mo/Ve use `ScoreInput` (plain digits, no spinner arrows, faint "/10", held to 0–10) and adding / removing one changes the complaint through the area-picker rules (connected run, 3 segments, off-chain prompt, Undo); only VRS, painful movements and Int rows are FM's own. **Card 3 PV grid** (`FmPvGrid.tsx`, rules in `fmGrid.ts`): 10 points per side, three layouts (CF · CC, Ante · Retro, CCs only), full-width column slots with a faint plum band on CF points in every layout, desktop shows names, tablet / phone-landscape both sides, phone-portrait one side with Full screen on phone and tablet; the grade popover is one row that swaps (grades before ✓, after-grades once ✓ is ticked); ⌫ has Undo; "From History" and "Next along the chain" suggest what to add (`gridSuggestions`), the full list is closed under "Other segments". **Card 2** shows the Core history rows read-only (residual amber, still symptomatic rust, scar marked); **Card 4** derives the hypothesis label and the detected patterns from the grade BEFORE treatment (`fmPatterns.ts`: 2+ segments graded 2 or higher on one plane and side), the sequence keeps only the order and ✓ is the grid cell's own tick; remaining / cleared points read the grade AFTER treatment (`fmRemaining.ts`). The print has an FM section (hypothesis, sequence, graded points by segment, never the grid), Impression shows an FM summary line and Intervention a derived "points treated" line — nothing is ticked or written into Core automatically. **Release 2 (2026-12-03):** **Card 5** (`FmMoVeCard.tsx`, `fmMoVe.ts`): Mo/Ve rows follow Card 1's painful movements (Pre = the segment's VRS until typed; typing Post also keeps that Pre; change shown, negative = better), the therapist can add a movement of their own, the palpatory re-check lists the treated points and sets an after-grade on the grid cell itself, and Response to treatment is Intervention's own whole-visit field (`treatment.session.response`). **FM review fixes (2026-12-03):** the painful-movements menu is drawn in a portal with fixed placement (below the button, or above when short of room, kept inside the window) because the segment table scrolls sideways and clipped it; the History rows of Core History and FM Card 2 read as one summary line once saved (see *History summary lines*); Undo for a removal in FM now puts back only what was removed (`restoreCells`, `restoreFmKeys`), so grading or edits made since are kept; Card 1's phone blocks use two columns and an older band-only duration stays visible as "recorded: …".

**Card 1 painful movements, Card 4 suggestions and chip colours (2026-12-03, no migration):** the painful-movements cell shows the chosen movements as chips plus one "Movements ▾" menu (`PainfulMovementsCell`: a checklist grouped From the complaint / From the exam / Common for the region, with "+ other"), so rows stay one or two lines. Card 4 offers sequences AND antagonist pairs together (`detectPairs`: both planes of An–Re, La–Me, Ir–Er, AL–RM, AM–RL graded 2 or higher on one side, marked where both meet); the densest (grades before treatment, added up) is only **Suggested** with a "Use it" button, the label shows the grades behind it, and "Last visit: …" shows the previous hypothesis from the episode. Selected chips and segments in the Assessment editor use a stronger tint and an inset ring (`assessmentColours.ts`: about 1.2–1.3 : 1 against unselected, text lighter on unselected), since the old tints were barely visible.

**FM can start a case without opening Core (2026-12-03, no migration):** Card 1's **Trauma** column is a quiet onset dropdown (No · gradual, No · flare-up, Yes · sudden injury, Yes · post-surgical) that writes the complaint's onset (`setRowOnset`; a duration worked out from an injury / surgery date is dropped when the onset changes), and **Duration** is a number + unit field that writes `since` / `sinceExact` (`setRowDuration`; read-only while derived from a date); both write to the Chief complaint or the concurrent complaint the row came from. A segment whose complaint records no aggravating movements (for example one added from FM directly) offers its region's common movements as painful-movement chips (`painfulSuggestions`, `AGGRAVATING_BY_REGION`); recorded ones win. Card 2 shows Area and segment in one column ("Knee · GE"; an older region-only row lists both segments). The grid, empty cards and print all work with no complaint or history at all, and grid-added segments never write to the complaint.

**Chart fields (2026-12-03, no migration; Rec/Con, Card 5/6 & MoVe plane updated 2026-12-04 below):** Card 1 had a read-only Rec/Con column (now editable for Primary & Concurrent) and Card 4 had an A / D marker (now Card 5 `Direction` Ascending / Descending); legacy `fm.moVe[].pair` values are converted to `plane` on read. An optional **FM notes** box (`fm.notes`: aftercare, carry-forward) sits in Re-check. The print's FM section lists every Mo/Ve row that has a Pre (including the suggested VRS) or Post, plus the visit's Response and the notes; the Complete reminders add a soft "FM: points graded, none marked treated" nudge; the FM tab shows "+ FM suggested — the complaint spans N segments" when the complaint covers two or more. **Card 2 is editable in place** (`fmHistoryEdit.ts`): recovery pills, residual tags, scar, a past pain's status, area (tags an older region-only row), remove with Undo, and **+ Surgery / + Injury / + Past pain** add an empty Core History row and open it. The open row is the same component in Core History and FM Card 2 (`HistoryEditRow.tsx`): type, area, side pills, date (the partial-date line, never free text), detail, outcome pills with the residual tags on their own line, Done; FM lists areas segment code first ("CA Wrist"; Core History never shows segment codes), and both hold the row order while a date is being picked. **Earlier visits** of the grid come from the whole episode (`fmEpisode.ts`: assessments' `modules.fm` and session notes' `fm`, ordered and dated by clinical date, assessment before session on one date, only notes strictly before this one). **Session notes** can hold `fm` (`SessionNotePayload.fm`, the assessment's shape, cleaned on read); the **session-note FM panel** (`SessionFmPanel.tsx`, revised 2026-12-03) sits in Intervention for every patient: **+ FM** (**Continue FM** once the episode or this note holds FM; **View FM** on a read-only note) opens the whole FM module as a pop-up (full screen on phone and tablet) over the episode's latest assessment (`latestEpisodeAssessment`, with or without FM) and this note's own `fm`; Cards 1 and 2 (Chief complaint, History) are read-only there, the grid, sequence and Mo/Ve are editable and save into the session note. Under the button is the **FM log** (`fmLog.ts`): the segments treated on each visit by date, e.g. "GE R · TA R" — never grades, so the therapist re-palpates and re-tests and judges the change; grades live in the grid's dated columns. On one clinical date an assessment counts as earlier than a session note whenever it was saved; two notes of one kind go by save time. Whether + FM shows only for therapists or clinics that opted into FM needs a per-therapist setting (a migration) and is not built yet — it shows for everyone. Not yet built: Level 3 (needs the owner's sign-off of its map), FM in the printed session log, the per-therapist schools setting.

**Assessment note behaviour (2026-12-22, no migration).** The section strip has one pill per section card (Treatment
and Plan are separate, matching the `n/7` counter). Unpressed Safety gates carry no tick or tint. The Complete reminder
also lists a missing working diagnosis (not on check-ups). A completed note shows "Not recorded" on empty sections.
Key findings name secondary complaints as well as the main one. The draft is saved at once when the app is
backgrounded or the page closes, not only after the 2.5 s pause. Locked print screens (`LockedPrintScreen`) have their
own Back button.

**Card 1 one row per complaint (2026-12-03, no migration).** `fmComplaintGroups` turns Card 1's segment rows into one group per complaint — Primary (the Chief complaint), each Concurrent complaint (one secondary complaint each, by `complaintId`), and each FM-only Int row — and the card shows each as a box with a coloured left stripe (teal Primary, amber Concurrent, grey Internal), a plain heading with its code (SiPa / PaConc / Int) and ONE row: the segment codes on one line (no names, no "↳ Chief complaint"; ✕ removes one through the area-picker rules, ↗ marks a radiated-to segment, "+ Segment" adds one), then Side · Since · Trauma · Rec/Con · Pain · Painful movements once. **Pain and painful movements are the complaint's own, shared with Core in both directions**: Primary pain = the Chief complaint's pain now (`painProfile.nrs.current`, `setGroupPain`), its movements = `painProfile.aggravating` (`setGroupPainful`); a Concurrent complaint has no 0–10 score in Core, so its Pain cell is the secondary complaint's **severity** (Mild / Moderate / Severe, `setGroupSeverity`) and its movements are the secondary's `aggravating`; only Int rows keep FM-only `vrs` / `painful`. Old per-segment VRS / painful extras on complaint rows are ignored. Painful movements show as one line ("Abduction, Overhead reach +1 ▾") that opens the menu (`painfulSuggestionGroups(p, group)`: the region's movements as Core lists them, then painful Objective rows in any of the complaint's segments). Core's Aggravating chips also show a chosen movement its region does not list (one picked in FM from the exam or typed), so it can be seen and taken off. *(MoVe was moved to Card 3 before the grid on 2026-12-04; see below.)* Table choices are quiet (text with a caret; border on hover / focus; dashed amber = not set); `ScoreInput` is a small square field with "/10" outside, dashed when suggested and tinted at 7+. Phone: the same box with the facts two to a line.

**Type scale for Core assessment and its modules (2026-12-03, no migration).** Six sizes only: 11 (`text-hint`: column headers, caps labels, small badges), 12 (`text-xs`: hints, dates, deltas, tags), 13 (`text-label`: field labels, chips, segmented choices, NRS digits, table cells, the section summary), 14 (`text-sm`: typed values, history lines; 16 in phone fields), 15 (`text-block`, new theme token: block titles) and 16 (`text-base`: section titles). Chips are 13px and 30px tall. Every one-off pixel size under `src/features/patients/assessment/` was mapped onto the scale (nothing under 11px) and an ESLint `no-restricted-syntax` rule now rejects a new `text-[Npx]` there; exempt: `print/**`, `SegmentedBodyChart.tsx`, and two marked lines (the ROM stepper's ▲ / ▼ glyphs, the PV grid cell's corner grade). Schedule, invoices, settings and dashboards are a later pass.

**PV grid visit headings (2026-12-03 / 2026-12-04, no migration).** "Earlier visit · date · kind" and "Today · date · kind" rows are thin (18 px) full-width bands and the only separator between visits (no extra spacer); today's rows sit under the dated heading from the first FM visit on (`FmWorkspace` / `FmPvGrid` take `visitDate` and `visitKind`). The Date column still appears only once an earlier visit is shown.

**History summary lines (2026-12-03, no migration).** In Core History and FM Card 2 a surgery / injury / past-pain row that holds anything reads as ONE line — type badge · where (`HistoryWhere`: area and side, e.g. "Hand / fingers · R"; FM alone leads with the segment code, "DI Hand / fingers · R", or "CX / PV" for an older region-only row) · when · what happened (`HistorySummaryLine`), worded as the note prints it: "Distal radius fracture, ORIF — healed with residual weakness; adherent scar" (`historyOutcomePhrase` in `sentences/history.ts`; the colour is in the words — green over, amber something left, rust still going on or a scar) — and **Edit** (`HistoryRowToggle`). Edit opens the row with all its fields and the recovery / status pills, residual tags and scar (`HistoryOutcomeLine`, pills only, no folding of its own); typing keeps it open and **Done** closes it. An empty row (just added) opens for editing; a locked note shows the summary lines without Edit. FM Card 2's columns are Type · Where · When · What happened. "Still present — add as a secondary complaint?" shows under an ongoing past pain on either kind of row.

**FM redesign — duration, MoVe before palpation, grid, hypothesis, re-check, next-visit outcome (2026-12-04, no migration).**
- **Unified pinned strip & workspace (`AssessmentEditorPage.tsx`, `FmWorkspace.tsx`, `fmCards.ts`, `FmCardHeader.tsx`):** in the assessment editor, once FM is added or holds data, **Core | FM** lives at the start of the pinned section strip (no separate `FmTabs` row and no separate `FmWorkspace` jump bar; `SessionFmPanel` keeps its own jump bar). In FM view the strip shows the six FM card pills with scroll-spy highlighting, filled/empty dots (`fmCardHasData`), and phone edge fades / auto-scroll, hiding Core pills, `n/7 recorded`, and Expand/Collapse all. Jumping to any Core section from FM (right rail, body chart, banners, `jumpTo`) switches to Core first, then scrolls. **Remove FM** lives in the `⋯` menu (existing menu on phone/iPad, a `⋯` button beside Print on desktop) when FM is present and editable, keeping confirmation (with graded-point count) and Undo. `FmWorkspace` drops its outer border and side padding below `desktop:` (so iPad Mini 744 px fits all 20 PV grid columns without sideways scrolling), and card header subtitles hide on phones (`hidden tab:inline`).
- **Duration (`DurationInput.tsx`, `SinceCell.tsx`, `duration.ts`):** `since` in Core Chief complaint and secondary complaints is a shared number + unit input (no `+ to` upper-bound entry for new notes; saved ranges like `"15–20 years"` still display and are preserved), keeping the derived `since` band in step; older band-only notes show the band greyed in the placeholder without writing until typed. Clearing the number clears the band too (Core and FM Card 1, `setRowDuration`), so a cleared duration never prints; on a band-only note, type a number and clear it. Optional `firstEpisode?: ExactDuration` (`First started … ago`, never populated from `injuryDate`/`surgeryDate`) and `firstEpisodeAsOf?: string` (clinic `YYYY-MM-DD` stamped on edit and preserved without recalculation on carry-forward, on primary and secondary complaints) offer `months` / `years` only (default `years`, while preserving any legacy saved `days` / `weeks`). Shown beside date-derived `Since` as well as typed `Since` whenever primary Episode !== First (hidden when Episode = First); displays `(recorded DD Mon YYYY)` when `firstEpisodeAsOf` is present, and prints `(recorded …)` only when carried from an earlier assessment. In FM Card 1, `SinceCell` shows a sentence readout (`"2 weeks"` + small `"first 3 years ago"`, dashed `"Add duration"` when empty, greyed band on older band-only notes, read-only when derived from date) and opens a portalled `position: fixed` popover (`Since` + `First started`, no Done button; outside tap, Escape, Enter, or scrolling the trigger out of the visible band closes — scrolls inside a popover and `resize` do not, shared with `PainfulMovementsCell` via `popoverScroll.ts`).
- **FM Card 1 (`FmSegmentsCard.tsx`, `fmBridge.ts`):** editable `Rec/Con` (`painProfile.pattern` on Primary, `SecondaryComplaintV14.pattern` on Concurrent), Primary `VRS (n-M)` (`nrs.current` / `nrs.worst`, two boxes read like the chart's "5 – 8", no "/10": `ScoreInput bare`), Concurrent pain heading reads `VRS (n-M)` with two `ScoreInput` boxes (`SecondaryComplaintV14.nrs?: { current?, worst? }`, shared both ways with Core secondary `NrsStrip` + `+ Worst` and preserved on `promoteAreaToPrimary`; legacy `severity` stays readable/printable on old notes), every complaint box shows its column headings, `+ Primary segment`, `+ Concurrent complaint`, and a quiet `+ Int` (adds FM-only Level 3 rows regardless of lens, with Undo) sit below the boxes (opening the picker right below them, no inline `+ Segment`), segment `✕` is ≥ 24 × 28 px, and `complaintId` is carried from `fmSegmentsForComplaint` so two concurrent complaints on the same segment stay distinct and edit independently.
- **FM Card 3 — MoVe (`FmMoVeListCard.tsx`, `fmMoVe.ts`, `fmMovePlanes.ts`):** placed between History and the grid (cards renumbered: `4 Grid`, `5 Sequence`, `6 Re-check`). Only stored `fm.moVe[]` rows appear; Card 1 painful movements, Objective flagged ROM / positive special tests / positive neurodynamics (a row taken under another region, stored `Hip — Flexion`, is offered by its bare name on that region's main joint: Hip → CX, Shoulder → HU, Wrist / Hand → CA), painful resisted strength tests as `Resisted <muscle group>` on the muscle's own segment (`segmentForMuscle`: Hip abductors → CX even under Knee, Wrist muscles → CA, Quadriceps / Hamstrings → GE, ankle muscles → TA, trapezius / serratus → SC, else the region's main joint), every functional screen task but Gait (name without a trailing "quality" / "pattern", on the primary segment unless region-prefixed), and (on session notes) the last visit's MoVe rows are offered as 1-tap dashed chips (`+ Add all N` for last visit). A suggestion whose side and name are already in the table is not offered again under another segment. Each row has an optional FM plane (`fm.moVe[].plane`, 10 planes with diagonals shown as `An-La / An-Me / Re-La / Re-Me`; legacy `pair` converts on read via `cleanFm` and is no longer written) with explicit segment+movement `Suggest: <plane>` chips from `fmMovePlanes.ts` (including unrefined Head `CP` via `SPINE_RULES`; shoulder: horizontal abduction → La, horizontal adduction → Me, hand behind back / HBB → Ir; a `Resisted …` row is read as the movement its muscle makes — abductors → abduction, quadriceps → extension, hamstrings → flexion, invertors → inversion, Supraspinatus → abduction … — then the segment's rule applies; Serratus anterior gets none), plus an empty "Pain before (0–10)" score. Segment, side, and movement name remain editable in place (`editMoVeIdentity` preserves plane, pre, and post, and blocks duplicates); on desktop, the table and Working hypothesis line cap at 720 px with fixed column widths; on phone widths (`isPhone`), each test renders as a stacked block (segment, side, plane/Suggest, ✕ on top; full-width name next; "Pain before" and score below) instead of a table. A derived, unsaved Working hypothesis line (`moVeWorkingHypothesis` in `fmMoveHypothesis.ts`) sits under the MoVe table whenever any row has a plane and pain before > 0, naming the highest-scoring plane(s), pairing each with its antagonist opposite (An–Re, La–Me, Ir–Er; diagonals have none) under "Palpate first", and listing remaining painful planes under "then".
- **FM Card 4 — PaVe grid (`FmPvGrid.tsx`, `fmGrid.ts`, `PvPopover.tsx`):** cells are at least 40 px high (`h-10`) with the Segment column pinned; before grade is centred and sets the cell's colour; after-grade sits small in the bottom-right corner in green only when lower than the before grade (else muted), with no arrow; once ✓ is ticked, `PvPopover` shows Before and After together so the before grade can be corrected without unticking; unticking ✓ still removes `post` with Undo restoring both `treated` and `post`. In `Ante · Retro` layout with `Both` sides visible, `gridColumnGroups` orders columns `ANTE Right · ANTE Left | heavy divider | RETRO Right · RETRO Left` (one side or phone keeps that side's Ante then Retro; `CF · CC` and `CCs only` keep Right then Left).
- **FM Card 5 — Hypothesis & sequence (`FmSequenceCard.tsx`, `fmSequence.ts`):** drops the duplicate `Suggested … Use it` banner and verbose subtitle; right-aligned `Direction` (`Ascending` / `Descending`); cleaner steps (treated steps show before → after grade once `cell.post` is recorded, e.g. `3 → 1`; dashed amber outline for ungraded linking to the grid, `text-[var(--muted)]/75` for `‹ › ✕`, Undo on untick); `Use treated from Grid (N)` when empty and grid points are ticked; `Apply top findings` only when no patterns exist; `+ Add point` lists graded grid points first; `+ Reasoning note` replaces `<details>`.
- **FM Card 6 — Re-check (`FmMoVeCard.tsx`, `fmPrint.ts`, `printModel.ts`):** runs **Palpatory re-check** first (`recheckOrder`: sequence order then remaining treated points), then **MoVe re-test** (read-only Pre, Post 0–10, Change; fixed-width desktop table capped at 720 px, stacked two-line blocks on phone widths), then one aligned footer row holding **Response** (`Better / Same / Worse`, without the Intervention plumbing hint), a vertical divider, **Overall pain after** (`fm.postVrs`), and the right-aligned quiet `+ Add aftercare / next-visit note` toggle. The after score is named against the pain before, never with an arrow: `was N/10 before treatment today` (today's pain), or on a session note without one `last recorded N/10 on <date>` (`latestEpisodePain` in `fmEpisode.ts`, from the episode's earlier completed notes); nothing when no score exists. **On a session note Response is the note's own `sessionResponse`** (Better ↔ eased, Same ↔ unchanged, Worse ↔ aggravated, `RESPONSE_TO_SESSION` in `fmMoVe.ts`), passed into the pop-up as `sessionRecheck`; the assessment's `treatment.session.response` and pain are never shown or written there (they once were, and the choice was lost on save). `fmPrintBlock` now prints notes/reasoning-only blocks plus `Overall pain`, `Since last treatment`, and `Symptom tests` (`fm.symptomTests?: { label, pre?, post? }[]`, offered on Card 6 whenever an `Int` row is present, suggested from testable Core triggers + quick picks `Abdominal pressure`, `Swallowing`, `Bending forward` + custom input). Card 6 also displays a palpation re-check summary (`re-graded` / `eased` count from existing `cell.post`).
- **Next-treatment outcome (`FmLastTreatment.tsx`, `lastTreatmentSummary`):** on FM session notes with an earlier treated FM visit in the episode, a top banner shows `"Last FM treatment · <date>"` (hypothesis, treated points, MoVe changes) and `"Since that treatment"` (`Better / Same / Worse`, stored as `fm.sinceLast` on today's note). On a session note the question is the note's own **Since last session** (`sinceLast`: Improved / Unchanged / Worse / Flare-up, through the editor's handler, so Flare-up still adds the safety flag); `fm.sinceLast` is only read as a fallback for an older note and is removed when the note's answer is set.
- **Core ↔ session links (2026-12-05, no migration):** treated FM points count as treatment (`fmTreatmentLine`): they satisfy the session note's and the assessment's "treatment recorded" checks and appear in the session log print, the note's one-line summary and "Last visit". The session FM pop-up shows the assessment's `Int` rows and head choice without saving them into the session, says which assessment (date) its read-only facts and "From Objective" suggestions come from, and says when the assessment is still a draft. A re-assessment keeps `Int` rows and the head choice (never their scores) and offers last visit's movement tests as suggestions. A visit with movement tests but no graded point counts as an earlier visit. The pop-up deliberately has no safety panel (owner).

**Recent surgery and "did the surgery start this?" (2026-12-23, no migration).** A surgery belongs in the complaint only when it started today's problem; otherwise it is History (`domain/assessment/surgeryPlacement.ts`). When **After surgery** is chosen and the surgery category is in another part of the body, the complaint asks *Did the surgery start this problem?* — **Yes** keeps it (`postSurgical.startedProblem`, e.g. shoulder stiffness after a mastectomy); **No, move it to History** makes it a History surgery row (date, place, procedure), clears the onset so the right one can be picked, and drops a Since worked out from the surgery date (Undo). In History the add button is **+ Surgery** (it may be weeks old). A surgery in the last 12 weeks shows a quiet *Recent · 3 weeks ago* and offers **Add surgeon's restrictions**, which writes the note's own Restrictions & precautions (`treatment.loadManagement.restrictions`), not a second copy. Highlight only, never blocks. The visceral hint goes by the picked area (`abdomen`) as well as the words in the row.

**History recovery (2026-12-02, no migration).** Surgery and injury rows show recovery as three pills — Recovered (`'Full'`), Residual issues (`'Partial'`), Still symptomatic (`'Ongoing'`) — instead of a dropdown; `'Unknown'` is no longer offered but an old row that has it still shows and prints it. A tag row offers **Adherent scar** on surgeries and injuries (`adherentScar`, always, whatever the status) and, only while Residual issues or Still symptomatic is chosen, **Stiffness · Weakness · Instability · Occasional pain** (`residual`, cleared when set back to Recovered); the sentence reads "healed with residual stiffness and instability" / "still symptomatic (…)" and is unchanged without tags. A past-pain row set to an ongoing status offers **Still present — add as a secondary complaint?** (`secondaryFromPainRow`: region, side and Since from the row; the area only for a region with one obvious area); nothing is copied automatically in either direction. **Card 4 (2026-12-03):** the hypothesis names an exact antagonist pair as balance — Sagittal (An + Re), Frontal (La + Me), Horizontal (Ir + Er), Diagonal (AL + RM, AM + RL) — and keeps "Mixed" for anything else; detected-pattern pills list their segments and a tapped, added pattern takes its points back out (Undo); steps show the grade before treatment (or a "not graded" link to the grid), ✓ is a toggle button with ✕ set apart; **Sort by grade** (densest first) and **Clear** (Undo) sit by the count; **+ Add point** starts at the first Primary segment and its side; reasoning tags add Old trauma / scar and Contralateral. **Row layout (2026-12-03):** Core History and FM Card 2 share one set of row controls (`historyRowControls.tsx`): line 1 is type badge, area, one-tap side pills, date (L · R · Bil · N/A) and Detail; line 2, under the Detail, is the recovery pills (or, for past pain, Resolved · Ongoing intermittent · Ongoing constant pills instead of a dropdown), then the scar chip and residual tags. Surgery rows always offer **Adherent scar**; injury rows show a quiet dashed **+ Scar** until chosen or while Residual issues / Still symptomatic is picked. Card 2 edits side (a quiet dropdown), date (year, year-month or full date) and detail in place; its column reads Detail, not Diagnosis.

**Where exactly (2026-12-26, no migration).** The chief complaint and every secondary complaint use one picker, **Side · Region · Location** (`ComplaintAreaPicker.tsx`). Side (L / R / Bil / C / N/A, C for midline areas only; one side for the whole complaint) sits beside Region, and from iPad up Location is on the same row; the open list shows under them, body parts as a small joined bar and regions as pills. **One list is open at a time and they open by themselves:** the four body parts are in view until a region is chosen; choosing one folds them and opens its Location (pills for sides and named spots, several allowed, plus a line to type your own; not opened by itself where no spots are listed, i.e. SIJ); a click anywhere outside the picker folds what is open, *after* the click has landed, and scrolls by what the page moved so the tapped button stays put. Location is optional. **"+ Add region"** adds another; "Main" and "Make main" show only with several. Changing a region in place follows the same chain and cap rules against the ones that stay. **Lower abdomen is listed under Pelvis** and still opens Systemic symptoms (`isAbdominalComplaint`). Head / face **conditions** (Headache, TMJ…) are not places: they are asked as "Head problem" / "Face problem" at the top of Symptoms & onset. Stored per area as `ComplaintSiteV14.areaSpots` (`faces` An / Re / Me / La, `spots` as the words shown, `other`); choices and wording live only in `src/domain/assessment/areaSpots.ts`. It is what the patient points to; palpation findings stay in Objective → Tenderness. It follows the complaint in every sentence ("right knee pain (inner side, joint line)"; each area is named when there are several or the pain radiates; "felt at: …" when the typed words already name the area). FM Card 1 shows the sides in chart shorthand beside the segment ("GE me", `fmLocation`; not on a radiated-to segment). It goes with its area when that is removed, moves with a demoted primary, and carries to a re-assessment. The body chart still colours the whole segment.

**Complaint areas (2026-12-02, no migration; owner decisions in the plan).** The Chief complaint's flat region chips are replaced by an area picker (`ComplaintAreaPicker.tsx`, layout under "Where exactly" above): four group tabs (Head & neck, Spine & trunk, Upper limb, Lower limb) over 25 areas (`COMPLAINT_AREAS` in `src/domain/assessment/complaintAreas.ts`, each mapped to a Stecco segment and, except Abdomen, an exam `RegionKey`). The first area is the main one ("Make main" swaps it) and sets `anatomicalRegion` through `derivePrimaryRegion`; the payload gains additive `complaintAreas`, `radiatesTo` and `radiationSide` on the chief complaint and on every secondary complaint (`ComplaintSiteV14`), so old notes without them read and print exactly as before. **Rules (`canAddArea` / `canRemoveArea`):** one complaint is a connected run of neighbouring segments (the segment graph in `complaintAreas.ts`) of at most 3 distinct segments, radiation destinations included; a tap that is off the chain or over the cap shows an amber prompt — Add as secondary complaint / Make it the primary (the old primary moves to the top of the secondaries with its side, symptoms, radiation, onset, since, trend, a severity from its pain score, aggravating and easing; undoable) / Cancel — and the area joining the others cannot be removed. **Radiating pain** is a symptom (`SYMPTOM_OPTIONS`); with it, a "Radiates to" drawer lists reachable destinations nearest first (`radiationDestinations`, never limb to limb), and a central or unsided trunk complaint also asks a **Radiation side** (`needsRadiationSide`; `tidyRadiation` drops stale values). Radiating pain also opens the Pain block. Head offers Headache / Dizziness; Face / jaw offers TMJ / palsy / facial pain; Abdomen has no exam set and opens Systemic symptoms. Changing the main area drops aggravating movements the new region does not offer (typed "other" is kept). Wording for complaints with areas lives in `sentences/complaintSite.ts` ("right buttock pain radiating to the foot with numbness and tingling; gradual onset, present for 1–4 weeks; recurrent, worsening. Pain 6/10 (NRS)."); complaints without areas keep the old wording (golden fixtures unchanged). **Chart:** a complaint with areas paints only its areas' own segments; with Radiating pain the destination is dashed (on `radiationSide ?? side`) and the segments between are shaded (`SegmentLayer.radiation`); the trunk segments TH / LU draw a chest-wall or abdominal complaint on the front figure and everything else on the back (`SegmentLayer.fillViews`, one rule `fillDrawsOn` shared by the chart and the print map). **Objective:** the complaint's other areas open their regions (never the destinations); "Also assess" sits at the top and, for complaints with areas, comes from `neighbourRegions` (the approved neighbour table), skipping open regions; Head / Face aggravating factor chips filter by `headFaceProblems` (`HEAD_FACE_AGGRAVATING_BY_PROBLEM` / `aggravatingOptionsFor`, deduplicated union when multiple or none picked); special tests, joint mobility, muscle length and posture chips filter by both area and problem metadata via the general `splitExamItems` rule (`areaExamItems.ts`; Special tests include `Cervical Flexion–Rotation Test` and keep non-matching items behind "+ More tests", while never hiding items that already hold recorded results); SIJ is five provocation tests plus FABER (the old "SIJ provocation cluster" row is no longer offered, older notes keep theirs). `fmSegmentsForComplaint` is ready to seed the future FM chart (every primary segment SiPa, secondaries PaConc).

- **Comprehensive consultation notes** with automatic episode-of-care tracking via patient enrollments
- **Two modes**:
  - **Initial** — full form entry
  - **Follow-up** — auto-collapses read-only carry-forward sections (medical history, screening), editable only for clinical follow-up sections

#### Multi-Section Accordion Layout
1. **Chief Complaint & History**
   - Anatomical region selection (9 regions: Cervical/Thoracic/Lumbar Spine, Shoulder, Elbow, Wrist/Hand, Hip, Knee, Ankle/Foot)
   - Onset/mechanism/episode pattern timeline
   - Occupation/activity context
   - Trauma & surgical history with structured dates
   - Secondary complaints array for multi-region presentations

2. **Subjective Assessment**
   - **Pain Profiling**: NRS current/best/worst (3-point scale), pain pattern (constant/intermittent/night-only/morning stiffness), sleep disturbance, aggravating/easing factors
   - **Previous pain history** — tracking historical episodes

3. **Body Chart**
   - Interactive tap-to-mark front/back/left-lateral outline
   - 4 mark types: pain, numbness, stiffness, referred
   - Responsive canvas layout

4. **Functional Status (PSFS)**
   - Up to 5 activities with baseline (locked on first save, carryable to follow-ups)
   - Current function scores
   - MCID (Minimal Clinically Important Difference) crossing counter

5. **Objective Examination**
   - **ROM (Range of Motion)**: region-driven movements with quick spine preset table (cervical/thoracic/lumbar with flexion/extension/lateral flexion/rotation)
   - **Manual Muscle Testing** with nerve-root tags
   - **Derived read-only myotome display**
   - **4-state neurological screening** (dermatomes/myotomes, T1/L2/L3/S2 extended levels)
   - **Red/Yellow flag tri-state screening banner** with collapsible detail

6. **Treatment & HEP (Home Exercise Program)**
   - Load management block (weight-bearing %, PWB %, brace, ROM limits)
   - Structured interventions with session duration quick-pick
   - HEP exercise rows with sets/reps/frequency
   - Plan & goals with target timeframe (short/long-term)

7. **Outcome Tracking**
   - Direction-aware outcome cards per instrument
   - NRS: ▼ Improving for lower scores
   - PSFS: ▲ Improving for higher scores
   - Comparison against most recent prior note in same episode

#### Note Features
- **Derived scalar columns** extracted at save time: `nrsScore`, `psfsMean`, `redFlagCount` (for filtering/reporting)
- **Patient profile integration** — "Clinical notes" section drilling into note editor
- **Contraindication banner** for clinical safety flags

#### Light Session Notes (SOAP) — per-visit documentation, distinct from Core Assessment
Two editors share the `consultation_notes` table, distinguished by `noteMode`
(`src/domain/types.ts`): **heavy** (`'initial' | 'followup'`, the Core
Assessment editor above) for initial evaluation and
periodic full re-assessment, and **light** (`'session'`,
`SessionNoteEditorPage.tsx`) for routine per-visit documentation — a small
single-screen SOAP form (`src/domain/sessionNote.ts`'s `SessionNotePayload`):
Subjective (pain 0–10 via the shared `ScaleWidget`, optional one-liner),
Objective (free text), Intervention (multi-select from
`src/domain/treatmentOptions.ts`'s combined manual-therapy/exercise/modality
vocabulary — the same list the heavy editor's Treatment section uses, kept
in one place so `dashboardService.ts`'s Modality-usage report recognizes
picks from either note kind), Assessment and Plan (single-choice chip
groups). No PSFS, no red-flag screening — `psfsMean`/`redFlagCount` are
written `null`/`0` for a session note by design. **Reopen completed session
notes (2026-12-07):** matching the Assessment editor, a completed session note
stays `status = 'completed'` and opens locked until its author or an admin taps
**Edit** (one tap, no dialog; shown in the header, `⋯` menu, and locked notice
bar when `canReopen`, calling `consultationNoteService.reopen`). While reopened
(`reopened = isNoteReopened(...)`), `readOnlyReason` clears so all sections —
including "Since last session" and tracked-symptom values — become editable, the
header status chip reads **Completed · editing**, a quiet bar says "Editing a
completed note. Changes save as you go." with **Finish editing** (replacing
**Complete**), and every autosave, `Save now`, or exit flush writes
`status: 'completed'` carrying `reopenedAt` (never reverting to `'draft'`).
**Finish editing** saves with `{ finishEditing: true }` (clearing `reopenedAt`),
locks the editor again, and shows the **Session note completed** banner.

**Never losing a note (2026-12-30, no migration).** `useSessionNoteEditor` saves like the assessment editor: one write
at a time under one note id (`noteIdRef`, `saveChainRef`), so an autosave and **Complete** never make two notes; words
typed during an autosave are saved next; **Save draft** writes them before it leaves. **Complete** sends what the note
holds when its write starts, and typing is not taken in during that write, because the server refuses changes to a
completed note. A hidden or closing app saves at once, and **Skip** / **Prev** in "Write session notes" save first (and
ask when that fails). A note id of another patient, or one not on this device, shows "not found" and is never saved.
**No treatment episode** (session note or assessment): a draft joins the current episode at its next save and says so
(`episodeLinked`); a completed note that is reopened keeps none, since the server never lets its episode change.

**No heavy-first gate.** A light session note can be written for any visit
at any time — there is no requirement for a completed heavy (initial/
follow-up) assessment to exist first. (Billing & Notes Rebuild Phase 2
originally shipped this as a hard gate, "C8"; Phase 3 removed it — session
logs are meant to stand on their own, unpaired from the Core Assessment
episode.) A visit row's "+ Note" link (`VisitNoteLink` in
`src/components/visit/VisitNotesFeedback.tsx`) routes by `VisitCardData.noteTarget`
(`noteTargetFor`, set by the Patient Profile, Ledger and Workspace row builders):
"+ Session note" opens the light editor for a **follow-up visit** (dated after the
patient's first visit: `isFollowUpDate`) or once the patient has an assessment
(completed or draft); otherwise, a first visit with no assessment, "+ Assessment" opens
`/notes/new`. The first visit date is clinic-wide (`useNoteReminders`, `src/lib/`), never
taken from a filtered or one-therapist list. The pending-notes sheet and the arrived-appointment
button follow the same rule. The **Visit logged** card uses `savedVisitNoteTarget`: follow-up =
session note, first visit = full assessment, and an assessment draft already linked to that
visit is continued; field absent = "+ Note" to the light editor. Patient Profile's own "New assessment" button always
opens the heavy editor (C5) — the two entry points are simply independent,
not one gating the other.

**Measures added by hand (2026-12-24, no migration).** In Objective, "+ ROM", "+ Strength / MMT", "+ Functional test",
"+ Balance", "+ Tone (MAS)" and "+ Special test" open a small picker (`SessionMeasurePicker.tsx`) that says what is being
measured before a row is added: body region (starts on the assessment's), side (starts on the complaint's; not asked for
the spine or face, optional for functional and balance tests), then the movement, muscle or test from the assessment's own
region lists, or a typed one. Several of the same kind can be added. The row's `name` carries it all ("Knee flexion (R)",
"Quadriceps strength (L)"), built only in `domain/sessionMeasureNames.ts`, because the note, the print and the next
session's "Last" value all use that name: never add a measure with a vague name like "ROM". A plain
"ROM" row from before then offers **Choose region** while the note can be edited (an empty one is filled by the next pick);
completed notes keep theirs. **"Visit N"** in the note's header counts the patient's visits by date up to this one, not the notes written
(a note with no visit still counts the episode's notes). When there is no completed assessment, the Context card offers
**Start assessment** (**Continue assessment** when one is open).

**Short by default (2026-12-24, no migration).** The note opens with what a follow-up needs: problems and pain, safety, today's
treatments, focus for next session. Objective is folded until used. The full treatment lists sit behind **+ Add treatment**;
they start open only when nothing is ticked, and the first pick does not fold them. A read-only note lists only what was
done. *Flare-up* adds the "Post-session soreness / flare" safety flag, and correcting it takes the flag back unless an
action or detail was recorded; the safety screen then reads as unanswered, never "No concerns". **Follow-up date** is a
reminder and books nothing. Completing scrolls to the confirmation at the top; **Save & Next** starts the next note at its top.

**The initial assessment is suggested, never enforced (2026-12-24, no migration).** Rules in `domain/noteEntry.ts`.
- *Without an assessment* a session note still shows the planned focus, last pain, pain trend and progress-review reminder:
  they come from `sessionFollowUp` (`clinicalPicture.ts`), which reads only the completed notes dated before this one.
  `clinicalPicture` itself still needs a completed assessment.
- *Reminder*: "No initial assessment yet" / "Initial assessment not finished" (`missingAssessment`) with a button, in the
  Patient page's **Needs attention** (only for a patient seen in the last 90 days, in a clinic with clinical notes on) and
  on the **Session note completed** banner.
- *Quick note*: a first visit offers **Assessment** and **Quick note** (the light editor for the same visit). On every row, on
  phone, iPad and desktop (visit tables and phone cards, arrived appointments, the pending-notes sheet), both sit behind one
  **+ Note ▾** button (`NoteMenu`), with + Feedback beside it. Only the Visit logged card keeps two tiles.
- *Phone visit card*: the status row (payment, note, feedback) is one line. The bill number, "Not invoiced" and "Ask billing"
  sit under the amount; a session note says "+ Note", and a Google review ask stands in for "Responded".
- An assessment started from a session note is linked to the same visit (`linkedVisitId`), so it is dated by that visit.
- *Opening a note is not an edit.* Both editors compare against `startPayloadRef` / `pickedTherapistRef`, because the starting
  payload and the picked therapist load in either order; without that an untouched note autosaved an empty draft.

**Problem list (2026-12-24, no migration; `domain/problems.ts`).** Pain that moves between areas is several problems in one
episode, not a changing chief complaint. A new area never closes another, and related / unrelated is optional.
- *Derived, never stored:* `problemList(notes)` reads the completed notes oldest to newest. An assessment brings its chief (main)
  and secondary complaints; a session note records what was treated (`payload.problems: SessionProblem[]`: `key`, `label`,
  `painNrs`, `change`, `settled`, `main`, `linkedTo`, and `onset` / `since` for a new one). Correcting a note corrects the list.
- *Identity* is area + side (`problemFor`): `knee:Right`. Spine, head and trunk have no side; the SIJ does.
- *Session note:* **What are you treating today?** (`SessionProblems.tsx`) starts with the last session's problems, or the
  assessment's main one; nothing after 90 days unseen. **+ New area** adds one. Settled, main and link are set here, so the
  Patient page's **Problems** card (`PatientProblems.tsx`) is read-only.
- *Known areas without a completed note (`domain/recordedAreas.ts`):* most patients have none, so the note also offers the areas
  named in unfinished notes and in the visits' free-text condition ("ORIF rt shoulder" = Right shoulder; no side given = the
  side is asked). Offered only: never preselected, saved or shown on the Patient page, because the words are free text. The
  "Impingement" means the shoulder only when no other area is named ("Right hip impingement" = Right hip). The
  latest condition is shown as typed under the question. Such an area counts as ongoing ("Improved / Worse"), not "New".
- *Progress review with nothing to compare:* with no completed note or assessment before it, the "review due" bar is replaced by
  a suggestion to start (or continue) the assessment.
- *Always change them through `withProblems`:* it derives the note's `painNrs` (highest) and `sinceLast` (worst), which
  `nrs_score`, FM and summaries read. With no problem picked the note-wide questions are asked as before.
- *One pain trend only for one problem:* `sessionFollowUp` returns no `painTrend` when the scores span several.
- *Progress review evidence:* one pain row per problem (`problemPainRows`: first score since the latest assessment or in the
  current spell, last, today), since the note's single score is only the highest. It reads the notes alone
  (`sessionFollowUp`), so a patient with no assessment has a pain history too.
- *Visits, not notes:* `progressReviewStatus(..., visits)` counts logged visits (without any review or assessment, those of the
  last 90 days), and the note says "Last note 14/12, 2 visits since: ..." when visits have none of their own.

**Standalone entry point + batch editing (Phase 3).** Patient Profile's
**Needs attention** card (top of the rail; above the tabs on phones) shows
how many visits need a note and an **"Add the missing notes"** button
that opens all of them back-to-back (the "View session log" / "Insurer
packet" links moved to the foot of the rail's Clinical notes card, same gates) — `SessionNoteBatchPage.tsx`
(`/patients/$patientId/notes/session-batch`, `visitIds` search param).
Each visit gets its own mount of the shared `SessionNoteEditorBody.tsx`
(the form/autosave logic extracted out of `SessionNoteEditorPage.tsx` into
`useSessionNoteEditor.ts` so the two flows share one implementation),
keyed on visit id so switching visits gets a clean hook instance rather
than carrying over the previous visit's state. "Save & Next"/"Save draft &
Next" advance the queue (labeled "…& Finish" on the last visit); "Skip"
advances without saving; "Prev" revisits an earlier note in the queue
(read-only once completed, unless reopened). Nothing about the queue is durable session
state — every note that reaches draft or completed is saved immediately
via the same path the single editor uses, so leaving mid-queue just means
the remaining visits are still `needsNote` and reappear next time the
queue is recomputed. If another tab/device completes a queued visit's note
concurrently, the batch page auto-skips it with an inline notice rather
than erroring. "View session log"/"Insurer packet" links live in the same
section, resolved against the patient's active enrollment
(`patientModuleEnrollments.getActive`) rather than "whichever episode's
note was most recently touched" — the latter could point at a stale,
non-active episode for a patient with more than one enrollment over time.

**`/notes/$noteId` is mode-dispatched**, the first route in this app whose
rendered component depends on loaded data rather than the URL shape alone
(`NoteEditorDispatch.tsx`) — renders the heavy or light editor based on the
note's own `noteMode`, defaulting a legacy `null` value to the Assessment editor (never to
session — the reverse default would run a real Core Assessment through the
light editor's shallow-merge upcast and let autosave overwrite it with a
blank session payload). `/notes/$noteId/print` similarly guards against
rendering a session note as a blank Core Assessment: session notes print
only from the session log below, never individually.

**Multi-visit session log** (`SessionLogPrintPage.tsx`,
`/patients/$patientId/session-log/$enrollmentId`) — one enrollment's
completed session notes as a compact trend grid (date/therapist/pain/
assessment/plan/treatments, one row per session), narrative blocks for
sessions with a one-liner, and a single certifying attestation (clinic
signature + every treating therapist deduped by id — there is no
per-therapist signature field in the data model, only a clinic-level one).

**Insurer packet** (`InsurerPacketPage.tsx`,
`/patients/$patientId/insurer-packet/$enrollmentId`) — composes the most
recent completed heavy note, the session log, and whichever invoice(s)
already cover the episode's visits (read exactly as issued via the existing
`visitId → visits.invoiceId → invoice` join, no schema/RPC change) in one
print job, generated fresh, never stored. A visit with no invoice yet is
called out rather than silently omitted. Writing *new* clinical fields
(diagnosis, referring physician) onto an invoice would need schema/RPC
changes and stays out of scope here — deferred to whenever the billing
rebuild touches `issue_invoice()` for other reasons.

**Migration:** `consultation_notes.note_mode`'s CHECK constraint was widened
to allow `'session'` (`20260827000001_allow_session_note_mode.sql`) — a
**deploy-ordering requirement, not just a schema change**: a CHECK
violation is a permanent sync failure (`src/sync/status.ts`), and
`src/sync/engine.ts`'s handling for a permanent failure on an unsynced row
is to delete it locally (`revertToServerTruth`). The migration must be live
in Supabase before any deployed client can write `noteMode: 'session'`, or
the first session note a therapist writes is silently destroyed rather than
queued with a visible error.

**Clinical notes are never reverted (2026-11-29).** `consultation_notes` is
exempt from `revertToServerTruth` on a permanent failure
(`KEEP_LOCAL_ON_PERMANENT_FAILURE` in `src/sync/engine.ts`): a rejected note
save — typically RLS `42501` because the note is filed under a colleague and
`consultation_notes_update` only lets the note's own therapist or an admin
update it — keeps the clinician's local text and its outbox entry with the
error, and is retried every sync cycle, so it syncs once an admin fixes the
note's therapist. (Before this, the local row was overwritten by the older
server copy, and since an outbox entry stores no payload, the typed text was
lost.) Every other table keeps the revert, and the refused version is kept on
the outbox entry (`mine`) so its text can be copied (see "Refused changes" in §1 of Key Design Patterns).

**Removed from a clinic (2026-12-31).** Each sync compares the clinics on the device with the person's memberships. A clinic
missing from the list is cleared only after `is_clinic_member` answers false for a sign-in the server accepts
(`src/sync/lostClinic.ts`). Unsent changes become notices holding what was typed; new records are queued again if the
person is added back. A device that never connects again can't be cleared.

**Two people, one visit or patient (2026-12-31).** Before a push, waiting edits are compared with the server's row and the
row from before the edit (`src/sync/mergeWaiting.ts`, rules in `src/domain/mergeEdits.ts`). Different things are merged;
service and amount count as one thing. Where both changed the same thing the saved version stays and the other becomes a
notice (`edited_elsewhere`) with both shown. A home program is checked for changes before it is saved, in the same spirit.

**Recorded money (2026-12-31, migration 20270212100000).** Everyone who may collect can add a payment; a recorded one changes
only through the correction functions. A direct change by anyone but an admin or the front desk is kept out without an
error. Settlements are read by admins and managers only. The server renumbers a package session that clashes.

---

#### Who a document names and who signs it (2026-11-26)

One rule module, `src/domain/documentIdentity.ts`; every print page asks it instead of reading the columns (design
pattern: never read `registration_no` / `signature_path` / `signatory_name` directly on a print page).

- **Registration number** (`clinics.registration_print`, every document): *therapist* (default) — each therapist's own
  number with their name; *clinic* — the clinic's number in its place (falls back to the therapist's if the clinic left
  it empty); *both* — the clinic's number under the letterhead (`PrintLetterhead registrationNo`) and the therapist's in
  the signature block. `printedRegistrationNo(clinic, therapist)` → `{ letterhead?, signature? }`.
- **Signature** (`printedSignature(clinic, therapist, kind)`): *clinical* (Assessments and notes, incl. the insurer
  packet's note) — always the treating therapist: their own signature image, name with qualification, and
  "designation · Reg. No." — or a blank line; never the clinic's signature. *bill* (invoices, advance receipts) — the
  clinic's authorised signatory, unless `clinics.invoice_signatory = 'partners'` and the bill's single therapist is a
  clinic admin with their own signature (`useIsClinicAdmin` asks the server; offline counts as no). *sessionLog* — the
  clinic signatory.
- **No signature on file** (`NoSignatureHint`, 2026-12-25): when the treating therapist has no signature image, the finished assessment, session note, sports report and patient summary say so under the blank line and point to My account. On screen only (`print:hidden`); paper keeps the plain blank line.
- **Therapist signatures** are uploaded only by the therapist (My account) through `therapistSignatureService`, straight
  to the server; an admin can remove one. Enforced in the database too (`guard_therapists_self_update`).
- **GSTIN** never prints on clinical documents (`PrintLetterhead hideGst`): the note print passes it; bills do not.

#### Shared Assessment rules: safety alerts and pinned measures (2026-11-26)

- `src/domain/assessment/safetyAlerts.ts` — `safetyAlerts(p)` is the one list of what a reader must not miss
  (precaution — reading `treatment.loadManagement.restrictions` and legacy `impression.precautions` deduplicated,
  allergy without NKDA, blood thinner, implant, pregnancy, positive red flags by their short name), and
  `redFlagStatus(p)` says where red-flag screening stands (positive / clear / incomplete / not recorded / not
  screened — "clear" only when every flag that applies to the note is answered No). The printed summary,
  the Visit Snapshot, and the editor header (first alert, a positive red flag first, then +N) use them (design
  pattern: never rebuild this list on a screen).
- `src/domain/assessment/pins.ts` — pin ids (`makePinId`, `pinSlug`, moved from the editor catalogs) and
  `pinnedMeasures(p)`: each pinned finding by name with today's values ("Knee flexion — R 110°* · L 135°"); a pin
  whose finding was removed keeps its name.
- `src/domain/assessment/treatmentCatalog.ts` (2026-11-26) — the one treatment list for "Treatment today": each
  entry's `full` name is what is saved in `interventionDosage[].type` and printed (never rename one: old notes, the
  duplicate check and "Same as last time" match on it); `short` is the pill label only. Includes SWD (shortwave
  diathermy) and "Traction / spinal decompression" (replaces "Spinal Decompression"; old notes keep their text).
  Rules: `treatmentRows` (Manual and Exercise default to 4 pills; Modality defaults to 6 pills —
  `Heat/ice, Laser, Shockwave, TENS, IFC, Ultrasound` — via `ROW_SIZE_BY_CATEGORY`; the Neuro lens, else Cardio,
  swaps only the Exercise row; a full row of the therapist's habits replaces the defaults, shown in fixed list order),
  `moreTreatments` (the rest of a category, never what the row shows — Modality `+ more` includes SWD, Traction,
  NMES, Pneumatic compression, plus newer modalities: Matrix Rhythm Therapy (MRT), PEMF, TECAR, Infrared (IR),
  Microcurrent, Theragun, Hydrotherapy), `searchTreatments` (names plus clinic shorthand such as IFT, mob, KT, MET,
  mrt, pemf, tecar, ir, mens, theragun, hydro, photobiomodulation, cold laser; offers a typed add when nothing matches
  exactly), `usualTreatments` (the therapist's top N per category from their latest 50 assessments, counted once per
  note, only after 10 notes; read from notes on the device, no column), `sameAsLastTime` (the previous assessment's
  treatments not yet added, dose copied, response cleared). Picker UI (P3 slice 11, `InterventionSection.tsx`): a search / add bar (results show the
  category or "Added"; no exact match offers "Add "<text>" as Manual · Modality · Exercise"; Enter picks the first
  result, Escape clears), the three rows with "+ N more" drawers, "Your usual" / "Neuro lens" / "Cardio lens" under
  the row label, "Same as last time (N)" with Undo on a re-assessment, the selected list with full names and a
  "typed" tag for custom treatments, and "Or write today's treatment" — the Treatment notes box shown open while
  nothing is added, folded behind "+ Notes" after the first pill. `useAssessmentEditor` loads `usual` from the
  therapist's own non-session notes on the device (rows fall back to the defaults if that fails). The old quick chip
  cloud, three drawers and three "+ Other treatment" boxes are gone.
- `src/domain/assessment/treatmentDose.ts` (2026-11-26) — dose rules, payload fields in `assessment_payload` JSON
  only (no migration): `interventionDosage[].exercises[]` (`name, sets, reps, hold` seconds, `load, region, side`;
  an older note's single `exercise / sets / reps / load` reads as one line via `exerciseLines`), `region` + `side`
  (`'R' | 'L' | 'Both'`) per treatment and per exercise — where it was applied, which may differ from the
  complaint; unset = the main complaint's region (`mainTreatmentPlace`); a region key, `General`, or typed text on
  older notes — and `treatment.categoryResponse` (Better / Same / Worse per category; `session.response` stays the
  whole visit; older per-treatment responses count when they agree, `categoryResponse()`). Treatments are always
  grouped by category, never by region; the print names regions only when some picked region differs from the main
  one (`treatmentRegionsDiffer`), and then on every item. Also: `treatmentRegionOptions` (note's regions first, then
  the rest head to foot, then General), `startsOnGeneral` (cardio, gait, transfers), `DURATION_PRESETS` (5–20 min),
  `MODALITY_SETTINGS` + `toggleSetting` (tap-to-fill settings that write into the optional typed Parameters text:
  Heat/ice, Laser [Low-level / High-intensity (HILT)], Shockwave, TENS, IFC [Beat only], Ultrasound [Mode first,
  Frequency folded], SWD [Mode first, Dose folded], Traction [Area first, Mode folded], TECAR [Capacitive / Resistive],
  plus typed hints for PEMF and MRT; every modality card keeps dosing simple — Duration, Target / area, and one optional
  "Settings (optional)" line with only `groups[0]` shown inline and further groups behind `+ more settings`, auto-opened
  when a folded group already has a value; nothing is required), `asksContraindicationCheck` (every
  modality, Manipulation, Dry needling, and Joint mobilisation with HVT (thrust)). The settings print on the clinical note when entered. Editor UI (P3 slice
  12): a Better / Same / Worse beside each category heading in "Added today" (the per-treatment response is gone;
  older notes' responses are kept and read through `categoryResponse`); "Response to treatment (whole visit)"; a
  region button on every treatment and exercise line (main region shown when unset, note's regions first, "Other
  region…", General, R / L / Both for limbs); exercise treatments hold several lines (name, sets, reps, hold, load,
  region) with "+ Exercise", name suggestions from this note's and the last assessment's home exercises and the
  clinic's cached exercise library (HEP permission only), and "+ Home", which copies a line into Plan's home
  exercises (a copy, not a link; then "✓ In home exercises"); an older single exercise converts to a line on first
  edit; duration presets; modality setting buttons that write into Parameters; "Contraindications checked" with
  the patient's safety alerts beside it. **Activity limits & precautions (2026-12-08):** Impression no longer offers
  `+ Precautions` as a new field, and Load management drops `Lift cap` (`liftCap`) for new notes; both fold into
  Intervention → Load management's single free-text line **"Restrictions & precautions"** (`loadManagement.restrictions`).
  Existing notes with `impression.precautions` or `loadManagement.liftCap` keep their text readable and printed,
  `clinicalPicture` still reads both, `patientSummary` (`donts`) and `safetyAlerts` read `loadManagement.restrictions`
  (plus legacy `impression.precautions`), and Load management carry-forward (`load-management-last`) falls back to a
  previous note's `impression.precautions` into `restrictions` when `loadManagement.restrictions` is absent.
  **Limits & precautions band (2026-12-08):** Load management sits as a fourth band (**Limits & precautions**) directly
  after Therapeutic exercise, always visible on editable notes (two-column region defaults + full-width `Restrictions &
  precautions`, with `+ All load fields` on the band's title row; read-only notes show only filled values). The teal
  divider sits between bands only (never under a band's own pills); the HEP footer has its own thin top divider below
  `+ Add another type`; `HomeProgramNoteLine` shows one action (`Edit` when current, quiet `Open` when ended); and
  `Response & load` uses the label `Visit response`. **Details toggle, dropdown & Import (2026-12-08):** Treatment
  rows use **Details ▾ / Hide ▴** instead of `+ dose / − dose` and auto-open when added via a pill or search;
  `ExerciseNameTypeahead` floats its suggestion list as an `absolute` overlay so the exercise card's number badge
  and dose row never shift; `ImportExercisesButton` offers three tabs (**Current program**, **Templates**, and
  searchable **Exercise library**, defaulting to Templates/Library when the patient has no current program).

#### Assessment editor layout (2026-11-27)

Owner decisions: each section is its own card (`SectionShell`) on the page, spaced apart — no single sheet; the open
section's header stays pinned under the assessment bar while you scroll inside it (the bar's live height is kept in
`--assess-bar-h`); three heading levels — section title 18 px with a larger number badge, `Block` headings in small
capitals for groups of fields inside a section, field labels (`FieldLabel`) in medium weight; `FieldLabel` hints are
no longer shown (examples go in placeholders); every "+" reveal (`InlinePlusToggle`) is plain teal text with its
count ("+ Notes · 1"), never a pill; the section strip keeps the filled current section and content dots and adds
"n of 7" beside it (phones keep "n/7 recorded"). Not adopted: a one-section-at-a-time layout or a second side menu
(the body chart uses the side), and collapsing answered choices to "Knee · Change". Sections move onto `Block` in P3
slices 13–15 (Chief complaint gets Problem & region · Symptoms & onset · Pain · More; History stays unblocked; no boxes inside a section card).

Final look — "Labels" (owner, 2026-11-27; mockup https://claude.ai/code/artifact/f40ed938-5d05-4bf2-9dea-43328b5e9104):
section headers on a very light teal (`--teal-mist`) with the title in dark teal, one shade deeper on hover and while
pressed; blocks separated by a 2 px soft-teal line and space (`Block`); questions as `FieldRow` — question in a 120 px
left column with answers on the right from iPad portrait (744 px) up, question above answers on phones, 1 px pale line
between questions; used for single-row questions only (wide compound layouts keep a stacked label). Single-choice
groups end where their options end. Phones: sections edge to edge, no pinned section header, the app header hidden
in note editors (`shouldShowPhoneAppHeader`; each editor has its own back bar), 0–10 pain on one line, white dot on
the active strip pill. Rejected: tiles, rails, gutter titles, quiet (borderless) pills, collapsing answered choices.

Space rules (owner, 2026-11-27): single-row questions use `FieldRow` (question left from iPad up, above on phones);
full width only for wide compound fields (side-by-side text boxes, treatment / exercise lists, History timeline);
8 px around each question row with a 1 px pale line, 20 px above a block title and 8 px below it, 12 px between plain
stacked fields, 6 px between a stacked question and its answers and between pills. Small "+" actions sit in the
question's label row (`FieldLabel` / `FieldRow` `action`, compact `revealChipSmCls`), e.g. "+ Another activity",
"+ Best & worst". Text boxes start at one line and grow. Every "+" reveal is a pale-teal chip (`InlinePlusToggle`,
`revealChipCls`). `Block` takes an optional `subtitle` shown beside the title.

Sections on the Labels layout (P3 slices 13–15): Chief complaint (Problem & region · Symptoms & onset · Pain · More),
History (no blocks), Safety (Red flags · Precautions), Objective (one Block per exam card, suggestions first, R / L in
plain columns, More last — Clinical hint rows come from `hintItems()`, hiding unbuilt P4 module hints until they ship,
with view-only dismissal and a tap-to-open link for Neurological screen; the FM hint fires for "More than one segment involved" — a secondary complaint, a past pain episode in another region, or a past surgery / injury in another region still marked Residual issues or Still symptomatic — or for "Adherent scar recorded", from a History surgery / injury row's Adherent scar tick or an Observation scar graded Adherent / Tethered (`intakeSignals`, 2026-12-22)), Impression (Working impression · Precautions · Reasoning), Treatment (Treatment today ·
Added today · Response & load · Notes) and Plan (Goals · Schedule · Home exercises · More). No boxes inside a section;
alert strips (risk, taping caution, red flags) stay as messages.

Side choices (`sideOptionsFor(region, current)` in `catalogs.ts`, owner 2026-11-27): Left / Right / Bilateral / N/A
everywhere, plus **Central** for Cervical, Thoracic and Lumbar Spine (central vs one-sided neck and back pain; stored
as `side: 'Central'`, prose "central lumbar spine", never "central-sided"). A recorded side is always offered even if
the region changes. Side is shown for every region (SI joint, facial palsy, trigeminal pain and headache are often
one-sided). In Chief complaint, Presenting problem and Most limited activity sit side by side with equal label and
box heights; "+ Another activity" sits under the box.

History dates (`src/domain/assessment/partialDate.ts`, owner 2026-11-27): stored as `YYYY`, `YYYY-MM` or
`YYYY-MM-DD` (unchanged). The picker is one line — Year, "≈ N yrs ago" linked both ways, a Month list, a Day box
limited to the month's days — counting from the clinic's date, refusing dates after today or before 1900. No recent-
year or month pills, no age-at-the-time readout. UI in P3 slice 13.

Re-assessment carry-forward of the Chief complaint (`src/domain/assessment/carryForward.ts`, owner 2026-11-27): a
new note in an ongoing episode (`noteMode` follow-up) starts with the last completed assessment's complaint copied in
by `carryChiefComplaint` — except every pain score (now, best, worst, and each secondary complaint's) and course (`trend`), asked fresh every visit, last time's scores shown muted beside them;
"Since" is recomputed from the surgery / injury date when it was derived from one, else kept. The payload records
`chiefComplaintCarried: { from, confirmed }` (JSON only, like `historyCarried`). The editor shows it as last time's
summary with "Still the same" and "Edit" (P3 slice 13, built). Red flags are never carried.

**Red flags and precautions across the note (2026-12-30, no migration).** `isRedFlagActive` asks for every region of the
note (`redFlagRegions`: main and extra areas, secondary complaints, check-up niggles; never where pain radiates to), so a
knee with a low back second asks cauda equina. The form, header (`safetyHeaderState`), Complete reminder and print share
it: green only when every red flag that applies is answered No; the reminder counts the ones left. It applies where
`screening.redFlagScope` is `'all'` (new notes, and drafts when opened); a note completed before keeps its main-region rule
and its print. **Precautions:** `safetyHistory` (`domain/assessment/safetyHistory.ts`) finds the last answer to blood
thinner, implants and pregnancy, each on its own, over completed assessments. A new assessment starts with a Yes for the
first two, marked in `screening.unconfirmed` (date recorded) until "Still the same" or a new answer; a No and pregnancy are
only shown beside the question. The profile's Contraindications read the same history with dates; a draft can add a warning
("from a draft") but never clear one, and a session note clears none.

**Repeated measures keep their date (2026-12-30).** "Repeat last values" stores `measuredOn` (the day it was really
measured) on the session measure, kept after Complete: `readMeasure` never reads it as a new test, the row says "From
dd/mm/yy" and the session print "(from dd/mm/yy)". A changed value, or "Same today", makes it today's own.

Re-assessment carry-forward of **goals** (A1, 2026-12-06): `buildFreshAssessment` on `followup` copies the last completed
assessment's `plan.goals` (every goal with a description, status kept: Met and Dropped ('Discontinued') stay in the payload)
and records `planGoalsCarried: { from, confirmed: false }` (optional, JSON only). Phase, schedule, review date, discharge
reason and next-visit memo are NOT carried. Plan & goals shows a "Goals from last assessment (dd/mm): review each" strip
with Met / Progressing / Dropped pills per goal and **Keep all as is**; any goal edit or pill tap sets `confirmed: true`.
**Focus lenses (C6, 2026-12-06):** `buildFreshAssessment` also carries `previous.lenses` on `followup`, so a Neuro / Cardio
episode does not reset to MSK only. On an **editable re-assessment** whose episode has earlier FM visits
(`editor.earlierFmVisits.length > 0`) the Core | FM switch shows without pressing `+ FM` (`fmShowsAutomatically` in
`src/domain/fm/fmPayload.ts`); initial assessments and read-only notes keep today's manual behaviour. **Remove FM** on that
note stores `fmDismissed: true` (optional payload flag, top level) so FM stays hidden across re-renders and reloads; `+ FM`
or Undo clears it. The old manual **Carry forward N goals** button hides once goals were carried automatically. `clinicalPicture` still lists
only Active / Progressing goals, so session notes keep "Active goals" after a re-assessment.

Chief complaint and History screens (P3 slice 13): Chief complaint is four `Block`s — Problem & region (Presenting
problem beside Most limited activity, region, Side), Symptoms & onset (symptoms, 5-chip onset [Gradual / Injury / Illness / medical / After surgery / Flare-up — both Injury and Illness / medical store `onset: "Sudden"` with optional `suddenCause?: "Injury" | "Medical"`, reusing `mechanism` as "Diagnosis / event" with quick picks and `injuryDate` as "Date"; Medical prints "sudden onset following …" and maps to `trauma: "No"` / `No · medical` in FM Card 1; secondary complaints use the same chips; injury, medical, and surgery onset dates use `PartialDateLine` accepting `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`, deriving approximate `sinceExact.approx = true` (`≈`) relative to `clinicToday` and printing post-op week only for full dates], Since as `DurationInput` number + unit (saved "to" ranges still show) with "First started … ago" on the same line, Course,
systemic line), Pain (only with Pain; NRS with "last: N/10" from the previous assessment beside Pain now, Best and
Worst, Aggravating factors, "+ Non-mechanical triggers" [auto-opens on Headache, Abdomen, Internal lens, or saved values; includes `testable?: true` flags for Deep breathing & Lying flat, plus Stress / Poor sleep / Skipped meals / dehydration / Weather / cold / AC while preserving legacy `Stress or long screen time`; kept strictly separate from FM painful movements], "+ Easing", "+ Pattern & sleep"), More (Track symptoms [1–3 `chiefComplaint.trackedSymptoms?: { id, label, measure: '0-10' | 'per-week', value? }[]`, suggested from triggers, carried as labels/measures on re-assessment, followed every session under Subjective with last value/date/trend in `SessionNotePayload.trackedSymptoms` and printed in assessment, `noteSummary` and the session log's "Session details" line as `previous → value`; a reopened or completed session shows its own saved `previousValue`, never a later session's value], Secondary complaint, Psychosocial, Work & sport [Indian clinic occupations Homemaker / Teaching / Standing / Retail / Business / Athlete / Coach; expanded sports list including Pickleball, Padel, Throwball, Handball, Ultimate Frisbee, Martial arts, CrossFit / HIIT, Powerlifting, Pilates / Calisthenics, Golf, Skating, Trekking, Archery / Shooting, Classical / Folk dance, Esports; multi-select `activities?: string[]` kept in step with legacy `activity` via `activitiesOf` / `withActivities`; optional `sportLevel?: 'Recreational' | 'Competitive'`],
Subjective notes). No bordered or tinted boxes inside a section. On a re-assessment the carried complaint shows as one
line with "From the last assessment, <date>" / "Unchanged since <date>", a "Today" row (Pain now with last value,
Course) that is always shown, "Still the same" until confirmed, and "Edit" / "Done" at any time. History has no blocks
and no box: a plain carried line with "Still the same", and its editors always visible so history can be added at any
visit; dates use the one-line picker.

#### Impression and Visit Snapshot (P3 slice 9, 2026-11-26)

- **Impression:** Irritability and Prognosis carry tones (Low / Favourable moss, Moderate / Guarded amber, High / Poor
  rust; the stored value stays `'Favorable'`, the button reads "Favourable"); the Precautions and Reasoning toggles
  open and close (a count shows when closed with text); Precautions is a growing text box with a read-only "Already
  noted" line from `safetyAlerts` (without the precaution); the Working diagnosis placeholder follows the region and a
  condition template offers "Use as working diagnosis"; Key findings and Observed share one card, positive tests in
  rust. On a re-assessment "Previous: diagnosis · irritability · prognosis" with **Carry forward**, which fills only
  those three fields when empty — never precautions (often time-limited) or reasoning — and Undo reverses it (the
  Undo toast takes a verb: "Carried forward …").
- **"last:" lines (A2, 2026-12-06):** on a re-assessment, under an EMPTY Working diagnosis and an empty Precautions
  field, Impression shows `last (dd/mm): <text>  [Keep]` from `FreshAssessment.previous` / `previousDate` (nothing is
  copied into the payload). **Keep** writes the text in and the line hides (as it does once the field has text, when there
  was no previous value, or on read-only notes). The precautions line uses the amber warning tokens and is offered even
  while the Precautions toggle is closed (Keep opens it).
- **Re-test from last assessment (C7, 2026-12-06):** on an editable follow-up, Objective shows a "From last assessment (dd/mm)" strip
  (`ObjectiveRetestStrip`, items from `retestItems()` in `src/domain/assessment/retest.ts`) offering the ROM movements, strength
  groups and special tests that HAD data last time, as `+ Add all` and one chip each (hidden once added or already present with
  data). Adding creates NAME-ONLY local rows in the Objective cards (the previous value shows as "last: 110°"); nothing is written
  to the payload until a value is entered, so a blank row never prints or counts toward "Objective done". Not offered on initial
  assessments or read-only notes.
- **Visit Snapshot** (`AssessmentRightRail`) computes nothing itself: a positive red flag first (rust, short name and
  action), Active precautions from `safetyAlerts`, the working impression with prognosis, key findings (positive tests
  in rust), pinned measures by name with today's values (`pinnedMeasures`), the first goal with "+N more goals" and the
  next review as "9 Dec 2026", then the red-flag status (clear / incomplete / not recorded from `redFlagStatus`).

#### Intervention and Plan & goals (P3 slice 10, 2026-11-26)

- **Intervention:** "+ Notes" opens a growing Treatment notes box (`treatment.notes`, printed); each "+ more" category
  has "+ Other treatment" (free text becomes a treatment row; blank and duplicates ignored).
- **Advice given** (`treatment.adviceGiven`, 2026-12-25; no migration): its own box in Intervention, under Response & load, for what the patient was told to do or avoid. It prints as its own "Advice given" line under Treatment today. Treatment notes are unchanged, and advice typed there earlier stays there. It is not carried over from the last visit.
- **Plan & goals:** only one Goal 1 editor (the quick box hides while Goal detail is open); the digital Home Program
  doorway (`HomeProgramNoteLine`) sits under the Intervention treatments and reads or writes nothing in the note; the exercise-name boxes in Intervention suggest the clinic's library exercises as you type (`ExerciseNameTypeahead`, library read from the offline cache by `ClinicExerciseLibraryLoader`, HEP-access roles only); picking one fills sets, reps and hold from the exercise's saved dose (`domain/assessment/libraryDose.ts`: a timed exercise's duration becomes the hold) and the library id (`exerciseId`), only into fields still empty so typed numbers stay, and editing the name afterwards drops the library id; **Home exercises live on the Intervention exercise lines (2026-12-07):** Intervention is organised as three self-contained category bands — **Manual therapy**, **Modalities**, and **Therapeutic exercise** — each showing its title + category response on Row 1, its pills on Row 2, and its added doses directly below (no separate "Added today" block; the Exercise band also offers a quiet **+ Add another type** inline picker at the bottom for long lists). **Joint mobilisation** adds an optional **Technique** chip row (`Maitland`, `Mulligan (MWM)`, `SNAG`, `Kaltenborn`, `HVT (thrust)`, `Other`, stored on `InterventionDoseV14.technique`), shows Grade I–V only for Maitland / empty / existing grades, asks **Contraindications checked** for `HVT (thrust)`, and includes a **Technique / glide** (`parameters`) field; opened Manual and Modality dose blocks render in soft cards with 14px inputs, compact duration boxes, and a consistent **Target / area** label. Each exercise renders as its own card (`ExerciseCard.tsx`, numbered badge, Name + **Add to HEP** + ✕ header, compact fixed-width Sets/Reps/Hold/Load row with quiet Quick fill presets below, teal left edge and an "At home" divider when marked, and a static pill on read-only notes) — tapping **Add to HEP** marks it (`home: {}`; nothing is copied) and shows, under the line, the daily / twice-a-day / every-other-day / as-needed choice (EOD and PRN show their full names on hover and when selected), a cue, and behind "+ Progression" a progression note; one "What may get in the way at home" box (`hep.adherenceBarrier`) appears under the exercise list once any line is marked. A marked line reads **✓ In program** when the patient's current program already holds that exercise (same library id or name), otherwise **✓ For HEP**; a dose changed on the line is not pushed to the program (edit it in the HEP module). The Plan section has no Home exercises list; home exercises live on the Intervention lines only (`homeExercises(payload)` reads marked Intervention lines only and de-duplicates across treatment types). Under the exercise lists, **Review and save to HEP** (`CreateHomeProgramButton`, shown when a line is marked) opens the usual program sheet with the marked exercises, and **Import exercises** (`ImportExercisesButton`) brings exercises from the patient's current program (arrive marked) or a template (arrive unmarked) through a tick-list, filing each under a treatment by its library phase (`TREATMENT_FOR_PHASE`: mobility, warm-up, cool-down → ROM exercises; stretching → Stretching; activation → Motor control/stabilization; balance → Proprioception/balance training; the rest → Strengthening (general)), skipping what is already listed. The printed exercise row reads "Exercises (in clinic and/or home program)". Intervention treatments and exercise lines no longer show a region chip (2026-12-07; a region stored on an older note still prints, it is just not shown or editable in the editor). **Review and save to HEP** (`CreateHomeProgramButton`, `hepProgramMapping.ts`; online, exercise-access roles; also shown on a locked note, where it saves no library ids) turns the marked exercise lines into the patient's digital home program through the normal program sheet, so the therapist reviews and saves there (plan caps, PIN hand-over and the offline message come from the sheet): lines that are library exercises (their `exerciseId`, or an exact typed name or other name) keep the library's instructions, pictures and type with the line's own sets, reps, hold and daily / twice-a-day frequency laid over the defaults, and the cue, load and every-other-day / as-needed go into the item's special instruction; a typed line that is not in the library is listed first and left out unless the therapist taps **Add to library** (the exercise form opens with the name filled in, and the saved exercise joins the program); a patient with a current program gets the exercises added to it (any already on it are skipped), otherwise a new program starts on the visit's date; after saving, matched lines get their `exerciseId` written back when the note is editable. `ProgramSheet` takes an optional `addItems` list for this. On a re-assessment a
  read-only "Last plan's memo: …" and **Carry forward N goals** (copied as Active after typed goals, Undo reverses it);
  schedule presets — visits 1× / 2× / 3× / 5× a week, duration 2 / 4 / 6 / 8 weeks, next review +1 / +2 / +4 weeks from
  the later of the visit date and today (a note written days after the visit never offers a date that has passed), plus
  an **End of plan** chip when a duration is set. The "Other" number box beside the visits / duration chips shows a value
  only when it is not a preset and commits only whole numbers within 1–14 (visits) and 1–104 (weeks); "≈ N visits over W weeks" shows under Duration; a chosen review date in the past shows
  "This date has already passed."; the fast-goal label is "Goal". The Strength card lets the muscle name wrap (full name
  in `title`) and gives single-value (spine) rows a spacer as wide as the R / L badge, so grade buttons line up across rows.

#### Printed Assessment (P5)

`src/domain/assessment/printModel.ts` — `assessmentPrintModel(payload, { noteId })` is the single source of what a
v1.4 Assessment prints: title ("Initial Assessment" / "Re-assessment") and a reference from the note id
(`A-` + first 6 characters; notes have no stored number), a summary (diagnosis, irritability / prognosis, reasoning,
safety pills — precaution, allergy, blood thinner, implant, pregnancy, positive red flags by their short name — the
condition template, and examination key findings in plain words, rust only for positive tests), then Chief complaint
(lead sentence without a "Presenting problem:" label + Pain / Aggravating / Most limited activity / Associated / Secondary /
Psychosocial rows), History & safety (labelled rows — past surgeries / injuries / pain episodes newest first, medical
conditions, medications, allergies in bold, family history, lifestyle, safety — plus a positive red flag as a callout,
or "No red flags"; split from the writer via `historyParts`), Objective (an exam table grouped by region with R / L / Difference / Notes — painful values marked, the worse
side flagged, midline tests as one value — then labelled rows for observation & palpation, special tests one line per
region, joint mobility, muscle length, neurodynamics, functional tests, movement faults under their task, exam notes),
Treatment today and Plan & goals (schedule, numbered goals, home program, progress criteria, education). Phrases come
from the sentence writers' named parts (`chiefComplaintParts`, `safetyParts`), so print and the folded sentences
cannot drift; a section with the therapist's edited wording (`narrativeOverrides`) prints that text instead of its
generated rows. Approved design: `Clinical-Note/mockups/assessment-print.html`.

**Visit Summary for the patient** (`domain/assessment/patientSummary.ts`, `features/patients/PatientSummaryPrintPage.tsx`, route `/patients/$patientId/notes/$noteId/summary`): a one-page handout from a v1.4 assessment, opened from **Patient summary** in the editor's top bar or ⋯ menu and from the "Assessment completed" banner (therapists and admins with note printing). Blocks, in order and with these exact headings: **Findings** (the working diagnosis, in plain words, editable), **Goals** (active goals, short-term first, with target dates), **Exercises** (the assessment's home exercises: one library picture each — the End position for stills, the still frame for GIFs — when the line's `exerciseId`, or else its typed name matched exactly to a library title or other name, finds a library exercise with a picture; every other exercise, and any picture that cannot load or is offline, prints as a text line with sets × reps, hold, load and frequency), **Do's and Don'ts** (Do's = the plan's education items, Don'ts = the Impression precautions), **Treatment Plan** (visits a week × weeks, next review date, and the next-visit memo only when ticked) and **When to Contact the Clinic** (one default line plus the clinic phone). Empty or hidden blocks are left out. It never prints red-flag answers, psychosocial notes, scores, the differential or fees. The therapist can reword any block, hide it, drop single exercises and tick the memo from an **Edit text** panel; those edits go to `consultation_notes.patient_summary`, not the clinical payload, so they save on a completed note. Print waits for the pictures (a broken one is dropped after 5 s). Letterhead and the treating therapist's own signature as on the assessment print; English only. **Printed with the home program (2026-12-07):** when the patient has a current program with exercises (online, exercise-access roles), an **Include home program** tick (on by default) prints the program sheet (`ProgramPrintBody`: clinic, patient, title, link/QR, step-by-step exercises with pictures; the PIN is not printed) on a new page after the summary, and the summary's Exercises block shrinks to one pointer line (`EXERCISES_IN_PROGRAM_TEXT`; `buildPatientSummary(..., { exercisesInProgram })`). An amber note names marked assessment exercises not yet on the program ("Review and save to HEP"). Unticked, offline or without a program, the summary prints alone with its own exercise list. `ProgramPrintBody` and `loadProgramPrintAssets` (`features/hep/ProgramPrintBody.tsx`) are shared with the standalone `PrintSheet`, whose print CSS now sets `@page{margin:0}` and pads the sheet itself.

`src/features/patients/assessment/print/AssessmentPrintDocument.tsx` lays the model out (it computes no clinical text):
a 6 px teal band, the shared letterhead (`hideGst`, the clinic registration number when `registration_print = 'both'`),
a title line ("INITIAL ASSESSMENT (Ref. A-…)", a DRAFT badge on drafts, the date in the clinic's time zone), a patient
strip (Patient, Age / sex, Patient ID, Referred by — "—" when none is recorded — and Therapist), the summary card (always shown beside the body map; "Not recorded" when there is no working impression; labelled
Safety and Key findings rows) beside a read-only body map (`PrintBodyMap.tsx`: `chartLayers` fills and history patterns, a legend of only what is drawn,
nothing when unmarked), the sections (the exam table drops its Notes column when no row has a note), and the treating
therapist's signature block. Page breaks keep table rows whole, keep a region bar with its first row, and never leave
the signature alone at the top of a page (the last rows move with it). `NotePrintPage` routes every v1.4
note here and always prints it on A4 (the A4 / A5 picker is hidden); `@page` rules add a running header from page 2
and "Page N of M" with the clinic contact in the footer (Chrome; Safari prints without them). Safari on iPad and iPhone also lays the sheet out narrower than A4, so the printed sheet keeps a 180 mm minimum width (with the page rules) and Safari scales it down to fit. Inside the insurer packet
the same document prints without its own `@page` rules. The interim `AssessmentPrintBody` is removed.

Print review fixes (2026-11-27): the pain-modifier row is labelled by what was filled — "Aggravating", "Easing", or
"Aggravating / easing" with "Aggravated by … · eased by …"; a muscle with both a dynamometer reading and a shown manual
grade gets two table rows (dynamometer, manual grade); Observation and Palpation are separate rows (`findingsParts`) and
texture words read "tissue thickened and fibrotic"; a special test whose name belongs to one region only prints under
that region even if recorded while another region was open, a shared name ("Anterior drawer") keeps its recorded
region, and an unplaced test uses the main region only when the note involves one region (otherwise no region
heading); the neuro screen prints as Dermatomes / Myotomes / Reflexes rows ("C6 R reduced, L normal"), abnormal values
in rust; pain recorded with no value prints "Painful" (rust, no asterisk); the footnote adds "or a grade under 5/5".

**Objective findings: location and Posture (2026-12-09, Part 1 of `observation-location-and-posture`; domain only, no UI yet, no migration).** All fields are optional and live in the note's JSON (`payload.ts`):
- **Location shape.** An `objective.observation` or `palpation` item may carry `where: { region?, side?: 'R'|'L'|'Both', site? }` (`FindingWhereV14`), palpation `severity` ('I'..'IV', tenderness grade per site) and `other: true` (a typed "+ Other…" entry; `finding` holds the typed text). `site` is a muscle (Muscle bulk, Trigger points, Spasm), a structure (Tenderness, Effusion, Warmth, Crepitus) or a local deformity name (`{ finding: 'Deformity', where: { site: 'Dinner fork' } }`). Palpation `site[]` is legacy: read, never written. Stored finding names do not change (`'Pitting edema'`, `'Bruising'`…). **One entry per place:** the same finding at different places makes separate entries (key = finding + region + side + site).
- **Posture object.** `objective.posture` (`PostureV14`): `normal`, `seen` (Standing / Sitting), `findings[{ item, side?, sub?, other? }]`, `measures` (leg length true / apparent / `legShortSide`, FPI, navicular drop, Q-angle, scapular distance, CVA) and `relevant`. Old posture items stored as ungraded `observation` entries still read as posture (`isPostureObservation`), but an item with `where` or `other` never does.
- **Catalogs** (`domain/assessment/objectiveFindings.ts`, re-exported by `objectiveCatalogs.ts`): `MUSCLES_BY_REGION`, `STRUCTURES_BY_REGION`, `LOCAL_DEFORMITY_BY_REGION`, grouped `POSTURE_ITEMS` with `POSTURE_GROUPS_FIRST` (region-first groups). The old `DEFORMITY_BY_REGION` stays for old notes. `wastingOutsideComplaint(payload)` lists atrophy entries outside the main, area-derived and secondary complaint regions (the Neuro-screen hint).
- **Sentence rules** (`sentences/located.ts`; `objective.ts`, `printModel.ts`, Impression call it). An entry without `where`/`other` goes through the old words unchanged. Located entries are grouped by finding, worst grade first (marked → mild, IV → I), then side (R, L, Both), then catalog order. **Print** puts the side on every entry and grades in brackets ("Effusion R wrist (mild)", "Atrophy: R thenar (marked); R deltoid, R upper trapezius (mild)", "Tenderness: R anatomical snuffbox (grade II), R upper trapezius", "Diffuse tenderness"); typed "Other…" text goes last in its row. A **Posture** row prints only when there is content: "Standing: within normal limits except forward head, R shoulder elevated; typed text. Scapular distance R 11 cm, L 9 cm; CVA 48°. Leg length: R shorter by 1.2 cm" (one decimal; "R leg shorter" when only `legShortSide`). **Fold** (`objectiveSentence`, also used for print's sentence) has no grades, groups conditions by place ("R wrist effusion, erythema, dinner-fork deformity"), says a shared side once ("atrophy R thenar, deltoid"), caps each finding at 3 places then "+N more", shortens names ("thenar", "snuffbox") and lists posture findings only (no measures, no typed text). **Impression "Observed"** shows posture only when `posture.relevant` (old observation posture items as before), then "wasting outside complaint region (R deltoid, upper trapezius)", then movement faults (`impressionObservedLine`).
- **Locating findings in the editor** (`LocatedFindings.tsx`, `locatedEntries.ts`). Observation and Palpation are chip rows (Effusion, Muscle bulk, Edema, Skin colour, Scar, Deformity, Incision / girth…; Tenderness, Trigger points, Spasm, Warmth, Crepitus, Texture; + Other… on each). A chip opens one picker: region (only the examined regions, or Other ▾ for all), side (default from the complaint), grade, then muscle or structure chips; each tap adds one entry for that place (tap again to remove; a different grade updates it), and entries show as one group per finding ("Atrophy: R thenar · marked, R deltoid · mild"). A limb-muscle token offers **Measure girth** (opens the Swelling & incision block) and wasting outside the complaint regions shows one **Open neuro screen** hint. Entries from older notes (no `where`) show as tokens too and stay in their stored shape. The old "Recorded:" line is gone; the Posture / alignment pill stays until the Posture row replaces it.
- **Last visit carry-forward** (`ObjectiveCarryStrip.tsx`). On a re-assessment (`noteMode: 'followup'`) with an earlier completed assessment that recorded observation, palpation or posture, the Observation & palpation block starts with "Last (dd/mm): …" and **Keep all** / **Pick**. It copies the findings not already present (same place = same entry) and posture only when empty; it disappears once this note has any observation, palpation or posture of its own.
- **Posture row** (`PostureRow.tsx`, `objective.posture`). A `Posture` row after Palpation holds static alignment only: a Normal chip (kept alongside findings; the sentence says "except"), the complaint region's alignment groups first with "+ More" for the rest, a side or choice asked inline for items that need one, "+ Other…" typed findings, a Standing / Sitting control (stored only when changed), a few measures by region (scapular distance, CVA, leg length, FPI-6, navicular drop, Q-angle) and one "Relevant to the complaint" toggle. Older posture items stored in `observation` still show in the row and are moved into `posture.findings` (and removed from `observation`) in the same patch on the first edit; notes never edited keep printing from the old place. Movement lives only in Functional screening, which gained the Shoulder task "Scapular control (arm raise)" (Dyskinesis I–III, Winging, Early upper-trap elevation); the pectoralis minor muscle-length item is labelled "(table-to-acromion distance)".
- **Deformity** (Observation chip). Local deformities only, listed per region (`LOCAL_DEFORMITY_BY_REGION`: e.g. swan neck, claw hand, Dupuytren, Popeye sign, squared shoulder, genu varum, fixed flexion deformity, hallux valgus, clubfoot); whole-body alignment is the Posture row. An optional **Correctable / Fixed** type is stored in `grade` and printed after the place, e.g. "Swan-neck deformity R wrist (fixed)"; the fold has no grades. On the hand and foot an optional **digit** (`where.digit`: Thumb … Little finger, Great toe … 5th toe) names the finger or toe and prints in place of the region ("R index finger"); a **fixed flexion deformity** at the elbow, hip or knee takes optional `where.degrees` ("L knee 12°"). Both are part of an entry's place (`entryKey`).
- **Editing a token.** Tapping a located token's text (or "Edit" on a bare one) opens an editor under the tokens: side, grade, digit and degrees change that entry in place (`patchEntry`); another entry that lands on the same place is merged away. Older entries with no location are not editable. The Posture row flags implausible measure values (amber box) and states which leg is shorter when both true leg lengths are entered.
- Golden: `GOLDEN_LOCATED_CASE` in `golden/cases.ts`, asserted in `golden/located.golden.test.ts` (kept out of `GOLDEN_CASES`, which mirror the prototype export).
Completed notes never print "Not recorded" — with no diagnosis the card is titled "Clinical summary"; drafts keep
"Working impression / Not recorded", and print "Draft — not finalised" in place of the signature image. Body-map history
hatching prints thicker and never below 0.8 opacity. A section heading keeps its first lines on the same page. The
browser's PDF file name is `notePrintTitle` (`src/domain/notePrintTitle.ts`): "Sulochana - 12314 - Initial Assessment -
27 Nov 2026" (clinic's date; older notes "Initial Evaluation" / "Follow-up" / "Session note").

Print layout (owner, 2026-11-27): the patient strip is neutral grey and only the Working impression card is teal.
The body map floats top right; the card beside it is only as tall as its content (shown when it has content, or on
drafts for "Not recorded"), and the Chief complaint section flows directly under a short card beside the map (its
rows are per-row grids, so they narrow beside the map and widen below it). Exam table: the test name, R, L and
Difference columns are only as wide as their content (R and L together right after the longest name, right-aligned,
no shading; the main complaint side keeps its dot), and the last column (Notes, or an empty filler) takes the spare
width; each region labels "Range of motion" and "Strength" (`ExamRow.kind`) with a line between them.

Print refinements (owner, 2026-11-27; plan reviewed with Gemini): Chief complaint prints Work & sport, systemic notes
after Associated symptoms, and one line per secondary complaint ("Secondary complaints"); several positive red flags
share one callout ("Red flags: …") with the disposition once; a discharge note (`plan.phase` Discharge) is titled
"Discharge Summary" (title, running header, PDF name). Exam table: "• R" (dot before the letter), the method printed
muted after the muscle (`ExamRow.method`), a dynamometer + manual-grade pair shown as one muscle with the second row
"manual grade" only (`pairedWithPrevious`, no line between), R / L weaker in rust when the grade gap is a full grade
or more, notes grouped per side ("R: passive 125°, springy end-feel"), midline values centred, region bars with a teal
left edge, no doubled line above "Strength", a line between the footnote and the rows below. One "Special tests" row
with a line per region (a side is shown on the region heading only when every test in that region has the same side; in the editor, bilateral regions show independent R and L strips per test with no "Both" button and store one `{ test, side, result }` row per tapped side, while spine/central regions keep one strip);
"✓ Screened — no other deficits" is a quiet closing line (`PrintSection.closing`). In lists of
several, treatment and home-exercise names are semibold when detail follows; category responses and goal status are coloured (met moss,
revised amber, discontinued muted); load-management keys semibold; home exercises print "progress:". Free text keeps
its line breaks. Drafts caption the signature line "Unsigned draft".

Who sees what (owner, 2026-11-27): adherence barrier never prints (editor only). Psychosocial notes
print only when the therapist ticks "Include psychosocial notes" on the print toolbar (off by default, not stored;
shown only when the note has them). The print toolbar also has "Include body map" (on by default, shown when there
are marks), and "Condense normal findings" (on by default, not stored): within a region, 2 or more rows that are plainly normal fold into one line under that table — ROM rows reading Full with no method, note, pain or flag ("Full range: …"), and manual-grade strength rows of 5/5 with symmetrical or no side difference ("5/5, symmetrical: …"); a single normal row, a painful or flagged one, or a paired row stays as its own row (`condenseNormalExam`, `printModel.ts`). The insurer packet prints the Assessment with `audience: 'insurer'`: no psychosocial notes, lifestyle,
family history or systemic notes / associated symptoms, and with the patient's resolved referral source
(`resolveReferredBy`). An empty field never prints in any version.

**History: conditions and medicines as tags (2026-12-22, no migration).** `HistoryV14` gains `conditionDetails` (per
condition name: `status` Current / Past, or Active / In remission / Past for Cancer only; `since`, `note`, `treatment`,
`cautions`), `medicationList` (`name`, `status` Current / Past, `period`, `site` for injections, `reason`) and
`treatmentElsewhere` chips (Chemo / radiotherapy, Dialysis, Physio elsewhere, Other). `medicalConditions: string[]` stays the
list of condition names; the old single `medications` line is read through `medicationsOf` (split on commas into Current
entries) and replaced by `medicationList` on the first edit, so old notes open and print unchanged. One module,
`domain/assessment/historyLists.ts`, reads them all (print rows "Medical conditions", "Past medical history", "Medications",
"Past medications", "Ongoing treatment"; the editor is `HistoryConditionsMeds.tsx`: tap a chip or type / paste a medicine to
add a line; each condition and medicine reads as one summary line like the surgery / injury lines — badge, name · status · since, note or reason, cautions — and Edit opens status / since / note below it). **Alerts only highlight, never block** (owner): `conditionCautions`
adds quiet `Condition` pills to `safetyAlerts` only for Active cancer, Osteoporosis, Blood disorder (none of them when
Past) and cautions the therapist ticked (e.g. "Lymphoedema risk"); a cancer in remission, controlled diabetes or any past
condition is plain history, and the old History warning sentences are gone. Adding a blood-thinner medicine (warfarin,
apixaban, …, or the Blood thinner chip) pre-answers Safety → Blood thinner (Yes + the drug) without overwriting an
existing Yes. Routing: an adherent scar ticked on a History surgery / injury row, and an old surgery / injury elsewhere still
marked Residual issues or Still symptomatic, feed the FM hint; ongoing past pain episodes appear in Objective's "Also
assess"; recorded Hypermobility offers the Beighton score hint (until one is entered) and a Neurological condition offers the
neuro screen (`intakeSignals` / `hintItems` in `hints.ts`); activity level now prints with Lifestyle.

Also (owner, 2026-11-27): passive range of motion prints as its own row — paired under the active row ("passive",
muted, no line between), or alone with the movement name when only passive was measured — and Notes keep end-feel
and pain notes only. The treatment response (whole visit and per category) is recorded in the note but never printed.
The exam table leaves a 36 px gap before Difference.

Clinical ergonomics (Slice 4b, owner 2026-11-28): Objective **Joint mobility** uses Kaltenborn `0–6` (`KALTENBORN_GRADES`,
stored as `'0'`–`'6'`, printed as "grade 2 — slight hypomobility"); legacy `I–IV` notes render as a read-only
"Grade X (old scale)" chip with a "Change" button and are never auto-rewritten. A reusable tap-to-open `?` `ScaleKeyButton`
(`scaleKeys.ts`) explains Kaltenborn `0–6`, MRC MMT `0–5`, reflexes `0–4+`, and Maitland `I–V`. Objective shows a compact
"Also assess:" strip (`alsoAssessChips`: up to 3 chips prioritised as secondary complaint → past injury/surgery / ongoing past pain episode ("ongoing past pain", 2026-12-22) →
kinetic-chain neighbours, hidden when empty) alongside a compact region `<select>` under "Another region". Impression
shows up to 5 plain-name `diagnosisChips` under an empty Working diagnosis box (hidden once filled or when a template chip
is shown; tapping fills the editable input). Treatment manual-therapy doses show only `manualFieldsFor(technique)` plus
any already-populated field (e.g. Manipulation hides Duration unless already set; Dry needling / Taping tailor their
parameters prompt); Exercise doses offer `EXERCISE_PRESETS` (`3×10`, `3×12`, `3×15`, `3×30s hold`) and fold Assistance
behind `+ Assistance` (auto-open when set). Load management shows `loadFieldsFor(primaryRegion)` plus any populated field
with region-group placeholders (`+ All load fields` still reveals every field).

Header, footer & clinical exam polish (Slice 5a / 5a-2 H2b / 5b, owner 2026-11-28):
- **Header & footer (H1, H2b):** the editor header omits Impression `Precaution` (`safetyAlerts(payload, { includePrecaution: false })`, keeping Precautions in Impression, Intervention's risk strip, Visit Snapshot, and Print). One section counter only (`n/7 recorded` on desktop/tablet strip row; plain-text `n/7` before pills on phone — duplicate counter removed). Focus lenses move from a standalone bar into a header chip (`Focus: MSK ▾` on desktop, `MSK ▾` in subtitle on tablet/phone) opening a 2×2 ≥ 44 px dropdown (`MSK` / `Neuro` / `Cardio` / `Internal`). Desktop (`≥ 1000 px`) Row 1 keeps back, bold name + `age sex · {mrno}`, `Initial assessment` / `Re-assessment` chip, Focus chip, capped `240 px` safety pill (red on red flag, `· +N`, full text in `title`), Therapist select, unified save status (`✓ Saved HH:MM` in clinic timezone / `Saving…` / `Offline — saved on this device` / `Not saved — Retry` button), quiet `Save now` when unsaved, hairline divider, Body chart (with mark count badge when `> 0`), Print, and Complete (outlined `< 5/7`, solid teal `≥ 5/7`, always enabled with existing non-blocking reminder); Row 2 holds section pills, `n/7 recorded`, Expand/Collapse all, and compact `Follow-up:`. Narrow tablet (`744–999 px`) uses a non-scrolling single Row 1 (back, name + `⚠ N` alert popover badge over subtitle, save status, Body chart, `⋯` menu holding Therapist / Expand all / Print / Follow-up / Save now, and always-visible Complete) with scrollable edge-faded pills on Row 2. Phone (`< 744 px`) keeps the compact `⋯` header + plain-text `n/7` strip + sticky bottom bar (save status, figure-icon `Chart` with mark count badge, Complete).
- **Scale keys & exam additions (H3, H4, H5, H6):** `ScaleKeyButton` renders as a fixed bottom sheet on phones and a `w-80` popover on tablet+ (flipping leftwards in the right half of the viewport); inline `?` buttons sit beside `Myotomes` (`MMT_SCALE_KEY`) and `Reflexes` (`REFLEX_SCALE_KEY`). Selected Kaltenborn `0–6` buttons follow `mobilityTone` and selected Neurological screen buttons follow `neuroTone`. Generalised hypermobility lives as a separate opt-in `+ Hypermobility (Beighton)` block in `Objective → More → Add exam` (`objective.beighton?: number` `0–9`, tap-again clears, `BEIGHTON_KEY` `?` popover). Post-op / acute swelling & wound assessment lives behind `+ Swelling / girth & incision` (`objective.swellingIncision?: { girth?: { level, method?: 'circumference' | 'figure-of-8', left?, right? }[], sweepTest?, incisionStatus?, incisionNote? }`, printed under Objective). Existing `treatment.loadManagement` (weight-bearing, brace, ROM limit, etc.) surfaces in `clinicalPicture.loadStatus` (`formatLoadStatus`) and `SessionContextCard` with its clinical date, and on re-assessments `InterventionSection` shows the previous `loadManagement` as a `last:` line with `Keep` rather than auto-copying. Inside the Neurological screen, `+ UMN signs` (`Hoffmann's`, `Babinski`, `Ankle clonus`, R/L `Negative | Positive`, positive = concern) is offered when the region is in `UMN_REGIONS` or UMN data already exists.
Review fixes and shared rules (2026-11-28): Also-assess chips say "past surgery" or "past injury"; exercise presets
show on every exercise line; with no region chosen, Load management shows every field. **One colour rule for editor and
print:** `mobilityTone` (joint mobility: 3 clear, 2/4 neutral, 1/5 caution, 0/6 concern) and `neuroTone`
(`src/domain/assessment/neuroScreen.ts`: myotomes keep MRC 0–5 — 4 caution, 0–3 concern; reflexes 2+ normal, 1+/3+
caution, 0/4+ concern; dermatomes Reduced caution, Absent concern); the print colours only caution / concern. Payload
(jsonb, no migration): `objective.beighton` (Beighton 0–9, generalised hypermobility, printed "Beighton 6/9", separate
from focal joint mobility) and `objective.neuroScreen.umn` (Hoffmann's, Babinski, ankle clonus, R / L Negative /
Positive; printed as a "UMN signs" row, positive in rust). No "mark the rest normal" in the neuro screen (owner).

**Outcome measures (Slice Q1–Q2, 2026-11-28):** patient-reported outcome measures live in a data-driven catalog
(`src/domain/assessment/outcomes/`) and store one entry per scale at top-level `payload.outcomes?: OutcomeEntryV14[]`
(jsonb, no migration; `answers`, `score`, `subscores`, `entered: 'items' | 'total'`, `psfs`, `groc`, `last`, `note`;
PSFS mean mirrors into `consultation_notes.psfs_mean` via `computeDerivedFieldsV14`). All twelve scales (PSFS, GROC, LEFS,
SPADI, KOOS-JR, HOOS-JR, ODI, NDI, RMDQ, QuickDASH, PRTEE, OKS) are on (owner, 2026-11-28; wording copied from the
published forms and compared with their source texts; a scale can be hidden again with `verified: false`, which
`SHOW_UNVERIFIED_OUTCOMES = false` enforces). Meaningful-change thresholds (MCIDs) and PRTEE's missing-answer limits
await a physio check. In the editor, `OutcomeMeasuresBlock` ("Function &
outcomes") sits inside `ChiefComplaintSection` right after Pain and stays visible in the re-assessment carried summary
view (the old `QUESTIONNAIRES_READY` stub in `ObjectiveSection` was removed): PSFS and GROC edit inline (PSFS imports
from `limitedActivities`), questionnaire scales open the generic `QuestionnaireSheet` (supporting `choice`, `range`,
`yesno`, grouped sections, live scoring, incomplete-answer notice, and a distraction-free **Hand to patient** mode) or
accept a paper total via **Enter total**. `Visit Snapshot` (`AssessmentRightRail`) shows an Outcome measures card with
the same `outcomeLine` wording and MCID tones as the folded Chief complaint sentence and print.

**Settings for document identity:** Settings → General → Clinic profile has *Registration number on documents* (Each
therapist's own / One clinic number / Both; the clinic number is required for the last two) and *Who signs bills*
(The clinic signatory / Each partner signs their own; a partner is an admin who also treats patients, and the hint
under the choice spells out which bills carry whose signature). Qualification and Designation are in Team edit, My account and
therapist onboarding. A therapist uploads, changes or removes their own signature in My account; Team edit shows it
read-only with Remove for admins. A signature is never required: a clinical note without one prints a blank line to sign
by hand. The only nudge is Workspace's `PartnerSignatureCard`, shown to an admin who treats patients when the clinic has
each partner sign their own bills and they have no signature yet (`partnerSignatureMissing`, `domain/onboarding.ts`);
"Add signature" fires `theranet:open-account-signature`, which `AccountMenu` answers by opening My account at the
Signature section; "Later" hides it for 14 days.

#### Sports / ACL: payload fields and packs (domain only, Step 1b slice A, 2026-12-10)
Additive optional fields on `AssessmentPayloadV14` (no version bump, no migration; older notes load unchanged): `pathway?: PathwayRecord` (`domain/sports/pathway.ts`: kind `aclr|revision|nonop`, status `planned_surgery|active|paused|cleared|discharged|reinjury|referred_back`, side R|L, `surgeryDate` as `YYYY-MM-DD` or month-only `YYYY-MM`, graft, procedures[], surgeon, phase 0..5, templateVersion, optional milestones/events, `attachedAt`), `packsDismissed?: string[]` (pack ids the physio removed with the Context-chip cross) and `checkup?: boolean` ("No problem: check-up"). `suggestedStartPhase(surgeryDate, kind, today)` (pre-op when planned or the date is ahead; otherwise from weeks since surgery using typical phase timings; a suggestion, never a rule; a month-only date counts as ahead only when its month is later than today's) and `defaultStatus` sit beside it; all date maths reuses `sports/time.ts`.
**Packs** (`domain/sports/packs.ts`, `unlockedPacks(payload, patient, previous?, opts?)` returns `{ id: 'region'|'pathway'|'checkup'|'sport'|'chronic', label, reason, suggested?, region? }[]`): region from the complaint areas / `anatomicalRegion` / secondary complaints (one entry per region); pathway from `payload.pathway`, or suggested (`suggested: true`) when `chiefComplaint.postSurgical`, `history.surgeries[].procedure|detail`, `impression.workingDiagnosis` or the presenting complaint mention ACL / anterior cruciate; check-up from `payload.checkup`; sport from `patient.athleteProfile.sport` at any level; chronic suggested when `since` is over 3 months (`sinceExact` or the 3-6 / 6+ / Years bands) or `episodePattern` is Recurrent or Chronic. `previous` (last completed assessment) carries its packs over as "Same as last time"; ids in `packsDismissed` are filtered. A null patient, athlete profile or date of birth and absent payload fields are tolerated. **Switch:** `isAclPathwayEnabled()` (`sports/aclSwitch.ts`, localStorage `theranet:acl-pathway-enabled`, default off, per device); while off the pathway pack never unlocks, and `unlockedPacksDetailed` reports it as `withheldPathway` so the UI can stay silent.
**Context card and check-up (Step 1b slice B, UI, 2026-12-10).** `ContextCard` (`features/patients/assessment/ContextCard.tsx`) sits at the top of the assessment editor (props: `payload`, `patient`, `previous`, `onChange`, `readOnly`, `onAttachPathway?`). One wrapping line: "Why today:" (presenting problem, else working diagnosis, trimmed to 70 chars) then one teal chip per `unlockedPacks(...)` entry with its reason ("suggested" for suggested packs, "Same as last time", "Attached, phase N"); the sport chip becomes the athlete line "Football · State · Winger · R leg" (`athleteLine` plus leg dominance). A suggested pathway chip is tappable and calls `onAttachPathway`; an attached pathway chip shows a small "Edit" that calls the same prop. The cross on a chip adds its `packKey` to `payload.packsDismissed` and raises the usual Undo toast (`useUndoRemove`); Undo removes the key. It renders nothing when no pack is unlocked, and nothing at all while Sports is off for the clinic, so a general physio sees no change. The cross is hidden on an attached pathway chip (changed with Edit, which keeps the original `attachedAt`) and on the check-up chip (turned off with "There is a problem"); no detach in this step. The check-up pack is never carried over from the previous assessment, and a re-assessment copies `previous.pathway` into the new payload (`buildFreshAssessment`). The attach sheet defaults to Post-op when the pathway came from a past surgery (History row or the complaint's post-surgical block) with no usable full date (a year-only History date prefills the Year box), and shows "Not a valid date" (Confirm disabled) for an impossible date. `AthleteBlock` saves are serialised and built from a ref to the latest committed profile; the target event date must be a real `YYYY-MM-DD`; a read-only note shows its `athleteSnapshot` whatever the patient's current sport. A check-up note completes without a complaint area. Known gap: prints/summaries do not yet special-case a check-up note (no chief-complaint block suppression). `packs` tags on exam items are deferred to Step 1c (the battery). **Check-up:** the Chief complaint card has an extra "No problem: check-up" chip (`CheckupChoice`, shown only with Sports on; a note already in check-up mode still shows its card) that sets `payload.checkup = true`; the card then shows `CheckupCard`: the line "Check-up: no problem today" with a "There is a problem" button (clears `checkup`; the complaint fields stay in the note, only hidden) and "Any niggles?" No / Yes. `payload.niggles?: { region: string; side?: 'Right'|'Left'|'Both'; nrs?: number; affectsTraining?: boolean }[]`, region chosen from `REGION_KEYS`, side, 0-10 chips, "Affects training?" Yes/No; the array is removed when empty. Niggle regions unlock region packs (already read by `packs.ts`). Goals, screening tests and "Assess as injury" come later. **Switch:** Settings › Account › Sports, for the whole clinic (see "Clinic switch" under Stage B).
**Athlete block (Step 1b slice D, 2026-12-10).** `AthleteBlock` (`features/patients/assessment/AthleteBlock.tsx`) sits under the complaint fields in Chief complaint, only when `unlockedPacks` includes `sport` (removing the sport chip hides it). Quiet "Athlete" block with Sport (datalist), Level chips, Position, Leg dominance (Right/Left/Both), Season phase (Off/Pre/In/Post season), Target event (name plus a plain date input), a "Usual training (before the injury)" group with compact Sessions / week and Hours / week inputs, and a Participation chip row (Step 1d part B, below). Matches per month is no longer asked and shank length moved to the Strength card (the type fields and the database check are unchanged, so old values stay valid and are kept when other fields save). It shows the PATIENT's profile live (so a front-desk edit appears at once) and writes to the patient through `patientService.update(id, { athleteProfile })`, always the merged profile (fields it does not show are kept; clearing a field drops its key). Chips save on tap; text, number and date boxes save when left. Numbers are checked with `parseAthleteNumber` against `ATHLETE_NUMBER_RANGES` (the same limits as `athlete_profile_is_valid`: shank 15-80, sessions 0-28, hours 0-80, matches 0-60), so an out-of-range value is refused inline and never sent; a blank sport is refused inline (remove a sport from Edit patient). A quiet "Saved to the patient" line confirms. Each edit also copies the profile into `payload.athleteSnapshot?: AthleteProfile` (additive, no version bump), and `useAssessmentEditor` stamps the live profile into the snapshot when the note is completed (`persistDraft` when finishing, if it differs and the Sport pack is unlocked). A completed (read-only) note shows the block read-only from the snapshot, and hides it when the note has none.
**Battery block and test row (Step 1c slice B, 2026-12-10).** Additive, no migration. **Payload:** `objective.tests?: TestRowV14[]` (`TestRowV14` = `sports/types.ts` `TestRow`, exactly what `readMeasure` reads): `{ measureId, unit?, right?: { trials: number[] }, left?: { trials }, value? (single-value tests), tool?, position?, pain? (0-10), landing?: { R?: { quality: 'good'|'fair'|'poor', faults?: ('knee_collapse'|'stiff_landing'|'trunk_lean')[] }, L? }, fatigued?, fatigueProtocol?: 'post_fitness_test'|'two_min_block'|'custom', measuredBy?, bodyWeightKg?, grade? }`. A row is stored only once it holds a result (a number, a grade or a landing rating); pain, who measured and the fatigued flag alone stay in screen state, so unused tests are never stored, and clearing a row's last result removes it. One fresh and one fatigued row per test (the "Fatigued" switch moves a row between the two; "Add fatigued repeat" opens the second). **Library** (`domain/sports/testLibrary.ts`): `TEST_LIBRARY` entries per `measures.ts` id with our own short how-to, battery group (Mobility, Strength, Power & hops, Balance, Speed & agility, Fitness, Movement quality), equipment tags (none / tape / stopwatch / hhd / gym / timing_gates), default trials (hops 3), unit, per-leg landing flag, owner, tool options and `linkedCard` for tests that already have a card (strength quad / hamstring, knee ROM, quad lag, effusion, Lachman, pivot shift); `searchLibrary`, `libraryEntry`. Not in the library yet: SEBT (not in `measures.ts`) and the questionnaires. `domain/sports/batteryPlan.ts`: `phaseBattery(kind, phase)` (measure ids from the phase gates' metrics plus `optionalMeasures`, library tests only) and `lsiTargetFor(kind, phase, measureId, fatigued)` (the phase's LSI gate as text and a `met` check). **Battery block** (`features/patients/assessment/BatteryBlock.tsx`) is the first block in Objective (props `payload`, `onChange`, `readOnly`, `patient?`, `episode?`, `today?` passed through `ObjectiveSection`); it renders only when Sports is on for the clinic AND (`payload.pathway` exists OR the Sport pack is unlocked). With a pathway it lists the phase battery as "+ test" chips (optional ones marked); "+ Add test" searches the library; rows are grouped by domain. Tests that have a card (strength quad / hamstring, knee measures) show a read-only line "from the Strength card" (or ROM / Swelling / Special tests) with the LSI when it can be read, never a second row. Involved side: `pathway.side`, else the complaint side (Right / Left), else a small "Involved side" Right / Left chooser kept in screen state only (not stored). **Test row** (`TestRow.tsx`): per-leg trial boxes (hops: practice hop note, three trials, uninvolved leg first), "mean · peak" per leg and per-kg when body weight is known, LSI = involved / uninvolved with a coloured dot AND text (under 80 Low, 80-89 Borderline, 90 or more Good, above 110 an amber "check the other leg" note), "vs base" (`baselineFrom` + `lsiVsBaseline`), the pathway target and Target met / not met, "last" from the episode, landing Good / Fair / Poor plus fault chips per leg for hop and squat rows, pain during the test, fatigued switch with protocol chips, "Measured by" (remembered per device in localStorage `theranet:battery-measured-by`) and a Tool list where relevant. "Not tested" (grey, no result) is a different state from "Target not met". Every number goes through `readMeasure` / `summariseReading` / `lsiOf`, never a second calculation. **Episode notes:** `useAssessmentEditor` returns `episodeBatteryNotes` (`loadEpisodeNotes` over the patient's notes for this enrollment with visit dates, the open note excluded) and the page passes it with `today={fmVisitDate}`. Not in this slice: the full-screen test runner, gates / phase check (session-note recording is slice C, below).

**Session-note tests and pinned measures (Step 1c slice C, 2026-12-10).** Additive, no migration; old session notes are unchanged. **Payload:** `SessionMeasureEntry` (`domain/sessionNote.ts`, stored in `SessionNotePayload.measures[]`) gains optional `measureId?` (a `domain/sports/measures.ts` / test library id), `right?: string` and `left?: string` (as typed, units in `unit`). `value` stays the headline and, for a per-leg test, is the involved-side figure, so the existing display, print, summary and "last" code keeps working; `afterValue`, `painful` and `carried` behave as before (typing a leg's figure clears `carried`). The entry stores `involved?: 'R' | 'L'` (set when a leg's figure is typed or the leg is chosen; `value` always follows that leg, and `involvedOfEntry` uses it, falling back to the old "value equals one leg's figure" guess only for entries without it). The live involved side is `pathway.side`, else the complaint side, else a Right / Left chooser in the card (screen state; choosing it rewrites `value` on existing sided entries); `involvedOfEntry` recovers it from `value` for print. **Card** (`SessionMeasuresCard.tsx`, new optional `sports` prop built in `SessionNoteEditorBody`): only when Sports is on for the clinic AND the latest assessment has a pathway or the patient has the Sport pack; otherwise it behaves exactly as before. Then: a pinned knee strength finding (Quadriceps / Hamstrings, `pinMeasureId`) and any library test added with **+ Add test** (library search, numeric tests only: per-leg and single-value, no grade / rating tests) show R and L boxes (involved leg first and marked), a live LSI as text ("LSI 90%") with a dot (under 80 red, 80-89 amber, 90 or more green; the number carries the meaning), and "Last: R 120 · L 160 · 75%" from the latest earlier note of the same enrollment (`useSessionNoteEditor.earlierEpisode`, via `latestReading`). Single-value tests (sprint, T-test) use the normal one-box row. The current pathway phase's battery (`phaseBattery`) is offered as "This phase" chips. **Reading:** nothing new is computed; `readMeasure` section (c) (`readSessionPins`) reads `measures[]` entries with `measureId` + `right` / `left` (one trial per leg: `trials [n]`, mean equals peak; a typed "430 cm" reads as 430), so gates, "last", baseline and trends see session readings through `readingsOf` / `latestReading`; LSI always comes from `summariseReading` / `lsiOf`. Helpers in `domain/sports/sessionMeasures.ts` (`lsiBand`, `isSessionTest`, `isPerLegTest`, `pinMeasureId`, `sessionEntryReading`, `sessionEntryLsi`, `formatSessionMeasure`, `entryText`). **Print / summary:** `SessionLogPrintPage` lists a sided entry as plain text "Single hop for distance R 151 cm · L 168 cm · 90%" (units on each figure; LSI only when the involved leg can be told); other entries print as before.
**Step 1c review fixes (2026-12-10).** (1) LSI and its colour appear only for measures whose `measureDef(id).scoring === 'lsi'` (`isLsiMeasure`): hops, endurance, balance, strength. Per-leg range / deficit measures (prone hang, knee ROM, quad lag) are not offered as R / L session boxes or "This phase" chips (`isSessionTest` = single-value or per-leg LSI tests) and the Battery block's linked line shows "R x · L y unit" for them instead of an LSI; they stay on the ROM and Strength cards. The session card bands its dot on the rounded LSI (so 89.6 reads 90%, green). (2) A knee Quadriceps / Hamstrings pin becomes R / L dynamometry only when the pin's value carries N, kg or lb (`dynamometerUnit`); an MMT grade ("4/5") keeps the grade chips; the entry's `unit` comes from the pin value, not the library. (3) `readSessionPins` skips entries with `carried: true` (a carried figure is last visit's, not a new measurement, so it never becomes "last", a baseline or a gate input), and a typed figure is read only when the WHOLE field is one number plus an optional unit (`numLoose`: "3.2s" 3.2, "12,5" 12.5, "1,430" 1430, "430cm" 430; "1:45" or "4/5" give no reading). (4) A leg with only a landing rating has `trials: []` and counts as no number (`hasNumber`): `lsiOf` returns `one_leg_missing`, `baselineFrom` / `lsiVsBaseline` ignore it, and the row shows no "different tool" message. (5) `baselineFrom` needs a parseable surgery date: the baseline is the uninvolved leg's latest reading BEFORE it; without one (non-op / sport pack) there is no baseline and only the other leg is compared. (6) `useAssessmentEditor.episodeBatteryNotes` keeps only notes before the open one (earlier clinical date, or the same date and earlier save), like the session editor. (7) A sided session entry shown while the sports tools are off (or whose library test is no longer per-leg) is read-only text "R x · L y", so `value` cannot drift from right / left. (8) Battery "Remove" raises the usual Undo toast (`useUndoRemove`); the block's `today` fallback is the clinic's day (`clinicToday`); moving a legacy unsided graded special test to a side keeps its grade; the "no body weight for per-kg" hint follows the row's own unit (N, kg, lb). `formatSessionMeasure` does not repeat a unit the figure already carries. Trials in a test row are stored in typed order with blank boxes left out (the reader ignores gaps).
**Knee additions and strength tool (Step 1c slice A, 2026-12-10).** Capture only, in the existing cards, additive and optional (no migration; old notes load unchanged). (1) Special tests: `objective.specialTests[]` rows gain an optional `grade` string, Knee only, offered for "Lachman's" (`0 | 1+ | 2+ | 3+`) and the new optional "Pivot shift" chip (`0 | Glide | Clunk | Gross`; never a gate). A small grade chip group sits beside each side's Negative / Positive / Equivocal group (`gradesForSpecialTest` in `objectiveCatalogs.ts`); picking a grade also sets `result` (0 = Negative, otherwise Positive), tapping the same grade clears it (result kept), changing `result` drops the grade. `readMeasure` reads `grade` first and falls back to `result`, so old binary rows still read as "Positive". (2) Knee ROM card: new movement "Prone hang (heel height)" stored as an ordinary `rom` row with `unit: 'cm'` (R and L, `active` = heel-height difference in cm); cm rows hide Full / Passive, show "cm" instead of the degree sign and skip the R/L difference text. "Extensor lag" (degrees, active) is the quad lag and was already read by `readMeasure` (`knee.quadlag`). (3) Effusion: the sweep-test grade (`0 | Trace | 1+ | 2+ | 3+`) already lived in the Swelling block as `objective.swellingIncision.sweepTest`; the Knee form now also shows an "Effusion (sweep)…" chip beside "Incision / girth…" that opens that block (one field, no second copy). (4) Strength rows: optional `tool?: 'hhd' | '1rm' | 'isokinetic' | 'none'` on `StrengthRowV14` (the existing `method` stays make / break), shared by both legs like `position`, set by a "Tool" chip group (HHD / 1RM-5RM / Isokinetic / No equipment) in the row's options line; blank reads as HHD in `readMeasure`. Not yet printed or used by LSI; the battery UI and per-kg handling come later in Step 1c.
**Step 1d part B (2026-12-10).** Additive, no migration. **Vitals & body:** `payload.generalHealth` is now typed `GeneralHealthV14` (`assessment/payload.ts`, the v1.3 shape: `weightKg`, `heightCm`, `waistCm`, `bmi?`, `bmiFlag?`, `vitals[{date, bpSystolic, bpDiastolic, heartRate, o2Saturation, respiratoryRate}]`, plus any extra keys such as `fallsRisk` / `bpFlag`, kept untouched; `upcastToV14` already carries it). `VitalsBodyBlock` (`features/patients/assessment/VitalsBodyBlock.tsx`, first thing in the Objective section) is behind a "+ Vitals & body" chip and opens by itself when the Sport or Check-up pack is unlocked or the note holds readings (a completed note with no readings shows nothing). Fields: weight kg, height cm, BMI (derived on screen by `bmiOf`, never typed or stored; a stored legacy `bmi` / `bmiFlag` is dropped when weight or height changes), waist cm, resting HR, BP systolic / diastolic, SpO2. Pure helpers in `domain/sports/vitals.ts`: `parseVital` and `VITALS_RANGES` (weight 2-300, height 30-250, waist 20-250, HR 20-250, systolic 50-300, diastolic 30-200, SpO2 50-100; an out-of-range figure shows a message and is not written), `setVitalsField` (numbers only; emptying a box removes its key; weight / height / waist live on `generalHealth`, HR / BP / SpO2 in the `vitals` entry dated the note's own clinic day, created on first use and removed when empty; other days' entries untouched; nothing left stores no `generalHealth`), `vitalsLine`. The printed Objective gets one row "Vitals & body": "Weight 72 kg · Height 178 cm · BMI 22.7 · BP 120/80 · HR 64". **Body weight at the test** (`readBodyWeight`) reads `generalHealth.weightKg` on an assessment and the new optional `weightKg` on a session note (`SessionNotePayload.weightKg`, 2-300 kg, shown in `SessionSportsStrip` only in the sports context, the same rule as `SessionMeasuresCard`'s `sports` prop); `weightsOf` therefore includes session weights in the "latest within 30 days" fallback. **Participation:** `participation?: 'full' | 'modified' | 'out'` (labels "Full training", "Modified", "Rehab only / out of sport"; `domain/sports/participation.ts`) on the assessment payload (a chip row in the Athlete block, so only with an athlete profile) and on the session note (`SessionSportsStrip`, sports context only). Tap the chosen chip again to clear; never carried forward; `latestParticipation(episodeNotes)` returns the newest recorded `{ status, date, noteId }` (for the athlete card, later). **Shank length and Nm/kg:** the Strength card's knee Quadriceps and Hamstrings dynamometer rows show an optional "Shank length (cm) · for Nm/kg" box (`ShankLengthField`) only when the patient has an athlete profile (it needs a sport); it reads and writes `athlete_profile.shankLengthCm` through `useShankLengthSave` (`patientService.update`, the same merged-profile path as the Athlete block, and refreshes `athleteSnapshot`). With body weight known the row shows N/kg (`perKg`) and, with shank length too, Nm/kg (`torquePerKg` in `sports/derive.ts`: force in N, or kg x 9.80665 / lb x 4.44822, times shank metres, divided by kg). Display only; no gate uses it.
**Step 1d part A (2026-12-10).** Additive, no migration, `aclTemplate@1` thresholds unchanged (the defaults are the same, so no version bump). This supersedes two older lines above: SEBT is now in the library, and the baseline no longer needs a surgery date (below). (1) **Strength LSI on the peak:** `MeasureDef.lsiBasis: 'peak' | 'mean'` in `measures.ts` (single source; `strength.quad` / `strength.hamstring` are `peak`, everything else `mean`, so hops stay on the mean); `derive.compareValue(side, measureId)` picks the number, and `lsiOf` / `lsiVsBaseline` (hence gates, tiles, Battery block, session card, `summariseReading`) all use it, matching the Strength card's `strengthLsi`. A peak-only leg (peak = value) compares peak against the other leg's best trial. (2) **Baseline anchor:** `baselineFrom(readings, involved, surgeryDate, injuryDate?)` anchors on the surgery date when parseable, else the injury / onset date (`derive.baselineAnchor`), readings strictly before it, uninvolved leg, latest. `Pathway.injuryDate?` (`YYYY-MM` or `YYYY-MM-DD`; settable in the attach sheet for non-operative pathways as an optional Month / Day / Year group, prefilled from `chiefComplaint.injuryDate`); the Battery block passes `pathway.injuryDate ?? chiefComplaint.injuryDate`; `GateContext.injuryDate?` feeds gates and tiles. No anchor, no baseline. (3) **Per-patient LSI target:** `Pathway.lsiTarget?: 90 | 95` (default 90), toggled by a chip on the attached-pathway chip in the Context card ("RTS target 90% · 95% for pivoting/competitive"). Gates carry `rtsLsi: true` where they are the return-to-sport LSI target: phase 4 `quad`, `hamstring`, `hops`, `fatigued_hops` only. The phase 3 exit `hops` gate stays at 90% (no `rtsLsi`, no 95% note; owner, 2026-12-11): the athlete enters phase 4 sport-specific training at 90% and pushes to 95% for the final RTS clearance. Left alone: phase 3 quad 70-80 (return to running), endurance 85, pre-op targets (about 90), and the ones above. `gates.effectiveGate(def, lsiTarget)` swaps the threshold and the "90%" in the label; `GateContext.lsiTarget`, `lsiTargetFor(kind, phase, measureId, fatigued, lsiTarget)` and the test row use it. `ConfirmationSnapshot.lsiTarget` records the target in force (default 90) when something is confirmed. (4) **Pivot shift** is optional in phase 4 only; library groups gain "Knee exam" (pivot shift and Lachman moved there from Mobility). (5) **SEBT** (`balance.sebt`, cm, LSI, bilateral; Balance group; optional in phase 3): `TestSideEntry.directions?: { ant?, pm?, pl?: number[] }` per leg and `TestRow.legLengthCm?`; each direction is the mean of its trials, the leg's number (what `readMeasure` returns and the LSI uses) is the composite = sum of the three (none until all three exist); the row also shows the composite as a percent of 3 x leg length when given, and the anterior R minus L difference with a note above 4 cm (`domain/sports/balance.ts`). (6) **Balance conditions:** `TestRow.conditions?: { eyes?: 'open'|'closed'; surface?: 'firm'|'foam' }` on the unipedal row; `SideReading.conditions` (key such as "eyes closed, foam"; the default, eyes open on firm, has no key) is part of `likeWithLike` (`conditions_mismatch`), and the row's "last" and baseline only use readings with the same conditions. New measure `balance.vestibular` (single-leg stance with head turns, `passFail`): `TestRow.vestibular?: { R?, L?: { sideToSide?, upDown?: 'pass'|'fail' } }`, a leg passes only when both items pass; `readMeasure` returns per-side grades "Pass" / "Fail"; optional in phase 3; its how-to credits "after Cooper & Hughes". (7) **Norms:** `TestLibraryEntry.norms?: { text, source }[]`, shown as a quiet, never coloured "Typical: ..." line; only unipedal stance is filled (ages 18-39, about 43 s eyes open, about 9 s eyes closed, Springer et al. 2007, J Geriatr Phys Ther; the owner's physio is to verify it against the paper). (8) Hops: three trials by default, but means and peaks are valid with two. (9) **Trial slots kept:** `TestSideEntry.slots?: (number | 'nojump' | null)[]` is display only and stored only when a slot is not a plain number, so a faulted trial 2 never moves trial 3 into slot 2; `trials` (valid numbers only) is what every reader uses; hop rows show a "No jump" chip per slot. (10) Fatigue protocol gains `to_7_10_fatigue` ("To 7/10 fatigue"). (11) **Clinic day:** `noteClinicalDate(note, visitDates?, timezone?)` and `loadEpisodeNotes(..., { timezone })` convert the saved-at instant to the clinic's day (`clinicTimezone`, never the UTC day; a date-only `updatedAt` is kept as is); both editors pass the clinic zone.
**Step 1d review fixes (2026-12-10).** Additive, no migration. (1) Strength-card per-kg follows the row's `tool` (`perKgFigures` in `domain/sports/derive.ts`): blank or `hhd` = N/kg or kg/bw plus Nm/kg with a shank length; `isokinetic` = the value is already a torque, shown as value / body weight in Nm/kg (no shank box); `1rm` = kg/bw only; `none` = nothing. Its body weight is the note's own, else the latest episode weight within 30 days (`resolveBodyWeight` / `weightsOf`, same as the battery block), shown as "(wt from dd/mm)". (2) Shank length and the Athlete block save through one serialized per-patient queue (`features/patients/assessment/athleteProfileSave.ts`: `commitAthleteProfile` / `syncAthleteLatest`), so two quick edits from either place both persist; a failed shank save shows an inline `role="alert"` under the field. A completed note's Strength card reads `payload.athleteSnapshot` only (no live-profile fallback). (3) Vitals: the block shows the entry dated the note's day, else the latest entry (`vitalsEntryShown`, the same pick print uses); typing edits that entry, and a lone entry from another date is moved to the note's date (no orphan second entry). Changing a BP figure deletes the legacy `bpFlag`. (4) `isSessionTest` excludes `balance.sebt` and `balance.unipedal` (their directions / conditions cannot be recorded in the session card yet), so they are not offered in Add test or the "This phase" chips. (5) `strengthLsi` (`domain/assessment/symmetry.ts`) flags on the one-decimal value, as the engine's `lsiOf` does, while still showing a whole percent (44.8 / 50 = 89.6%: shown 90%, flagged). (6) SEBT direction blank slots (`directionSlots`) are superseded by the best-of-trials input below. (7) A month-only injury date anchors the healthy baseline at the 1st of the month (`parseSurgeryDate(..., { monthOnlyDay: '01' })`); month-only surgery dates stay on the 15th. (8) The session strip's weight box validates on blur, not mid-typing.
**Endurance floors and SEBT best-of (2026-12-10).** Additive, no migration, `aclTemplate@1` kept (see the note on versions below). (1) **Endurance absolute floors:** the phase 2 `endurance` gate (and its phase 3 hurdle copy) is still the one combined LSI above 85% check (3 of 4 tests), and now also carries practical absolute floors as template data: `Metric` type `lsi` takes `floors?: Record<measureId, { min; inclusive? }>` (`FloorDef` in `domain/sports/gates.ts`, with `floorMet` / `floorText`); bridge above 20 reps, calf raise above 20 reps, side bridge at least 30 s, single-leg rise above 10 reps in phase 2 and at least 22 reps in the phase 3 hurdle. Floors are checked on BOTH legs of the latest reading of each tested measure (compared on `compareValue`), so two weak legs (10 vs 11 calf raises, LSI 90.9%) do not look ready. A floor never changes `status`: a passing gate stays `met` but its `GateResult` gets `amber: true`, `band: 'amber'` and a note like "LSI 90.9% but single-leg calf raise 10 / 11 reps (aim > 20)" (involved / other leg); a failing LSI stays `not_met` and gets the same note and `amber: true`. `summarisePhase` / `suggestAdvance` ignore `amber`. Not stored: `confirmationSnapshot` records only gateId, label, status and value. `lsiTargetFor` returns `floor` and `floorText` ("aim > 20 reps") and the test row's target line reads "target > 85% · aim > 20 reps", with an amber `floor-note` line when a recorded leg is below it. (2) **SEBT is best-of:** `sebtLeg` takes the best (maximum) of the stored trials per direction (older rows with several trials read as their best); the test row shows one box per direction per leg (Anterior, Posteromedial, Posterolateral best reach in cm, six in all) plus leg length once, and writes `directions` as one-element arrays, no longer writing `directionSlots` (the type stays for old rows). Composite = sum of the three bests, percent of 3 x leg length and the anterior R minus L note above 4 cm are unchanged. The full-screen Test runner (Step 2) may capture individual trials and write the best reach here. **Template versions:** `aclTemplate@1` has not been bumped for earlier threshold edits either (flexion 90, endurance 3 of 4, extension); floors are notes only, so it stays @1.

**Stricter phase 3 endurance symmetry (2026-12-10).** Template data only, no migration, `aclTemplate@1` kept (thresholds were already edited without a bump). Phase 2 is unchanged (one `endurance` gate: combined LSI above 85%, amber from 80, 3 of 4 tests, floors). The phase 3 hurdle is now two gates, because a gate has one threshold: (1) `endurance`, "Endurance symmetry (bridge, calf, side bridge) at least 95%": worst LSI of single-leg bridge, calf raise and side bridge, `gte` 95, amber 90 to 94.9, red below 90, needs at least 2 of the 3 tested (untested ones named in a note), with the bridge (above 20), calf raise (above 20) and side bridge (at least 30 s) floors; (2) `endurance_rise`, "Single-leg rise LSI above 85%": the single-leg rise on its own, unchanged rule (above 85, amber from 80, floor at least 22 reps); it must be tested (it can no longer be the skipped fourth test). Both are `hurdle` role. >= 95% is our practical reading of the reference "no side-to-side difference"; the owner's physio is to confirm. `lsiTargetFor('aclr', 3, ...)` reports "≥ 95%" for the three and "> 85%" for the rise; neither follows the per-patient RTS LSI target. Fixes the "92% LSI passes phase 2 but ambers phase 3" case.

**Step 1e: phase summary, one gate-context hook, open all, jump links, saved side (2026-12-10).** Additive, no migration, no version bump. (1) **Gate context is built only in `usePathwayStatus`** (`features/patients/assessment/usePathwayStatus.ts`, a memo over the pure `buildPathwayStatus` in `domain/sports/pathwayStatus.ts`): never build a `GateContext` anywhere else, every sports screen reads from it. It returns `{ involved, sideSource, injuryDate, rowPathway, gates }`; `gates` is `{ ctx, results, summary, phaseDef }` and is null when there is no pathway or no involved side. The context takes the involved side (pathway side, else complaint side, else the saved battery side), the injury date (pathway, else `chiefComplaint.injuryDate`), `surgeryDate`, `lsiTarget`, `onDate` = the note's clinic date, and `episode` = the other completed notes PLUS the open note (`{ id: 'live', updatedAt: date, assessmentPayload: payload }`, last), so gates see what is typed today. (2) **Phase summary line** at the top of the Battery block, only with a pathway and a known side, read-only (no confirm button, no phase change, nothing stored): "Phase 3: 2 of 4 gates met · 1 not met · 1 not tested · next: Quad LSI ... 84%; needs at least 90%" plus one "Hurdle not met: ..." / "Hurdle not tested: ..." entry per hurdle that is not met. "Not tested" and "not met" are counted separately (`phaseSummaryLine`); the next gate is the first tested-but-missed one, else the first not tested; pre-op counts its targets instead ("Pre-op targets: 1 of 5 met", never blocking) and phase 5 shows no line; a gate met by symmetry but carrying an amber floor note (e.g. both legs below the endurance floor) adds "N met with a note"; a coloured dot (green all met, amber hurdle open or a met-with-note, grey otherwise) always sits beside a text word. (3) **Open all phase tests**: one chip next to the phase battery chips opens every suggested non-linked row of the phase in library (station) order; rows are still stored only once they hold data. (4) **Linked lines jump**: the "from the Strength / Range of motion / Swelling / Special tests card" text is a button that scrolls to that Objective card (`objective-block-strength`, `-rom`, `-swelling`, `-special-tests`) through `useRevealFocus.reveal`, opening the Swelling card first if it is collapsed (`ObjectiveSection.jumpToCard`, passed to the block as `onJumpToCard`). It goes to the card, not to a row inside it. (5) **Saved involved side:** `objective.testsInvolvedSide?: 'R' | 'L'` (optional, additive) holds the Right / Left chooser the Battery block shows only when neither the pathway nor the complaint names a side; toggling the chosen side off deletes the key. **Template versions:** `aclTemplate@1` was signed off in the owner's threshold review and **frozen on 2026-12-11**; any threshold change from now on is `aclTemplate@2` (confirmation snapshots record the version), never an edit of @1.

**Step 2a: overrides engine (2026-12-11), no screens yet.** Additive and optional on `payload.pathway`, no migration, no version bump. `domain/sports/overrides.ts`: `applyConfirmation(pathway, input)` is the only way a confirmation is made. Four kinds: `manual_tick` (also covers "Fair counted as pass", through the landing gate's tick), `proceed_anyway` (needs a paused hurdle), `phase_change` (forward only, no reason needed) and `step_back` (to an earlier phase). Tick, proceed and step-back ask why: a reason chip from `OVERRIDE_REASONS` (every kind has "Other", which also needs a note); the call returns `{ ok: false, error }` and changes nothing when the reason or the rule fails. On success it returns the pathway with a `ConfirmationSnapshot` appended to `pathway.confirmations` (gates, values, `thresholdVersion`, `lsiTarget`, who, when, `reasonCode`, note, `gateId` for a tick) and a timeline event (`override`, `step_back` or `phase_confirmed`). Gate results stay derived; only snapshots are stored. `buildPathwayStatus` feeds `manualTicksOf(pathway)` into the gate context (ticks are scoped to `${phase}:${gateId}`), and `gates.proceeded` / `summary.paused` reflect "Proceed anyway". **A phase change or step-back starts a fresh phase: earlier ticks and the proceed choice no longer count.** TSK-11 (over 18) and ACL-RSI (under 56) already exist as phase 4 hurdles in `aclTemplate@1`; no threshold changed.

**Step 2b: condition card and stepper (2026-12-11).** `features/patients/assessment/ConditionCard.tsx`, shown right under the Context card when a pathway is attached; one card, no new payload fields. It shows the condition (config label, side), the surgery line (date, graft, surgeon, Edit opens the attach sheet), weeks since surgery (approximate for a month-only date; "wk to go" before surgery), a six-step stepper (Pre-op to Prevention; no Pre-op step for a non-operative pathway; done / current / upcoming, the current step shows "N of M gates", a done step shows its confirmation date), and the Step 1e phase summary line. Actions (hidden when the note is read-only): **move to the next phase** (no reason needed; from Pre-op it is offered once the surgery date has passed, whatever the status; in phases 1 to 3 only when every gate is met; **never from phase 4**, which ends with the clearance record in Step 3, not a plain phase move), **Proceed anyway** (only while a hurdle is paused), **Step back a phase** (never below phase 1 for a non-operative pathway, which has no Pre-op) and **Count a gate by hand** (a dropdown of tickable gates); the last three open one inline panel of reason chips plus a note, and call `applyConfirmation` (Step 2a). A **Status** select (Active, Paused, Re-injury, Referred back, Left before clearance; Planned surgery is offered while in Pre-op; Cleared is shown but only set by the clearance record) writes `pathway.status` and a `status_change` timeline event through `setPathwayStatus` (`domain/sports/pathway.ts`); "Left before clearance" is saved only once a reason is picked (`dischargeReason`); changing the reason later adds no second timeline event; any other status drops the old reason. Every confirmation and status change is applied to the latest pathway inside the `onChange` updater, never to the copy on screen. **Editing an attached pathway** (Edit opens the attach sheet, button "Save changes") starts from the existing record, so `confirmations`, `dischargeReason`, status, phase, milestones, events and the template version survive; the sheet hides its status and start-phase pickers when editing (phase and status change only on the condition card). Not in this slice (later Step 2 slices): the quick-check row, the return-to-sport target bars, the post-op safety checklist, the phase-check button.

**Step 2c-1: join the pathway here (2026-12-11).** No schema or payload change. In the attach sheet (new, active pathways only; not shown for a planned surgery or when editing) a chip pair "Joining from another clinic?" turns on a join. A join keeps the suggested start phase (the phase picker is open: "joins here"), labels the earlier phases "not seen at this clinic", and offers **Outside results**: a test (strength quad / hamstring, single / triple / crossover hop, side hop), a **full** test date (month-only and dates after today are refused: the newest reading wins in the gates, so a mistyped future date would hide every real test) and right / left values in the Battery's unit (shown on the fields). Confirm writes `pathway.events += { type: 'joined', date, phase }` (`markJoined`, once only) and each outside result as an ordinary test row in `objective.tests` with `source: 'external'` and its own `date` (`externalRow`, `domain/sports/join.ts`), so `readMeasure`, gates, LSI and trends read them with their real date and source `external`. **The Battery never shows or edits external rows** (it filters them out and keeps them when rows are edited), so a typed-in result cannot be mistaken for today's test. The condition card shows "not seen here" under the earlier steps, a line "Joined at phase N on <date>", and an **Outside results** list (test, date, R / L, unit, "external") with **Remove**: the only place an outside result can be seen or corrected after Confirm. An outside result dated before surgery counts as the healthy baseline like any other pre-op reading. Pure helpers: `joinedAtPhase`, `joinedOn`, `isExternalRow`.

**Step 2c-2: phase check (2026-12-11).** No schema change. `payload.phaseCheck { phase, startedOn, by }` (additive, optional; `domain/sports/phaseCheck.ts`) marks a note as a phase check. The condition card's **Start phase check** button (offered to anyone still in the pathway and not in Prevention: not for Left before clearance, Cleared or Referred back; hidden on a read-only note) sets it, marks a carried **Chief complaint and History "Still the same"** in one go (`chiefComplaintCarried` / `historyCarried` `confirmed: true`; red flags are never carried, so they stay fresh) and opens the Objective section where the Battery sits. A banner shows "Phase check · started at phase N on <date>" with **Cancel check** (a mistaken tap: removes the check and puts back only the "Still the same" marks it made, from `phaseCheck.marked`; offered until anything is confirmed, judged by `phaseCheck.confirmationsAtStart`). **One forward move per check**: the advance is offered only while the pathway is still in the phase the check began in (`checkCanMoveForward`); after a move the banner says "Now in phase N; one phase move per check". **Confirming a phase change happens only here** (spec 6.7): the advance button, "Proceed anyway" and "Count a gate by hand" are shown only while the note has a phase check; "Step back a phase" stays available at any time (a flare is a safety action, not a confirmation of progress). A new visit starts without a phase check (`buildFreshAssessment` copies only the pathway). Not yet: the quick re-assessment's own shortcuts (a reduced "phase tests only" view, a time-to-complete stamp for the Step 7 pilot's 20-minute target).

**Step 2d: test runner (2026-12-12).** No schema change. A full-screen **Test runner** (`TestRunner.tsx`, opened from the Battery's **Run phase tests**, plus **Run fatigued re-tests** where the phase re-tests fatigued: return to sport; hidden on a read-only note) takes the phase's tests one per screen and writes straight into the same test rows the Battery shows, through the Battery's own change path (so autosave and offline work as for any row). Logic is pure in `domain/sports/runner.ts`: the queue is the phase battery in library order (a fatigued run is only the tests with a fatigued gate); per test the entries run **uninvolved leg first, R1 L1 R2 L2 ...**, a practice hop (not saved) for hops, then **landing per leg** and **pain**. **No jump** (distance hops only) keeps a faulted trial in its slot; **Back** overwrites the same trial, never adds one; reopening a test resumes at the first empty entry. Big keypad (54 px keys), the injured-versus-healthy percentage shown as trials come in, the phase target shown, and a built-in timer where a test has one (a stopwatch fills held and timed tests, to a tenth of a second; the side hop has a 30 s countdown as a reminder). Strength and knee-exam tests (they live on their own cards) are listed as **"Record on the ... card"** with a button that opens the card; star excursion, head-turn stance and the single-leg squat open their own Battery row. **Save & next test** keeps a number typed but not yet entered; a physical keyboard types into the keypad (digits, point, Backspace, Enter) and Escape goes back to the form; the page behind does not scroll. Card tests get a ✓ on the rail once their card holds a reading. With no involved side known the runner asks once. Station order is the library order; reordering and a per-clinic order are not built (they come with a clinic setting). Not yet: a "Run phase tests" shortcut on the phase check banner, session notes.

**Step 2e-1: trends (2026-12-12).** No schema change. On a battery test row, tapping **last 84%** (or **last 24.1 s** for a one-number test) opens a **Trend sheet** (`TrendSheet.tsx`; data from the pure `domain/sports/trend.ts`, which reads only through the episode and `readMeasure`): a small chart of that test across the episode with the x-axis in **weeks since surgery** (negative before it; weeks since the first test when there is no surgery date), the **90% (or the pathway's) target line** and a 100% reference. **Symmetry %** shows the LSI; **Each leg** shows the involved and healthy leg (mean, or best trial for strength), the healthy leg's **pre-injury baseline** as a dashed line (only one taken the same way as the newest result: same tool, position, stance conditions and unit), and an optional best-trial line (**Show best trial**). The line **breaks wherever the tool, position, test condition or unit changed**, with a note, so unlike results are never joined; fresh and fatigued results are never mixed. The note being edited appears as the newest point (**This visit**, hollow) so the result being typed is seen against the past. One result shows only the table, no chart. A table underneath lists every result (date, week, involved, other, LSI, tool or position), so the chart is never the only way to read it. Not yet: trends for the linked-card tests (strength, range of motion) and for questionnaires (they come with 2e-2), and a mini sparkline on the Athlete card.

**Step 2e-3: timeline and milestones (2026-12-12).** No schema or payload change: it uses the existing `pathway.events`, `confirmations` and `milestones[]` (`{ kind, date, note? }`, one per kind). The condition card's **Timeline and milestones** link (visible on a read-only note too) opens `TimelineSheet.tsx`; the logic is pure in `domain/sports/timeline.ts`. **Time in each phase** is derived from the dated phase moves and step-backs (a phase visited twice is added up; a patient who joined mid-rehab counts from the join date, in the phase they joined at; a finished pathway stops at its last dated event, not today). **Milestones** (return to running, return to training, first match, return to performance) are dated by the physio, never in the future, one per kind (re-dating replaces it, Remove clears it); recording **return to running before about 12 weeks, or return to training before about 5 to 6 months,** shows a soft note (never blocks; criteria decide). **Time to return to sport** = weeks from surgery to the first of return to training and first match. **What happened** lists, newest first, surgery, each phase move, step-backs, flares, "Proceeded anyway", status changes and re-injury, joining mid-rehab, the questionnaire scores on the episode's notes (ACL-RSI, TSK-11, KOOS, IKDC) and the milestones, each with its week since surgery. Milestones live on the pathway, so they continue into the next visit. Not yet: clearance and re-injury events as their own records (Step 3 writes the clearance), the clinic ACL outcomes page (Step 8).

**Step 2e-4: reminders through the existing follow-up (2026-12-12).** No schema change and no new reminder mechanism: `domain/sports/reminders.ts` works out, from the pathway and the episode's notes, what is due on an **active** pathway, and the condition card shows it: amber for anything overdue or due within 7 days ("Phase check due · 3 days overdue (dd/mm/yy)"), quiet grey for later items ("Next: Phase check · in 19 days"). The open note counts (a phase check started, a questionnaire filled or a hop test typed today clears its line, and today's scores show on the timeline). A signed note shows no due lines (it cannot see what later notes did). A questionnaire slot missed by more than 13 weeks is dropped. Three kinds: **phase check due** (the last phase move, phase check or attach date plus a per-phase interval; working defaults of 14 days in phase 1 and 28 in phases 2 to 4, none in pre-op or prevention, for the owner's physio to confirm), **return-to-sport session 2 due** (3 days after the first phase-4 hop session, until a fatigued hop result exists) and **questionnaire due** (KOOS and IKDC before surgery and at 3, 6, 9 and 12 months; ACL-RSI at 4, 6, 9 and 12 months; a result up to 2 weeks before a slot, or 90 days for pre-op, covers it). **Set follow-up for dd/mm/yy** opens the normal `FollowUpDialog` filled with the soonest date (never in the past) and a note up to 200 characters; nothing is saved until the physio taps Save, and the action is hidden when the patient already has a follow-up on or before that date, or the note is read-only. Not built: the 12-month re-screen (v2).

**Step 2e-2: sports questionnaires, total entry (2026-12-13).** ACL-RSI, TSK-11, KOOS and IKDC are scales in `domain/assessment/outcomes/sports.ts` (`lens: 'sports'`). They hold **no question wording**: the physio types the total from the athlete's own completed form ("Enter total"), so nothing can misquote a licensed instrument. They are suggested as chips on any note with an ACL pathway, and always in the "Other" list. A scale can now carry a `band(score)` reading shown beside the score (ACL-RSI: low confidence below 56, moderate to 75, good above; TSK-11: "high fear of movement" above 18); the cut-offs come from `domain/sports/aclTemplate.ts` (one place), and the existing gates, timeline and reminders already read these stored scores (ids `aclrsi`, `tsk11`, `koos`, `ikdc`). ACL-RSI counts a change of 12 points or more as meaningful; the others have no threshold set yet. KOOS is one 0 to 100 number (the subscale or summary the physio tracks; it is named in the label). **Not built:** the in-app item-by-item form. When the official wording is supplied, each scale gains `items` and the row shows "Fill in" next to "Enter total"; stored scores keep working unchanged.

**Step 3b: the return-to-sport clearance record (2026-12-13).** No schema change: `pathway.clearance` (`ClearanceRecord`: outcome **cleared / cleared with limits / not yet**, level **participation / sport / performance**, limits, review date, a "not yet" next-step note, date, by, at) sits on the pathway in the assessment payload; the rules are pure in `domain/sports/clearance.ts` and the dialog is `ClearanceSheet.tsx`, opened from the condition card. **Record return-to-sport decision** appears in **phase 4, inside a phase check** (the same rule as a phase move). *Cleared* needs a level; *cleared with limits* also needs the limits in words; *not yet* needs the next step and test date and keeps the athlete in phase 4 as an active pathway (it shows on the timeline as "Return to sport: not yet (...)"). A review date cannot be in the past. Recording a clearance is the **only way into phase 5 (Prevention)** and the only way the status becomes **cleared** (a plain phase move to 5 is still refused); it saves a gate snapshot (kind `clearance`, spec 6.12) and a `clearance` timeline event, and time in phase 4 stops on that date. Once cleared, **Edit clearance** changes the level, limits or review date (the first date is kept; it cannot become "not yet"; a re-injury is set through the status). The card shows the decision on a line (also on a read-only note), and the athlete card on the Patient Profile shows it with the limits and review date. Not built (the rest of Step 3): the report builder and reports, the episode summary, `patient_clearances` (Step 6), phase exercise sets, the return-to-running and prevention programs, the "ACL RTS testing" service preset.

**Clinical date order, scores and print (2026-12-30).** No schema change; `payload.clinicalDate` (YYYY-MM-DD, additive) is stamped when an assessment is
started (its visit's day, or today) and the therapist can correct it while no visit is linked (`AssessmentDateLine`). Every date and order reads: visit date, then
stamp, then last save (`clinicalDateFor`, `noteClinicalDate`). An older unlinked note gets the date it shows now when it is next saved. "Last time" is always an
assessment before this one (`latestCompletedAssessment` with `before`). The print, Visit Summary, Notes tab and insurer packet use the same date; "Edited after
completion on" or "Last saved on" is its own line (`savedLine`). Print: a one-sided normal finding names its side ("R only"); a check-up is titled "Check-up" with its
niggles and leaves out the folded complaint (`printablePayload`); special-test grades, notes without a rating, the FM direction without a sequence and FM Internal
segments print. Questionnaires: a typed total clears the answers after asking, and a tick-list scale (RMDQ) has no score until one is ticked or "None of these
apply" is chosen; an old 0 saved with no answers reads as not scored. The ACL phase report says "Injured" on a non-operative pathway.

**Undo, consent, episodes and two devices (2026-12-30).** No schema change; one additive payload field, `consent` (`{ on, by? }`): an optional tick in Safety with
its day and who ticked it, printed when ticked, never carried into a re-assessment. Removing an extra exam region (`domain/assessment/regionExam.ts`) takes its
range, strength, tests, joint mobility, muscle length, observation, palpation and stars together, and Undo puts each back in its place. Spine regions take Right /
Left for special tests, joint mobility and muscle length (midline items open as one result and can be switched; older one-result rows open as they were);
`sidesForRegion` is unchanged, so spine range and strength keep one value. ACL gates: a note when the injured leg is under 90% of the healthy pre-surgery baseline
(criteria of 90% or more only, never a block), and the other-leg warning also on the knee falling inward. FM's earlier visits and the assessment a session note
builds on (`latestAssessment`) come from the same episode only, the latter on or before the note's day; safety alerts still come from the patient's latest completed
assessment (`safetyAssessment`). Notes are saved whole, so `useNewerCopy` compares the stored note's content with what this editor loaded or wrote before every save:
a copy from another device is never overwritten until the therapist picks "Open the newer copy" or "Keep mine". It sees a copy once it has synced; two devices that
are both offline still meet only at the server, where the last one wins.

**One simple form, and ACL reminders and pace notes (2026-12-31).** No schema change; one additive payload field, `rom[].limitedBy` (`string[]`, printed as "likely
limited by"; FM does not read it). On an editable assessment the rarer parts wait behind a "+" in their own place (`QuickView.tsx`: `useQuickFold`); a part that
holds something is open, and **Expand all** opens everything. Folding never changes what is stored. **Limits & precautions** are typed in Safety (`LimitsBlock.tsx`, the
same `treatment.loadManagement` and `pathway.limits`); Intervention and the condition card show them in one line. The athlete is one line plus "Playing now". **Muscle
length** sits under range, one list for the region being examined, with a rating, a note (`muscleLength[].note`) or both, and is never written to `rom`. Longer
range, strength and special-test lists are behind "+ more". ACL reminders: "Not yet, test again on" uses the date picked (`pickedRetest`), and a cleared athlete keeps
the planned review and the 12-month questionnaires. Pace notes (`domain/sports/pace.ts`, therapist only, derived, never a block): a stage well before its usual week
after surgery (strength before week 2, running before 10, return to sport before 30), said once moving on is on the table; and swelling up, pain up by 2 or more, a sore
next morning or a flare-up within 14 days of moving on. Both share one line, which replaces "hold the load today".

**Time since surgery at clearance (2026-12-30).** No schema change, `aclTemplate@1` unchanged. The decision dialog shows the months since surgery (`clearanceTime`, floors from `CONFIGS`: 9 months, 12 after a revision) or "Surgery date not recorded"; an ACL managed without surgery shows the time since injury and that the criteria decide. Clearing for sport or performance before the floor needs one of `EARLY_REASONS`, saved as `clearance.early { months, floorMonths, reasonCode, reason? }` and shown on the card, timeline and reports, even with every goal met. Return to participation, "not yet", an unknown date and non-operative care never ask. It never blocks.

**Objective additions, shorter prints and the ACL report (2026-12-31, no migration; additive payload values only).** (1) *Objective:* "Rest normal" on range and strength lists exactly the untested rows it will fill before the therapist confirms (`RestNormal.tsx`); another region is picked right above range; joint glides take a direction (`glides.ts`); hand behind back can be recorded as a level (`handBehindBack.ts`); an elbow test prints under the elbow. The FM tab reads the same rows as before. (2) *Prints:* with "Condense normal findings" on, normal special tests, joint mobility, muscle length and neurodynamics also fold into one line per kind, and unticking it lists each. (3) *Sport tests on the note* print as one table by kind of test (`SportsResultsTable.tsx`): right, left, difference; an ACL pathway adds symmetry, target and a result in words. Without a pathway there is never a target or a pass. The ACL note also prints how many criteria are met, counted from every test day on the device (`noteReport.ts`; nothing prints when the other notes are not there, as for the front desk). (4) *The ACL report* uses the assessment print's sheet and patient strip (`PatientStrip.tsx`): decision and limits, injury and surgery, one results table, the physiotherapist's opinion, plan, signature. "Include all test details" (off by default, not stored) adds the criteria list, test days, methods, trends, milestones and older tests. This replaces the report layout described in Step 3c below; what it reads is unchanged.

**Step 3c: the ACL phase report, print and PDF (2026-12-13, one version 2026-12-14).** No schema change and nothing stored: `domain/sports/report.ts` builds the report from a **completed** note and the completed notes before it (a later note never changes an earlier report), and `SportsReportPrintPage.tsx` prints it (route `/patients/$patientId/notes/$noteId/acl-report`; a draft or reopened note shows "Reports are built from completed notes"). Opened from the condition card's **Phase report (print or PDF)** on a completed note, and from the athlete card's **Report** link (the latest completed note). **One report for every reader** (owner, 2026-12-14: no plain-English or surgeon variants; medical documents are not written in lay terms, and the physiotherapist explains the report to the athlete). Contents: header (patient, age, sex, sport and level; **operated side shown as "Right knee (R)"**, procedure, graft, surgery date and weeks since, surgeon, injury date and mechanism, the athlete's target event, a 5-phase stepper); a **one-line summary** (phase n of 5, criteria met, return-to-sport decision); the **Limits and clearance** box straight under it (the decision comes before the evidence); the physiotherapist's **summary** (working diagnosis, prognosis, irritability and the reasoning text, from the note's Impression; shown only when filled); **Criteria for the phase** as a table (Criterion, Result, Status with a mark so black-and-white prints still read: ✓ Met, ✗ Not met, – Not tested); **Test results** (Operated (R) / Other (L) columns showing the compared value: best trial for strength, mean otherwise, with method and fatigue protocol; Symmetry with ▼ below the LSI target and the last four readings underneath (76 → 80 → 83); % of the healthy baseline; date); a questionnaires table (score, reading with its band limits, last, change; TSK-11 "low fear of movement" at or below 18); a Not tested criterion counts as not yet met and says so; every printed page carries the patient and "Page n of m" in its margin (Chrome / Edge); milestones with the week since surgery; next steps (the review date appears once, here); the physiotherapist's name and registration in the signature. Printed reports use long dates ("12 Jan 2026") on purpose, to avoid dd/mm vs mm/dd confusion for readers outside the app. When the note confirmed a phase move, the report is about the **phase just completed** and its gates come from the saved confirmation snapshot (spec 6.12); otherwise the current phase with the gates as they stand. Not built (this version): Share PDF / WhatsApp and the sent-report record, a coach summary (Step 6), the small trend charts and domain board, editable physio wording, the RTS report merging sessions 1 and 2, and the episode summary.
**Stage A: which results count, and re-injury (2026-12-23).** No schema change; additive optional payload fields; `aclTemplate@1` thresholds unchanged (the date windows below are engine rules, not thresholds). (1) **Results that count:** `resultsFloor` (`domain/sports/pathwayStatus.ts`) gives the earliest date a result may have to meet a criterion: the latest re-injury, else the surgery once phase 1 has begun, else the injury. In phase 4 only, results must also be from the last 6 weeks (`RTS_RESULT_DAYS = 42`; day 42 still counts). An older result shows as "re-test" (`GateResult.retest`), never as failed. Older results stay in trends, and pre-op results stay as the healthy baseline. (2) **Sport fitness** is the physio's own Pass or Fail, with an optional pre-injury value (`TestRow.preInjury`). (3) **Re-injury:** the condition card's **Record re-injury** (`ReinjurySheet.tsx`, rules in `domain/sports/reinjury.ts`) is the only way to record one; `reinjury` is no longer a status picked by hand. Same knee without surgery: the pathway goes on, active, in the restart phase the physio picks. New surgery, or the other knee: a new pathway starts and the old one is kept inside it as `pathway.previousPathways[]` (a repeat reconstruction of the same knee is `revision`). A clearance is closed, never deleted: it moves to `pathway.previousClearances[]` with `closedOn` and `closedReason`. Manual ticks from before the re-injury no longer count. The condition card, athlete card and report show "Re-injury on ..., previously cleared ..." until the athlete is cleared again. (4) **Carrying the pathway:** `latestPathwayNote` (`domain/assessment/freshAssessment.ts`; since Stage B it also reads session notes) finds the newest completed note that holds a pathway, so an unrelated assessment in between no longer loses it; it also continues into a new treatment episode unless it was discharged or referred back in another one. Earlier results come with it (the `pathway` option in `domain/sports/episode.ts`). (5) **Smaller rules:** confirming phase 1 turns `planned_surgery` into `active`; giving way (`knee.givingway`) is asked in the battery for non-operative phases 3 and 4; before-surgery questionnaire reminders stop once surgery is done; the report lists hurdles without counting them as gates; the clinical print has "Rehabilitation pathway" and "Test battery" rows (`domain/sports/printRows.ts`).

**Stage B: goals and test day (2026-12-24). Replaces the phase check (Step 2c-2), the gate wording and gate-count panel of Step 2b, the Battery's runner buttons and summary line (Steps 1e, 2d) and the "inside a phase check" rule of Step 3b.** `aclTemplate@1` thresholds are unchanged and old notes stay readable (`payload.phaseCheck` is only read). (1) **There is no phase check to start.** Results from any visit count. The condition card shows **one list of all the phase's goals** (`GoalsList.tsx`; rows from `domain/sports/goals.ts`), including the earlier must-pass ones, never folded: label, target, latest result, date, and Met / Not there yet / To do. On screen these are always "goals"; "gate" and "hurdle" are code words only. (2) **Quick results are typed in the list** and written by `domain/sports/goalEntry.ts` to the card that owns them (range of motion, swelling, special tests, strength, battery rows), so nothing is stored twice. (3) **Test day** (`TestDay.tsx` over `TestRunner.tsx`): bigger tests open full screen, one at a time. "Start / Continue test day (n left)" queues only what is left, a half-done test is always offered again, strength is typed there and saved on the Strength card, tiredness is asked once for all fatigued tests, and it ends on a Results page with the same goals and the same bar. (4) **Moving on** (`MoveOnBar.tsx`; rules `canMoveOn`, `moveOn`, `moveMadeHere`, `undoMove` in `domain/sports/overrides.ts`): with all goals met, "Move on" needs nothing; otherwise "Move on anyway" asks one reason, and the unmet goals are written into the timeline note. **One move per note**, with **Undo** in the same note (it restores phase and status). Phase 4 still ends only with the recorded decision (`clearance.ts`); "Not yet" needs a next step or a date to test again. (5) **Rules:** where a goal can be met by either of two measures, the newest day decides; the reminder is "Testing due" and counts from the latest test results; switching sports off no longer hides a pathway already attached. (6) **Session notes have the same card** (`ConditionCard place="session"` in `SessionNoteEditorBody.tsx`), working on a stand-in assessment payload (`domain/sports/sessionPathway.ts`: `sessionAsAssessment`, `applyToSession`, `applyMeasures`). A session stores results in **`tests?: TestRow[]`** and holds **`pathway?`** only when that visit changed it (moved on, went back, decision, re-injury); an ordinary visit holds no copy. A measure typed in the goals list and in the Objective card keeps only the newer entry. `inheritedPathway` (`useSessionNoteEditor.ts`) is the pathway as it stood **before** that visit, so an old note never shows a later phase. (7) **Finding the pathway as it stands: always `latestPathwayNote`**, never "the latest assessment": a session may have moved it. The athlete card, the next assessment and the session editor all use it. (8) **Outputs:** the phase report can be opened from a completed session (`reportPayloadOf` adds the impression and limits of the assessment before it), and the athlete card's Report uses the newest completed visit. The report's "n of N criteria met" now counts every goal of the phase, the earlier ones too, exactly as the card does (`goalCount`; the athlete card's line is `goalSummary`). The session log and insurer packet print a session's tests and any change of phase (`sessionSportsLines`); the injured leg is kept with the tests (`testsInvolvedSide`), so the symmetry also prints for front desk, who hold no assessment. (9) **Clinic switch:** `clinics.sports_enabled` (boolean, not null, default false; `20270101120000_clinic_sports_enabled.sql`), set in Settings › **Modules** by an admin (RLS `clinics_update`). Off stops new pathways being offered; existing ones stay visible. `isAclPathwayEnabled()` reads the value the Shell sets with `setClinicSports(sportsOnForClinic(clinic))`: the clinic needs **early access** (section "Early access") as well as this switch, and without it the card shows the switch disabled with a **Coming soon** badge. The older per-device switch is removed.

**Step 2 (goals visit by visit): post-op check, morning after, limits, return-to-sport targets (2026-12-24).** No migration; additive optional payload fields; `aclTemplate@1` thresholds unchanged. (1) **Safety and post-op check:** a session note's safety question also offers calf, wound, fever, stiffness and locking / giving way, plus the action "Contacted surgeon", for the first 12 weeks after surgery (`postOpCheckDue`, `domain/sports/postOp.ts`; without a surgery date, phases 1 and 2; never non-operative). The concern and action strings live only in `domain/sessionSafety.ts`, so home visits and post-op visits store the same words, and one already recorded is always shown. The calf flag adds a line to arrange a medical review; nothing blocks. (2) **Morning after:** `SessionNotePayload.morningAfter?: 'fine' | 'settled' | 'sore'`, asked during rehab when the last visit was 1 to 14 days ago, inside the operated knee's own problem row (`SessionProblems` prop `inRow`), or on its own when that knee is not picked. "Still sore or swollen" sets the soreness / flare concern as "Flare-up" does, and clears it when corrected. Printed in the session log. (3) **Limits:** `pathway.limits?: PathwayLimit[]` (`{ id, kind: weight_bearing | flexion | brace | exercise | other, text, until?, setBy: surgeon | clinic, setOn, liftedOn? }`; rules in `domain/sports/limits.ts`, `LimitsSection.tsx` above the goals). A limit **never lifts itself**: from its `until` day the row turns amber and asks "Extend 2 weeks" or "Lift it". Every change adds a `limit` event, which is what makes `latestPathwayNote` pick the newer copy: **any new change to the pathway must add an event too**. Two are suggested (tap to add) until week 6: knee flexion up to 90° after a meniscus repair, no resisted hamstring work after a hamstring graft. Open limits show beside the Knee flexion goal, in `safetyAlerts` (label "Limit"; pass `onDate` so an ended one says so; the session Context card passes the pathway as it stands), on the athlete card, the assessment print, the phase report, and the session log of the visits that changed the pathway. (4) **Return-to-sport targets:** `rtsTargetsTrack` (`aclTemplate.ts`) judges the eight tests against phase 4's own criteria and the athlete's LSI target; `RtsTargets.tsx` shows them as one folded line in phases 1 to 3 (in phase 4 they are the goals). Tests open by weeks since surgery or by phase, whichever comes first, so a non-operative knee is no longer left waiting; sport fitness counts any of the five tests.

**Step D1: exercises in the session note (2026-12-25).** No migration; additive optional payload field, so an older note opens and prints as before. `SessionNotePayload.intervention.exercises?: SessionExercise[]` (`domain/sessionExercises.ts`): the assessment's exercise line (`name, exerciseId?, side?, sets?, reps?, hold?` in seconds, `load?`) plus `effort?` and `pain?` (0 to 10). A `hold` with no reps is the time of a set ("3 × 3 min"). `cleanExercises` runs in `upcastSessionPayload`. (1) **Who sees it:** `SessionExercises.tsx`, first in Intervention, when the episode has a pathway, or when the note already has exercises; other patients see no change. For those patients the other treatment lists start folded under "Other treatment", and the "Therapeutic exercise" pills are hidden unless one is ticked. (2) **Nothing is filled in on its own:** "Last time" is shown, and **Repeat these** (or the header's **Repeat last session**) copies names and doses, never effort or pain. The history is the episode's earlier completed notes, falling back to the exercises of an assessment (`exerciseHistory`). (3) **Each row** shows its last dose and only the boxes it needs (Hold or Time for held work, Load otherwise); effort, pain, side, the other box and Remove are under ⋯. A typed name takes this patient's own last dose, else the clinic library's; a single-leg name starts on the injured leg. (4) **Hints, never blocks:** "Room to progress" when the knee was fine the morning after, last effort was `PROGRESS_EFFORT` (7) or less, pain 2 or less, and the load is unchanged; "hold the load today" when it was still sore. (5) **Readers:** exercises count as the Intervention for completion, print in the session log and insurer packet after the treatments (`exercisesPrintLine`, effort as RPE), and their names show in the context card's last visit and in `noteSummary`.

**Step D2: exercises for the phase, cautions, walk-run levels (2026-12-25).** No migration; `SessionExercise.phase?` is additive (stamped when an exercise is added, left behind by Repeat). All rules are in `domain/sports/treatmentSets.ts` (`aclTreatment@1`; doses low to medium, owner's decision). Suggestions and cautions only: **nothing is added on its own and nothing blocks**. (1) **Picker** (`ExercisePicker.tsx`, opened by "+ Add for this phase" in the list, or "+ Exercises" beside a goal not met in the session note's condition card, not in the assessment): **Your usual in this phase** first (`usualExercises`: this therapist's completed session notes in the clinic, same phase, most used first, no load), then **Return to running**, then **Suggestions** by goal (`needsWork`: this phase's until met, an earlier one only once a result shows it does not hold) and "Also in this phase". Suggestions can be hidden per therapist on the device (`theranet:acl-suggestions-hidden:<therapistId>`); opening from a goal still shows that goal's. A dose this patient already had wins over both. (2) **Cautions** (`exerciseCues`, by the exercise's **name**, so typed ones get them too) show in the picker and on the day's rows: limits in force that cover the exercise (`limitsOn`), else the usual timing: hamstring graft (nothing resisted to week 6, light to month 4, then Nordics), meniscus repair (no resisted hamstring work to week 6, no loaded bending past 90° to week 12), loaded knee extension (from week 4, 90 to 45° to week 12, with a graft remark), landing and running from week 12, cutting from month 5. (3) **Room to progress** is not given when swelling recorded in the last two weeks is 2+ or has gone up (`swellingUp`), a flare is ticked today, or a limit covers that exercise. (4) **Running** (`runPlan`, phases 3 and 4): opens at 70% quad strength; up a level after a last run with pain 2 or less and a fine morning after, back one when still sore; levels 5 and 6 (no stops) wait for 80%; a revision or meniscus repair is told to aim for 80% from the start; earlier goals not met or not checked are listed. (5) **Common limits** (`suggestedLimits`) now also offer "No loaded bending past 90°" (meniscus repair) and "Loaded knee extension only from 90 to 45°", both to week 12, and hamstring rest for a meniscus repair too. Tapping one opens the limit form filled in, so its end and who set it can be changed before it is added. A repair also shows a line that root, radial and bucket-handle repairs often have stricter limits (the tear type is not recorded).

**ACL review fixes (2026-12-25).** No migration; additive optional payload fields; `aclTemplate@1` thresholds unchanged. (1) **A new note's first save keeps the page.** `/notes/new`, `/notes/new-session` and `/notes/$noteId` are children of one pathless route (`note-editor`, `app/router.tsx`) whose page is `NoteEditorDispatch`. When the first save turns the address into `/notes/<id>` the open editor stays mounted (it calls `onNoteIdTaken(id)` before it navigates, with `ignoreBlocker`; the page keeps that in a ref, not state, because the router's address renders before a state update made in the same moment), so an open Start pathway form or a half-typed limit is not lost; any other change of address opens a fresh editor. A new note address belongs under that route, and an editor hook must not read "no note" while the answer is still for the previous id. (2) **Single-leg squat.** A leg that holds only a landing rating (`{ landing: { R } }`, no `right` / `left`) is read as a result (`readSideEntry`). (3) **Clearing with goals not met needs a reason**, from the same list as Move on anyway (`CLEAR_ANYWAY_REASONS`; "Other" needs words): saved on `pathway.clearance` as `goalsOpen`, `reasonCode`, `reason?` and on the snapshot, and shown on the card, the timeline, the assessment print and beside "Cleared" on the phase report ("11 goals not met (surgeon agreed)"). It asks, it does not stop the decision. An edit later keeps the first reason; clearances from before this have none. **Undo clearance** on the card, or choosing **Not yet** in the sheet, takes back a clearance made in the same note (`undoClearance`: phase 4, active, the earlier decision back from the snapshot's `fromClearance`, its events gone); once another note holds the clearance it cannot be taken back. (4) **Impossible figures** (`domain/sports/plausible.ts`; not cut-offs): knee flexion 0 to 160, extension 60 short of straight to 15 past it, ACL-RSI 0 to 100, TSK-11 11 to 44. The goals list keeps such a figure in its box with "Not saved. Type 0 to 160."; one already in a note (or typed on the Range of motion card, which highlights it) is not read as a result anywhere (`readMeasures`; `implausible: true` is only for showing it to be put right). (5) **Knee extension has one way of typing** (`domain/assessment/kneeExtension.ts`): plain degrees and a button for **short of straight** (the start) or **past straight**, the same on the goals list and the Range of motion card; a typed minus is ignored. Storage is unchanged (joint angle: -5 is 5 short, 5 is 5 past), so older notes keep their meaning; pinned findings and "last" say "lacks 5°" / "5° hyperextension", while prints and key findings keep the signed angle. Other joints keep their sign.

**ACL review, details (2026-12-25).** No migration, no cut-off changed. (11) Starting a pathway after surgery fills the blanks of **Chief complaint** (Knee, side, After surgery, ACL Reconstruction, the date, and Since from it): `complaintWithSurgery` in `domain/sports/pathwayComplaint.ts`. What the physio wrote stays, another region's complaint is left alone, and a date that came from the form follows a later correction there. (12) The form opens on **Post-op** when the complaint says After surgery or its words say so ("ACL reconstruction 3 weeks ago"; `saysOperated`), not when they say planned or awaiting. (13) On a pathway that takes limits, **weight-bearing, knee bend and brace limits are set in one place, the ACL card**; Limits & precautions in Intervention lists them and hides its own three fields unless an older entry holds a value, and Keep does not copy them. (14) **Began at another clinic** is assumed only when the suggested start is phase 3 or later (week 13 on); before that the form opens on Starting here. A phase the athlete was **not seen in here** shows "–" and "not seen here", never a tick, on the card and on the printed report (step state `unseen`), whether or not the pathway was called a join: `phasesSeen` in `domain/sports/join.ts` reads the present phase, earlier notes, confirmations and the timeline. (15) A limit can end on an **exact date** as well as a set week or Surgeon review. (16) For the first 12 weeks after a **meniscus repair**, McMurray's and valgus stress are not suggested in Special tests; the card says so, and they can still be added with + Other (`testsHeldAfterRepair`). (17) Suggested diagnoses start with **After ACL reconstruction** (or After revision ACL reconstruction) once the operation is done, and drop ACL injury.

**ACL review, owner's clinical decisions (2026-12-25).** No migration; no cut-off changed, so `aclTemplate@1` stays. (6) **Quad lag** is a phase 2 goal as well as a phase 1 one, with the same target (none). (7) **Hops** (single, triple, fatigued) read "ready to test" only from phase 3 (fatigued: phase 4) and only with no open weight-bearing or knee flexion limit; an ended limit still counts until someone lifts it. Weeks since surgery alone no longer make them ready; the line says what they wait for ("in Running and landing", "after the knee flexion limit"). `rtsTargetsTrack(ctx, phase, limits)`. (8) A **suggested limit** is saved as `setBy: 'protocol'`, "Usual protocol, not confirmed", wherever the limit is shown or printed; **Surgeon confirmed** on its row, or Surgeon in the form, settles it (`confirmLimit`). Suggested limits saved before this stay "Surgeon". (9) A **knee flexion figure past the flexion limit in force** gets an amber line beside the goal and on the Range of motion card ("100° is past the limit: knee flexion up to 90°, until 21/01/27"; `pastFlexionLimit`, the angle read from the limit's words by `flexionMax`). It is said, never enforced: the result still counts. (10) In the post-op check, **Fever or unwell** or **Wound concern** shows "Contact the surgical team today." (`safetyAdvice` in `domain/sessionSafety.ts`, which also holds the calf line); at an ordinary home visit a wound concern does not.

**Attach pathway sheet (Step 1b slice C, UI, 2026-12-10).** `AttachPathwaySheet` (`features/patients/assessment/AttachPathwaySheet.tsx`, props `open`, `payload`, `patient`, `today` (clinic date from `clinicToday`), `onClose`, `onConfirm(record)`) is a `SheetDialog` opened from the Context card (state in `AssessmentEditorPage`). Fields: Kind (Primary ACLR / Revision / Non-operative), Status (Planned surgery / Post-op, hidden for non-operative, preselected by `defaultStatus`), Side (required to confirm; prefilled from the complaint side), Surgery date (typed Day / Month / Year, day optional so month-only `YYYY-MM` is stored; shows "N weeks ago" via `weeksSinceSurgery`), Graft, Also done (meniscus repair, MCL, cartilage, lateral tenodesis), Surgeon. Non-operative hides status, surgery date, graft, procedures and surgeon. `prefillFromPayload` seeds the sheet once, when it opens, from `chiefComplaint.postSurgical`, the first ACL row of `history.surgeries` and text mentions (meniscus, MCL, graft type, revision), or from an existing `payload.pathway` when editing; it never overwrites typing. A "What it adds" preview lists the `resolveTemplate(kind)` phases with their gate labels; the suggested phase (`suggestedStartPhase`, post-op never starts at 0) is highlighted "starts here" and later phases are greyed. Under 20 (`patientAge`, date of birth else typed age) shows an amber reminder; 20 and over shows "RTS testing is usual from N months" (9 primary, 12 revision) only when post-op; never a block. **Confirm: start at phase N** writes `payload.pathway` (`kind, status, side, surgeryDate?, graft?, procedures?, surgeon?, phase, templateVersion: ACL_TEMPLATE_V1, attachedAt` ISO, keeping existing milestones/events); **Not now** writes nothing. "Join the pathway here", outside results, the condition card and the stepper are Step 2. **Layout and join default (2026-12-14, owner review).** The **Starting phase** is always a visible selector (Pre-op, 1 to 5; 1 to 5 for non-operative) directly under the surgery date (under the injury date for non-operative), with the caption "Suggested phase N from the surgery date" or "You changed this from the suggested phase N"; it is hidden when editing (a phase move is made on the condition card). "Joining from another clinic?" defaults to **Yes, already in rehab** on a new post-op pathway whose suggested phase is 2 or later (earlier phases cannot have been seen here), and its helper line follows the chosen answer (the "not seen at this clinic" wording only for Yes). The "RTS testing is usual from N months" and under-20 notes sit under the starting phase, next to the surgery date. "What it adds" shows only the starting phase's criteria; **Preview all N phases** expands the rest. The sheet is wider (`SheetDialog wide`), the date boxes have a clear border, "Day is optional" stays next to the weeks-ago text, and Surgeon has an example placeholder. **Redesign (2026-12-24, replaces the layout and wording above; the saved record is unchanged).** Titled "Start the ACL pathway" / "Edit the ACL pathway". Two columns from the tablet breakpoint, one on phones. **Injury and surgery**: Knee, Treatment (was Kind), Stage (was Status), Surgery date (or Injury date), Graft, Also done, Surgeon. **Where to start**: Rehab so far ("Starting here" / "Began at another clinic", was "Joining from another clinic?", same default), then **Starting phase** as a list of named phases with their usual timing; the suggested one is tagged "Suggested", earlier ones "Not seen here" on a join, and only the picked phase shows its goals (`goalText` labels). This list replaces the number chips, the "What it adds" preview and "Preview all". The return-to-sport month note shows only while that time is still ahead. Other-clinic results open from **+ Add their test results**; a complete result left in the boxes is saved on start even if Add result was not tapped. The button reads "Start at phase N" (or "Start at Pre-op"). Edit mode shows Operation details in the second column and never the phase.

### 3. Revenue & Invoicing

#### Revenue Split
- **Per-visit computation** at billing time with rate snapshot storage
- **Model**: BM Share (75% configurable), Post-Tax (90% of share), TDS (configurable basis), HV share
- **Rounding**: half-up to the rupee, once per visit — rollups reconcile by construction

#### Invoice Issuance
- **Server-issued gap-free sequential numbers** per clinic per FY per series (`'main'` and `'ip'`). Inpatient bills use `clinics.ip_invoice_prefix` (defaults to `${invoicePrefix}IP`, e.g., `BMIP/26-27/0001`) and increment an independent `invoice_counters` row (`series = 'ip'`). Configurable in Settings → Billing & Invoicing with real-time preview and uppercase alphanumeric validation.
- **An invoice must match its visits** (`check_invoice_matches_visits`, called by `issue_invoice` and `amend_invoice` after
  the visits are stamped): at least one visit; all visits one patient, and that patient the invoice's, matched by permanent id (`patientId` on the snapshot; an amendment must keep the original bill's patient), since the Patient ID can be edited after issue; **all visits belong to a single department** (`location`), strictly preventing mixed-department bills; a total above
  zero ("Nothing to bill"); the total equals the sum of the visits' bills; the line items add up to the total. A refusal
  rolls back the call, so the gap-free counter is not used. Existing invoices (three ₹0 ones among them) are untouched. `AmendInvoiceDialog` limits available visits to uninvoiced visits from the invoice's own department.
- **Clinical details come from every visit billed**, including the package sessions issuing pulls in (`invoiceService.visitsOnInvoice`; `src/domain/invoiceClinical.ts`): place of service is the one place all
  the visits were at, or `mixed` (with `locations`, printed "Clinic and Home"); `ward` is a third place; treatments are
  every treatment done, once each, plus each visit's own words (200 characters at most); the referral block (diagnosis,
  ICD code, referring physician) is read from the note written for the visits, else the latest completed note up to the
  last visit (`pickReferralNote`), and for front desk by `get_invoice_referral_for_visits(visit ids)`, which also returns
  the ICD code. The ICD code is kept only while the diagnosis text is the note's; editing the text drops it. A bill
  covering more than one day prints a "Treatment period" row, each line records its `location` (one place, or none for a
  package spanning places; older bills lack it and read as clinic), lines are ordered clinic, home, inpatient, and a bill
  that mixes places prints the place ("Clinic" / "Home visit") under each service name; the clinical block lists Place of
  service, Treatment and Treatment period on the left and Diagnosis / Ref. Physician on the right, so a bill with no
  referral has no gap, and a bill with a line whose dates are shown as a range
  ("01/11/26 – 30/11/26 (12 sessions)") says "Full session dates are in the session log." Editing the clinical details
  after issue (EditInvoiceDetailsDialog) changes the printed bill silently: nothing on it says it was edited (corrections
  are not advertised), and changing the diagnosis text there drops its ICD code too; the before/after is in `audit_log` and
  `editedByBiller` stays in the snapshot. A bill with nothing else still saves the section when the place is not the clinic
  (`hasClinicalContent`), so a home visit always says where. "Up to the last visit" is decided by the clinic's date. A
  package spanning several places shows no place tag; the review step and insurer packet show the same tags as the bill
- **Bill lines group by place as well as service and price**: a home visit and a clinic visit of the same service are
  separate rows (`unitGroupKey`: a clinic visit's key is unchanged, home and ward add their name). Packages still group by
  their package. Issued invoices are never regrouped
- **Immutable once issued** via DB triggers
- **Printable** on A4/A5 with clinic letterhead + optional partner-hospital branding
- **Letterhead** (`PrintLetterhead`, shared by bills, advance receipts, the clinical note, the session log, the insurer packet and the Settings preview):
  two-column header (`minmax(0,1.35fr)_minmax(0,1fr)` at `doc-wide:`/`print:`, top-aligned `items-start`, stacking on a narrow screen). `doc-wide:` (`index.css`) is `sm:` plus "always inside `.doc-fixed-page`": the Settings preview is a full A4 page shrunk to fit, so the phone's width must not decide its layout. Use it, not `sm:`, in `printChrome.tsx`. Logo and clinic name on the left — clinic name steps down by length with `text-wrap: balance` (A4: `<=28` chars 24px, `29–46` chars 20px, `>46` chars 18px; A5 compact: `>36` chars 17px, else `text-xl`), with the optional tagline (Settings → Clinic profile, 60 characters) and, if any, one small "In partnership with" line under the name; address, phone, email and GSTIN right-aligned on the right (`max-w-[280px]` at `11px` on A4, `max-w-[185px]` at `9.5px` on A5). In Settings, `LetterheadPreview` scales the sidebar thumbnail and renders the expanded modal at crisp `1:1` (`794px`, scrollable) whenever the container is `>=794px` wide (scaling only below `794px`). On `InvoicePrintPage`, when `clinic.address` is empty, a `no-print print:hidden` link (`MissingClinicAddressNotice`, outside the PDF `contentRef`) reads "Add your clinic address and logo so they appear on bills →" and opens Settings → General
- **One look everywhere:** `.doc-paper` tokens (teal, dark enough to read in grey) serve the screen, the shared PDF and every
  printer, with no separate black-and-white style. Total has no fill and no rules (bold, larger, in the heading colour), with a gap before the Payment details table; only the service table
  heading and the Payment details heading carry a very light tint, and both also have rules, so a printer that drops
  backgrounds loses nothing
- **Bill layout:** top block in `DocFieldList` rows: Patient (name, ID, age/gender, phone) left, Bill (number, date,
  therapist with registration number, status) right, then a "Clinical details" block (diagnosis with ICD code, referring
  physician; place of service, treatment) shown row by row only where filled. Under the service table, `BillTotals`:
  Subtotal / Adjustment / Total in one right-hand column, then ONE "Payment details" table whose left panel lists each
  payment (date, mode, reference, amount) and whose right panel (same column as the totals) shows Amount paid, "Excess
  received" if the patient paid more than billed, and Balance due. Terms and signature are one block at the foot, with
  the therapist's name under the line when the bill has one therapist; a signature image that fails to load prints as a
  blank line (never a broken-image icon). The block follows the content with clear space above (not pinned to the page foot), so a one-service bill has no gap in
  the middle; `DocSpacer`s between the header, patient/clinical details, table and totals share the page's free height up
  to 40px each and shrink to a sliver on a long bill. The footer moves to page 2 together on a long bill
- **Payment reference:** an optional note on every payment (Take payment, and Log visit's "Collected now"), labelled by
  method (`paymentReferenceField`: UTR / transaction ID, cheque number and bank, approval code, transfer reference,
  receipt number; none for the partner). Stored in `payments.notes`, no schema change. The ledger
  (`buildInvoicePaymentLedger`) carries it as `reference`; a payment drawn from an advance reads "Advance" with the
  advance's receipt label (`advanceReceiptLabel`)
  **Many payments fold (2026-12-12, updated 2026-12-13):** `condensePaymentRows` (`domain/invoicePaymentLedger.ts`) first coalesces slices of one lump-sum payment allocated across multiple visits on the same invoice (identical date, mode and reference — including UTRs and advance receipts) into one summed line; past 5 remaining rows, payments with no reference are folded per mode into one line ("UPI · 15 payments", first – last date, the sum), while distinct references keep their own line and Amount paid / Balance due are unchanged.
- **Document title**: "BILL" while outstanding, "BILL CUM RECEIPT" once paid — not
  "Invoice"/"Tax Invoice", which reads as GST terminology that doesn't apply to
  (generally GST-exempt) healthcare services and doesn't match how insurers/TPAs
  expect these documents to be labeled
- **Online-only** — gap-free numbers require the server counter
- **TPA-facing print layout**: dates-of-service get their own column,
  "Catalog price" becomes "Rate" (per-session, `/session`), a treatment
  period line ("Treatment period: 1 Jan – 15 Jan") sits above the
  itemization, and the old "Show visit dates" checkbox is gone — dates are
  always shown now, for legacy invoices too. See "Invoice line items (v2)"
  and "Clinical context on the bill" under the `invoices` schema entry
  above for what actually changed underneath.

#### Payment Status Badge & Collect Action
- **Paid ₹X extra** (badge kind `overpaid`, amber): more was collected than was billed; its tip says to check whether it was
  collected twice. Nothing is refunded or changed by it.
- **4-state display collapse** (`src/domain/paymentState.ts`'s
  `paymentBadge()`) over the raw 6-state `VisitPaymentState`: Paid /
  Partial / Due / Overdue / (no badge for `zero_session`). A visit reads
  **Overdue** once its bill has sat unpaid past `OVERDUE_AFTER_DAYS` (30) —
  the clock anchors on `visitDate` for an uninvoiced visit, or
  `max(visitDate, issuedAt)` once an invoice exists, so a package invoiced
  weeks after the visit gets a fresh 30-day window instead of reading
  Overdue the instant it's issued. A `partially_collected` balance past the
  threshold gets Overdue's urgent tone while keeping its "₹X of ₹Y" label —
  losing the partial-payment detail on an already-informative row would be
  a regression, not a simplification.
- **Collect promotion**: wherever money can still be taken (`take_payment`
  available), the passive status pill is replaced by a filled `Collect ₹X`
  button rather than shown alongside it; `Give bill` (was "Issue invoice") moved out of the
  visible row entirely into the row's kebab menu, so there's exactly one
  primary action per row. Two independent implementations both carry this
  (the desktop table's `PaymentStatusDisplay` and the mobile
  `SharedVisitCard` — confirmed they were never actually sharing markup
  despite an old doc comment implying otherwise) plus Log visit's "Last
  visit" summary tile, a third, easy-to-miss `PAYMENT_CHIP` consumer.

#### Needs-Receipt Queue
- **Ledger → Invoices tab**: a "Needs receipt (N)" section lists every
  visit that's `collected_no_receipt` (money taken, no invoice ever
  issued) clinic-wide, oldest first, each with a one-click "Give bill"
  into the existing dialog. `dashboardService.needsReceipt()` is the single
  source of truth for both this section and the tab's own count badge, so
  the two can never disagree — deliberately unbounded (no date filter),
  matching the sibling `outstandingInvoices()`'s own precedent, since a
  backlog like this is by definition old and shouldn't vanish behind a
  Ledger date preset.

#### Issue Invoice Right After Logging a Visit
- **`NewVisitPage.tsx`'s post-save screen** ("Visit logged") gained an
  "Give bill" button (originally "Issue invoice"), gated on `canBill` (same entitlement/role check
  every other invoicing entry point uses), alongside the existing "Add
  clinical note"/"Log a separate visit for {patient}"/"Done" actions — billing staff no longer
  have to leave the page and find the visit again on Ledger/Workspace to
  invoice it immediately. Opens the same `IssueInvoiceDialog` those two
  pages use (`returnTo="/visits/new"`, added to `INVOICE_PRINT_BACK_TARGETS`
  in `router.tsx`), built from fields already computed at save time
  (`serviceLabel`, `isPackage`, `alreadyCollected`) rather than a second
  query — no new invoicing logic, just a third call site into the existing
  dialog/service.

#### Payment Status & HV Settlement
- **Three-fact payment model**: Billed / Collected / Receipted
  - Distinguishes cash collected without receipt from issued-but-unpaid invoice
  - Neither reads as the other
- **Zero-bill visits are labeled by why, not just that**: `zero_session`
  (bill = ₹0) covers two situations staff read very differently — a
  **package continuation** (session already billed on an earlier visit
  in the same package, `sessionIndex`/`packageTotal` both set — labeled
  "Package"/"package session") vs. a **standalone complimentary visit**
  (never meant to be charged, no package involved — labeled
  "No charge"/"complimentary session"). Both share one `VisitPaymentState`
  (nothing to collect or invoice either way); only the label differs,
  computed per-row from session/package fields via
  `isPackageContinuation()` (`src/domain/paymentState.ts`) rather than
  stored on the state itself.
- **Dues = what visits still owe** (`visitDuePaise` / `hasDue` in `paymentState.ts`, the single definition): `uninvoiced` and `outstanding` owe the whole bill, `partially_collected` owes bill − collected, everything else owes nothing. Used by Workspace's Dues tile (`duesSummary`), the Ledger's **Not collected** filter (which includes part-paid visits) and the Ledger totals line (billed = collected + outstanding, a part-paid visit splits), the patient profile's Outstanding, the Patients list's "due", and `todayWorklist.outstandingPaise`. `outstandingInvoices` (invoice-flag based, misses uninvoiced visits) now only feeds the Ledger's "Unpaid invoices" card; like the Invoices tab's Outstanding tile it counts **invoice total minus payments recorded on the invoice's live visits** (`OutstandingInvoiceRow.remainingPaise`; rows show "of ₹total" when part-paid), so partial payments never inflate what is owed. **Invoice paid/outstanding status is reconciled from that balance** (`paymentService.reconcileInvoiceStatus`) after any money write that bypasses `recordInvoicePayment`: applying an advance (`advanceService.applyAdvance`) and amending an invoice (`invoiceService.amendInvoice`, whose new invoice would otherwise have no status row and read as paid). Issuing an invoice whose status write fails now warns with a Retry on the success screen instead of logging to the console. **Lookups use indexes, not clinic scans:** Dexie v23 adds `payments.advanceId` and `[clinicId+receivedDate]`; invoice balances and reconcile use `visits.listByInvoiceId`, an advance's draw-downs use `payments.listByAdvanceId`, and a day's payments (Daybook) use the compound index. `reconcileInvoiceStatus` also runs after a direct payment on an invoiced visit, and (best effort, after the money is saved) after applying an advance. **Payment dates:** `TakePaymentDialog` has a *Date received* field defaulting to today (not the visit date), so collecting on an old visit lands in today's Daybook; "Collected now" while logging a visit uses the visit date capped at today (`receivedDateAtVisit`). A payment that fails after its visit saved leaves the visit in place and shows the saved screen with the error and Take payment, not the form (a retry would duplicate the visit). Each row there acts directly (billing roles): **Take payment** when the invoice still has a live visit (`OutstandingInvoiceRow.visitId`), otherwise — the visit was removed, so no payment can be recorded against it — **Review and void**, which opens the invoice where *Void invoice* lives. The Invoices tab applies the same rule: it only offers Take payment when the invoice has a live visit.
- **The Patients list's "due" leaves out inpatient visits**, like the profile's Outstanding (2026-12-25): any visit with an `inpatientVisitBillingMode` is paid by the partner or on the stay's bill, not collected visit by visit.
- **"Collected now" at invoice time records the cash**: `IssueInvoiceDialog` calls `paymentService.collectInvoiceNow` — it logs whatever the invoice's visits haven't received as a `payments` row (method from the chosen payment mode: UPI→upi, Cash→cash, Card→card, Insurance→bank_transfer; received today) and marks the invoice paid. Flipping only the paid flag left the cash out of the Daybook and the by-method totals, which are built from `payments`. A visit saved as "paid" already logged its payment, so nothing is added twice.
- **The Workspace "Collected" tile is money received today** (`dashboardService.receivedOnDate`): payments received that day (not those drawn from an advance) plus advances deposited — exactly the Daybook's total for the day, which the tile opens; a therapist login counts only payments against their own visits. It is no longer the sum of today's visits' bills, which missed a payment today on an older visit and a part-payment. A printed bill (`InvoicePrintPage`) now shows **PART PAID** with "Received ₹X · Balance due ₹Y" for a part-paid invoice, and shows no PAID/DUE stamp until the payment status has loaded (it used to flash PAID).
- **Partial payments against an invoice**: recording an amount less than
  the invoice total leaves it `outstanding` with the balance tracked, not
  a full-or-nothing toggle. No amount column exists on `invoice_payments`
  (invoices are immutable, and that table is just a paid/outstanding flag)
  — instead the amount is logged as a visit-scoped `payments` row, the same
  mechanism the no-invoice direct-payment path already used, via
  `paymentService.recordInvoicePayment()`. A payment entered against an
  invoice spanning several visits (a package billed together) is allocated
  across those visits in date order, each visit's own bill as the ceiling
  for what lands on it, so every visit's individual payment state stays
  correct. The invoice flips to `paid` automatically once the running
  total reaches its total. (There is no bare "Mark paid" toggle any more:
  it flipped the flag without recording any cash. The Invoices tab offers
  "Mark outstanding" only for an invoice flagged paid with no payment
  recorded against its visits, to undo a mis-click — `canMarkOutstanding` in
  `src/domain/invoiceStatus.ts`. The Invoices tab reads a missing status row
  as **paid** (`invoiceRowStatus`), like every other screen.) Entry
  points: the Invoices tab's "Take payment" action (works for
  multi-visit invoices), and the existing "Take payment" dialog on any
  visit card (works standalone; for an invoiced visit it now looks up and
  is bounded by that invoice's real total rather than assuming one visit
  is the whole bill).
- **Correct, move, remove or refund a payment** (`PaymentsSheet`, `paymentChangeService`, migration `20270211100000`): opened from a
  visit's menu ("Payments and refunds"), a Daybook row ("Change") and, for advances, the patient page ("Change or refund"). Admin and
  front desk only (`usePermissions().canChangePayments`, `can_change_payments` on the server), online only, always with a reason.
  A **refund** is its own `payments` / `patient_advances` row with a negative amount, `refund_of` naming the original and the day the
  money went out, so every sum is right by itself; the amount shows as due again. A **correction** changes the row in place; before,
  after, reason and who go into `payment_changes` (append-only, readable by admin and front desk). Money spread over a bill's visits
  reads and changes as one payment (`domain/paymentLines.ts`); its amount can't be edited, only removed and taken again. Money drawn
  from an advance goes back on the advance. The functions recompute the bill's paid / outstanding flag, take a request id (a retry does
  nothing twice) and the amount the person saw (someone else's change is not overwritten). `keep_payment_corrections` /
  `keep_advance_corrections` stop an older copy on another device from undoing a change. Refunds print on the bill as
  "Refund (Cash)" below zero; the reason never prints. Checks: `supabase/tests/payment_changes_checks.sql`.
- **Split or part payment on New Visit** (`domain/splitPayment.ts`, `SplitPaymentFields.tsx`): "Split or part payment" replaces
  the method chips with amount + method + reference rows. Typing the first of two fills the second with the rest; a total under
  the bill is allowed and the rest stays due; over the bill, or over the advance on file, is refused. An advance can be one part.
  Each part is its own `payments` row. The advance line says what will be left after the visit.
  With "Log on other dates" each day gets the same parts and all days draw on the one advance: the line counts every day and
  shows what will stay due, and after saving any day collected short of what was entered is named with the amount (`missedPaise`).
- **How an invoice was paid** always comes from its `payments` rows, never `invoices.payment_mode` (picked at issue; only a
  fallback for a paid bill with no payment on record). One wording for lists and print: `paymentModeLabel` / `invoiceModeLabel`
  (`domain/invoicePaymentLedger.ts`): "Cash + UPI", "Advance (UPI)", "Collected by {partner}", "Insurance" (a bank transfer whose
  note is `INSURANCE_PAYMENT_NOTE`). `IssueInvoiceDialog` asks for no method when the visits are already paid in full.
- **Printed bill:** PAID / "BILL CUM RECEIPT" shows only when the ledger's balance is zero, whatever the stored flag says (lists
  still read a missing status as paid). A bill that used an advance prints what is left on file, with the date printed. The
  patient's phone goes through `tidyPhone`, since older snapshots hold the country code twice.
- **Split one collection across payment methods** (e.g. part cash, part
  UPI): `TakePaymentDialog`'s "Split across methods" toggle replaces the
  single method dropdown with a list of `{amount, method}` rows that must
  sum to the entered total. This was always possible by reopening the
  dialog once per method — `payments` has no invoice-level singular
  method constraint, it's already a multi-row ledger — the toggle just
  does the same sequential `recordInvoicePayment`/`logPayment` calls in
  one sitting instead of three round trips.
- **Payouts** (Numbers › Payouts tab, `PayoutsPage.tsx`) shows the HV settlement card for variance tracking. The settlement card (`PartnerSettlement.tsx`) offers **Pay the balance** (or **Record the balance received** when the partner owes the clinic): it opens the payment form with the open amount (`settlementBalance.duePaise` minus payments, shown only once payments have loaded) and today's date in the clinic zone. Removing a payment asks first, is guarded against a double tap and needs a connection: it is deleted on the server first (the tombstone takes it off every other device), then here. Offline nothing is removed and it says so. The Payouts header says how fresh the figures are (`syncFreshnessCaption`: "As of last sync …" or the unsynced count), and the Overview and therapist year tables mark a month whose pay is locked (`LockMark`, from `payoutsYearService.lockedMonths`) and become cards on a phone. The Partner tab also lists **earlier months of the same financial year that still have a balance** (from `payoutsYearService.partnerYear`) with an Open button.

#### Advance Payments
- **Department-scoped advances** (`patient_advances.department`): Each advance belongs to a specific department (`'clinic'`, `'home'`, or `'ward'`). Record advance dialog defaults to the active department. Draw-downs (`advanceService.applyAdvance`) enforce single-department matching: an advance can only pay for visits in the same department; cross-department draw-downs are rejected with a friendly error. `TakePaymentDialog` displays and applies advance balances scoped strictly to the visit's department. `AdvanceReceiptPrintPage` displays the department and scopes balance computations accordingly.
- **Record ahead of treatment**: Patient Profile's "Record advance" button
  logs money received with no visit attached yet — amount, method, date,
  optional note — and prints its own small receipt (`ADVANCE RECEIPT`,
  A5, no dates-of-service block, "Adjustable against future treatment").
- **Draws down against real visits**, not a separate ledger: applying an
  advance writes ordinary `payments` rows (stamped `advance_id`), so every
  existing payment-state computation, badge, and report already handles it
  correctly with zero special-casing. `TakePaymentDialog` surfaces "₹X
  advance available — apply" whenever the patient has an open balance,
  applying oldest-advance-first and capping at what's actually still owed.
  An advance flips to `exhausted` automatically once its balance reaches
  zero.
- **Not visible anywhere payment-state is read** until drawn down — an
  unapplied advance balance shows only in the two places above (the
  Patient Profile pill, `TakePaymentDialog`'s nudge), never in the
  needs-receipt queue, dashboard KPIs, or a visit's own badge.

#### Daybook (End-of-Day Reconciliation)
- **Ledger → Daybook tab**: a dedicated log for front desk and admins to reconcile cash and electronic payments at the end of the day.
- **Places in one Daybook (step 9, 2026-12-31):** a clinic with more than one place gets **OP only / All places** on the toolbar. All places puts each place in its own column of Collections with a total for each and one for all, and shows the place on every transaction. `totalsByPlace` (`src/domain/dayClose.ts`); what the partner collected stays on its own line and out of the totals.
- **Close the day (2026-12-31):** `CloseDayCard.tsx`, beside Collections when the Daybook shows a single day that has come. Expected cash (what the page shows), counted cash, the difference in words, a note. Admin, manager and front desk (`canCloseDay`; `can_close_day` on the server). Online only, through `close_day` / `day_close` (migration `20270215100000`, table `cash_day_closes`, closed to the app directly). One row per day and place (`all`, `clinic`, `home`, `ward`); counting again keeps the earlier counts in `earlier`. Closing locks nothing: if the day's cash changes later the card says what it is now.
- **Workspace layout (2026-12-31):** the day (Appointments, Today's visits) keeps the full page width. From 1000px Enquiries and Follow up sit side by side below it; from 1850px the page grows to 1920px and they take a 24rem column beside it (`pageWidth.ts` `workspace`). Phones have one "+ Add" button (Book, Check in) on the Appointments card.
- **Find a patient (2026-12-31):** `PatientFinder.tsx`, a search button in the top bar (iPad and computer) and beside the greeting on the phone's Workspace. The window opens from the top at one size (a phone's keyboard comes from the bottom) and lists today's booked or seen patients until something is typed. Name, patient ID or 3+ digits of the phone (`findPatients`, `src/domain/patientSearch.ts`); from the device, so it works offline. On iPad widths the top-bar names sit small under their icons.
- **Ward list and discharge (2026-12-31):** Discharge sits beside Edit stay on Workspace → Inpatients. After a discharge the app asks about ward rounds still booked ("Cancel them" / "Keep them"), then offers the bill as the patient page does. Admission and discharge dates cannot be in the future.
- **Smaller step 9 rules (2026-12-31):** a monthly expense retried after a failed save reuses the ids of the first try; the Ledger CSV holds the rows on screen and names every filter; a new booking link is saved to the server first, so a taken link is never shown as saved; "Finish setting up" does not count its optional items (logo and signature, invite); a clinic made by a try whose answer was lost is used, not made twice; ended home programs do not count toward the plan's limit (`hep_program_live`, `hep_check_program_room`); the old-visits import takes a tab named after any month and skips visits already here; approving leave on a person's page shows cover, who else is away and booked appointments; "leave taken this year" counts only days that have come; withdrawing approved leave tells admins and managers (`send-push` must be deployed for the notice); Home and IP hours can start on the half hour; dates from another year say the year on the patient page and in visit lists.
- **Role-gated**: Visible only to roles with billing access (admin and front desk, or governed by the clinic's billing access toggle).
- **Payment tracking**: Shows physical collections for the selected day, explicitly excluding advance drawdowns (to prevent double-counting) while logging the initial advance deposit on the day it was received.
- **Discount transparency**: Explicitly logs all discounts given that day, including the mandatory adjustment reason, to ensure staff accountability for lowered prices.
- **Date presets**: Includes "Today", "Yesterday", "This week", and "This month" presets to quickly review the relevant reconciliation window.

#### Billing Access Control
- **Clinic-level toggle** restricts who is allowed to issue invoices
  - "Everyone" vs. "Billing staff only"
  - Enforced server-side inside `issue_invoice()` RPC, not just hidden in UI

#### Monthly Report
- **Fiscal-year-aware** (Apr–Mar)
- **Department-scoped Reports (`useDepartment()`)**:
  - Reports overview (Trends), Monthly statement, Ledger → Credits, and print views (Monthly ledger print, Trends review print) scope strictly to the active department.
  - Totals in `reportService.monthly`, `reportService.totalsForRange`, `dashboardService.revenueTrend`, `repeatVisits`, `monthlyNewCounts`, `monthlyCollection`, and `referralStats` equal exactly the active department's visits.
  - Legacy `CareLocationSplitCard` and `domain/careLocationSplit.ts` ("By place" card) are removed in favor of the universal department switch.
- **Numbers unified header & compact mobile layout (Steps 1F–1I):** `ReportsPage.tsx` renders a single slim toolbar row — a non-wrapping scrollable tab strip (`Trends`, `Monthly statement`, `Payouts`, `Expenses & P&L` for Admins / `Expenses` for Managers) on the left, and the active period control on the right (`Trends` has its own month bar, below; compact single-row `FY` + `‹ Month ›` + `[All departments]` badge on the monthly tabs, hiding `Month` on whole-year Payouts `Summary`). Redundant cross-tab text links are removed (the shared top tab bar carries `?year=&month=`) and remaining Numbers row/card actions use canonical pill buttons (`pillPrimary` / `pillAccent` / `pillNeutral` / `pillSm*`). Monthly P&L shows an accrual-vs-cash cue (`Collected ₹X · ₹Y uncollected`), a locked-month visit-drift notice when visits changed after locking pay, and a 1-click **"Copy N operating expenses from <Prev Month>"** helper on empty months. `MonthlyStatementPage.tsx` also surfaces `Collected / due` (linking unpaid dues to `Ledger`) on partner clinics where the clinic collects payments. Payouts flattens to 2-level inner tabs (`Therapist pay · [Partner settlement] · Summary`, with `TherapistYearTable` inline inside `Summary`) and shows month payroll totals (`Total net pay · Paid · Still to pay`) in `MonthBanner`.
- **Several months of revenue: use `reportService.monthlyMany`, never `monthly` in a loop.** It reads visits, service lines, shares, therapists and the clinic once, then runs the unchanged monthly calculation for each month (`dashboardService.revenueTrend`, so the Trends chart and table, Team performance and the printed review).
- **Trends flow & non-redundant Team performance scorecard (`ReportsOverviewPage.tsx`, `RevenueTrendMonthTable.tsx`, `TherapistComparisonCard.tsx`, `TherapistComparisonTable.tsx`, `useTherapistUtilisation.ts`):** The KPI strip follows `focusMonth` with a **`‹ Month Year ›`** stepper (plus a one-tap **This month** reset on past months) synced with `?year=&month=`; stepping back past the start of YTD (e.g. Jan 1st) expands to `6m`/`fy`/`mom` automatically so completed prior-month KPIs stay reachable at month rollover. On the current running month, Compare chips use plain wording (`vs last month` · `Same day last month` · `Month-end projection`); on completed past months, pacing/projection hide in favor of `Comparing <Month> vs <Prior>`. Sections flow `Revenue trend → Team performance → Clinic capacity → Enquiries → Referral sources → Single-visit patients → Treatment modalities`, and the jump buttons follow the same order. `Month-by-month breakdown` orders months newest-first, collapses leading zero-activity months behind a toggle (no `+₹0` noise), and previews transiently on hover without hijacking selection. `Team performance` (visible to Admin and Operations Manager while HR is on via `useShowTherapistComparison`; `useTherapistUtilisation` queries `{ clinicId, from, to }` instead of scanning full history) shows **Visits / day**, **Utilisation** (`Worked ÷ shift hrs`, showing `"Set shift hours"` + hours worked instead of a clinic-hours fallback `%`), **30d Retention**, **Packages**, **Avg / visit**, and **Net share**, keeping the multi-month **Therapist trend** panel expanded below by default on the top therapist. **Layout (2026-12-14):** on a phone (`useIsPhone`) the scorecard is one card per therapist (name and net share on top, a 2-column grid of visits/day, retention, avg per visit, packages, and a utilisation bar) with a Sort by picker instead of column headers; tablet and desktop keep the table (the printed Trends review forces the table with `layout="table"`). People with no visits, net share or packages in the period fold into one "N with no visits this period" line with Show/Hide; "Set shift hours" shows once (the footer names everyone who needs hours); zero packages and zero net share show "—". The separate Therapist-trend pill rail is gone: tapping a card or row picks who the trend charts show. Also: Payouts Summary lists only months with pay, partner activity or a lock (plus the current and selected month), Expenses & P&L puts its toggles on their own row, and the Expenses "Repeat every month" box is a little roomier. **Redesign (2026-12-31, replaces the 2026-12-14 table layout):** a **Contribution to revenue** bar (`ContributionBar.tsx`, one bar with every therapist's share of the focus month, **Net** by default with a **Billed** switch: net credits package sessions and shared visits to whoever gave them, billed puts the whole package on the biller) sits above the table; picking a name in the bar, a table row or a phone row is one selection that also opens that person's trend charts, which show the same colour, the same month and their contribution in that month and the one before. The table has one figure per cell: Therapist (days worked and visits a day under the name), Visits, Utilisation (percentage with a small pie), New patients, Repeat visits, Packages, Avg / visit (whole rupees) and Net share, with a **Clinic** total row, no Top badges or bars, and explanations in **About these figures**. On a phone each therapist is one short row and the selected one opens the rest. Visits is `patientsTreated` in the table and in the trend charts. A new package counts once, for the therapist who gave its first session (`monthlyNewCounts` reads packages clinic-wide even when asked about one therapist). **Month bar and order (2026-12-31, later the same day; replaces the stepper, the period buttons and the order above):** `NumbersMonthPicker.tsx` sits in the bar that stays while the page scrolls, beside the section names and a print icon. Its arrows move one month; the name opens the year's months, **Back to this month** and **Charts show** (`6 months` · `Calendar year` · `Financial year`). Numbers opens on 6 months (`period=6m`), so January is not a one-month page. `buildTrendMonthsInRange` moves the window to an older month and keeps the chosen period; `ClinicUtilisationCard` follows through `lastMonth`, the print through the same URL. Team performance runs table (highest **Net share** first, each person's colour by their name), contribution, then that person's charts, and a tap never scrolls the page. Repeat visits, New patients and Packages follow the department like Visits, and the **Clinic** row shows the clinic's own Repeat visits and New patients. **Month by month** has the columns Month, the revenue label, Change, Change %, Visits, Change % and Avg / visit, each change being from the month before (on a phone the changes sit small under their figure); a running month says "so far", and the first month shows no change.
- **Enquiries card (Numbers › Trends; admin, manager and front desk only; redone 2026-12-28).** `EnquiriesStatsCard.tsx`, under **Where patients come from**, with a switch between the selected month and the whole trend period (6m / YTD / FY); there is no period control of its own. A line of what is **open now** (any month: calls overdue, not contacted yet), then four tiles for appointment requests received in the period: **Booked an appointment** (a % only for 10 or more requests), **Came to appointment** (out of bookings less those still ahead), **Came back again** (a second visit or a package; someone whose first visit is under 14 days old is left out until then; the one rule is `domain/cameBack.ts`), and **Billed from enquiries** (those patients' bills from the appointment date), replaced by **Replied within a day** for anyone who does not see revenue. Below: **Why they did not book** (close reasons) and **People who first asked a question** (general enquiries, plus requests that still carry a `topic`: became a request, answered, did not go ahead, still open). Rows closed as `duplicate` are not counted anywhere. Arrows compare with the month before (month view only). Dates are the clinic's zone. Counts come from synced tables (`dashboardService.enquiryJourney` -> pure `domain/enquiryStats.ts`); requests carry no department, so the card covers all of them. The printed Trends review carries the same four figures, the reasons and the question count for its month (admin and manager).
- **Referral sources (Numbers › Trends; redone 2026-12-28).** `ReferralSourcesCard.tsx`, under **Where patients come from** and following the same month / period switch, for the active department. Counts **new patients**: the date of a patient's first visit in that department, the same rule as the New patients tile. **By source**: new, came back (`domain/cameBack.ts`; a % only from 10 people) and billed so far. **By person**: every doctor, hospital or patient who has referred anyone (spellings merged by `normalizeReferrerName`, a linked patient by name, online channels and the "Other" source's free text left out), with the last referral date, amber when someone who sent 2 or more has sent nobody for over 60 days. **New patients each month** covers the trend period from its first month with a new patient as a bar chart and a shaded table, side by side from `desktop:` and behind a Chart / Table switch below it; the month still running is dashed. Choosing a source filters the chart and lists its new patients **last in the card**, so nothing above moves. Patients with no source are counted on their own line, and **Add sources** lists them. Billed shows only to an admin, or a manager who sees revenue. Patients who were registered but never visited are not counted. Pure `domain/referralStats.ts`, read through `dashboardService.referralStats`.
- **Referred by (Add / Edit patient; 2026-12-28).** `ReferrerField.tsx` is one box for sources that ask a follow-up or are a patient referral. It offers the clinic's patients (patient referral only; picking one stores `referredByPatientId`), names already used for that source with their counts, and a **Did you mean** for a near-miss spelling (`closeNames`). Whatever is typed is saved as typed; nothing is merged or corrected by itself. The Add patient sheet also takes the **Referral source from the newest enquiry with the same phone number** (`enquirySourceFor`) until staff change the field. A patient created from **Start note** (`StartVisitSheet`) takes it from the appointment's enquiry, else the same phone rule.
- **Therapist pay** (`TherapistEarningsCard.tsx`, on **Numbers › Payouts** (`/insights?tab=payouts`, `PayoutsPage.tsx`: a month picker shared via `?year=&month=` with Monthly statement, plus three sections: **Summary** (the default: the elapsed months of the chosen financial year, one row per month with partner share / paid / balance and therapist earned / paid / balance, summary tiles, and a "To pay now" list of past months with an open balance; the month still running shows "Month open"; `PayoutsOverview.tsx`, figures from `payoutsYearService`, which calls the same services each month's own screen uses so rows cannot disagree with them), **Partner settlement** and **Therapist pay** (This month, or **Whole year**: one row per therapist and one column per month, orange where not fully paid, `TherapistYearTable.tsx`); on **Numbers › Trends**, Front desk sees operational KPIs/retention/referrals only — Revenue KPI, Avg. charge, Revenue trend, Team performance, and Treatment modalities are hidden; `ClinicUtilisationCard` attributes practitioner revenue through `payBase` so Trends matches Monthly statement and Payouts; the tab needs `canViewTeamPay` = an admin on a plan with the `teamPay` feature (Practice and Practice Pro; on Solo a clinic with a partner sees Payouts with the partner settlement alone), and the partner section also needs `canViewPayouts`; it used to sit at the bottom of the Monthly statement, which is now about revenue only); pay data is server-only, so the card needs a connection and re-reads after each save). **Month sheet:** a status line ("2 people still to pay") and one collapsed row per therapist (name, a Paid / Part paid / To pay / No plan chip, net pay); tapping a row opens its earnings lines, payments and the pay plan. **Pay plan sheet** (`PayPlanSheet.tsx`, 2026-12-15 redesign): opens at once as a `SheetDialog` (bottom sheet on phones, dialog from `sm:`), from a **Pay plan** button in the expanded row, a **Set pay plan** button on a row with no plan, or the "+ Set up a pay plan for…" picker (the old inline editor rendered below the whole list, so on a phone nothing seemed to happen). Top: a **Current plan · since Dec 2026: …** line (the plan in force, in words), then "No changes yet" or "New plan: …" with the sentence of what will be saved and, for a single rate, a live example (₹1,00,000 net revenue, or 10 visits). Amount fields carry the currency symbol. Then **Fixed pay** (monthly salary) and **Variable pay** as one tap of None / Commission / Fee per visit with only the field that choice needs (a % with an "of net revenue" basis chip, or an amount per visit); **Different rates per place** (clinics with more than one department) splits it into one such editor per place. **Applies from** is one line ("Applies from: Dec 2026 · Change") with a note on what that means (updates the plan that started that month / the current plan runs until then / also changes earlier months) and a Change link for this month / next month / another month; Deductions (PT / TDS) and **Plan history** (every plan with its month and wording, the current one marked, each removable) are collapsed. `ruleText` says a pay that is the same at every place once ("40% of net revenue"), not once per place. Each therapist row also shows the plan in words (`planText`) under the name. **Lock and adjustments (step 3):** a banner locks the month (saves the figures; see the schema section for the rules), and each therapist row has "+ Bonus or deduction" (bonus, reimbursement, advance recovery, professional tax, TDS, loss of pay, other). **Loss of pay (2026-12-24; HR on, therapists with fixed pay only):** an open row offers the month's approved unpaid leave and absences in a **Loss of pay to consider** box (`LossOfPayBox.tsx`; the closed row says "Unpaid leave to check"). One day = that month's fixed pay ÷ the **calendar days in that month**, in whole rupees; a half day is half; only working days count. Approved unpaid leave starts **ticked**, an absence (the attendance register's **A**, `absencesFor` in `team/attendance/absences.ts`, the one absence rule shared with the leave calendar) starts **unticked** since it may be a missed clock-in, and nothing starts ticked when loss of pay was already typed by hand. **Deduct** saves one `loss_of_pay` adjustment with its days and a reason the payslip shows ("2 days unpaid leave, 12–13 Nov"); **Skip** hides the box until the page is opened again. Nothing is ever deducted by itself. The rules are `domain/lossOfPay.ts` (what is open = unpaid leave and absences less the days on **any** live row), the reads `useLossOfPay.ts`. **After a lock:** the locked month never changes; unpaid leave added or changed since shows "Changed after this month was locked" with **Add ₹X to December** (`nextOpenMonth`, the first month not locked), and the month right after a locked one also offers it in its own box, at the rate of the month it happened in. Leave skipped before the lock is not brought up again. A deducted day that is no longer unpaid leave or an absence is pointed out, never changed. Leave or attendance that cannot be read is said, never shown as nothing to deduct. Commission and per-visit pay are not reduced, and a manager is not offered it on their own row. **Month-end workflow (2026-12-11 review):** Payouts opens on the month just ended during the first 10 days of a month. A running month shows a "Running" chip, "pay is worked out as visits are logged" and a quieter Lock button. Each therapist row has a summary line ("18 visits · ₹42,000 net revenue"; saved in the snapshot's `visit_counts`). A payment form has "Pay balance" (fills what is still owed), a date, a method (bank transfer, UPI (India only), cash, cheque, other) and a reference; payments are listed under the row with Edit and Remove. The locked banner says who locked it and when (`list_clinic_members_with_email` for the name; "an admin" if that fails). **Payslips and pay register (step 6a, 2026-12-12):** on a locked month the card has "Payslips (PDF)" (every therapist with something on the month, one per page; nobody with ₹0 net pay, no visits and no adjustments), a per-row "Payslip", and when 2 or more therapists still have a balance due, "Mark all paid" (`MarkAllPaidDialog.tsx`, confirmation dialog with therapist count, total due, date and optional method/reference, recording one payment per unpaid therapist); an open month says "Lock the month to make payslips". The page is `PayslipPrintPage.tsx` at `/insights/payslip-print?year&month[&therapistId]`, admin only (`canViewTeamPay`): letterhead, earnings (`earningsLineText`), deductions (`adjustmentLabel`, so TDS / professional tax wording follows the clinic's tax regime), net pay, payments (read live, so a slip shows "Paid in full" without unlocking) and balance, laid out as: clinic letterhead, "Payslip" title, therapist name with designation and pay plan on the left and the payment period with a status (Paid / Part paid / Payment due) on the right, two summary tiles (total earnings, total deductions), the earnings and deductions tables (zero-amount deductions are hidden; "No deductions this month" when none), a bold Net pay box and no payment information at all: a slip records what was earned, so it does not change when money is paid. The therapist's My payslips page shows a separate "Payments received" block (not printed) under each issued slip, with the balance. The slip shows whole visits, or one decimal with "(shared sessions count in part)"; a package line reads "Package visits seen by colleagues" / "Package visits you saw for colleagues' patients" (the % only when it is not 100). The WhatsApp summary carries earnings, deductions and net pay only, no payment status. "Payslips (PDF)" no longer exists: a payslip is one therapist's own document (the row's Payslip button, or the picker the print page shows when opened without a therapist), so nobody can print or share everyone's pay in one file. The designation is saved at the lock inside the line's `visit_counts` jsonb (key `designation`), so a later change of title does not rewrite an old slip. with a footer saying it is not a statutory payslip (no PF, ESI or Form 16). The pay register CSV (`domain/payRegister.ts`, `payRegisterDownload.ts`) now lives on the **Payouts Summary** tab in a "For your accountant" card (a month picker defaulting to the latest locked month, and a "Download for accountant (CSV)" button; no longer beside the payslips on Therapist pay). It downloads one row per therapist with plain two-decimal amounts, a Pay plan column (the plan saved at the lock for a locked month, the current plan for an open one), a Currency column and a Status of Locked or "Open (provisional)". Not payroll: no statutory tax. **My payslips (payslips on request, `20261214120000_payslip_requests.sql`):** **My account** has a **Payslips** section (a pill to `/my-pay`, `MyPayPage`) for a login linked to a therapist on a plan with `teamPay` (it used to be its own account-menu row, `MyPayMenuItem`, removed 2026-12-18 because nobody opens it often). It lists each month the clinic has locked, with a status (Not requested / Requested / Issued / Declined, with the decline note) and a **Request payslip** button (**Ask again** after a decline). Only an **issued** month shows its payslip (`PayslipView.tsx`, Print / Save PDF); issuing unlocks that month's view, there is no stored PDF. There is no Automatic mode and the old "Therapists can see their own pay" switch is gone (the column `clinics.therapists_see_own_pay` stays, unused). Admins see **Payslip requests (N)** at the top of Payouts › Therapist pay (`PayslipRequestsCard.tsx`) with **Issue** and **Decline** (optional note). Only an admin can decide (a manager cannot, so nobody issues their own slip); a clinic admin who is also a therapist sees their own locked months without a request. Push: the admins get "Payslip requested", the therapist gets "Payslip ready" or "Payslip request declined" (push kinds `payslip_request` / `payslip_decision`, one switch "Payslip requests and replies", category `payslip`; no amounts in the message). The one-line plan on each row (and kept on the payslip) names only the places the clinic has (`clinicDepartments`), so a clinic without Inpatient never reads "… at IP".
  - **Wording on screen.** A therapist's **pay plan** (code: `TherapistPayRule` in `domain/therapistPay.ts`, `therapistPayService`) has **fixed pay** (an optional monthly salary). For each place the clinic runs (OP / Home / Inpatient) it has one component:
    - **Included in fixed pay** (`covered`);
    - **Commission**, a % of **net revenue** (`clinic_share`: the bill after discounts, minus the partner's share), or of net revenue after TDS (`post_tax`; the choice only shows when a partner deducts tax at some place, and says "tax" outside GST-India). Never a % of the gross bill, which is confusing when another therapist runs the rest of a package;
    - **Fee per visit** (`per_visit`).
  - **Effective from.** A plan applies from the **1st of a month** (`effective_from`). The form offers This month / Next month / Another month…, so there is no proration. the rule for a month is the latest one started on or before it (`ruleInForce`). Per-place bases come from `payBaseByTherapistAndPlace` in `domain/payBase.ts`, built from the same visits and movements as `payBaseByTherapist` (the places add up to it): a visit and its line / manual shares stay in its place; a package session credits the delivering therapist in the **session's** place and debits the biller in the **billing visit's** place (`Movement.fromVisitId`). A % place is paid on its base without package attribution, and the package part is its **own line**: "Package sessions run by colleagues" (negative, shown as −₹x, never floored to ₹0 because that would pay the session twice) or "taken over from colleagues". A flat place pays `deliveredVisitCounts`: every delivered visit once, every package session (billing session included, ₹0 ones too) and every ₹0 complimentary visit; a shared visit or session splits by the same share the pay base uses, and a ₹0 shared visit has no money to split by so it uses `sharedPct`, else 100% to the primary. Package sessions and complimentary visits are named on the line ("6 visits × ₹300 (4 package sessions, 1 complimentary)"). Admins record payments per therapist per month (`therapist_pay_payments`); the card shows paid and still to pay.
- **Per-therapist metrics**: Bill, BM Share, TDS, Post-Tax, HV, unique patients, total. Each row also carries `visitCount` (visits as primary), `patientsTreated` (visits the therapist delivered at least one service line on, or as primary for visits without lines; each visit once per therapist, so a primary who also delivers counts once) and `assistedVisitCount` (delivered a line without being the primary). The Total row's `patientsTreated` is the number of visits (no double count) and its `assistedVisitCount` is 0. Every therapist who delivered a live line in the period has a row (zero money when nothing moved to them: ₹0 visits, therapist split off), so assisted work is always listed. **Monthly statement / comparison table:** an "Assisted" column (from `assistedVisitCount`) sits next to Visits and appears only when any row has assisted visits, with the note "Total counts each visit once; therapists' patients treated can add up to more."; Bill/Share/TDS/Post-Tax/Partner stay "billed under my name" and Shared/Net come from the pay base (`MonthlyReportTable`, `TherapistComparisonTable`). Numeric columns stay flush right: negative-Net `?` links (pointing to Ledger → Credits with `bill=1`), `Top` ranking badges, and right-aligned header `InfoTip` icons sit to the left of the figure/label. `treatedTherapists` in `domain/visitLines` is the one rule for who was treated on a visit.
- **Service mix** (`dashboardService.serviceUsage`, "frequently used services"): a visit with service lines contributes one entry per live line (count +1, amount = that line's net from `lineNets`, so the discount lands pro rata); a visit without lines keeps its single entry. The name comes from the catalog, else the line's name snapshot.
- **CSV export** capability: for multi-department clinics (`clinicDepartments(clinic).length > 1`), the accountant's monthly statement CSV export groups rows into per-department sections (OP, Home care, IP) with individual section totals, followed by an `"All departments"` combined total line.
- **"Reports" is now "Numbers" (2026-12-11).** The nav item, More row and page title say Numbers; the route stays `/insights` and the code keeps the `reports/` folder and `ReportsPage` name. Its tabs: Trends, Monthly statement, Payouts (and Expenses once HR exists). The HR module (leave, attendance, manager role; Practice Pro only, not built) is a separate area, not part of Numbers.
- **Attribution audit retired:** the former Reports → "Attribution audit" tab is merged into **Ledger → Credits** (with the admin "Show bill amounts" switch); `/insights?tab=audit…` redirects to `/ledger?tab=credits…&bill=1`.

---

### 4. Data & Offline

#### Offline-First Architecture
- **All entry works offline** — changes queue in an outbox
- **Automatic sync** when connection returns
- **Invoice issuance is deliberately online-only** — gap-free numbers need server counter
- **Dexie (IndexedDB)** local store with Supabase sync engine
- **Own clinics by name**: every pull request names the clinics from the same sync's membership check (`clinic_id in (…)`, `id` for `clinics`), so the server uses its clinic indexes instead of checking every clinic's rows. RLS still decides what comes back. If the membership check fails, the pull asks without names. A new synced table therefore needs a non-null `clinic_id`.
- **Pull paging**: each table is pulled in `(updated_at, id)` order (PostgREST `or` keyset, `afterKeyFilter`) so rows that share a timestamp across a 1,000-row page edge are never skipped, and every pull starts `PULL_OVERLAP_MS` (2 minutes) before the saved cursor so a slow transaction that commits late is still picked up (re-pulled rows are identical)
- **Deletes sync too**: an `after delete` trigger on every synced table (`record_sync_tombstone`) writes `sync_tombstones` (clinic_id, table_name, row_id, updated_at); devices pull it after the tables and delete their copy unless it has a pending edit or changed after the delete (`rowsToDelete`). Markers older than 90 days are pruned nightly by pg_cron `prune-sync-tombstones`
- **Role changes re-pull**: memberships are remembered as `clinic:role`, so a role change resets every cursor like a new clinic does; a front-desk membership deletes clinical notes already cached for that clinic
- **Reset local cache** (Settings → Account → Danger zone): sends waiting changes first (up to 15 s). If some still can't be sent it says how many and asks again ("Clear and lose them" / "Keep my changes") before anything is deleted.

#### Data Backup (Settings → Account)
- `backupService` exports and restores the clinic's main records as a JSON bundle (version 3). **What is in it, and what is not, is said on the card from one list**: `BACKUP_CONTENTS` (typed by bundle key, so a new key must be named) and `BACKUP_LEFT_OUT`. Everything added since version 3 began is an optional key (`visitItems`, `visitCredits`, `admissions`, `patientAdvances`, `appointments`, `referringSources`, `noReturnReasons`, `treatments`, `moduleEnrollments`), so an older file restores without it and reports the counts.
- **Restore order** follows the foreign keys: lists (patients point at referral sources and reasons) → therapists, services, patients → advances and module enrollments → stays → visits, payments, notes → visit lines and shares → appointments. A restored row overwrites the current one, newer edits included; the confirm dialog says so.
- **Appointments** are written only by server functions, so restore calls `restore_appointments(p_clinic_id, p_rows)` (`appointmentRestore.ts`, migration `20270114100000_restore_appointments.sql`) after a full sync. Admins only, up to 500 per call, **adds missing rows only**, and returns `{restored, existing, failed: [{id, reason}]}`; one bad row never undoes the rest and the same file can be imported again. It sets `app.restoring_appointments` for its transaction, which makes `appointment_notice()` return null (**no email or push**) and lets `check_appointment_admission()` accept a past ward round whose stay has ended.
- **Before exporting**, `backupWarnings` (`domain/backupReadiness.ts`) warns when the file might not be the whole clinic: first download unfinished, offline, last sync failed, not checked since opening, or unsynced changes. Choices: **Sync first** (exports if that clears it), **Export anyway**, Cancel.
- **A backup cannot rebuild a clinic whose server data is lost.** Invoices are issued only by the server, so they come back on that device only (`putLocal`), and the server then refuses the visits and payment statuses that point at them. The clinic row, logins and plan are not restored either. That needs a database backup.

#### Historical Import
- **Settings → Import historical visits** — one-time import from clinic's Excel ledger
- **Smart matching**:
  - Matches/creates patients by MRNO
  - Parses freeform service names into catalog items and package sessions
  - Flags anything it can't confidently resolve for manual review
  - Commits only after approval

---

### 5. Analytics & Dashboard

#### Dashboard
- **Rolling last-6-months view**:
  - Billed revenue trend chart
  - Open packages sorted by days since last visit (flagged stale past 14 days)
  - Outstanding invoices summary
- **Hand-built SVG charts** (no charting dependency)
- **Validated categorical color palette**

#### Therapist Comparison
- **Who sees it**: shown automatically to admins on a plan with the revenue split when the clinic has 2+ active therapists (`showsTherapistComparison`, `src/domain/therapistComparison.ts`; one rule for the Reports section, its jump-nav pill and the printable trends review). No setting; therapists never see it. The old `show_therapist_comparison` column is no longer read.
- **Single dual-bar chart** (visits + revenue per therapist, month picker) plus live month table with retention % and new packages
- **3 key metrics** per therapist
- **Utilisation column** (`src/domain/utilisation.ts`, hook `useTherapistUtilisation`): work actually done ÷ time made available, from logged **visits** — not bookings, so walk-ins and last-minute bookings count. A visit **without service lines** counts as one clinic slot (`slotDurationMinutes`); a visit **with** lines counts each therapist's minutes from the lines they delivered (`therapistMinutes`: the sum of their lines' durations when every one has one, else the sitting once, capped at the sitting; 0 if they delivered nothing — so an assistant's time counts even on a ₹0 bill). The sitting is the linked appointment's `durationMinutes` (appointments whose `visitId` is the visit), else the clinic slot; `loadUtilisationVisits` (`src/services/utilisationVisits.ts`) attaches lines and sitting with one range query each; available time is the therapist's working hours (breaks excluded) over non-closed days, or the clinic's booking hours when none are set (shown with `*`). Each day is capped at 100% of that day's available time, so overlapping entries can't overstate it; the in-progress month only counts elapsed time; a legacy visit (no service lines) keeps the old shared-percentage time rule (`sharedPct`) even if its money split is later edited in the share editor, because the editor writes share rows and never changes `shared_pct`; a visit with lines uses `therapistMinutes` only (durations capped at the sitting, else the sitting once); visit time on days off isn't counted. No schema change. Same column on the Trends print page. **Changed 2026-12-31:** the hours divided by come from `loadUtilisationDays` (`src/services/utilisationDays.ts`), the same for the Team performance table, its print page and the Clinic capacity card: the therapist's shift hours **as they were on that day** (`work_hours_history` through `usePastHours`; offline, today's hours), less **approved leave** (`therapist_leave_days`) and the closed days of the department(s) they work in, from their **joining date** (else their first logged visit) and, once inactive, up to their last visit. Someone **without shift hours** has no figure and is left out of the clinic's; the clinic's booking hours are never used in their place, and both places name them. A visit without service lines counts its appointment's length when it has one. The Clinic capacity card shows a department's therapists with **all** their visits, in every department, since shift hours aren't split by department; revenue and visit counts stay the department's own (`countedVisits`). Work on days off, leave or closed days stays out of the percentage and is named under the table (`offHoursMinutes`).
- **Top performers**: no blended score. The comparison table's Net / Visits / Retention / Utilisation headers sort (click again to restore the default order), and the best value in each column gets a "Top" marker (`src/domain/therapistRanking.ts`). The Visits column is **patients treated** (assisted visits included, each visit once), and only therapists with at least 20 patients treated in the period are eligible, a column needs two eligible therapists to have a leader, ties share it, and a best value of zero marks nobody. (Superseded 2026-12-31: the table no longer marks a Top.)
- **Clinic utilisation card** (Reports → Trends, admin only; `ClinicUtilisationCard`, `src/domain/utilisationReport.ts`, `utilisationPeriods.ts`, `therapistStatus.ts`): bar chart of clinic-wide utilisation (total work done ÷ total available time across therapists) by **month** (last 12), **fiscal quarter** (last 4, following `fyStartMonth`) or **fiscal year** (last 3), with a dashed 70% target line, in a dedicated blue (`UTILISATION_COLOR`). Clicking a bar selects that period; the table lists each therapist's utilisation, change vs the previous period (points) and a status. A period includes active therapists plus any inactive one who logged work in it. Status (thresholds in `STATUS_THRESHOLDS`): **Strong** = 70%+ and at or above the clinic; **Needs attention** = under 50%, 15+ points under the clinic, or a 10+ point drop while under the clinic; **Not enough data** = under 20 patients treated or no available hours. Each status shows its reason. Independent of the revenue period bar. Known limits: a visit without service lines still counts as one slot whatever its real length, and a therapist added mid-period is measured against the whole period.
- **6-month trend charts** need at least 2 months of history to render (otherwise read as a false spike);
  below them, a **live "this month" table** (revenue, visits, open packages per therapist) always shows
  as soon as there's at least one visit this month — not gated behind the trend's own history requirement

#### Analytics Capabilities
- Condition pie chart (grouped raw text)
- Referral source breakdown (doctor/hospital detail-name; names that normalise alike — "Dr. Mehta", "Dr Mehta" — are one group, shown as their most common spelling via `normalizeReferrerName`). Per source, **conversion** (R2, 2026-12-06): *registered* (every non-deleted patient tagged with the source, including those with no visit), *visited* (1+ visit in the department scope) and *returned* (2+); a patient with no visit counts as not visited under a department filter too. A source nobody has visited yet still lists (0 visits) clinic-wide. `patients` has no `created_at`, so there is deliberately no date-window rule. A word-of-mouth patient linked to a registered referrer is grouped under the referrer's name.
- Visit count aggregation
- **Revenue trends** (Reports → Trends): unified **trend period** (6 months, calendar year or financial year, chosen in the month bar) on URL (`?period=&year=&month=`) drives the **KPI strip**, **revenue trend**, **team performance**, and **clinic capacity** together. **revenue ₹ waterfall**; dual visits + revenue bars; scrollable month table. Therapist scope uses `netPostTaxPaise`; clinic-wide is **Billed** (the month's bills after discounts) for every clinic, partner split or not, on the KPI tile, the trend chart and month table, and the printed Trends review. The one rule is `domain/trendsRevenue.ts`; the after-tax share stays on Monthly statement and Payouts.

---

### 6. Team & Permissions

#### Three Roles (Enforced Server-Side via RLS)
- **admin** — full read/write on everything: roster, catalog, all therapists' visits, billing settings, feature toggles
- **therapist** — clinic-wide reads, scoped writes (own visits/notes only), no roster/catalog/pricing changes
- **front_desk** — reads and visit/invoice entry, and can correct any visit (its lines and revenue shares too: `visits_update` / `visit_items_update` / `visit_credits_update` allow admin, front desk or the visit's own therapist since `20261023100000`; deleting a visit stays admin or own therapist, and since `20261024100000` the soft delete — an update setting `deleted = true` — is refused for front desk on the server too), clinical notes only as **completed notes to open and print** (Notes tab on the patient, `FrontDeskNotesTab.tsx`; from `20270103100000`: `front_desk_note_list` and `front_desk_notes_for_print`, called through `services/frontDeskNotes.ts`, online only). Drafts, archived notes and notes reopened for editing never come back, and psychosocial notes are removed on the server (the saved one-line summary, `notes_text`, can name them, so since `20270105100000` it is sent only for a note that has no form). The `consultation_notes` table itself stays closed to front desk (RLS since `20261022100000`), so notes are never synced to or stored on a front-desk device; bills get the referral block through `get_invoice_referral(visit_id)`, no roster/catalog writes, excluded from clinical dashboards
- **manager** (HR Phase 1, `20261213110000_hr_gate_and_manager_role.sql` + `20261213140000_manager_server_parity_and_tier.sql`, gated on Practice Pro `hr` plan feature + `clinics.hr_enabled` toggled in Settings › Modules (open to every Practice Pro clinic since 2026-12-24; before that a name check limited it to the testing clinics. The switch turns on leave, attendance and expenses together; attendance can be turned off per person on their Team page), with `invite-therapist` and `TeamSection.tsx` gating the role on Practice Pro) — Operations Manager combining full front-desk operational parity (Schedule, Bookings, Shifts, Visits/Ledger, `visits_update` / `visit_items_update` / `visit_credits_update` without visit deletion, Patients, Feedback requests, and `issue_invoice` / `amend_invoice` / `void_invoice` / `update_invoice_clinical_details` — widened via `is_front_desk` and explicit invoice RPC definitions) with Numbers (`Trends` incl. revenue/utilisation, `Monthly statement`, `Payouts` drafting, and recording/listing expenses; reachable on phone via `MorePage.tsx`). **When `clinics.hr_enabled` is off** (or plan lacks Practice Pro), Manager is treated like Front desk on `Workspace` (Today's collections / Daybook instead of Whole clinic net revenue) and `Numbers › Trends` (operational metrics only; Monthly statement, Payouts, and Expenses hidden). Admin-only boundaries stay off-limits (`canEditSettings`, `canEditPayPlans`, `canLockPayMonth`, and bottom-line `canViewPnl` are all false). Optional **"Treats patients"** checkbox in Team → People (off by default → pure Ops Manager, no `therapists` row, blocked from `consultation_notes` and HEP via `is_non_clinical_member` / `is_hep_staff` and purged from local `db.consultation_notes` on sync in `sync/engine.ts`; on → Clinical Manager linked to an active `therapists` row, gaining clinical notes, HEP, Treatment modalities, and `My pay`). Server helpers `is_manager`, `is_non_clinical_member`, `clinic_has_hr_tier` (respecting `tier_enforcement_enabled()`), `hr_can_manage` (embedding both `clinic_has_hr_tier` and `clinics.hr_enabled`), plus revoked internal guards `hr_assert_manage` / `hr_assert_admin`. **Shift requests and the login list (`20261217140000_manager_shift_decisions_and_member_list.sql`, 2026-12-17):** `approve_shift_assignment` / `decline_shift_assignment` allow an admin or a manager with HR on (`hr_can_manage`); before it was admin only. `list_clinic_members_with_email` (every login's email, role and last sign-in) is limited to admins and managers; before, any member could read it. Its callers are Team → People (admin) and the pay "locked by" banner (best effort, "an admin" when it fails). Invites, roles, linking a login, the therapist roster and the front-desk payment rule stay admin only. **Leave and attendance rules (2026-12-19; on Team › Attendance since 2026-12-25):** `AttendanceRulesCard.tsx`, at the foot of the tab for admins only, closed until opened; `/team?tab=attendance&card=rules` opens it and scrolls to it (Settings › Modules and Settings search use that). Leaving with changes asks first. Three whole-minute fields saved through the same clinic put as `hrEnabled`: "Late after" (`attendance_late_grace_min`, 0 to 60, default 10), "Ask about clocking out after the shift ends" (`attendance_buffer_min`, 0 to 720, default 30) and "Close a forgotten clock-out after" (`attendance_last_chance_min`, 0 to 720, default 120); blank means the default, and an out-of-range value shows "Between 0 and N minutes" and does not save.

#### Leave records (HR Phase 2a-1, 2026-12-17)

Needs the Practice Pro `hr` feature and `clinics.hr_enabled` (`hr_is_on(clinic)` on the server; `usePermissions().hrOn` on the client; `canManageHr` = admin or manager and HR on). **Yearly balances** (migration `20261231120000_leave_limits_and_balances`): table `clinic_leave_limits(clinic_id, casual 12, sick 6, earned 0)` — days a year per type, **0 = not tracked** (Comp-off and Unpaid are never limited). Calendar year (1 Jan); a person with a `joined_date` in the year gets a share for the months left, rounded to 0.5. Used = approved days, pending = waiting days; both count against the limit. RPCs: `leave_limits_get` (team, HR on), `set_leave_limits` (admin only, 0–366), `leave_balances(clinic, year)` (admin/manager see everyone, others only themselves); internal `leave_balance_rows` and `leave_enforce_balance`. `request_leave`, `request_leave_for` (so the desk too) and `edit_leave` call `leave_enforce_balance` and refuse a request over what is left with "Only N day(s) of X leave left in YYYY, and this asks for M. Ask for the rest as Unpaid leave."; `log_leave` (admin/manager recording) is deliberately NOT enforced. Test (rolled back, 17 checks): `supabase/tests/leave_balance_checks.sql`. Client: `leaveService.balances/limits/setLimits`, `LeaveBalance`/`leaveLeft`/`leaveBalanceText`/`findLeaveBalance` in `domain/leave.ts`; the request sheet shows "x of y days left this year" under Type, My leave shows a strip, Team leave shows the note on waiting requests and a **Balances** sheet (`LeaveBalancesSheet`, admin edits the yearly days). Every leave write is an online RPC (the app says "This needs a connection"); nothing is queued.

- **Who can do what.** Anyone on either roster **with their own login** asks for their own leave (`request_leave`: the caller's active therapist row, else their active support-staff row; support staff could not ask before `20261218100000`). For someone **without a login**, the clinic's **shared desk login** (`clinic_members.shared_desk`) can ask on their behalf (`request_leave_for`: target must be an active therapist or support-staff row with no `user_id`; always `pending`, marked `asked_at_desk`, logged "Asked at the desk"; `desk_leave_people(clinic)` lists who it may choose, names only), or an admin or manager records it (`log_leave`). Nobody approves their own leave (`leave_is_own`, refused server-side). An **admin's own** request approves itself and is logged ("approved automatically"); a **manager's own** request waits for an admin; a manager cannot record or cancel their own leave. The requester can change a pending request (`edit_leave`) or withdraw (`end_leave 'withdraw'`) before the start date. An admin or manager can shorten or cancel approved leave (`end_leave 'shorten' | 'cancel'`).
- **Changing or withdrawing needs a current member** (`20270107100000_leave_change_needs_member.sql`): `edit_leave` and `end_leave 'withdraw'` need the signed-in requester to still belong to the clinic. Signed-out callers have no execute right on `request_leave`, `edit_leave`, `decide_leave`, `end_leave` or `log_leave`.
- **No overlapping leave** (`20261217130000_leave_no_overlap.sql`, `leave_check_overlap`): `request_leave`, `log_leave` and `edit_leave` refuse days that overlap leave already waiting or approved for the same person ("This overlaps leave already asked for or approved on 3 Mar 2027…"); a morning and an afternoon on the same day do not overlap. Kept so balances (2a-2) never count a day twice.
- **Counting is client-side, validated server-side.** The client counts the leave days with the one shared helper (`domain/leave.ts`: `leaveDaysFor` over `isScheduledWorkday`; a weekday with no hours, a closed weekday or a department closure never counts; a half day counts 0.5 and is allowed only on a single-day request) and sends `p_days = [{date, part: 'full'|'am'|'pm'}]`; `leave_check_days` refuses a day outside the range or a half day on a range. Working-day rules therefore live in one place.
- **Leave labels** follow the clinic's country (`clinicCountryCode(clinic) === '+91'`): Casual leave (CL) / Sick leave (SL) / Earned leave (EL), elsewhere Personal / Sick / Annual (India-only wording, listed in §0e). Comp off and Unpaid are the same everywhere.
- **Screens.** *My leave* (`/my-leave`, account menu, for a login linked to a therapist **or a support-staff record**, HR on; a support-staff login reads its own record, hours included, through `clinicStaffService.mine` / `my_staff_record`, and `useLeavePeople(clinic, false, { includeOwnStaff: true })` adds that one person; the account menu looks it up once, only when HR is on): **redesigned 2026-12-23** (`MyLeavePage`, pure helpers in `myLeave.ts`). A card per tracked type with days left, used and waiting, plus comp-off when there is some to use (`MyLeaveBalances`, the same `LeaveBar` as the team's balances); the account menu's **Leave** tile also says what is left ("9 casual, 5 sick left": the first two tracked types, `useMyLeaveLine`, read each time the menu opens, left out when it cannot be read); **Coming up** (`splitLeave`: leave not over yet, whether waiting, approved or not approved, and anything still unanswered), each with its progress "Asked 17 Dec → Waiting for your manager / Approved / Not approved" and the approver's note, how soon it starts, the next working day after it, and Change (pending) / Withdraw (own request, not started) (`MyLeaveRequest`); a month calendar (`MyLeaveCalendar`: approved filled, waiting dashed, a half day fills its half, one band across days off inside a leave, days off greyed) where tapping a free working day opens Ask for leave on that date; and **Earlier** (5 rows, then Show all). Re-read on focus and on `LEAVE_CHANGED_EVENT`. *Team* (`/team`, Team Phase A and B, 2026-12-17; one page for everyone who runs the clinic, on every plan: the header item **Team** shows to every admin, and to a manager when HR is on (with a pending-leave badge when HR is on), and a "Team" row sits under More on phones; the page has its own guard, typed URLs included: any admin may open it, a manager only with HR on, everyone else goes to the Workspace; `/team-leave` redirects to `/team?tab=leave`, `/settings?tab=team&teamView=members|shifts` redirects to `/team?tab=people|hours`; an unknown `?tab=` opens Staff). Tabs in order, by how often each is opened: with HR on **Attendance**, **Leave**, **Shifts** and **Staff**; without HR just **Shifts** and **Staff**. **Shifts** (`?tab=hours`, `ShiftsTab.tsx`; only when the clinic has 2+ active therapists or custom shifts, `shouldShowWorkingHours`) is the **usual week**, recurring, with no dates or leave, and the shift types, with a link to Hours & closures for admins; see **Shift-based scheduling**. Attendance holds dates only: today and the month. Saving support-staff hours refreshes today's table (`useLeavePeople` listens to `CLINIC_STAFF_CHANGED_EVENT`). Each of a clinic's shift types has its own colour (`templatePalettes`, up to eight). **Staff** (the directory; URL key `?tab=people`); the tab bar is hidden when only one tab exists. **Approvals (2026-12-23):** the tabs are the same pills as Ledger and none carries a count. One **Approvals** button at the right of the tabs, on every tab, shows how many things wait (leave + `attendance_waiting` for HR managers, plus pending shift requests). From `wide:` (80rem) up, while something waits, the list **stays open beside the tab** in place of the button (`ApprovalsSide`: part of the page, not a dialog; under the tabs, its title level with the tab's title row and its box with the tab's first box, on every tab); it goes when nothing waits, and ✕ hides it on that device (`localStorage` `thera.approvals.hidden`) until the button is pressed. Below that width, or with nothing waiting ("Nothing is waiting for you."), the button opens the same list over the page (`src/features/team/approvals/`: `ApprovalsPanel`, a panel at the right from `tab:` up and the whole screen on phones; rows are `ApprovalRow`): **Leave requests** (`LeaveApprovals`: type, days, reason, balance, and in amber "Only N therapists would be in on <day>" against the clinic's minimum, "Also away", booked appointments), **Clock times** (`AttendanceApprovals`: fix requests, sessions that closed by themselves, visits that don't match the clock-ins), **Comp-off** (days off worked, credits to review) and **Shift requests** (`PendingShiftRequestsStrip`; the only group without HR). Each thing is listed once and answered there; empty reads "Nothing is waiting for you.", and never when a part could not be read. An absence with no leave, and leave that no longer matches a shift, are not approvals: they are marked on the calendar and the register. `?approvals=true` opens the list on arrival (the Schedule's shift-requests banner uses it). Every change dispatches `LEAVE_CHANGED_EVENT`, which the open tab, the count and the calendar listen to. **Today is gone** (the old `?tab=today` opens Staff); a daily "who is in" view returns with Attendance (planned, own tab). **Team opens on Staff**, except that a link with no `?tab=` (the header Team item) opens Leave while requests wait. **Staff** is cards, never a table (1 column on phones, 2 on tablets, 3 on desktops; `PeopleSections` in `team/people/PeopleCards.tsx`) in four sections (`PeopleRow.section`, `buildPeopleRows`): **Therapists** (anyone with a live therapist row, including admins and managers who treat, who also carry a "Treats patients" pill), **Admins & managers** (who do not treat), **Front desk & support** (front-desk people, support-staff records, other logins) and **Shared logins** (front desk logins with the shared-desk switch: an account, not a person). Filter chips (`PeopleFilter`, kept as `?filter=`; the old `admins`/`managers`/`front_desk` values map onto the new ones): All · Therapists · Admins & managers · Front desk & support · Shared logins (only when one exists) · Invited · Inactive · Unlinked (only when someone is). One summary line on the left of the "+ Add staff" button, above the chips ("8 people · 1 shared login · 3 invites not accepted"; on phones the button reads "+ Add" so both fit one row, the chips are one scrolling row, and the number is by construction the same as the **All** chip: `rowMatchesFilter(row, 'all')`); there is no resend-all button, so Resend invite lives on each card. A card shows photo or initials (therapists get a ring in their schedule colour), name, role pill, an account status line only when something needs doing (invited, no login, inactive), email, registration number (people who treat) and usual hours, plus a small › marking the card as a link; **there is no today line, leave or waiting chip on a card** (they live on the person page and the Leave tab). The footer appears only when there is an action, as pills: Edit hours (therapists), Edit shifts (support staff), Record leave (HR on), Resend invite, Invite to log in (a therapist with no login). A shared-login card says "Shared desk login · Used by Priya, Ravi" (the support-staff front-desk records with no login). One card per person; staff linked to a login merge into that login's row. **"+ Add staff ▾"** (admins; a manager with HR sees only "+ Add support staff") replaces Add member / Add support staff and asks what is being added: Therapist (treats patients; invite to log in now or later), Front desk or support (opens the support-staff sheet), Admin or manager (always a login; Treats patients; optional **Track their hours, leave and pay** when HR is on, which also creates a support-staff record, job Operations, linked to the new login), Shared desk login (an invite as front desk, then marked shared). If the invite goes out but the step after it fails (the shared mark, or the staff record), the form says "The invite was sent, but …" with what is left to do and offers only Done, so nobody invites twice. The word "member" is no longer used on screen; **role** belongs to a login, **job** to a staff record (the job "Operations manager" is now "Operations"; value `manager` unchanged). One **Needs attention** box above the cards (admins only; `NeedsAttention`, items from `attentionItems`) replaces the seat / roster / unlinked banners and the colour-clash notice: a line per item in that order, each with a pill (Upgrade mails the upgrade request, Show unlinked sets `?filter=unlinked`, each colour shared by therapists gets its own line naming everyone on it, with a "Give <first name> a new colour" pill for each person after the first, which saves that therapist with `nextUnusedColor`); `findColourClashes` is the one colour-clash check. The box is absent when nothing needs doing. Shift requests are in Approvals. **Person pages** (Phase C1 + C1b, plus the desk attendance pieces in `DeskAttendance.tsx`): for a person WITHOUT a login of their own (not the shared desk login, not the viewer's own page) with HR on, an admin sees a **Desk PIN** card (`Set · 12 Dec` / `Waiting for them to choose it (code valid until 19 Dec, 3:00 PM)` / `Not set`; "Set up PIN" or "Set a new PIN" calls `deskService.startPin` and shows the 6-digit code ONCE in a dialog, never stored; "Remove PIN" asks first) and an admin or manager sees, in the header, "In since 9:40 AM · clocked in by Prem Anand" / "In since 9:02 AM · PIN at the desk" / "Not in yet" with a **Clock in / Clock out** pill (`deskService.adminClock`, shift times from `shiftTimesToday`, times in the clinic zone). On the shared desk login's page, with HR on and a viewer who can manage HR, the "Used by" card becomes **Clocked in now** (one row per open session from `deskService.openSessions`: name linked to their page, an "At the desk" pill, start time in the clinic zone, "by <name>" for an admin clock-in; "Nobody is clocked in" when empty); with HR off it stays the "Used by" list. Person pages are where someone is edited — there is no Edit pop-up for an existing person (it was removed; `AddTeamMemberForm` stays a pop-up for adding): `/team/therapists/$id`, `/team/staff/$id` and `/team/logins/$userId` (a login with neither roster row, such as a non-treating admin or front desk); a person with more than one row opens therapist, then staff, then login (an old inactive therapist row on a non-treating login does not count). Same guard as `/team`; a missing id or another clinic's person reads "We couldn't find that person" with a link back. The back pill is `BackLink` ("‹ Staff", the Ledger/patient style). Layout: a horizontal header (photo with colour ring and a camera button for admins, name, role pill, "Treats patients" pill, today line, email/phone chips, ⋯ menu with only Resend invite and Delete record (a delete the records refuse, because the therapist has visits, notes or invoices, opens a dialog that says so and offers "Stop treating patients" instead, rather than a message at the foot of the page); support-staff Deactivate/Reactivate is a plain button for admins and managers with HR on, never on the viewer's own row), then Needs attention (only real waiting items: pending leave with Approve/Decline; a missing optional field such as the designation is shown in Profile as "+ Add designation", never as an alarm), a stat strip (one compact bar of figures: hours this week, leave days this year, next away or "no leave planned"; the utilisation figure returns with Phase C2), This week (the usual hours sit on the title row; the next 7 days are compact chips, and a day that matches the usual hours shows only its date, while a closed day, leave or different hours say so; Edit hours), and two columns (left: Profile, Access; right: Leave, Calendar & booking, Pay). Notes and captions on these pages are 12px at least. A header status dot is green only for an active login seen in the last 3 days, grey after that (`todayLine`, `lastSeenAt`). **Each card edits in place** (`team/people/PersonCards.tsx`: one Edit → fields → Cancel / Save per card, no tabs, no sidebar): *Profile* (name, qualification, designation, registration, joined date; clinical fields only for someone who treats patients; empty fields show a quiet dashed "+ Add …" pill that fills in on hover), *Access* (admins: role, the **Shared desk login** switch for a front desk login (`saveSharedDesk` → `set_member_shared_desk`; the server refuses a login that belongs to a person on the team; the other way round, a staff or therapist record can never be linked to a shared desk login: the support-staff login picker leaves it out and the triggers `clinic_staff_refuse_shared_desk_link` / `therapists_refuse_shared_desk_link` refuse a NEW link, `20261218110000_refuse_person_link_to_shared_desk.sql`; `20261218120000` lets a sync upsert of a row that was already linked through, because an upsert reaches a BEFORE INSERT trigger even for an existing row), email for login for an unlinked therapist — locked when the plan's logins are used —, departments when the clinic has more than one, the Treats patients box for admin/manager, plus the Stop/Start treating patients and Revoke login buttons in the footer; **Revoke login is not shown on the viewer's own page**, so an admin cannot lock themselves out, and revoking a shared desk login warns that the desk will be signed out everywhere), *Calendar* (schedule colour with the clash check, online booking; saves as soon as it is picked), *Pay* (a small card with the link to Payouts in Numbers, for anyone who can see team pay; the **signature is a row of Profile** for people who treat patients: a thumbnail with Remove for an admin, or "Not uploaded · they add it under My account"), and for support staff *Profile* (`clinicStaffService.save`) and Shifts. Saving goes through `team/people/personSave.ts` (`saveProfile`, `saveAccess`, `saveCalendar`): every refusal (last admin, seat cap, one roster row per person, last desk login) runs before any write, each save re-reads the roster row and changes only its own fields, and a refusal comes back as text while network errors throw. Stop/Start treating patients still goes through the roster-limit check (`requestToggleActive`). A manager sees Profile read-only, never Access, Calendar, ⋯ or the camera. A **shared desk login's page** shows one card holding Profile (name) and Access (the two share a frame) plus a "Used by" card (no hours, leave or pay); its header pill reads "Shared desk login" instead of the role, "Used by" lists the desk people as links to their pages, and a "+ Add desk person" pill (admins and managers with HR) opens the support-staff sheet. **Ask for leave for…** (shared desk login with HR on, account menu, `DeskLeaveSheet` in `src/features/desk/`): pick a person with no login (chips from `desk_leave_people`), fill in the shared `LeaveForm` (type, dates, part of the day, reason; days counted with `leaveDaysFor`, a staff member by their own shifts), then that person types their own 4-digit PIN on the shared `PinKeypad` to send it; the 4th digit submits (one submit at a time). The request always waits for an admin or manager. A wrong or locked PIN shows in the sheet ("Wrong PIN."), keeping the form and the chosen person and clearing the digits; success says "Sent. An admin or manager will decide." Online-only ("Asking for leave needs a connection."). `leaveService.requestFor(clinicId, who, pin, input)` calls `desk_request_leave` and throws `DeskError` on `{error}`; the older PIN-less `request_leave_for` stays only for devices on the old app. Leave rows asked at the desk say "Asked at the desk". Departments show to admins only (a manager cannot read other members' departments). Names on Leave rows link to the person page. The Team row under More and the header item carry the pending-leave count only (never shift requests); a Team link from the setup checklist shows "← Back to setup" and the setup progress. **Admin-only controls** (hidden from a manager through one `canAdmin` flag; the server enforces the same): + Add member, invites, resend/revoke, Edit (name, role, registration, "Treats patients", photo), the ⋯ menu, the Needs attention box (unlinked, roster, login-limit and colour-clash items), Login and role, and linking a support-staff login. A manager keeps: the list, Edit hours, shift types, support-staff add/edit/deactivate (not their own row), and approving or declining shift requests. **Leave** is described in the next bullet; Types use the short label (`leaveTypeShortLabel`: "Casual (CL)" on +91, "Personal" elsewhere). **Record leave** (top right) works for anyone including support staff.
- **Leave calendar (Team › Leave, 2026-12-22; new look 2026-12-23).** One **Month | By person** switch (admins and managers; "By person" was "People" until 2026-12-24, still saved as `people`), remembered per device (`localStorage` `thera.leave.view`, **Month the first time**; the older values `list` and `calendar` open Month). **List left the switch on 2026-12-24**: what only it did is in the popover and under the calendar. Phones have no room for the calendar, so they have the list only, with no switch. One row of controls: the title, ‹ Today ›, the switch and **Record leave**; there is **no ⋯ menu** and no legend, focus or needs-attention row (what waits is in Approvals; the old Show therapists only, Hide people with no leave and 2 weeks choices are gone). **Under the calendar, and under the list on phones (2026-12-24)**, always open: **Leave balances** (`LeaveBalancesCard`: a card per person with the days left of each tracked type as the big number, "9 of 12", over a thin line, `LeaveBar`: solid = left, striped = waiting, empty = taken or booked; amber at 2 days or fewer, `leaveIsLow`; "3 casual days to approve" under the name; people with nothing tracked have no card; admins get **Yearly days** → `LeaveLimitsSheet`; balances that could not be read say so) then **Leave history** (`LeaveHistoryCard`: every leave that is over, not approved, withdrawn or cancelled, grouped by month, latest first, 6 then 20 more at a time, with the reason and the approver's note; approved leave carries no label, only the others do). **Pressing a person's card** (again to undo), or choosing them in the history's own list (which also has people no longer on the roster), shows only their leave with "taken or booked in 2026: casual 10, sick 1" (approved days dated in the year, counted from the loaded leave); **Export** saves all leave of whoever is shown. Leave of someone no longer on the roster shows their name: `leaveService.list` / `listRange` join the therapist or support-staff name (`LeaveRequest.personName`), used by `calendar/personLabel.ts` and the list. A one-day bar too narrow for its type shows the name only (container query). Files: `features/leave/calendar/` (`LeaveCalendar` shell, `LeaveMonthCalendar`, `LeaveByPerson`, `LeavePopover`, `useLeaveCalendarData`, `barText`) over the pure `domain/leaveCalendar.ts`. **Layouts:** *Month* (`LeaveMonthCalendar`; Monday-first weeks, each leave one continuous bar per week row, squared off where it carries over and saying "to 2 Jan", lanes so two leaves on a day never overlap; closed days soft grey with the holiday name; therapists in shows **only on a day from today that is under the minimum**: "Only 2 in", or "2 in if approved" when only leave to approve would do it, the number alone on tablets) and *By person* (`LeaveByPerson`; the month, two half-day columns per day, days off and closed soft grey, the month's total under each name — `CL 2 · SL ½`, `+1 to approve`, `1 absent` — and a **Therapists in** row with "Minimum N"; names link to the person, and a free working day opens Record leave for that person and date. A day is never narrower than 36px on a tablet or 32px on a desktop, so where the month does not fit it scrolls sideways with the names held in place and opens on today (`useOpenOnToday`, shared with the attendance Month register, whose days up to today are at least 26px so leave tiles never touch; it re-centres when the box changes width; **Today** brings it back); the letters in use are explained under the table. Bars show the code up to two days and the word from three, and a half day takes its whole day with its own half filled, `halfDayStyle`). *Phone list* ("All leave", in `TeamLeavePage`): one list in groups — **To approve** (Approve / Decline with an optional note, amber "Also away: …"), **Away today**, **Coming up** ("N to move" opens the booked appointments; ⋯ has End leave early, or Shorten / Cancel). Leave that is over is in Leave history. Bars (`barStyle`) are a soft tint of the person's schedule colour (support staff slate) when approved, a dashed outline with "to approve" when waiting, a rust outline for an absence; one that no longer matches the shift reads "Recount days" in Month. Labels: the short word when there is room, else the code (`leaveTypeCode`, §0e). **Counts:** treating therapists only (support staff never), scheduled and not closed, less approved leave (half day 0.5) and less anyone absent that day (the register's A); the second number also takes off waiting leave. **Minimum** = `clinics.min_therapists_in` (null = nothing is ever marked short). **Absences** are the attendance Month register's A (`buildRegister`), never re-derived; no Dismiss — an absence clears once leave is recorded or the time is added. **Popover:** type, dates, days, reason, the balance (waiting), "N appointments to move" (`bookedOnLeave`, shared with the list via `features/leave/leaveImpact.ts`), "Also away", "Leaves N therapists in on <day> (minimum M)"; Approve / Decline (optional note) through the same `decide_leave` with the loaded `updated_at` (a refused stale decision shows the message, stays open and reloads); **approved leave** → **End leave early** with a last day from yesterday once it has started, else **Shorten leave** / **Cancel leave** after asking (which of them: `leaveChanges` in `features/leave/leaveChange.ts`, shared with the phone list, as are `EndLeaveEarly` and `LeaveMoveList`; nothing for leave that is over or that the viewer cannot decide), and "N appointments to move" opens them with Move / Message; approving leave that has some stays open on them; an absence → Record leave (the LeaveSheet opens on that person and day, `initial`) or Add the time (Attendance tab). Data: `leaveService.listRange` (approved and waiting touching the dates), `attendance_day` and `attendance_tracking` for absences (left out quietly if they fail). **Leave that no longer matches the shift (2026-12-22):** a leave keeps the days it counted when asked for, so a later change to the person's hours (a new shift, custom hours, a support-staff shift grid) leaves a day off charged or a working day uncovered (the register then shows it absent). `staleLeave(rows, people, today)` (`domain/leaveCalendar.ts`) recounts waiting and approved leave that is not over with `leaveDaysFor` from today onwards, keeping every stored day before today as it was (a one-day half day keeps its half), and lists it when the days differ. The calendar marks the bar; its popover box reads "Counted X days; with the current shift it is Y days." with **Recount** and **Leave as is** (closes, nothing saved). The phone list shows an amber "No longer matches the shift" under the dates with a **Recount** pill. Recount is `leaveService.recount(id, days, updatedAt)` → `leave_recount`; nothing recounts on its own. **Offered when hours are saved (2026-12-23):** after the hours sheet (`ShiftSheet`, one person or several) or the support-staff shifts card saves, `useLeaveRecountPrompt` checks that person's leave against the hours just saved (worked out on the device, not the synced copy) and, when some no longer match, shows **Leave to recount** (`LeaveRecountDialog`): one row per leave with **Recount**, or **Leave as is**. HR managers with HR on only; a manager's own leave is left out; leave with no working days left says to cancel it (the server refuses the recount). If leave cannot be read within 5 seconds the sheet just closes, and the Leave tab still flags it. Editing a shift type's times needs no check, because leave counts working days, not hours. Approving a shift request does not ask; the Leave tab flags those. Support staff still on an inactive shift type keep its hours in leave, attendance and the desk screens (`useLeavePeople`, `PinSheet` and `DeskLeaveSheet` read inactive types too).
- **Conflicts are listed, never auto-resolved.** After approving a therapist's leave, their booked appointments on those days (active, no visit) are listed with **Move** (to the Schedule) and **Message** (WhatsApp via `leaveConflictMessage`, which never says why). Nothing is cancelled for you.
- **Booking effects (approved leave only; pending never blocks).** `workingIntervals(hours, date, clinicHours, leaveParts?)` subtracts leave (`subtractLeave` / `leaveBlockedIntervals` now live in `domain/schedule.ts` and are re-exported from `domain/leave.ts`; `am` takes the first half of the day's working minutes, `pm` the rest, breaks excluded). The Schedule and the staff booking sheet read leave from the pulled `therapist_leave_days` through `useLeaveLookup(clinicId)`; for staff this is a warning, not a block (a leave day reads like a day off: "{name} isn't working this day — Book anyway?", never the reason); the Schedule day column header shows "On leave" or "Part-day leave". The public booking page gets `therapistLeave: [{therapistId, date, part}]` from `get_booking_availability` (`20261217110000_booking_availability_leave.sql`: active therapists, asked dates only, **no type, no reason**); `getDayStatus` and `isPublicSlotTaken` treat a therapist on leave like a day off, also for a therapist without custom hours, and a half day only blocks its half.
- **Push.** Category `leave` (own switch, default on): a pending request pushes to admins and managers (not the requester); approval, "not approved", or cancel pushes to the person the leave belongs to (also when an admin records it for them); no login = no push; the person who made the change is not pushed. The text carries the name and dates only, never the type or reason (`buildLeavePayload`, `send-push`).
- **Privacy (Invariant P1).** `leave_requests` and `leave_request_events` are server-only and never on a device. Only `therapist_leave_days` (approved clinical leave: person, date, part; no type or reason) is pulled to devices, **pull-only**: it is in `ALL_SYNCED_TABLES` but not in `CLIENT_WRITABLE_TABLES`, the outbox or the backup export (`sync/__tests__/leaveDaysPullOnly.test.ts`).

#### New joiner setup (HR Phase 2c, 2026-12-14)
After **Add team member**, if the new person treats patients, `QuickSetupSheet.tsx` opens once their new row appears (an invited login's row arrives by sync; only a row that did not exist before the add counts). It offers two optional buttons, **Set working hours** (the existing `ShiftSheet`) and, for admins, **Set pay plan** (the existing `PayPlanSheet`), and Done. Nothing about setup stays on the Team page: no missing-item buttons, no "Needs setup" filter, and no joining-date prompt (the joining date matters only once leave balances exist, and is asked for there). Missing hours or pay still show where they matter: Team performance says "Set shift hours", Payouts says "No plan".

**Salary split and CTC as offered (`20261214150000_pay_fixed_parts_and_offer_records.sql`).** `therapist_pay_rules.fixed_parts` (jsonb, null = no split) holds up to 8 `{label, amountPaise}` parts that must add up exactly to `monthly_salary_paise` (trigger `therapist_pay_rules_check_parts`; also checked in `fixedPartsProblem` in `domain/therapistPay.ts`). Display only: no figure changes. `therapistEarnings` puts the parts on the `salary` earnings line (`EarningsLine.parts`), and the lock snapshot stores that line as written, so a later plan change never rewrites a locked slip. `PayPlanSheet` has "Split the salary into parts (optional)" under Monthly salary: rows of name + amount, "+ Add a part", a live "Adds up to X ✓" line; Save is refused until it adds up. For a clinic with `clinicCountryCode(clinic) === '+91'` the split starts as Basic 50% / HRA 25% / Special allowance 25% (`indiaSalarySplit`, last part takes the remainder); elsewhere it starts blank (India-only wording, listed in §0e). `PayslipView` shows each part as its own Earnings line with a note that they together are the fixed pay. The accountant CSV is unchanged (it carries total earnings). **CTC as offered:** `team_offer_records (therapist_id | staff_id, annual_ctc_paise, offered_on, note)`, one per person, RLS `is_clinic_admin` only, server-only (a separate table because `therapists` syncs to every device). Edited in `PayPlanSheet` under "For your records" (`getOfferedCtc` / `saveOfferedCtc` in `payRemote.ts`); never calculated with and never on a payslip.

#### Visits, service lines and revenue shares (who can do what)
Enforced by RLS (`visits_*`, `visit_items_*`, `visit_credits_*`, helpers `can_add_visit_children` / `can_edit_visit_children`) and mirrored in `features/visits/visitPermissions.ts`:

| Action | admin | front desk | primary therapist | assisting therapist (not primary) |
|---|---|---|---|---|
| Add a visit (with its lines and shares) | yes | yes | yes | yes (any member can log a visit; they get the lines/shares rule below) |
| Add lines or shares to a visit | yes | yes | yes | only if they created the visit (`visits.created_by`) and it isn't invoiced yet |
| Edit a saved visit, its lines and its shares | yes | yes | yes | no |
| Delete a visit | yes | no (enforced on the server: trigger `visits_guard_soft_delete`) | yes, before invoicing | no |
| Edit lines after invoicing | no (frozen) | no | no | no |
| Edit shares after invoicing | yes | yes | yes | no |

"Whoever created the visit may add lines/shares" lets a therapist who logs a visit for a colleague save its services and revenue share, including when pushed later from offline. Since `20261024100000` it holds only while the visit is not invoiced. Accepted residual: until then, a creator with API access could add a line or a share to the visit they logged for a colleague (crediting themselves); the write is audit-logged and the Ledger → Credits detail (with Show bill amounts on) flags it as "Repaired". An assisting therapist sees the visit read-only in their own lists.

Delete is enforced on the server for the soft delete too (the app deletes a visit by updating `deleted = true`, which `visits_update` alone would let front desk do): trigger `visits_guard_soft_delete` refuses the false → true flip (42501, "Only an admin or the visit's therapist can delete a visit.") unless the caller is an admin or the visit's therapist before the update; server-side work without a user (`auth.uid()` null) is let through.

**Remove a mistaken log (front desk handover Phase 2, migration `20261216110000`):** besides an admin and the visit's own therapist, the person who logged a visit (`visits.created_by`) may delete it, only while ALL hold: dated today in the clinic's time zone, not on an invoice, no payment recorded on it, no *completed* clinical note on it (a draft does not block). Otherwise 42501, "You can remove a visit you logged only on the same day, before any payment, invoice or completed note." Managers and front desk who did not log the visit get no new power, and RLS (`visits_update`) still decides who may update a visit at all, so a therapist who logged a visit for a colleague cannot remove it. The app mirrors the rule in `canRemoveMistakenLog` (`visitPermissions.ts`): the Edit visit link reads "Remove mistaken log" and the row's delete shows only when it holds. New trigger `visits_unlink_appointment` (`unlink_appointment_of_deleted_visit()`): when ANY visit is soft-deleted, the appointment linked to it gets `visit_id = null`, so a booked or walk-in patient returns under In progress instead of staying "Visit logged" against a removed visit (this applies to admin deletes too; no earlier path cleared it). After a delete the app calls `syncEngine.schedule(0)` so the appointment returns at once.

**Deleting a visit also deletes its payments** (trigger `visits_remove_payments`, `remove_payments_of_deleted_visit()`, migration `20261114110000`): `payments` has no `deleted` flag, so a payment left on a deleted visit kept counting in the Daybook, the collected tiles and the reports (a visit saved as "collected" that should have been "pay later", deleted and redone, was counted twice). The rows are removed, not flagged, so every total stays right without touching each place that sums payments; `payments_audit` keeps each removed row in `audit_log.old_data` and `payments_tombstone` makes the other devices drop their copy. A payment drawn from an advance goes too, which frees that advance's balance (the balance guard runs on insert/update only). Only a visit not on an invoice can be deleted, so no invoiced money is touched. On the device, `repos.visits.softDelete` removes the visit's local payments and their queued uploads at once; the confirmation (`confirmAndDeleteVisit`, shared by Ledger, Workspace, Patient and Edit visit) names the amount: "…the ₹1,500 recorded as collected on it is removed from the Daybook too. If the patient has paid, record the payment again on the new visit." One-time cleanup of payments already stranded on deleted visits: `20261114110100_remove_payments_of_deleted_visits.sql`.

Front desk's `visits_update` reach is the same as an admin's or the visit's own therapist's: through the API it can change a visit's therapist and the old split columns (`shared_therapist_id` / `shared_pct`) even on an invoiced visit (those columns are not in `protect_invoiced_visit()`'s frozen list). The app only offers what the table above says.

#### Self-Service Sign-In (Email/Password and Google)
- **`LoginPage.tsx`** offers both email/password (`signInWithPassword`/`signUp`)
  and "Sign in/up with Google" (`signInWithOAuth`) — either can create the
  account, and both can coexist on one `auth.users` row as separate linked
  identities once the person adds both.
- **Sign-in and password errors go through `authErrorMessage`** (`src/lib/errors.ts`), never `toFriendlyMessage`:
  Supabase Auth errors carry `message` and `code` like database errors, and would otherwise read as a database fault.
  It maps the Auth error codes to plain words, and no message on these screens says to ask an admin.
- **OAuth redirects to `/workspace`**, not `/reset-password` — `/reset-password`
  unconditionally shows a mandatory "choose a new password" form to any
  session that lands on it (see Onboarding below), so routing OAuth through
  it forced every Google sign-in into a confusing, skippable-looking password
  step it never needed. Google sign-in now lands straight in the app, same
  as email/password sign-in.
- **Adding a password to a Google-only account is deliberate, not automatic**:
  the account-menu action reads "Set a password" instead of "Change password"
  when `session.user.identities` has no `provider: 'email'` entry
  (`Shell.tsx`'s `hasPasswordIdentity`), and `ChangePasswordDialog`'s copy
  adjusts accordingly (`isFirstPassword`). Same underlying `updateUser({
  password })` call either way — Supabase doesn't require an existing
  password to set one on a session that's already authenticated via Google.
- **"Email not confirmed" sign-in failures** get a **Resend confirmation
  email** action right on `LoginPage.tsx` (`auth.resend({ type: 'signup' })`)
  — previously a self-signup with a lost/undelivered confirmation email had
  no in-app recovery path at all.
- **After email sign-up** the card becomes **Check your email**: it names the
  address the link went to, says to look in Spam/Promotions, and offers
  **Resend email** and **Wrong address? Change it** (back to the form, address
  kept). It used to say "Account created! Sign in with your email and
  password", so people signed in, hit "Email not confirmed" and dropped out.
  `signUp` and `resend` pass `emailRedirectTo: <origin>/workspace`, so the
  confirmation link returns to the app the person signed up from, not the
  project's Site URL. When `signUp` answers with a user that has **no
  identities**, the address already has an account (Supabase hides this and
  sends no email): the form says so with **Sign in** / **Reset password**
  instead of a "check your email" screen for a message that never comes. When
  it answers with a session (confirmation turned off for the project), no
  email screen shows and the app opens. Password boxes require 8 characters,
  matching the submit check.

#### Onboarding
- **Therapist invites** from Team → People create login *and* service-roster entry in one step
- **Admin/front_desk invites** only need login
- **Who chooses "Treats patients":** only an admin login gets the box (Edit and Add). A therapist always treats patients, and taking one off the schedule is Deactivate; someone added without a login treats patients; front desk never does.
- **Departments on team members and therapists** (Team → People, edit form): for clinics with more than one care location (`clinicDepartments(clinic).length > 1`), the edit form offers department checkboxes (OP, Home care, IP). None ticked or all ticked saves `null` (meaning every department the clinic has); a subset saves that specific array. For members with logins (`clinic_members.departments`), labelled "Departments"; for therapists (roster-only or linked, saving `therapists.care_locations`), labelled "Works in". Hidden for a one-department clinic. (Migration `20261108140000_departments_access.sql`).
- **Hours by department** (`Settings → Schedule & Booking`, `DepartmentHoursSection`): for clinics with more than one care location (`clinicDepartments(clinic).length > 1`), a dedicated "Hours by department" card allows configuring Home care and IP booking hours independently from OP: start/end time, open days (`closedWeekdays`), appointment slot length (`slotMinutes`), and start step (`startStepMinutes`). Any setting set to "Same as OP" stores nothing (null/omitted from `clinics.department_hours`), inheriting OP defaults cleanly via `departmentHours()`.
- **Department-scoped clinic closures & holidays** (`ClosedDaysSheet`): when setting closed dates on the Schedule for multi-department clinics, an "Applies to" department selector (OP, Home care, IP) defaults to all checked. Selecting a subset stores `clinic_closed_dates.departments` via `set_clinic_closed_dates` (migration `20261109110000_closed_dates_departments_rpc.sql`, dropping the old 4-argument overload to avoid PostgREST RPC signature ambiguity). Public booking availability (`get_booking_availability`) filters only closures applicable to OP (`clinic`), and appointment cancellation restore (`restore_cancelled_appointment`) checks closed dates against the appointment's own department.
- **"Treats patients" admin/front_desk invites** (the checkbox was labelled "Bookable"; the stored field and the `bookable` payload key are unchanged; the member badge, edit checkbox, Add form, filter chip and deactivate message all say "Treats patients" — a non-clinical admin leaves it off: full admin rights, no schedule column): the form sends `bookable: true` and `invite-therapist` creates/links the roster row to the new login (same `linkTherapistRosterRow` as therapist invites), so one person is one card. The client never creates an unlinked roster row for an invited login.
- **Deactivation** (keeps history intact) or **permanent deletion** (zero visits/notes/invoices only)
- **Invite email → password setup**: `invite-therapist` calls
  `auth.admin.inviteUserByEmail()` with `redirectTo` set to the inviting
  browser's own origin + `/reset-password` (sent as `redirectOrigin` in the
  request body from `SettingsPage.tsx`). New invites also set
  `user_metadata.require_password_setup = true`; `Shell.tsx` redirects any
  signed-in user with that flag to `/reset-password` before they reach
  Workspace. `ResetPasswordPage.tsx` clears the flag when a password is chosen.
- **Staff emails share one look** (`_shared/staffEmails.ts`: `emailShell`, used by "added to a clinic", new / moved
  appointment and the daily agenda). No patient's name goes in a subject or the inbox preview, which show on a locked
  phone. Sign-up, invite and reset emails are templates pasted into Supabase (Authentication → Emails).
- **No limit on admins** beyond the plan's logins. Making someone an admin when the clinic has three or more shows a note
  (`domain/adminCount.ts`); it never blocks.
- **Inviting someone who already has a TheraNet account** (`_shared/staffEmails.ts`): they are added to the clinic and
  emailed through Brevo (`BREVO_SENDER_EMAIL`) with a link to `/workspace` to sign in. Never link that email to
  `/reset-password`, which only works from an emailed token. If they never chose a password (`needsPasswordLink`), or
  Brevo fails, they get a password link from Supabase Auth instead. A new address is always emailed by Supabase Auth.
- **Dead confirmation links** come back to the app with `#error_code=otp_expired`; `LoginPage` says so once.
- **Member onboarding status in Team → Logins** (`src/domain/memberOnboarding.ts`,
  `memberOnboardingStatus()`) — three states, not the earlier flat
  Pending/Active split, derived from the same two fields
  `list_clinic_members_with_email()` already joined
  (`auth.users.last_sign_in_at`, `raw_user_meta_data.require_password_setup`):
  - **Invited** (slate badge) — `last_sign_in_at` still null; mail sent
    (`invited_at` shown in the badge), nothing else has happened yet.
  - **Opened invite — setting up** (amber badge) — `last_sign_in_at` is set
    but `require_password_setup` is still true. Supabase's invite link is a
    magic-link-style token: clicking it *is* the sign-in event, establishing
    a session before the invitee has chosen a password — so this is the
    only "did they engage with the invite" signal available without a
    transactional email provider's own delivery/open-tracking webhooks
    (Resend, Postmark, SendGrid, ...). Supabase's built-in mailer has no
    such tracking; a literal "opened in an inbox" pixel isn't available
    without adding one of those. The badge reports "clicked the invite
    link," worded that way rather than a plain "opened" to stay accurate
    about what's actually being detected.
  - **Active** (moss badge) — `require_password_setup` is false;
    `ResetPasswordPage.tsx` clears it once a password is actually chosen.
  Both non-Active states get a **Resend email** action (`invite-therapist`
  with `action: 'resend'`, recovery mailer → `/reset-password`) — unchanged
  from before, just re-keyed off `status !== 'active'` instead of the old
  boolean.
- **Revoke** unlinks any `therapists.user_id` pointing at the removed login, on the server (`unlinkRosterLogin`): the
  local roster may not hold a row an invite has just created.
- **Invite to log in** (a therapist with no login) opens the person's Access card on the email box (`?invite=true`).
  After an invite from there, the roster row is saved with the login the server linked, never the older local copy.
- **Delete clinic** (Settings → Data → Danger zone): `admin_delete_clinic()`
  RPC — admin-only; first does what `admin_wipe_clinic_data()` does, then deletes the
  `clinics` row (ON DELETE CASCADE to all child tables). `admin_wipe_clinic_data()` ("Delete all clinic
  data") keeps the clinic, catalog, therapists and logins. Both go through `erase_clinic_patient_data()`
  (internal): **a new table that points at patients or visits must be added there**, or the wipe fails
  (`20270113100000_deletion_is_complete.sql`; checks: `supabase/tests/deletion_checks.sql`). The last-admin
  guard lets members go when their clinic is already deleted. Client clears
  local Dexie and reloads afterward.
- **Invite email content**: the invite also seeds `user_metadata` with
  `clinicName`/`invitedByName`/`role` (looked up server-side from
  `clinics.name` and the caller's `clinic_members.display_name`), but the
  stock Supabase "Invite user" email template doesn't reference these —
  the email stays generic (no clinic name, no "invited by") until that
  template is edited in the Supabase dashboard (Authentication → Email
  Templates → Invite user) to include e.g. `{{ .Data.clinicName }}` /
  `{{ .Data.invitedByName }}`. This repo has no way to edit that template
  from code — it's hosted-project configuration, not migration-tracked.

#### Clinic-Level Toggles (Settings → Features/Billing)
- **Billing access** — who's allowed to issue invoices
- (Therapist comparison is no longer a toggle: see Therapist Comparison.)

---

### 7. Patient Management

#### Patient Creation & Lookup
- **Search by MRNO, name, or phone**
- **Create-if-missing** on visit entry
- **Walk-in MRNO auto-generation** (sequential per clinic per year)
- **Editable fields**: age, sex, phone, primary condition, referring source
- **Unified Ledger & Patients list toolbars** — Filterable Ledger tabs (`Visits`, `Invoices`, `Daybook`) share the period strip + search (`ToolbarSearchInput`) + filter drawer (`ToolbarFilterToggle` in `src/components/ToolbarControls.tsx`). Embedded in `/ledger?tab=patients`, **Patients** uses direct **Fiscal year** (including `All time` and `Custom range…`) + **Period within fiscal year** (`Full year`, `Year to date`, monthly options) dropdowns alongside `Reset filters`, search (`Search ID, name or phone`), `[ All | My patients ]` toggle, and `+ Add patient` without a duplicate period pill strip or collapsed Filters box (redundant place dropdown removed); Row 0 `+ Log visit` is shown on `Visits` only so primary buttons never stack on `Patients`. Invoices combines Patient Name and Patient ID into a single unified cell with a compact `w-52` actions column, eliminating awkward whitespace and forced horizontal scroll on tablet widths. `Invoices` adds invoice/patient search and `All statuses / Outstanding / Paid` in `Filters ▾`; `Daybook` adds patient/note search and `Payment mode` / `Type` in `Filters ▾`. Typing in search on `Patients` ignores the period cutoff. The list is **paged** (10 or 25 rows, remembered per device, back to page 1 on any filter/sort change) via `src/components/Pager.tsx` (`usePagination` + `<Pager>`), also used by Ledger → Visits (totals still cover every filtered visit, not just the page). The desktop table has no separate Phone column: the phone (tap to call) sits beside age / sex under the name, and the fixed column widths add up to ~1056px so it fits a 1280px screen without a horizontal scrollbar. Row actions use the shared pill ladder in `ui.tsx` (`pillPrimary` + Visit, `pillAttention` Needs invoice → opens that patient's visits in the Ledger and suppressed for IP visits, `pillAccent` Book, `pillNeutral` Remind).
- **Ledger polish** — (1) **Paging** (`Pager`/`usePagination`) also on Invoices (and its Needs-receipt list, 10/page) and Visits; (2) the Visits **totals strip** covers every filtered visit across all pages ("N visits across all pages"), docked at the bottom on all sizes (above the fixed phone nav, bottom-0 on desktop); minimal and adaptive (`summariseTotals` in `ledgerTotals.ts`, no progress bar or %): shows Billed and an interactive Due pill when dues exist, collapses to "N visits · ₹x collected · All clear ✓" when all paid, and "no charges" when bill is ₹0; the Due pill shows the unpaid visit count and functions as a two-way toggle (turns Not-collected filter on with solid rust active state, or off when clicked again); (3) a patient deep link shows a labelled **"Visits for Name (MRN) ✕"** chip (the duplicate "Clear filter" in the patient overview card is gone; "View profile →" stays); (4) the Ledger **remembers the last tab and Visits filters** per clinic on this device (`ledgerPrefs.ts`, localStorage `ledger:prefs:<clinicId>`: preset recomputed from today so it never goes stale, custom range kept, therapist dropped if removed; a Dues landing or `?patientId=`/`?tab=` always wins and never overwrites it) with a **Reset filters** link when anything differs from the default; (5) shared `EmptyState` (`src/components/EmptyState.tsx`) gives every empty Visits/Invoices/Patients list a reason and next steps (Show last month / Show all time / Clear filters / Clear search / Show full year / + Log visit).
- **Patients list "Bill" column** — a patient-level summary (lifetime
  billed total, plus an outstanding-due figure when nonzero), not the
  latest visit's own status phrase or package-session detail — those stay
  exclusively on the Ledger/Workspace visits table and the Packages
  panel, which already show them in full. Same reasoning for "Last
  visit," which is just date + visit count with no per-session dots.

#### Patient Profile
- **Layout (v3, 2026-12-01)** — single-column, no sidebar, top to bottom: Back link, contraindications banner, **identity + actions header** (`PatientHeaderCard.tsx`: name with status pills `"Admitted · {ward/bed} · day N"` and `"Pain reported"`, **who** `{age} yrs · Male/Female/Other · <tel: phone via splitPhone> · ID {mrno}` + `walk-in`, **care** `<Current condition> · Referred by <detail> (<source>)`, address, and role-ordered action groups — clinical: note button from `headerNoteAction` + solid **Log visit**, then tint **Book**, tint **`+ Advance`** (collect roles), **Call** / **WhatsApp** / **Edit** icons, and optional `⋯` (**Admit to ward** only when inpatient is on, not admitted, and viewer may admit); front desk: outlined **Log visit** + solid **Book appointment**, then **`+ Advance`** + icons + optional `⋯`, no note button), **Clinical picture** (`PatientClinicalPicture.tsx`, clinical roles only, full width, hidden without a completed assessment; when the ACL/sports switch is on and the patient has an athlete profile or an ACL pathway, **Athlete card** `AthleteCard.tsx` appears right above it showing athlete identity, participation status, due reminders, phase stepper, per-phase key tiles, and restrictions derived from the sports domain helpers), the single hairline-divided **Status strip** (`PatientStatusStrip.tsx`: **Payments & package** with Billed/Collected/Outstanding + `Collect ₹X`, `Advance ₹N` + `+ Advance`, and open packages with `treatments ▾` and `+N more packages ▾`; **Plan & schedule** with `Book`, next appointment + `+N more booked`, `PatientFollowUpLine`, last visit, and total visits; **Stay** via `PatientAdmissionBar bare` when admitted or a past stay exists; and clinical-only **Needs attention** using `splitMissingNotes(..., 30)` for `N visits in the last 30 days need a note` → `Add notes`, `N older need a note · Notes tab`, and `Pain reported on the home program` → `Review`), `PatientViewTabs` (`Visits (N)` | `Notes (N · M missing)` with amber dot only when `hasOpenDraft(notes)` | `Invoices (N)` with a `Billed · Collected · Outstanding` totals bar above the list | `Home program`), and the active tab list (`PatientProfileLayout.test.tsx`). **Shared patient form** (`PatientFormFields.tsx`, reused by `AddPatientSheet.tsx` and `EditPatientModal.tsx` on `SheetDialog`): Name \*, Phone, Age + Sex chips (`M`/`F`/`Other`), an optional **Date of birth** always shown as three typed boxes, Day · Month · Year (`DateOfBirthField`: number keypad, the cursor moves on after a complete part, impossible or future dates get a message and save nothing; when valid, Age reads "Age (from date of birth)" and is read-only), Current condition, Referral source (+ detail), and More details (Email, Alternate phone, Address for home-care clinics, Patient ID with `"Set automatically. Change only to override."`, and a **Sport & training** heading with Sport (free text with suggestions, "e.g. Football, running, gym"), Level chips Recreational · Club · State · National · Professional and Position, always shown, no toggle; a blank sport saves no profile, a sport with no level counts as Recreational, clearing the sport removes the profile, and the physio's own athlete fields are kept when the front desk edits these three — `athleteProfileFromForm`). Any clinic member who can edit patients (front desk included) can set them; `EditPatientModal` adds unsaved-changes confirmation, Current condition editing, Enter-to-submit, and a non-blocking phone look-alike warning. On **New Visit**, changing the visit condition away from an existing patient's `primaryCondition` shows a quiet `"Update <name>'s condition to \"<condition>\"? Yes, update"` prompt that updates the patient only when clicked. **Review fixes (2026-12-01):** the page's "today", the missing-notes window, the strip's "View in schedule" date and the Notes tab dates all use the clinic's zone (never the device's); `+ Advance` is hidden on the ward department in both the header and the strip (`canCollectPayment && department !== 'ward'`); the header's `⋯ Admit to ward` shows only when the patient has no stay on record (otherwise the Stay column has the button); assisted rows are listed after the visits, on the last page only, and are not counted in the pager's total; each open package in the strip shows `N sessions · last dd/mm · N days ago`; `Collect ₹X` and the bulk-collect rows use `hasDue` / `visitDuePaise` (a visit whose invoice is settled is never collected twice) and Collect is hidden when no visit owes money and the Invoices tab is not shown; the Notes draft dot has an accessible label.
- **Notes tab** (`PatientNotesTab.tsx`; `PatientViewTabs` order Visits | Notes | Invoices | Home program; clinical roles
  only; front desk gets a print-only list of completed notes in its place, see the front_desk role; the tab is the `?view=notes` URL value, so it survives reload and can be deep-linked; without clinical-notes access it falls back to Visits): every note newest first — Date · type pill
  (Assessment / Session note) · `noteSummary` (else "No summary") · Therapist · status pill (Draft / Completed /
  Archived, plus an amber **Reopened** chip next to Completed whenever `reopenedAt` is set via `isNoteReopened`), each row opening the note; All / Assessments / Session notes filter chips with counts; **Add N missing
  notes** (only when N > 0; opens `/patients/$patientId/notes/session-batch` with `missingNotes.recentIds`, the same last-30-days visits that Needs attention and the tab label count; older ones sit behind an "N older without a note" link) beside the header's note action repeated; View session log / Insurer packet links (under the same clinical-notes gates; printed assessments in `NotePrintPage.tsx` / `AssessmentPrintDocument.tsx` and each edited session row in `SessionLogPrintPage.tsx` show `"Edited after completion on <d Mon yyyy>"` formatted in the clinic's timezone via `editedAfterCompletionLine` when `editedAfterCompletionAt` is set). The tab carries an amber dot (`title="Draft in progress"`) only when `hasOpenDraft(notes)`.
- **Visit history** — responsive table (tab-and-up widths) / card list
  (phone) shared with Ledger and Workspace, whose Status stays the payment status
  (Package / Collect / Paid / Assisted) and Note column keeps `+ Note` / Draft / Completed; on documented visits clinical
  roles also see a quiet one-line `✎ noteSummary` under the services (`VisitCardData.notePreview`; the visit's own note only; no
  standalone "+ Session note" button above the list), with a "hide ₹0 visits"
  filter for package sessions billed as part of the package's own invoice,
  and bulk visit selection for issuing one invoice across several visits.
  Above the list, a single `Select unbilled ▾` `linkChip` menu offers "All unbilled", "This month", "Last month", and "Clear" (`unbilledInRange`; only what
  `selectableForBilling` allows: not yet invoiced, not wholly paid at the partner's counter, and never a ₹0 session of a
  package), shown only when `selectableIds.size > 0`. Visits, Notes, and Invoices lists each paginate via `usePagination` + `<Pager>` (default 25 rows, 10 / 25 / 50 options, hidden for ≤ 10 rows). Visit columns default by role via `DEFAULT_VISIT_COLUMNS_BY_ROLE` (`front_desk`: Service; `clinical`: Therapist, Treatments) when the user has no saved preference in `useVisitColumnPrefs`.
  package that is already invoiced). A selection that adds to ₹0 cannot be issued ("These visits have no charge to
  bill"). The review step shows the clinical details that will print, the treatment period and what "Collected now"
  will record
- **Payments summary** — lifetime billed / collected / outstanding (what is
  still owed, via `visitDuePaise`: a part-paid visit counts only the rest) for the
  patient, alongside the outstanding-balance pill in the header
- **Department-scoped views and money panels (`useDepartment()`)**:
  - Visit history lists visits across all departments with small `DEPARTMENT_LABELS` tags (`OP`, `Home care`, `IP`), providing a complete clinical timeline.
  - Multi-visit selection and bulk billing (`selectableForBilling`, `unbilledInRange`) are strictly scoped to the active department.
  - Money panels (Payments Summary: Billed, Collected, Outstanding; open advances balance via `advancesForDepartment`; and the Invoices tab) display and total only the active department's records. Direct collections on a visit or invoice are also scoped to the active department.
  - "Admit to ward" in `PatientAdmissionBar` is visible to anyone with inpatient/ward permissions even when viewing OP; upon admitting a patient, `setDepartment('ward')` automatically switches the active department to Inpatient.
- **Billing-lock indicator** — a small lock icon on invoiced-but-unpaid
  visit rows, since their billing fields are frozen even though the
  payment chip alone ("Due") doesn't say so
- **Clinical notes section** — drilling into note editor
- **Package tracking** — open and completed packages, with days-since-last-visit
  shown next to the date so staleness doesn't require doing the math
- **Referring source** shown as "Ref: …" on the header card's identity line, beside the primary condition

#### Patient Hiding & Deletion
- **Hide (soft delete)** — default remediation for duplicates/mistakes, propagates to all devices via outbox
- **Restore** — unhide a hidden patient
- **Hard delete** — zero-visit patients only, enforced server-side by RPC, online-only
- **Delete a patient with their visits (2026-12-13)** — from the hidden-patients list, "Delete permanently" on a patient who has visits is offered to an **admin** only: a typed-name confirmation that says how many visits and how much recorded payment go with them. RPC `delete_patient_with_visits` (migration `20261213100000_fix_wrong_patient.sql`): clinic admin only; refused while any visit is on an invoice (void it first; a void invoice keeps its number and its own copy of the patient's name); refused, naming the table, while notes, appointments or similar still refer to the patient (hide them instead). Visits' payments, service lines and shares cascade; deletions reach other devices through `sync_tombstones`. The local copy is cleared by `repos.patients.removeLocalWithVisits`.
- **Move a visit to the right patient (2026-12-13)** — Edit visit has "Logged on the wrong patient? Move this visit" (`MoveVisitSection.tsx`, shown only for a visit that is not invoiced, not a package, not an inpatient stay). RPC `move_visit_to_patient`: the caller must be an admin or the visit's own therapist (as the visits update policy); refused for a visit on an invoice (void first), a package or inpatient visit, a visit paid from the patient's advance, or one with a consultation note attached. Payments and service lines move with the visit. Online-only (`patientService.moveVisit`).

---

### 8. Settings & Configuration

**File layout** (`src/features/settings/`): `SettingsPage.tsx` is only the shell (tabs, search, unsaved-changes guard); each area lives in its own file — `ClinicSections` (profile, region and agenda, hours), `BillingSections` (billing, partner), `BookingSections` (patient communications, public booking), `PlanSection`, `ModulesSection` (the Modules tab), `InpatientSettingsCard`, `DataSections` (import, backup, danger zone) and `TeamSection` (the People list container `Therapists`, add member, colors; the People cards and person pages are in `src/features/team/people/`) — with the shared save mechanics (`useClinicSectionForm`, `SectionSaveBar`, `LockedSectionNotice`, `LockedCard`, `SwitchRow`, accent colors) in `settingsShared.tsx`. **One kind of on/off control (rule):** every on/off setting is a `SwitchRow` — label and what it does on the left, a real `role="switch"` on the right, a 44px row; when the two states mean something specific, the hint says so (the old two-button `BoolToggle` is gone). Daily agenda email, After a visit's two switches, Show UPI QR at collection, "{Partner} collects patient payments" (`partner_collects`: on = patients pay at the partner's counter) and the partner mode switch all use it. **No Edit buttons (rule):** `useClinicSectionForm` returns `showSaveBar` (unsaved changes, an error, or `SAVED_NOTE_MS` = 2 s after a save) and cards render `SectionSaveBar` only then. **The Save bar is part of the card (rule, owner's choice 2026-11-03):** it sits at the card's foot, static — never sticky or floating (a floating bar read as "something is broken" and cost phones and iPads height). It shows a status on the buttons' row ("Unsaved changes" in amber, "Saving…", "Saved ✓" for 2 s) and a problem as one line right above the buttons. Cancel and Save are both off until there is a change. The tab chip's dot and the leave-without-saving prompt cover unsaved work you've scrolled away from. Cancel and Save are both disabled until there is a change. On phones the invoice preview under Clinic profile is folded behind "Show invoice preview" (always shown beside the form on desktop). The `SwitchRow` draws a track-and-thumb switch over the real `role="switch"` checkbox; fields are disabled only while saving (`<fieldset disabled={busy}>`). **Follow the saved values while untouched (rule):** whenever the saved clinic values change (a sync pull, another admin, another card's save), a card whose form still equals the previous saved values takes the new ones; a card with unsaved edits keeps them. So no card shows Save on its own, and Save never writes older values back. The Clinic profile card is the form itself (the read-only summary view is gone). Older mentions of `SettingsPage.tsx` below refer to these files.

Admin-only, clinic-wide. One route, `/settings?tab=…`, with seven sections in a fixed order (identity, modules, notes & referrals, services, hours & booking, money, system); Team is not one of them any more, it has its own page (see HR → Screens), and an old `?tab=team` link redirects there. The list lives once in `src/features/settings/sections.ts`; the router validates `?tab=` with its `parseSettingsSearch`. **Page title:** one `<h1>Settings</h1>` for screen readers at every width; the visible title shows on phones only (Settings isn't in the phone tab bar), and from `sm:` it is hidden so the top nav's highlight is the title and the page gives back 44px of height, like Ledger and Reports. The heading row then exists on a wide screen only when "Back to setup" does (arriving from the setup guide). **Search**: the box above the tabs matches the query (substring, case-insensitive) against each card's title, tab label and keywords in `SETTINGS_CARDS` (`matchSettingsCards`), lists results in page order, and opens the tab and scrolls to the card's DOM id. Every card a setting lives in has an entry — including Region and daily email (time zone, country code, financial year, daily agenda email) and Working hours on the Team page — and keywords follow the settings as they move (e.g. `signature` and `clinic code` find Clinic profile; `lunch`, `opening hours`, `open days`, `staff can book outside` find Hours & closures). A test fails if a card list falls out of page order or a removed setting's word still matches.

| Tab | Contains |
|---|---|
| `general` | Clinic profile (no partner fields), **Places you see patients**, and **Region (set automatically)** (`ClinicRegionSection`: time zone, country code, financial year; starts collapsed to a one-line summary). **Places** (`CareLocationsSection`, card id `settings-card-care-locations`): switches for Clinic and Home visit, both open to every clinic; at least one place stays on, counting Inpatient, which is a module. Saves `care_locations`, off by default so a clinic that does nothing sees no change; Home on adds the optional Address field to Add and Edit patient. **Inpatient** (`InpatientSettingsCard`, card id `settings-card-inpatient`): who bills inpatients and the wards staff pick from; only there while Inpatient is on. |
| `modules` (label **Modules**, 2026-12-25) | Every whole feature a clinic can turn on, drawn from ONE list, `CLINIC_MODULES` in `domain/modules.ts` (a new module is added there; Settings search reads the same list). Two cards: **Clinical** (Sports, Exercises, Inpatient) and **Running the clinic** (Online booking, HR & Expenses, Partner revenue share). `moduleState` gives each row: `on`; `soon` (still in early access and not open to this clinic: a **Coming soon** pill; wins over `plan`); `plan` (a bigger plan has it: the plan's name as a button that opens `PlanSheet`); `off`. Sports, Inpatient and HR have a switch that saves straight away on the latest clinic row (`ModulesSection`, `moduleSwitchPatch`), with **Settings** beside it while on, when the module has settings; Online booking and Partner revenue share show On / Off and **Settings** / **Set up**, which open their own card, because turning those on needs a link or a confirmation; Exercises only shows its state. A module left on after a move to a smaller plan still reads on and can be turned off (not booking: the server closes that page, so it reads as the plan's). Turning **HR** off asks first; turning **Inpatient** off says how many patients are admitted now: they can still be discharged from their own page (`PatientAdmissionBar` shows whenever a patient has a stay, and `check_admission` refuses only new ones). Inpatient cannot go off while it is the only place. While the plan is loading there are two placeholder rows, never a lock that flips. |
| `notes` (label **Notes & referrals**) | **After a visit** (`AfterVisitSection`: two switch rows — "Remind therapists to write clinical notes" = `clinical_docs_enabled`, with **Remind about: Key visits only / Every visit** under it while on = `note_reminders`, and "Ask patients for feedback" = `enable_patient_comms`, which gates only feedback requests; the Google review link (`google_review_url`) shows under the feedback switch while it is on and is kept when it is off), then **Referral sources** (`ReferralSourcesCard`: how patients found the clinic — the sources staff pick when adding a patient — formerly the Referral sources view of the Services tab; card id `settings-card-general-referrals`). With more than one place on (General → Places you see patients): **Log visit's Clinic / Home toggle** shows only when the clinic sees patients in more than one place, and starts from the appointment, else a repeated visit, else the first service's usual place (never overriding a tap), else Clinic (Home for a home-only clinic); **Workspace → Today** gets All / Clinic / Home visit chips on the appointments card, the **Patients** list a "Home" chip (patients with an address or any home visit; shown when Home is on), and the **Daybook** an "Of this, by place" split of what was collected (advances listed apart, partner-collected money left out as in the total); **Ledger** gets a Place filter and **Reports** a "By place" card (visits and billed per therapist and place for the focused month, counting only, admin; `domain/careLocationSplit.ts`), both only for such clinics |
| *(moved)* | **Team** moved to the Team page (`/team`, People and Hours tabs) on 2026-12-17; search still finds its cards and opens that page. What the two views hold, unchanged: **Team members** (therapists, invites, logins; filters `All · Admins · Therapists · Front desk · Invited · Inactive` with counts plus `Unlinked` when > 0; `All` groups alphabetically by role — Admins, Therapists, Front desk — keeping treating admins under Admins; a non-treating login such as front desk or admin with an inactive historical `therapist` row stays active in All/their role filter with clinical roster fields hidden; destructive actions sit in a `⋯` menu; Edit and `+ Add member` in the card header render via `createPortal` into `document.body`; the unlinked-login banner, shown inside the list: below the plan's login limit it says to add their email, at the limit — `loginCapReached` in `domain/seatCap.ts`, also used by the setup checklist — it says the plan's logins are all in use, and a team member's "Email for login" is locked with the plan that has room; Settings no longer lands anywhere special for unlinked therapists (Team left Settings), and at the limit the setup steps "Invite your team" / "Link every therapist" turn optional and say to upgrade, ids unchanged) and **Shifts** (the usual week and the shift types, see **Shift-based scheduling**; shown only when there are 2+ active therapists or custom shifts/own hours already exist via `hasCustomShifts`/`shouldShowWorkingHours`, with one-line cross-links between Hours & closures and Team → Working hours), with a count badge on Shifts while shift requests are pending. Once every therapist the plan includes is in use, the Team members list opens with a row, "Add another therapist · Practice includes 5 therapists" (`LockedInviteRow`, with **See what you get**; not on Practice Pro, and not when over the limit, which Needs attention says); "Add a colleague without a login" is unchanged. `?teamView=members|shifts` (parsed like `catalogView`; unknown values fall back to members) opens a view; Schedule's "N shift requests pending · Review" link and Settings search for shift words open Shifts. Default is Team members. |
| `services` (label **Services & treatments**; the key and URL stay `services`) | Two views on a `Segmented` control, **Services** (`catalogView=packages`: card "Services and prices") and **Treatments** (`catalogView=treatments`). One sentence under each title says where the list shows up (services: what patients pay for, picked on a visit and printed on bills; treatments: what you did in the session, shown as quick picks on each visit). No count pills. Wording: "Stop offering" / "Offer again" for services, "Hide" / "Show" for treatments and referral sources, "Inactive (N)" and "Show hidden (N)" for the stopped ones, "One visit" (never "Single session"). |
| `booking` (label **Hours & booking**) | Hours & closures (open days, clinic hours, appointment length, holidays), **Daily agenda email** (`DailyAgendaSection`), **Online booking page**, and **▸ Advanced: department hours** (`AdvancedFold`, starts closed unless non-default department hours exist) (the booking link — when switched on with no saved slug, auto-suggests a lowercase slug from the clinic name inside the editable field before Save; a taken slug on Save shows a clear "already taken by another clinic" error — and the WhatsApp Business sub-block) |
| `billing` (label **Payments & billing**; never hidden on any plan) | Three cards in this order: **Payments** (every plan: UPI collection — show-QR switch, UPI ID, payee name, QR image. There is no default payment method setting: payment screens start from "Collected by {partner}" when the partner collects, else the method this device used last, else UPI — `defaultPaymentMethod()` in `domain/paymentMethods.ts`), **Invoicing** (card title was "Modules & invoicing" and then "Billing & invoicing"; GST number — trimmed and uppercased, placeholder `e.g. 29ABCDE1234F1Z5`, soft warning when not 15 characters without blocking Save, and the "applies to invoices issued from now on" banner only when the GST number itself changes — who can issue, the **Refund line on bills** (`refund_policy`), and for clinics with Inpatient care (`ward`), an **Inpatient (IP) invoice prefix** field with uppercase alphanumeric validation and sample bill number hint that writes to `clinics.ip_invoice_prefix` with an independent IP counter series — the main invoice prefix moved to the Clinic code in Clinic profile, the fiscal year to Region and daily email, and the bill policy was removed; below the invoicing tier it is a compact `LockedCard` — the card with its title and "Available on the Solo plan and above.", so search still lands on it), **Partner revenue share** — the one home for every partner setting: a "We work with a partner" switch (`has_partner`), partner name and logo, who collects patient payments (`partner_collects`), share labels, split %, tax %, TDS basis (`PartnerSection`). Shown on every plan: without `revenueSplit` the switch is disabled with "Available on Solo and above", and a clinic that still has partner mode on there sees "Partner settings come with Solo and above" with **Turn off partner mode** (clears `has_partner` and `partner_collects`, re-applies the split; visits already marked "Collected by partner" keep it). Turning partner mode on or off, or changing split %, tax % or TDS basis (`partnerSplitChanged`), re-applies the split to visits not yet invoiced on Save; renaming the partner or a label does not. Before such a save (and before **Turn off partner mode**) it counts, from local data and against the unsaved settings, the visits that would change (`visitService.countUninvoicedSplitChanges`); with N > 0 a `ConfirmDialog` says "This recalculates N visits that have no invoice yet. Invoices already issued stay as they are." and Cancel saves nothing; with N = 0 it saves without asking. The count and `recomputeUninvoicedSplits` share one rule (`uninvoicedSplitRates` + `visitNeedsSplitUpdate` in `domain/split.ts`), so the number shown is the number updated. If the visit update fails after the settings saved, the card says so and offers **Update visits again**. **Different split by place** (`PlaceSplitFields.tsx`, inside the same card): for each of Home and Inpatient the clinic offers, **Same as the split above** / **Clinic keeps 100%** / **A different split** (its own share %, tax % and TDS basis, starting from the clinic's values), stored in `clinics.place_splits`. A visit's rates are picked in ONE place, `splitRatesFor(clinic, place)` (no partner = 100% / 0 for every place; OP = the clinic's rates; Home / Inpatient = their rule), used when a visit is logged (the place is its location, `ward` for an admission) and by `recomputeUninvoicedSplits` / `countUninvoicedSplitChanges`, which now pick the rates per visit by its place; a change to a place rule counts in `partnerSplitChanged`. A visit's place is never edited after it is logged. The Monthly statement's partner card says the cut of the department on screen (`partnerCutLabel`: "20% contractual cut" or "Clinic keeps 100%"). The partner settlement card is for the whole month across every place (settlement payments are recorded per month, not per place; before 2026-12-10 it read only the department on screen, so with OP and Home both on, "still to pay" was wrong in each view) and, when the clinic has more than one place, lists each place's partner share with its cut ("All places this month: OP ₹x (20% contractual cut) · Home ₹0 (Clinic keeps 100%)"). |
| `account` | Plan and usage, what is included (**Open Modules** leads to the switches), what the next plan adds with prices and any upgrade request already sent, data backup, historical data import, danger zone |

Old tab values still resolve: `profile` → general, `patientComms` → booking, `partner` → billing, `catalog` → services, `plan` / `data` → account, `treatments` → services with the treatments view, and every old referral-sources or after-visit link (`?tab=referrals`, `?catalogView=referrals`, `?card=referrals`, `?card=after-visit`, with or without a tab) → **notes (`Notes & referrals`) at that card** (`SettingsPage` scrolls to `REFERRALS_CARD_ID` / `AFTER_VISIT_CARD_ID`). Payments & billing shows Partner revenue share as a card of its own; only the Inpatient invoice prefix (`IpInvoicePrefixSection`, ward clinics only) is in an `AdvancedFold`, open automatically when `ipInvoicePrefix` is set. A `SETTINGS_CARDS` entry with `module` is only there while that module is on: search opens the module's row on Modules otherwise. Cards are at most 45rem wide from `desktop:`. Chips on phones and iPad portrait, a side rail from `desktop:`. Switches and dropdowns save immediately via `saveFieldNow` and flash `✓ Saved` (`SavedIndicator` / `SwitchRow`); confirm-guarded controls (partner revenue share toggle via `countUninvoicedSplitChanges`, time-zone dropdown) still confirm before saving. Text forms keep their Save bar, so unsaved-edit warnings (`ConfirmDialog` on tab switch, `useBlocker` + `beforeunload` on leave) only appear where something was typed. Personal settings (profile, password, notifications, working hours) are not here; they're in the account menu.

**Confirmations in Settings.** Everything saves without asking except three changes where a mistake is costly: (1) the partner split change above (only when N > 0); (2) changing or clearing a booking link that already exists ("Anyone using the old link will no longer reach your booking page."; setting a first link just saves); (3) changing the time zone in Region and daily email ("Times patients and staff see in booking pages and emails will change."). All use the shared `ConfirmDialog`.

#### Clinic Profile & General Tab Layout
- **Two-column General layout** (`SettingsPage.tsx` + `ClinicProfileSection`): on `desktop:` widths, all General tab cards (`Clinic profile`, `Region and daily email`, `After a visit`, `Places you see patients`, `Referral sources`) stack in the left column beside the sticky `INVOICE PREVIEW` sidebar on the right, eliminating empty vertical space when `Clinic profile` is collapsed. Below `desktop:` it stays a single column with the invoice preview folded behind "Show invoice preview".
- **Collapsed Clinic profile card:** when required profile fields are filled and untouched, opens as a structured summary (logo, wrapping clinic name and tagline, 2-column metadata grid for Address, Contact, Bills & Patient IDs code, and Authorised signatory) with **Preview invoice** and **Edit** actions.
- **Email and structured address boxes** (`src/domain/clinicAddress.ts`): the email box is `type=email` with an email keyboard on phones (`inputMode=email`, `autoComplete=email`, no auto-capital or spell-check); an email that can't be an address (`validateEmail`) shows "Enter a valid email address…" under the box and keeps Save off (it is optional, and trimmed as typed). `clinics.address` remains a single text column, edited only in structured fields (`Street / Building`, then `City`, `State` / `State / Region`, `PIN` / `Postal code` — labelled from `clinicCountryCode(clinic)`) formatting deterministically as `Street\nCity, State — PIN` (S3; no free-text toggle or textarea). A single-line address with commas opens in Street with a neat-printing hint; an address that does not round-trip (`parseClinicAddress(raw).roundTrips === false`) opens with a best-effort split (`bestEffortClinicAddress`) and a check-then-Save note, leaving the saved address untouched until Save (Cancel restores it).
- Name, address, phone, email, GST number
- Logo & authorised signature upload with a confirmed **Remove** action (`ConfirmDialog`) once an image is uploaded
- **Region and daily email:** "Send at" time selector sits compactly inline beneath the "Email tomorrow's appointments" switch.
- Partner hospital name and logo
- **Clinic code** (Settings → General → Clinic profile; `ClinicCodeField`, `domain/clinicCode.ts`): one short code that starts both invoice numbers (`BM/26-27/0001`) and Patient IDs (`BM26-0001`). Made at sign-up from the clinic name — the first letter of the first two words, skipping "&", "and", "of", "the" (Beyond Mechanics → BM; one word: its two CamelCase capitals or first two letters; falls back to `INV` for the invoice prefix when the name has no letters) — and written to both `invoice_prefix` and `walk_in_mrno_prefix`. Editable: 1–6 uppercase letters or digits. While the two stored codes are equal, editing changes both; a clinic whose codes differ (or has no patient prefix and so uses the `W` fallback) keeps them until it taps "Use X for both". Under the field: "Patient IDs look like BM26-0001 · Invoices look like BM/26-27/0001" (the invoice example only on plans with invoicing). A change applies to new patients and invoices; existing IDs and numbers are never renumbered. The Invoicing card no longer has an invoice prefix field
- Revenue split % (BM share, default 75%)
- Tax % (default 10%)
- TDS basis selection (gross bill or BM share) — under **More options** in Partner revenue share, with the report column names (share labels); the section opens by itself when a label or the clinic-share basis is already set
- Fiscal year start month (default April → FY 26-27) — set in the **Region and daily email** card, which reads as one line ("India (+91) · India Standard Time (UTC+5:30) · Financial year from April", `regionSummary`) with **Change** to open the time zone, phone country code and financial year fields (the card stays open while it has unsaved changes); no longer in Invoicing
- **Walk-in MRNO prefix**: the Patient ID half of the Clinic code (defaults to 'W' for a clinic that never set one)

#### Catalog (Settings → Services & treatments)
One settings tab with two lists, **Services** and **Treatments** (the same words as the visit screen's "Services" and "Treatments" cards). **Referral sources** moved to General (they are about patients, not services; the card keeps its name, with "How patients found you" as its first line). `parseSettingsSearch` sends old `?tab=services|treatments` links to the matching view and every old referral link to General at that card.

- **Services per department** (`ServiceFormSheet.tsx`): for clinics with more than one care location (`clinicDepartments(clinic).length > 1`), the service add/edit sheet displays department checkboxes (OP, Home care, IP). None ticked or all ticked saves `departments: null` (meaning the service is offered across every department); ticking a specific subset saves `departments: text[]`. Services list displays department tags for scoped items. Service pickers on New Visit (`NewVisitPage`), Edit Visit (`EditVisitModal`), and Schedule booking (`BookSlotSheet`) filter items with `servicesInDepartment()` so staff only select services offered in that department.
- **Price per place** (`ServiceFormSheet.tsx`, plan 2026-12-10 part 2): a one-visit service may have **Price at home (optional)** and **Price on the ward (optional)**, shown under Price only for places the clinic runs and the service is offered at (a package may have them too, as the price of the whole package at that place; the per-session figure shown at that place is that price divided by the sessions: `perSessionLabel(pricePaise, sessionCount)`, so it takes a price, not the item). Under a service's name the Services list shows where it is offered only when that is fewer places than the clinic runs (`departmentTag`: "OP only", "Not at IP"), and nothing for a single-place clinic. Blank = the OP price (placeholder "Same as OP"), ₹0 = free there. The Services list shows them under the price ("Home ₹1,200 · IP free", `placePricesLine`). ONE helper, `priceAt(service, place)` in `domain/servicePrice.ts`, decides a service's price at a place; every reader goes through it: `visitService` `freshLine` (a new line on New Visit, and a line added or changed while editing, takes the visit's place price: `departmentOf`, `ward` for an admission), and `ServiceRows` (`rowPricePaise` / `draftSubtotalPaise` / `draftLinesToItems` take a `place`, default `clinic`; the dropdown label and price; the Quick add rule "not free"). New Visit passes `visitDept`, so flipping Clinic / Home re-prices the draft rows (they carry no price of their own); Edit visit passes the visit's place, and saved lines keep their snapshot. Import (`importVisitsService`) still uses the OP price.
- **A package stays in the place it was bought** (owner, 2026-12-10): OP, Home and IP charge and split differently, so an OP package can't be continued at Home or IP, or the other way round. New Visit offers only open packages bought in the visit's place (`departmentOf` of the group's first visit = `visitDept`), and `visitService.create` refuses a continuation into another place ("This package was bought for OP, so it can't be continued at Home. Start a Home package instead."). Edit visit can't change a visit's place, and imported visits are all OP. Checked live on 2026-12-10: no package had sessions in more than one place. Because of this rule, a package's money and sessions are in one place, so therapist pay by place (`payBaseByTherapistAndPlace`) never has to move a biller's own package between places.

**Treatments** (`TreatmentsView.tsx`): one wrap of chips, most used first (the same 90-day order the visit screen's quick picks use, `dashboardService.treatmentUsageCounts`; alphabetical for ties). "+ Add" in the card header and tapping a chip open the same small `SheetDialog`: a name (live name check; "Make it active again" for a hidden one) and, when editing, a **Active** switch. The line "Tap a treatment to rename or hide it." sits under the chips; hidden treatments are in a collapsed "Inactive (N)" footer (`HiddenItemsFooter`) and keep their names on past visits. Counts ("312" = visits in the last 90 days) show by default; **Show usage** (`useShowUsage('treatments')`, a per-device view switch, on by default) hides them. The card is capped at 640px wide on desktop.

**Referral sources** (`ReferralSourcesCard.tsx`, General tab): one list card, one row per source with "Then asks: …" under the name when it has a follow-up question; "+ Add" in the header and a tap on a row open one sheet: name (name-checked), **Ask a follow-up question** (a switch; its **Question** box is the `detail_label` column, and turning the switch off saves it as null so the patient form shows no extra box), and **Active**. Hidden sources are in a "Inactive (N)" footer.

#### Clinic setup (one screen: Your practice, then Your services)
`CreateClinicForm` (`src/features/settings/CreateClinicForm.tsx`; same export and props for `Shell` and `AddClinicDialog`) is two short screens on one page (plus an optional third screen **Your clinic's address** when **Yes, I charge patients** is chosen, S1), held in component state until the services screen creates the clinic. Screen 3 asks only for the structured clinic address (`formatClinicAddress`) and clinic phone (`PhoneField`), with **Start using TheraNet** and **Skip for now** (neither ever blocked; blank fields are not saved; if saving fails, shows a notice and opens the clinic anyway; `putLocal` / `setActiveClinic` are held until screen 3 completes so `Shell` never unmounts it early).
- **Screen 1, Your practice:** **Practice or clinic name** (required, placeholder "e.g. Apex Physio"); the line "Bills and patient IDs start with {CODE} · Edit" (`clinicCode(name)`; Edit opens a code box through `cleanClinicCode`, 2-6 characters via `isValidClinicCode`, hint "2 to 6 letters or numbers"; "Your other clinic {name} also uses {CODE}." warns, never blocks); **Your name** (required, pre-filled from the account's `full_name`/`name`); **I treat patients myself** (ticked); **Where do you see patients?** with **At a clinic or hospital** (`clinic`, ticked) and **Home visits** (`home`, unticked), at least one needed ("Choose at least one place"). Button **Next: your services**. No address, phone, email, logo or team is asked here; they live in Settings.
- **Screen 2, Your services** (**Back** keeps screen 1): **Do your patients pay you?**, (●) **Yes, I charge patients** (default) / ( ) **No: I don't bill, or the hospital bills**.
  - **Yes:** `ServiceCatalogTemplateEditor` over `createDefaultStarterCatalogDrafts(countryCode)` (six starter rows in `STARTER_CATALOG_TEMPLATE`: Initial Consultation, Physiotherapy Session, Physiotherapy Package (5 sessions), Manual Therapy Session, Exercise Therapy Session, and Modality Session (ultrasound / TENS / IFT)). For India (`+91`), prices open pre-filled as dashed suggestions (500 / 800 / 3,500 / 1,000 / 700 / 400 in paise) so **Start using TheraNet** is enabled immediately; untouched rows are saved at their default, editing a price clears its suggestion style, and unticked or cleared rows are left out. Outside `+91`, price boxes stay blank and Start requires at least one price above 0 (`hasPositivePricedDraft`). Duplicate service names block Start.
  - **No:** the same list without price boxes ("Name the services you give. No prices needed."); Start needs one ticked, named row; ticked rows are saved at price 0; `clinics.charges_patients = false`. Switching No back to Yes keeps edited names and restores the `+91` suggested defaults (`restoreStarterDefaultPrices`), or blanks outside `+91`.
  - `servicesReadyToStart` and `catalogItemsFromDrafts` (`onboardingCatalogTemplates.ts`) are the single place that decides what Start allows and what is saved. Students / a free tier are out of scope.
- **On Start:** `create_clinic_with_admin` (migration `20261113100000`) with `p_name`, `p_invoice_prefix` (the code, else `INV`), `p_walk_in_mrno_prefix`, `p_timezone` (`browserTimezone()`: the browser zone under its current name, `null` for UTC/GMT/`Etc/*` or unknown so the database default applies), `p_default_country_code` (`countryCodeForTimezone`, a small sure table, else `null`), `p_care_locations`, `p_complete_onboarding => true` and `p_charges_patients`. Currency and tax regime are not set (stored-only today). The RPC stamps `onboarding_completed_at`, so Shell never blocks. The client then caches the returned clinic row (`rowToDomain`), writes the owner's therapist row (when "I treat patients myself" is ticked; `userId` = the signed-in user, `profileConfirmedAt` set, `nextUnusedColor([])`) and the services through the normal local-first repos, sets the clinic active and schedules a sync. The page variant lands on `/workspace`; the dialog variant calls `onSuccess` and does not navigate. A failure after the RPC shows the error but still activates the clinic, and Start becomes Continue; the setup guide covers whatever is missing (therapist, prices). The owner's name is saved on the account (`user_metadata.display_name`) before the website's plan is requested, because the support emails name the sender from it; a clinic added later does not rename an account that has one. It also goes on the therapist entry or, when they do not treat patients, on their login (`clinic_members.display_name`).
- **Old wizard (removed 2026-12-06):** the `/onboarding` setup wizard no longer exists; `/onboarding` redirects to Workspace and Shell no longer blocks any route for a clinic with `onboarding_completed_at` null. The column stays (set by `create_clinic_with_admin`, no longer read). The one live legacy clinic with it null was marked complete.
- **Later prompts** (asked when needed, not at sign-up): the unified **Finish setting up** card on Workspace (`FinishSettingUpCard`, admins only — replaced both `FirstRunCards` and the Workspace `SetupProgressBar`), Schedule's "No therapists yet" (`NoTherapistsNotice`), the card/bar's **Hide** available any time (reopenable from the account menu while unfinished, with `/setup` still reachable), locked invite on one-login plans (Team → People), the install-app banner and the alerts nudge only while the setup card does not ask for them itself (its first two steps), and Log visit's code preloaded while Workspace is idle. No Give bill is offered on a free (price 0) visit unless it is a later session of a paid package.
- **Therapist profile** — `/onboarding/profile` for any login linked to a `therapists.user_id` row:
  greets with the clinic name ("Welcome to {clinic.name}"), offers an optional password step via
  `OnboardingPasswordStep` when the therapist lacks a password identity (`!hasPasswordIdentity`),
  and confirms invoice name, registration no., and phone. Completion sets `therapists.profile_confirmed_at` (synced).
  RLS `therapists_update_self` plus trigger `therapists_guard_self_update` limit self-updates to safe
  columns only. **The clinic creator never sees this page:** sign-up stamps their therapist row's
  `profile_confirmed_at` itself (their registration number is a Finish setting up item); the page is for invited therapists.
#### Sign-up service editor (`ServiceCatalogTemplateEditor`)
- Editable starter templates (`STARTER_CATALOG_TEMPLATE` in
  `onboardingCatalogTemplates.ts`, preserving template and insertion order via `groupCatalogDrafts`) in the Step 11 single-card look (`ServiceCatalogTemplateEditor`):
  column header (`Service name` · `Price (₹)`), small uppercase group headings (CONSULTATION, PHYSIOTHERAPY), single-line horizontal rows with checkbox, editable name input (`inputCls`), and `₹`-prefixed `RupeeInput`,
  no "Single visit" labels on one-visit rows, a compact sub-row on packages only (session stepper `− 5 +` with `5` and `10` presets and "N sessions · ₹700 each" from `perSessionLabel`),
  live per-row duplicate name checks (`nameCheck` across priced enabled rows) that block finish, a dashed "+ Add a service" row
  at the end (one visit or package choice).
  **Phone layout (360–390px):** the card uses `p-4`; each row is tightened (`px-2.5`, `gap-1.5`, a 5.25rem `₹` price box) so names like "Exercise Therapy Session" fit; package stepper and 5/10 chips are 40px targets, and the "N sessions · ₹ each" pill wraps onto its own line when narrow.

#### Service Catalog (Services tab → "Services and prices")
Files: `ServicesView.tsx` (list, desktop table, group sheet), `ServiceFormSheet.tsx` (add / edit), `catalogShared.tsx` (name-check note, hidden-items footer, mini switch), `TreatmentsView.tsx`, `ReferralSourcesCard.tsx`; `CatalogSection.tsx` is only the `Services | Treatments` switcher. Display rules live in `domain/catalogDisplay.ts`.
- **One list, one ordering rule** (`groupServices` / `orderedServices`): a clinic with no named groups sees one flat list with no headings; otherwise named groups come first (alphabetical), then ungrouped services under a quiet **"Other"**. Never "Uncategorized". Groups are optional: `category` may be blank. The **visit picker** (`ServiceRows.tsx`) uses the same order and headings (it used to file ungrouped services under "Services"), and the same line under each service (`serviceSubline`); its package hint reads "₹1,667 each".
- **Phone:** one list card; group names are small uppercase headings inside it, sticky while scrolling. Each row is a button ("Edit Initial assessment, ₹1,000"): name (wraps, never cut), the line under it from `serviceSubline` ("10 sessions · ₹1,000 each · 45 min"; per-session prices are rounded to whole rupees, `perSessionLabel`, while `effectivePricePerSession` stays exact), price, `›`. A dashed "+ Add a service" row closes the list; "+ Add" also sits in the card header. Search shows only above 8 offered services (or while typed).
- **Desktop** (from `desktop:`, `useIsDesktop`): the same rows as a table — Service · Sessions · Price · Each · Length (· Used) — with "—" for one-visit rows, group rows as separators. Rows are focusable; Enter or a click opens the sheet; hover or focus shows "Edit ›".
- **Show usage** (`useShowUsage('services')`): a per-device view switch, on by default (only the admin reaches these lists; front desk and therapists get no usage view), stored in `localStorage` (blocked storage = on), never synced. It adds "412 visits" to rows and the Used column. Usage (`catalogService.usageCounts`: each visit counted once per service, from its lines or, for an older visit, its own service) is always shown in the edit sheet and in the "Inactive" footer. On a phone row the count is its own chip on its own line ("Used in 17 visits"), apart from the package details, so it can't be read as part of the package.
- **One sheet for add and edit** (`ServiceFormSheet` on the shared `SheetDialog`: bottom sheet on phones, centred dialog from `sm:`, buttons pinned at the bottom): `One visit | Package`; name (live name check, "Make it active again" for a stopped one); for a package a sessions stepper (`− 5 +`, quick 5 and 10, at least 2); price with a ₹ sign ("Price for the whole package" for a package) and, under it, "₹1,667 each" for a package and "Was ₹600" once an existing price is changed; then, below a divider, Group (optional: "No group", existing groups, "New group…") and **Session length (minutes, optional)** (1–480, blank = count the whole session; always visible, no "More" fold). **Editing** also shows the line "Applies to visits from now on. Past visits, open packages and issued invoices stay as they were." (a visit copies the price when logged; an open package keeps its `packageTotal`; nothing to reassure about when adding), an amber note when a used service's session count changes ("Visits logged from now on use 6 sessions. Packages already started keep their own count."), the **Offered** switch, the usage line, and — only for a stopped service with no history (`visits.countByService` = 0) — "Delete this service" behind a confirm (`hard_delete_catalog_item`). **Save stays off until something differs from what is stored** (editing); Enter in a text or number box saves. A saved row flashes briefly.
- **Groups:** tapping a group heading (or group row on desktop) opens a small sheet: rename (every service moves in one `bulkPut` — one write, one sync batch; an existing group typed with other capitals is joined) or **Remove group (keeps the services)** (they become ungrouped, one write). A blank name is refused.
- **Inactive (N):** collapsed footer at the bottom (`HiddenItemsFooter`), each row noting its usage or "can be deleted".
- Unique constraint per clinic (`unique (clinic_id, name)`; the same on treatments and referral sources)
- **Name checks (rule, `domain/nameCheck.ts`):** because of that constraint and the device-first save (a duplicate would look saved, then fail to sync and stay stuck), every add and rename of a service, treatment or referral source goes through `catalogService` (`addService`, `updateService`, `addServices` for first-run setup, `addTreatment`, `updateTreatment`, `addReferralSource`, `updateReferralSource`), which refuses a taken name before writing (`NameTakenError`). The forms show the same check live (`NameCheckNote`): the same name as an offered item, capitals and spaces ignored, blocks ("You already have Initial assessment."); the name of a stopped/hidden item blocks and offers "Make it active again" / "Make it active again", which switches that item back on; a near match (spaces, hyphens, punctuation, a trailing "s") only asks "Use that?". An item's own unchanged name never counts (so a clinic with an existing case-only pair can still edit both). Group names never block: typing an existing group with other capitals joins it under its spelling, a near one is offered. First-run setup checks its whole list (twice in the list, or already in the clinic) before writing any row. Abbreviations (CST / Craniosacral) are not caught.
- **Starter list for new clinics** (`STARTER_CATALOG_TEMPLATE`, first-run setup): two groups only — Consultation (Initial, Follow-up) and Physiotherapy (session, 5-session package, manual therapy session, exercise therapy session). No group is named after a treatment (earlier starters seeded "Manual Therapy" and "Exercise Therapy" as one-item groups, the same words the treatment list uses). In onboarding, the editor uses the Step 11 single-card look: small uppercase headings, no "Single visit" labels, package sublines formatted with `perSessionLabel` ("N sessions · ₹700 each"), and dashed "+ Add a service" at the end with a small One visit | Package selector.

#### No-Return Reason Catalog
- Clinic-editable list of predefined reasons for patient no-shows
- Linked to visit records for reporting

#### Feature Toggles
- Therapist comparison chart (no toggle: admin + revenue-split plan + 2+ active therapists)
- Billing staff restriction (on by default)

### Service worker cache safety

A missing code file must never be stored as a web page: that leaves a device on a blank page with no code running to report it, and refreshing can't fix it. Three layers: `vercel.json` no longer rewrites `/assets/*` to `index.html`, so a missing file is a 404; the precache refuses any HTML response for a non-HTML URL (`cacheWillUpdate` in `src/sw.ts`), which fails that install and keeps the working version; and an inline script in `index.html` catches the app's script failing to load on an empty page, drops the service worker and its file cache (never IndexedDB, so unsynced work is safe), and reloads, at most once a minute. To repair a bad cache across devices, bump `PRECACHE_SUFFIX` and `PROTOCOL_CACHE` together in `src/sw.ts`: every file is downloaded again and the worker takes over by itself, as a blank page can't tap Refresh.

### 9. Patient Communications (Phase 0–5, plus Phase 9's Business API)

Full spec/roadmap: `docs/HANDOFF-patient-comms.md`. Phase 0 (foundation),
Phase 1 (visit "Ask for feedback"), Phase 2 (Requests → Feedback page),
Phase 3 (Google review nudge), Phase 4 (stale-package/single-visit
reminders), and Phase 5 (public booking → confirmed appointments →
Workspace "Expected today", folding in the doc's own Phase 6
reschedule/no-show/cancel actions since they share the same schema/RPC
surface) have shipped. Weekly availability/slot picker (Phase 7) and
analytics (Phase 8) remain later, un-started phases. Phase 9's WhatsApp
Business Cloud API is wired into all six patient-facing send actions —
see its own bullet below — but sends nothing for real until a clinic
configures it in Settings with a genuine Meta phone number ID, access
token, and at least one approved template name; until then every send
still falls through to the existing share sheet, unchanged.

- **`clinics.enable_patient_comms`** — feedback only, off by default: Settings → **General → After a visit** ("Ask patients for feedback"). It controls feedback requests, the feedback token routes and Google review nudges. The column keeps its old name.
- **`clinics.online_booking_enabled`** — the public booking page, off by default: Settings → **Schedule & Booking → Online booking page** ("Let patients book online"). The five public RPCs (`get_booking_availability`, `get_booking_clinic_info`, `get_booking_clinic_name`, `list_booking_therapists`, `submit_appointment_request`) check it. Switching on needs a booking link; switching off asks first and keeps the link. Migration `20261105110000` backfilled it from `enable_patient_comms`, so no public page changed that day.
- **Public booking page (`BookingFormPage`)**: two steps. *Day and time* (a day, or "I'm flexible"; the therapist is a choice inside it, shown only when there are several) opens on the first day with a free time, lists free times only plus "Any time that day", and needs one of them before sending; today's times start an hour ahead (`TODAY_NOTICE_MINUTES`). *Patient details*: name, phone, reason; no email is asked for (`p_email` is sent as null). After sending: when the clinic opens (`nextClinicOpening`), the number it will reply on, and Call and WhatsApp (`ClinicContact`; no WhatsApp for an Indian landline). The phone comes from `get_booking_clinic_info` ('phone'); a switched-off page gets the name and phone from `get_booking_clinic_contact(p_slug)` (anon, rate limited; null when no phone is saved). Migration `20270218100000`.
- **Requests in the app**: a request for today, tomorrow or a day already gone that nobody has contacted (`wantedSoon`) needs attention at once, comes first and reads "Wants today" / "Wants tomorrow"; `is_waitlist` shows as a "Waitlist" tag. `BookSlotSheet` has "Any therapist" (chosen first when no therapist is given): it lists every time someone is free and picks the least booked of them, changeable under "Free at …"; a request for a clock time without a therapist opens on that time. A patient search with no match offers "Add … as a new patient". The strips after booking and declining stay until the patient is messaged or the strip is dismissed. Booked, moved and reminder messages end with the clinic's address, or say "home visit".
- **Neither switch gates the app's core:** the Workspace Appointments card, Book buttons, booking requests and staff WhatsApp messages (reminders, follow-ups) show for every clinic. `patients.do_not_message` hides the reminder buttons and disables "Message patient".
- **`patients.do_not_message`** — opt-out flag, staff-settable, no automated
  detection. **Not actually checked anywhere client-side** — every send
  action (share-sheet and the Phase 9 Business API path alike) fires
  regardless of this flag; `doNotMessage` exists on `Patient` but nothing
  reads it. Pre-existing gap, not introduced by Phase 9's Business API
  wiring — flagged here rather than silently left implied-done by the
  field's own existence.
- **A public page that fails to load** (`/f/$token`): only the server's own "invalid or has expired" ends the page; a dropped
  connection offers **Try again**.
- **Public feedback link (`/f/$token`)** — the app's first and only
  anonymous write path. A therapist/front-desk/admin action creates a
  `feedback_requests` row with a server-generated 256-bit token; a patient
  opens `/f/$token` with no login, submits a 1–5 star rating and optional
  comment via `submit_feedback_response()`, and that's the entire
  interaction. Both public RPCs are rate-limited per IP and return an
  identical generic error for every failure case (invalid, expired, already
  responded, module off) — deliberately not distinguishable, so the endpoint
  can't be used to enumerate which tokens exist.
- **Feedback visibility is admin-only, at the RLS layer, not just the UI.**
  Front desk and therapists can see that a request exists/its status (no
  rating or comment content), but `feedback_responses` SELECT is restricted
  to `is_clinic_admin()` — this is a real access boundary, not a hidden menu
  item.
- **"Ask for feedback" trigger (Phase 1)** — an inline action on a visit
  row, next to the existing "+ Note" link (`VisitFeedbackLink` in
  `VisitCard.tsx`, kept inline rather than in the row's kebab menu, same
  convention as Note). Visible only when `enablePatientComms` is on and the
  viewer may act on that visit (admin, front desk, or the visit's own
  therapist: `canAskForFeedbackOnVisit` in `domain/patientComms.ts`, the one
  rule shared by the Ledger and Workspace and mirroring the server; a
  per-row computed boolean, not a flat `Permissions` field, since the
  therapist check is row-scoped). Front desk gets "+ Feedback", "Resend" and
  the Google review nudge (eligibility from the role-blind RPC, since it
  cannot read ratings) but not the note link. The Visits table leaves its
  Actions column out when no row has a note or feedback link to show. Also offered as a one-click button on The row's clickable actions (**+ Note**, **Edit** / **View** note, **+ Feedback**, **+ Google review**, **↻ Resend**) are small pills from the compact ladder in `ui.tsx` (`pillSmAttention` for a missing note, `pillSmAccent` for the rest, `pillSmNeutral` for Resend; see Key Design Patterns 9c2); statuses (Draft, Completed, ★ Responded, ✓ Feedback sent) stay plain text, so a pill always means "you can do this".
  `NewVisitPage`'s post-save screen, right after logging a visit.
  - **Creating a request is an online-only RPC,
    `create_feedback_request(p_visit_id uuid) returns table(...)`**, not
    Dexie + outbox. An earlier version went through the outbox (column
    default `generate_url_safe_token()` firing server-side, token
    round-tripping back on the next pull) — but that meant the very first
    "+ Feedback" click never had a token to share, so it never opened a
    WhatsApp share sheet at all; only Resend did. The RPC derives
    `clinic_id`/`patient_id`/`therapist_id` from the visit row rather than
    trusting the client, inserts (or, on a double-click race against the
    `feedback_requests_one_pending_per_visit` partial unique index, rotates
    the existing pending row — same `ON CONFLICT` shape as a fresh ask), and
    returns the full row in one round trip so the client can write it
    straight into Dexie (`putLocal`) and open the share sheet immediately.
    `security invoker`: the existing `feedback_requests_insert` RLS policy
    already gates who may call it correctly.
  - **Resending rotates the token via a dedicated RPC,
    `rotate_feedback_request_token(p_request_id uuid) returns text`** —
    column defaults never fire on UPDATE, so extending the 21-day expiry and
    generating fresh entropy needs a small online-only RPC instead of the
    outbox, the same reasoning `issue_invoice()` is an RPC rather than
    outbox-synced. `security invoker` (not definer): the existing
    `feedback_requests_update` RLS policy already gates who may call it
    correctly, so no elevated privileges are needed. One click both rotates
    the token and opens the WhatsApp share sheet with the new link
    (`feedbackService.resend`).
  - **Resend has a 3-day cooldown, client-side, no override.** Both create
    and resend stamp `feedback_requests.updated_at` to the moment the link
    went out, so the UI (`VisitFeedbackLink` in `VisitCard.tsx`) reads that
    as "last sent at" with no extra field: within 3 days it shows a plain
    "✓ Feedback" (no button at all), and only past that does "↻ Resend"
    appear. Deliberate — an easily-clickable resend invites back-to-back
    messages to a patient who just hasn't answered yet, so this is a hard
    floor rather than a confirm-to-override.
  - **Sharing** reuses the Web Share API + `wa.me` fallback pattern from
    `pdfShare.ts` (`shareTextViaWhatsApp`, the plain-text sibling of
    `shareFileToWhatsApp`) — no WhatsApp Business API required for v1. The
    message template is a hardcoded string for now; per-clinic template
    editing is a later phase.
  - **One pending request per visit** — the foundation's own unique index
    enforces this. A visit whose last request is `expired` offers
    "+ Feedback" again (a fresh row); a `pending` request offers "Resend"
    instead of creating a duplicate; a `responded` request shows a plain
    "★ Responded" marker instead of either — the same marker for every
    role, since the actual rating/comment stays admin-only at the RLS
    layer (rating is simply never populated client-side for a non-admin
    viewer — RLS filters the row out at the sync-pull level, not a
    client-side check).
  - The visit row's "★ Responded" marker only says a response exists, not
    what it says — see the **Requests → Feedback** page below for that.
- **Requests → Feedback page (Phase 2)** — `/schedule?tab=feedback`, admin-
  only (`SchedulePage.tsx`), lists every `feedback_responses` row with its
  rating (★★★★☆) and comment, joined locally against the already-synced
  `feedback_requests`/`patients`/`therapists`/`visits` tables for context
  (patient, visit date, therapist) rather than duplicating that data. A
  `Bookings` tab sits alongside it — a stub through Phase 4, real as of
  Phase 5 (see below) — matching the doc's own "Requests" naming/IA
  decision (one page for both workflows).
  - **`feedback_responses` is a synced-but-read-only Dexie table**, same
    shape as `invoices` (`ALL_SYNCED_TABLES` but not
    `CLIENT_WRITABLE_TABLES`) — a response is only ever written by the
    anonymous patient's own SECURITY DEFINER RPC call, never the client.
    The table originally had no `updated_at` column (responses are
    immutable, never updated) but the sync engine hardcodes `updated_at`
    as the delta column for every synced table, so a migration added one
    (`updated_at = created_at` always, a permanent alias for the sync
    engine's benefit, not a real "last modified" signal).
  - **Nav**: desktop gets a top-nav item, **Requests**, originally
    admin-only (Feedback was the only tab that existed) and widened at
    Phase 5 to admin + front_desk — front_desk's whole reason to be on
    this page is Bookings, its primary surface per the handoff doc's role
    table. (It was the sixth item when added; Settings has since moved to
    the account menu to get the row back within its width budget — see
    **Header layout budget** below — so it's the fifth now.)
    The mobile bottom tab bar is a separate hand-built 5-item row
    (Workspace/Schedule/+New/Ledger/More; Patients is in More), not driven by the same array,
    so this doesn't add a 6th phone tab; mobile reaches it via **More**
    instead (also widened to the same admin + front_desk gate), per the
    handoff doc's own "no sixth phone tab" decision. A front_desk viewer
    who lands on `?tab=feedback` directly is redirected to `?tab=bookings`
    rather than shown a disabled tab, per the doc's own resolved note.
    **Bookings is the first tab and the default landing tab for every
    role** (including admin) — it's the busier, more actionable surface
    day to day; the un-parameterized `/schedule` URL defaults to
    `?tab=bookings` rather than `?tab=feedback`.
  - **Workspace "new response" banner** — admin + module-on only, counting
    responses newer than the user's synced **`user_seen_markers`** "feedback"
    marker (see that table's section; it replaced a per-device `db.meta`
    "last viewed" timestamp, which made a new phone or browser show every old
    response as new) that gets stamped the moment `SchedulePage` mounts; the count is exported from a small
    `scheduleSignals.ts` module rather than `SchedulePage.tsx` itself so
    that reading it from the eagerly-bundled `WorkspacePage.tsx` doesn't
    pull the route-code-split Requests page into that eager bundle.
- **Google review nudge (Phase 3)** — `clinics.google_review_url` (nullable
  text; unset means the nudge never shows, even for a 4-5★ response). Two
  surfaces, both gated on rating ≥ 4 **and** the URL being set — 1-3★ never
  gets a Google button, anywhere, per the spec:
  - **Patient-facing**: the `/f/$token` thank-you screen shows "Leave a
    Google review" (a plain external link) when eligible.
    `submit_feedback_response()` itself decides eligibility and returns
    the URL (or `null`) as its result — the RPC's return type changed from
    `void` to `text`, so the migration drops and recreates it (grants
    don't survive a drop, re-stated explicitly same as the original). No
    second round trip or extra client-side rating logic needed; the public
    page just shows the button if the return value is non-null.
  - **Staff-facing**: an "⭐ Google review" nudge on the visit row, next to
    the "★ Responded" marker — a pure share action (`shareTextViaWhatsApp`,
    no DB write, no `message_log` entry), gated the same way.
    `VisitCardData.feedbackRequest.googleReviewEligible` is a bare boolean
    (not the rating itself), populated two different ways depending on
    role: an admin caller derives it from the synced, RLS-filtered
    `feedback_responses.rating` (`>= 4`), the same bulk fetch the
    "★ Responded" marker already uses. A front_desk caller has no rating
    available at all — `feedback_responses_select` is
    `is_clinic_admin()`-only, so the row never reaches their Dexie, not
    even filtered client-side — so they instead call
    `list_google_review_eligible_requests(clinic_id)`, a `security
    definer` RPC that answers "which request_ids currently qualify"
    without ever returning a rating or a comment. This closes the gap the
    Phase 3 slice originally shipped with (spec's send-table lists front
    desk as eligible to send; the first cut only worked for admins).
    `useGoogleReviewEligibleRequestIds` (`scheduleSignals.ts`) is the
    front_desk-only fetch — a one-shot RPC call on mount/clinic-change,
    re-run on window focus, skipped entirely for admin.
- **Re-engagement reminders (Phase 4)** — "No new detection" per the
  handoff doc: both surfaces reuse existing dashboard queries rather than
  adding a new signal. Pure `shareTextViaWhatsApp` actions, no DB write, no
  `message_log` entry, no booking link (public booking is a later phase,
  nothing to link to yet) — same shape as the Google review nudge.
  - **Stale packages** — a "Send reminder" button on `OpenPackageRow`s where
    `stale` is already `true`, in Workspace's Packages section at the bottom
    of the page (mobile card + desktop table; Stale filter). Ledger no longer
    duplicates a separate follow-up list. Hidden for a patient with `do_not_message`.
  - **Single-visit patients** — a "Send reminder" button next to the
    existing `tel:` call link on Reports' single-visit-patients list
    (`dashboardService.singleVisitPatients`), gated the same way plus
    `p.phone` present — mirroring the existing call link's own gating,
    even though the share itself doesn't target that number directly (see
    below). Backed by `feedbackService.sendReturnReminder` (renamed from
    `sendSingleVisitReminder` once the Patients list below started reusing
    it for any stale patient, not just single-visit ones — the message
    text never claimed "first visit," so nothing else needed to change).
  - **Same reminder, reused on the Patients list** (`PatientsPage.tsx`) —
    a "Remind" action (table + phone card) next to Book, shown whenever a
    patient's own `visitStatsByPatient` entry is stale
    (`isStale(lastVisitOn)`, the same `STALE_PACKAGE_DAYS` threshold as
    the package follow-up queue) and they have a phone on file, gated on
    `do_not_message`. Lets front desk
    nudge a patient they're already looking at without a detour through
    Reports; package-specific wording (`sendStalePackageReminder`) stays
    Ledger/Workspace-only since this view doesn't carry a per-patient
    service name to plug into that message.
  - **Deliberately not phone-targeted.** `SingleVisitPatientRow.phone` and
    the `tel:` link already on that row could in principle build a
    number-specific `wa.me/<digits>` deep link, but patient phone numbers
    aren't stored in a guaranteed international format (no confirmed
    country-code convention) — a malformed number there fails silently.
    Every WhatsApp share in this module (feedback link, resend, Google
    review, reminders) instead uses the same generic Web-Share-sheet
    fallback (`shareTextViaWhatsApp`) and lets staff pick the recipient
    themselves, consistent behavior across the whole feature rather than
    a special-cased, riskier path for reminders alone.
- **Package nearing completion** — `isNearingCompletion()` in
  `packageTracking.ts` (2 or fewer sessions left, package still open),
  threaded onto `OpenPackageRow.nearingCompletion` alongside the existing
  time-based `stale` flag. Purely an in-context "Renew soon" badge
  wherever package progress already shows (Workspace's package list/table,
  Patient Profile's care plan, the visit-logging patient overview, New
  Visit's package summary tile) — no separate Ledger filter yet, and
  `stale` still takes priority over it in the one place both could apply
  (Workspace's single status pill) since a package can't need
  re-engaging and be actively finishing up at the same time in any way
  staff should act on.
- **"Remind to pay" (Invoices page)** — a seventh `message_log` kind,
  `payment_reminder`, alongside a "Remind to pay" action next to "Record
  payment" on any outstanding invoice
  same as the reminders above. Unlike those, this is staff-initiated on a
  specific invoice rather than driven by a staleness signal, so
  `feedbackService.sendPaymentReminder()` takes the amount due and invoice
  number as given rather than deriving anything. When the clinic has UPI
  collection configured (`clinicCanShowUpiQr`), the message includes a
  `upi://pay?...` deep link pre-filled with the balance due — this opens a
  UPI app when the *recipient* taps it on their own phone, but there's no
  payment gateway behind it (no order tracking, no confirmation webhook),
  so the invoice still needs to be marked paid by hand once money actually
  arrives.
- **Public booking, no slots (Phase 5, folding in the doc's own Phase 6)**
  — a public form collects name/phone/optional-therapist/preferred-
  day-time-as-text; front desk or admin confirms it by hand into a real
  scheduled appointment, which becomes Workspace's "Expected today". No
  slot picker/availability matrix — that's a later, separate phase the
  doc explicitly says not to start here.
  - **There was no legacy "Expected Today" to retire.** An earlier
    session fully dropped `expected_visits`/`clinics.
    enable_expected_today` (table, column, service, UI — zero
    consumers). The doc's "retire the legacy path" framing was moot by
    the time this phase shipped; Workspace's "Expected today" section is
    new, not a replacement.
  - **`clinics.booking_slug`** — nullable unique text, the public
    `/book/$slug` segment. Not a secret (meant to live on Google/the
    clinic's own website), unlike a feedback token — `get_booking_clinic_info`
    and `list_booking_therapists` just need the slug to exist and the
    module to be on, no rate-limited-oracle concern beyond the same
    generic-error/IP-throttle discipline every public RPC in this module
    uses.
  - **`appointment_requests`** — one row per public submission: `name`,
    `phone`, `email` (raw, unresolved against any patient), `preferred_
    therapist_id` (nullable), `notes` (free text — reason for visit,
    symptoms, anything else; deliberately its own column, not folded
    into the time preference — an earlier version of the form did that
    and silently dropped it whenever the patient didn't also tick
    "flexible"), `preferred_date` + `preferred_time_text`
    (both plain preferences — **no availability checking against either**,
    per the doc's "do not start here" on slots; front desk still picks
    the real `scheduled_at` by hand at confirm), `status`
    (`pending|confirmed|declined`), `appointment_id` (set on confirm).
    The form itself was redesigned mid-phase after reviewing a fuller
    reference design (richer than the locked spec's plain "name, phone,
    optional therapist, preferred day/time as text") — added email as a
    genuinely useful optional field, and gave the date/time preference a
    real date input plus a "flexible" quick-toggle, but deliberately did
    not adopt that reference's "pick a date to see available times"
    behavior, which implies real per-therapist slot availability the doc
    reserves for a later, separate phase. A `service_catalog_id` field
    and its `list_booking_services` RPC were added in that same redesign
    pass and then removed shortly after (dropped, not hidden — matching
    this repo's convention of not leaving unused scaffolding behind):
    the service picker didn't earn its place on a form patients fill out
    unauthenticated, and front desk already asks reason-for-visit via the
    `notes` field.
  - **`appointments`** — one row per confirmed expected attendance, **not**
    a billed visit. `patient_id` is **null from confirm until arrival** —
    identity is resolved exactly once, at arrival, reusing the existing
    New Visit typeahead rather than a confirm-time judgment call on a raw
    public submission. `patient_name`/`patient_phone` (the request's raw
    values) are kept on the row throughout, so it always has something to
    display before/without a resolved identity. `status`:
    `confirmed|rescheduled|no_show|cancelled|arrived`. `visit_id` is set
    only once arrival creates the real `visits` row.
  - **Both tables are synced-but-read-only Dexie tables** — same
    `ALL_SYNCED_TABLES`-without-`CLIENT_WRITABLE_TABLES` shape as
    `feedback_responses`/`invoices`, for the same reason: every write is
    an online-only RPC (public submit; confirm/decline; reschedule/
    no-show/cancel; mark-arrived/link-visit), never a client Dexie write.
    Both carry `updated_at` from creation (unlike `feedback_responses`,
    which needed one added after the fact) so the sync engine's
    hardcoded delta-pull column works from day one.
  - **RLS is SELECT-only for staff; every mutation is a `security
    definer` RPC with its own in-body role check**, not a matching RLS
    write policy — confirm/decline/reschedule/no-show/cancel need *admin
    or front_desk* (a new `is_front_desk(p_clinic)` helper, mirroring
    `is_own_therapist`'s shape), but marking an appointment arrived or
    linking it to a freshly-created visit needs the same broad membership
    check `visits_insert` already uses (`is_clinic_member`) — two
    different rules that don't map to one clean RLS policy, the same
    reasoning `list_google_review_eligible_requests` (Phase 3's
    front-desk-parity fix) already established. `appointment_requests`
    SELECT is admin/front_desk-only (matches who can reach the Bookings
    tab at all); `appointments` SELECT is clinic-member-wide, since it's
    the day list every role needs to see.
  - **Both tables also needed `created_by`/`updated_by`, added in a
    follow-up migration** (bug found live, not caught in review): the
    shared `set_updated_at()` trigger was redefined by an earlier,
    unrelated migration to unconditionally stamp `updated_by`/`created_by`
    on every row it fires for — it never checks whether the table
    actually has those columns. Every other synced staff table already
    carried them; these two were the first to attach the trigger without
    them, so any UPDATE (confirm, decline, reschedule, ...) failed with
    `record "new" has no field "updated_by"` until the columns were
    added, matching `feedback_requests`' own shape.
  - **Ten RPCs**: three public (`get_booking_clinic_info`,
    `list_booking_therapists`,
    `submit_appointment_request` — anon + authenticated grants,
    rate-limited); seven staff-only
    (`confirm_appointment_request` returns the new appointment id,
    `decline_appointment_request`, `reschedule_appointment`,
    `mark_appointment_no_show`, `cancel_appointment`,
    `mark_appointment_arrived`, `link_appointment_visit` — authenticated-
    only, explicit `revoke ... from public, anon` same grant-hygiene
    discipline as every RPC in this module). `link_appointment_visit` is
    the one `NewVisitPage.tsx` calls right after a visit saves, when that
    visit was started via `?appointmentId=...` — sets `patient_id`,
    `visit_id`, and flips `status` to `arrived` in one call. A visit started
    via `?appointmentId=...` also starts with **that appointment's therapist
    and date** (`visitPrefillFromAppointment` in `domain/schedule.ts`),
    applied once so a manual change sticks; the usual "whoever saw them
    last" default stands back for it (`appointmentSetsTherapist`) unless the
    appointment is unassigned or not on the device. **It is
    queued, not called inline** (`src/sync/pendingLinks.ts`, persisted in
    `meta`): `appointments.visit_id` is a foreign key to `visits`, and the
    visit only reaches the server on the next push, so calling the RPC right
    after the local save failed every time (and could never work offline).
    The sync engine sends queued links right after `push()` once the visit is
    no longer in the outbox, drops one only on a permanent error ("already
    linked", "not found"), keeps it through network failures, and
    `repos.appointments.listByClinic` overlays pending links (linked,
    arrived) so Workspace and Schedule already treat the appointment as done
    — no "in progress" row left to log a second time.
    **`create_appointment_staff(clinic_id, name, phone, therapist_id,
    scheduled_at)`** was added later, alongside the manual-booking form on
    the Bookings tab — same admin-or-front_desk check and
    `security definer` shape as the other six, but inserts straight into
    `appointments` with no `appointment_requests` row at all (`request_id`
    stays null): a staff member entering a booking by hand already knows
    the confirmed date/time/therapist, so there's no "pending" state to
    pass through first.
  - **Workspace → Two stacked cards (Appointments & Today's visits)** (`features/workspace/WorkspacePage.tsx`, `components/schedule/TodayAppointments.tsx`): replaces the Appointments/Visits tab switch with two stacked cards on every size — **Appointments** (top, header "Appointments · N left", "Appointments · all done" or "Appointments · none today" (pending booking requests are not counted; they show as an amber "N requests to confirm" pill), action "Schedule →" on phones, "Open schedule →" from `sm:`) and **Today's visits** (below, header "Today's visits · N", unchanged `ResponsiveVisitList`). The Appointments card appears when comms is enabled or a walk-in is in progress. Inside Appointments: upcoming rows have a one-tap **Arrived** button (`pillAccent`); finished appointments fold under a single unified **Done today (n) · k logged · s no-show · c cancelled · d due** dropdown (default closed, remembered in `localStorage` `theranet:today-done-open`), containing labelled sub-lists for **Logged** (capped at 10 rows with "Show all"), **No-show** (with **Undo** via `pillDanger` and **Rebook** via `pillNeutral`), and **Cancelled** (with **Restore** via `pillAccent` when still ahead of time). Logged visits display read-only **Paid ✓** or **Due** markers (`hasDue(paymentState)` from `dueByVisitId`; collecting happens in the visits card below). The Arrived / Undo / Restore buttons are guarded per row (one request at a time). **Row layout**: from `sm:` a fixed time column, then name/detail, therapist (w-32), length (w-12) and a fixed-width (w-44, no-wrap) action column so rows line up; on phones the time sits inline on line 1 (`9:00 AM  Name  Next`) and the action button is compact (36px), with the reason, notes and `PatientFlagPills` on line 2. An in-progress row shows just **Complete visit** (the Arrived / Walk-in word is already on line 2). Row actions use the shared pill ladder with 44px mobile touch targets (`min-h-11 sm:min-h-8`). When nothing is pending and all finished, the Appointments card shrinks to just the single collapsed "Done today (N)" fold without duplicate text, letting Today's visits take over the screen. Carried-over appointments from earlier days completed today land under the Logged sub-list with date displayed under time.
  - **Check in for walk-ins** (front desk handover, Phase 1b; migration `20261216100000_walk_in_any_therapist_and_link.sql`): the Outpatient card (titled **Appointments / Walk-ins**; **Appointments** on phones, below `sm`) has a plain **+ Check in** button (2026-12-19: it replaced the **+ Add to queue ▾** menu, `AddToTodayMenu`, deleted; its "Awaiting — expected later today" item went to the Enquiries card's **+ Enquiry**; "expected later today" is a booking, or an appointment request with day Today; `SectionCard`'s header row wraps, so a long title and its action never push the page wider than the screen) when the clinic has a desk and the viewer can manage bookings (`useDeskPresent` → `deskPresentFor`, `services/deskPresence.ts`). Desk = a front desk login, or a manager with no active therapist row; front desk and a non-treating manager are the desk themselves, and an admin or a treating manager asks the server once (`clinic_has_desk(p_clinic)`, security definer, any member, no names returned) and keeps the answer in `localStorage` (`theranet:has-desk:{clinic}`); no answer means no button. It is discoverability only: `start_walk_in` already allows admin, front desk and manager regardless. Check in does **not** depend on `invoicing_access`. `CheckInSheet` step 1 searches Patient ID / name / phone or **+ Add new patient** (the normal `AddPatientSheet`, which creates the Patient ID); step 2 shows the patient and a therapist box defaulting to **Any therapist**, then **Check in** starts the walk-in (online only). `start_walk_in` now: accepts a null therapist (the existing `can_manage_appointment(clinic, null)` limits it to admin, front desk and manager; a therapist is refused "Not authorized."); returns the walk-in already waiting instead of adding a second when the same person (patient ID, or name + phone when none) with the same therapist already has an `arrived` walk-in today with no visit (clinic-zone date), so a retry or double tap is safe; and refuses a patient ID the server does not have yet ("This patient is not saved yet. Try again in a moment.") instead of saving no patient. `startWalkInSynced` (`services/walkInStart.ts`, used by Check in and `StartVisitSheet`) pushes the sync queue first (a new patient is created on the device and reaches the server by sync, while the walk-in is an immediate call) and retries up to 4 times, 1.5 s apart, on that message. `link_appointment_visit` fills a missing appointment therapist from the visit, so an Any-therapist walk-in takes the therapist who logs the visit. The Workspace therapist filter keeps a still-waiting no-therapist walk-in on every therapist's list (`matchesTherapistFilter` in `todayPartition.ts`: no therapist, `source = 'walk_in'`, `arrived`, no visit); once a visit links it, it follows that therapist. A booked appointment keeps its own **Arrived** button.
  - **Counter collection: To collect, Take payment summary, Already logged today** (front desk handover, Phase 1a; no schema change): in a clinic whose `invoicing_access` is `billing_staff`, anyone who can collect (`canCollectPayment`: admin, front desk, manager) sees a **To collect** section on the Outpatient Appointments card, between In progress and Upcoming. It lists every outpatient visit logged today that still owes money (`buildToCollect` in `components/schedule/toCollect.ts`: location `clinic` or none, `visitDuePaise > 0`; ward and home excluded; a partner that collected the whole bill leaves nothing due, a partial partner payment leaves the rest), each with Patient ID, therapist, the amount due and **Take payment**. It is built from its own clinic-wide `todayWorklist` query (so the Workspace therapist filter never hides someone's dues), dated by `clinicToday(clinic)` (`todayWorklist` takes an optional `dateStr`), and carries a minimal `ToCollectRow` (no condition, treatments or notes). A visit with no appointment is included. A due visit already in To collect shows "In To collect" under Done instead of "Due" and is left out of the Done summary's due count. The In progress heading reads "In progress · Arrived · add service". **Take payment** (`TakePaymentDialog`, shared by every page that collects) gains optional `therapistName` (a "Patient ID … · therapist" line) and `onChangeBill` (a **Change bill ›** link: the Workspace closes the dialog and opens `EditVisitModal`, which still locks once invoiced). On **Save** the dialog first waits for a fresh sync (`syncEngine.syncAndWait`, at most `SYNC_WAIT_MS` = 8 s, loaded on demand, online only) and re-reads what is paid; if the bill is already covered it shows "Already collected by someone else" and saves nothing (there is deliberately no server rule: a rejected outbox write would retry forever). **Log visit** shows an **Already logged today** banner (`AlreadyLoggedBanner`) under the patient when they already have a visit on the entered date and that date is the clinic's today: it names who logged it (never a clock time: a visit's created-at is sync time), with **Open that visit** (`EditVisitModal` over the form, so the draft survives) and **This is a second visit** (hides the banner for that patient). For front desk, a condition filled in from the patient's file or Repeat last visit is shown (so it is never saved unseen) but the **Treatments** card stays behind "+ Add treatments (optional)", and Repeat visit does not copy treatments or notes into the hidden section. In a `billing_staff` clinic a viewer who cannot collect sees "This visit will be saved without a payment. The front desk will collect it." Settings → Invoicing → "Who can issue invoices": **Everyone who logs visits** / **Only front desk, admins and managers**. Team → People (`deskLogins.ts`): adding the clinic's first front desk login while everyone can bill offers a one-time switch to billing-staff mode; role change away from, or revoking, the last desk login (front desk, or a manager with no active therapist row) while `billing_staff` is on shows "This is the last front desk login. Check in will be hidden. Admins and managers can still take payments." and still saves.
  - **Follow-up reviews** (spec `docs/superpowers/specs/2026-10-29-patient-follow-up-reviews-design.md`; `domain/followUp.ts`, `features/followUp/`, `patientService.setFollowUp`): a therapist asks a patient to come back; one active follow-up per patient (columns on `patients`, any clinic member can set it, never touches billing). **Set** from the "Visit logged" screen (one-tap *2 days · 3 days · 1 week · Pick a date…*, `FollowUpQuickRow`), a visit row's ⋮ menu ("Set follow-up"), the patient profile, the clinical / session note header and Edit visit (`PatientFollowUpLine` → `FollowUpDialog`: presets or a date, who should see them, a note ≤ 200, Remove). **State is derived** (`followUpState`): planned → due soon (1–3 days) → due → overdue (≤ 7 days past, still reminded) → **missed** (8–30 days past, reminders stopped, still listed) → expired (profile only); **done** when a non-deleted visit dated after `follow_up_set_on`, or a confirmed / rescheduled / arrived appointment from the next day on (matched by patient, or by phone for an unlinked booking) exists — a cancelled or no-show appointment leaves it due. **Workspace → "Follow up" card** (`ReviewsPanel`, `useFollowUpData`): always has tabs *Reviews (n) | Packages (n)* (choice remembered in `localStorage` `workspace.followUpTab`; default Reviews when something is due, else Packages; an empty Reviews tab explains how to set one; each list shows 5 rows then "Show 5 more / Show all" via the shared `useShowMore`/`ShowMoreFooter`, the Rows 5 | 10 choice is remembered in `workspace.followUpPageSize`, and the whole card folds to a one-line summary with Hide / Show, remembered in `workspace.followUpOpen`); Reviews has chips *Due* (due soon / today / overdue, soonest first), *Missed* (kept 30 days) and *No-shows* (no-show in the last 14 days with nothing booked or visited since, one per patient); rows offer **Message patient** (WhatsApp via `followUpMessage`; the "Messaged ✓" tick is device-local; disabled for `doNotMessage` / no phone / comms off), **Book** (`BookSlotSheet` with patient, therapist and date filled in; the booked appointment fulfils it) and **Dismiss** (reviews only). The card follows the Workspace **All | Mine** view: on **Mine** (a therapist's default) only reviews assigned to them (`follow_up_therapist_id`) and packages they started, on **All** the whole clinic's. The card's actions are pills from the `ui.tsx` ladder: on Reviews **Book** (`pillPrimary`), **Message patient** (`pillAccent`) and **Dismiss** (`pillNeutral`); on Packages **Log visit** (primary) and **Send reminder** (accent), compact `pillSm*` pills everywhere (see Key Design Patterns 9c2). Each review and no-show row shows the patient's Patient ID beside the name (a no-show's name links to the profile) and dates as "11 Nov" (`formatExpiryDate`). **Evening agenda** (`send-agenda`, `_shared/followUps.ts`): each therapist's email gains "Follow-ups due" — reviews assigned to them, due by tomorrow and at most 7 days overdue, not fulfilled — and a therapist with follow-ups but no appointments still gets the email (no calendar file); a parity test (`followUpAgendaParity.test.ts`) keeps the server rule equal to the app's. Migration `20261029100000_patient_follow_up.sql` must be applied before the client is deployed (the sync pushes the new columns).
  - **Restoring no-shows and cancellations** (`20261014120000_restore_appointment_status.sql`): `restore_no_show_appointment` (no_show -> confirmed, or rescheduled when `reschedule_count > 0`; a no-show still holds its slot, so it cannot clash) and `restore_cancelled_appointment` (cancelled -> same, only while the time is in the future; the slot was freed, so `appointments_overlap_guard` re-checks it on the status change and refuses if someone booked it since). Both need `can_manage_appointment`, refuse an appointment that already has a visit, and are authenticated-only. `reschedule_appointment` now also accepts a `no_show` appointment (a patient who calls back rebooks from the same card). **Guards** (`20261015130000_restore_and_arrived_guards.sql`): `mark_appointment_arrived` now uses `can_manage_appointment` (it only checked membership, so a therapist could mark another therapist's appointment arrived through the API), and `restore_cancelled_appointment` also refuses an inactive therapist and a day the clinic has since closed (closed weekday or `clinic_closed_dates`). UI: the appointment panel shows **Undo no-show** and **Reschedule** on a no-show, and **Restore appointment** on a cancelled one (managers only). Series restore is not provided.
  - **Remove a walk-in from the queue** (2026-12-16): a walk-in never held a booked slot, so its appointment panel says **Remove from queue** instead of "Cancel appointment", with one confirm ("Remove Ekta from today's queue?" — "If they come back later, add them again with Add to queue."); it runs the same `cancel_appointment`, which since `20261216130000_cancel_arrived_walk_in.sql` also accepts an `arrived` walk-in with no visit (a walk-in is created arrived, so before this it could not be removed at all; a booked appointment that arrived still needs Undo arrived first). Unlike a booked cancel it offers no freed time to Awaiting (`onCancelled` is not called), shows no "Let them know" message buttons, lists as **Removed** under Done today, and does not count as a cancellation in `patientAttendance`. A patient who will come later or wants sessions is added again through **+ Check in**, **+ Enquiry** or **Book**.
  - **Undo arrived** (`20261022140000_restore_arrived_appointment.sql`): "Mark arrived" pressed by mistake is reversible. `restore_arrived_appointment` moves `arrived` back to `confirmed` (`rescheduled` when `reschedule_count > 0`); an arrived appointment still holds its slot, so it cannot clash. Needs `can_manage_appointment`; refused when a visit already exists (the visit would point at an appointment that "never happened" — delete the visit first) and for walk-ins (created as `arrived`, no booked status to return to — they are removed from the queue instead); authenticated-only. The same migration makes `appointments_push_trigger` and `trigger_notify_therapist` skip a change that comes *from* `arrived`, so undoing never sends the therapist a "new appointment" push or email; `20261022150000_quiet_status_undo.sql` extends that to **undo no-show** (`no_show` back to confirmed/rescheduled) — the skip applies only while `scheduled_at` is unchanged, so a no-show rebooked to a new time still notifies. UI: **Undo arrived** beside the amber "Complete visit…" note in the appointment panel, and an **Undo** pill on in-progress rows of Workspace → Today (`TodayAppointments` `onUndoArrived`); both are hidden for walk-ins, for people who cannot manage the appointment, and once a visit exists.
  - **When a therapist is told about a booking** (`20261231150000_notify_therapist_of_time_changes.sql`, after `20261231140000_notify_new_therapist_of_rescheduled.sql`, which made a rescheduled booking handed to someone else tell the new therapist too): `appointment_notice(old, new)` is the one rule, used by both the push trigger (`appointments_push_trigger`) and the email trigger (`trigger_notify_therapist`), so the two cannot disagree. `new` = new to that therapist (booked, handed over or assigned, rebooked after a cancellation or no-show); `moved` = same therapist, different date/time (including an undo back to the old time); null = nothing to tell (length only, undo arrived / no-show at the same time). It treats `confirmed` and `rescheduled` alike. Push only, no email: a cancellation, and the previous therapist's "now with someone else". The email request carries `notice`, and `notify-therapist` words the subject and heading from it (`emailWording`).
  - **Schedule MVP permission and duration rules** (`20261001100000_schedule_mvp.sql`): `appointments.duration_minutes` (5–240, backfilled from the clinic slot length) — every overlap check, client (`appointmentsOverlap`) and server (`therapist_has_overlap`), uses **each row's own length**, ignoring cancelled rows. `can_manage_appointment(clinic, therapist_id)` = admin OR front desk OR `is_own_therapist`; `confirm_booking_slot` (now with `p_duration_minutes`), `reschedule_appointment` (now with optional `p_duration_minutes`), `cancel_appointment` and `mark_appointment_no_show` all use it, and only admin / front desk may pass a `p_request_id`. Both RPCs were drop-and-recreated per pattern 3c. **Fixed**: `confirm_booking_slot` / `create_appointment_staff` used to check `p_therapist_id` (a `therapists.id`) against `clinic_members.user_id`, which rejected every booking; they now check `therapists` (same clinic, active). `create_appointment_staff` now delegates to `confirm_booking_slot`.
  - **`bookingService.ts`'s eight staff-mutation wrappers all call
    `syncEngine.schedule(0)` right after their RPC succeeds** — found
    missing in the same post-ship workflow review, not present originally.
    `appointment_requests`/`appointments` carry no outbox (see
    `src/lib/db.ts`'s comment on why), so nothing tells the sync engine to
    pull after one of these RPCs the way a normal Dexie write does;
    without an explicit kick, confirming/declining/rescheduling/marking
    no-show or cancelled or arrived/linking a visit/creating a manual
    booking would all succeed server-side while the Bookings tab's
    `useLiveQuery`-driven lists (and Workspace's "Expected today") kept
    showing the pre-mutation state for up to 5 minutes — e.g. a just-
    confirmed request still listed under "Pending requests" with its own
    Confirm/Decline buttons, inviting a double-click. `schedule(0)` is the
    same near-immediate debounced pull the manual "Sync now" button and
    `CreateClinicForm`'s post-create refresh already use.
    `feedbackService.ts` didn't need this fix — it already writes the
    RPC's returned row straight into Dexie via `putLocal()` (see its own
    file comment) rather than waiting on a pull, but most of the booking
    RPCs return only void or a bare id, not a full row, so a pull kick was
    the simpler fix here than adding `putLocal` to both booking repos.
  - **All five appointment-mutating RPCs (reschedule/no-show/cancel/
    mark-arrived/link-visit) row-lock and check the appointment's current
    status before acting**, same discipline as
    `confirm_appointment_request`/`decline_appointment_request` already
    had — found missing during a post-ship workflow review, not shipped
    this way originally. Without it, two staff acting on one appointment
    at once, a stale browser tab, or a double-click could flip an
    already-arrived appointment (with a real linked visit) back to
    `no_show`, resurrect a cancelled one via reschedule, or double-link a
    second visit onto one appointment row, silently overwriting the first
    `visit_id`. The UI already only offers each action from the right
    states; this closes the gap server-side too.
  - **`NewVisitPage.tsx`'s existing `?prefillName=...` mechanism grew a
    `?prefillPhone=...` sibling** (both open the Add patient sheet pre-filled) plus a new `?appointmentId=...`
    — "Create visit" links from an appointment row pass all three, so the
    same existing search-or-create typeahead this mechanism already
    drives surfaces likely-existing-patient candidates for free; staff
    still explicitly pick or create, never auto-selected (no silent
    find-or-create by phone, per the doc's explicit-scope list).
  - **Schedule (`/schedule`, `ScheduleBookingsView.tsx` + `features/schedule/`)** — the clinic calendar. Tablet/desktop-first for the front desk (Athena-style therapist columns, Google-Calendar details panel, Calendly-style free times); phones get an agenda list. The nav item stays "Schedule". URL state: `?view=schedule|requests|history`, `?mode=day|week`, `?date=YYYY-MM-DD`, `?therapist=<id>[,<id>…]` (empty = everyone); every change uses `replace`, so Back leaves the page.
    - **Who sees what**: admin / front desk see every therapist plus Requests and History. A **therapist** sees "My schedule" (their own column by default, always kept) and History scoped to themselves; they can add colleagues from the therapist filter to see when colleagues are booked and which patients they see — **read-only**: those columns are headed "view only", show patient name, time and status only (no flags, reasons or notes), offer no free slots to book, and can't be moved into; opening a colleague's appointment shows name, time, therapist and status but never the patient's phone, call/WhatsApp actions, condition, notes or manage actions (`canManage` gates the details panel); they can book for themselves for any clinic patient or a new patient, and reschedule / cancel / mark no-show their own appointments. Requests stay admin / front desk. An unlinked therapist login gets a "ask your admin to link your login" message. The server enforces all of this (`can_manage_appointment`, below); the UI only mirrors it.
    - **Layout by width**: from `desktop:` (1000px) a left rail (`ScheduleRail`, each section a white card on the paper page) holds a mini month (up to three teal load dots under each day by bookings — `loadDots`: 1–2 → 1, 3–5 → 2, 6+ → 3; a rust corner dot on future days that are fully booked; closed days with a fine hatch; today ringed; selected solid teal; weekends' letters dimmed; dots and free-time status are computed via pure `monthDayState` in `src/domain/schedule.ts`, decoupled from Day view's off-duty column hiding so selecting a day never flips dot counts on other days of the month), therapist toggles with the day's load ("6 · 4h30"), and upcoming closures. Below `desktop:` the Monday–Sunday `MiniCalendarStrip` replaces the month, and therapist chips replace the toggles. From `tab:` (744px) the Day view is `ResourceDayGrid` — one column per therapist, blocks absolutely positioned and sized by `duration_minutes` (`blockGeometry`, 1.6px/min), free slots tinted and clickable (opens the booking sheet prefilled with date, time and therapist), a current-time line on today, closed days hatched with their label, overlapping blocks side by side (`assignLanes`; only the synthetic Unassigned column can overlap). **Phones (below `tab:`)** have two views, **Day** and **3-Day**, remembered per device in `localStorage` `theranet:schedule-phone-view` (default Day; an old stored `list` means Day). **Day is always the proportional grid** (`MobileDayGrid`), for one therapist (one full-width column with **no axis column**: one continuous rail line inside the column carries the hours as "9 AM", the scale is 80px per hour — a 30-minute block is 40px, `phoneSingleColumnPxPerMinute` — and `WideBlock` lays each card out by its height: under ~28px one line "10:00 Name"; to ~52px two lines, name with the time range then the reason (or the flags when there is no reason); taller, three lines with up to two flag pills; the Now badge sits on the rail so it never covers card text) or several (one column per therapist, columns at least 96px with sideways scroll beyond that, time scale `max(1.6, 44/slotMinutes)` px/min so a free slot is always at least 44px tall, free time visibly tinted, block detail adapting to the measured column width — full ≥150px, medium 110–149px, name-only below — and a Now line with a time badge on the axis). **Free time is literally empty**: a light tint with no text, no "+" and no buttons, tapped to book (a dismissible one-line hint explains it); appointments that ended before now fade to 75% so a morning reads as done and names stay readable; the one-column Day also draws faint dashed half-hour lines, and its hour label steps aside while the Now badge sits on it. On phones, grids of up to three columns (one-therapist Day, 3-Day, up to three therapists) have no scroll box of their own: the page scrolls, the column headers stick under the app header, and the tab row scrolls out of the way; wider grids keep an inner scroll box for sideways scrolling. The grids open on "now" (or the first appointment) once; changing the date or view never moves the page. The column headers stick under the app header at its measured height (`--app-header-h`, published by the shell from `src/lib/appHeaderHeight.ts`), and the "Tap a free time to move" bar is pinned above the bottom nav so its Cancel stays in reach. On phones a therapist's "My hours" is in the ⋮ menu (the tab row keeps just Schedule · History). The Now line is 1px at about 55% strength (the dot and the axis badge stay solid) so it never hides text. There is no separate list view on phones any more; Find a time is the free-slot list: in the ⋮ menu on phones, and a visible button in the tablet / desktop toolbar (`ScheduleToolbar`, same control order as the phone toolbar, day view only) that swaps the grid for `FindTimePanel`. And **3-Day** (`MobileThreeDayGrid`: one therapist, three date columns, header tap opens that day; it shows the therapist picked in the toolbar chip, which in 3-Day is a single-choice sheet with each therapist's booked count for the three days (default: the viewer's own therapist, else the first in the current selection; the pick is local, the URL filter is untouched so Day still shows everyone). Day headers show up to three load dots (`loadDots`), and blocks 45+ minutes tall show their start time even at compact width). Hold-and-drag move, booking and the details panel work as on tablet in both grid views. `PhoneScheduleToolbar` is one row with no date headline: the therapist chip (`TherapistFilter showLabel sheet`: "All therapists" / the name / "2 of 3 therapists"), the Day·3-Day switcher and the ⋮ menu. The chip opens a **bottom sheet** on phones (`Panel`: a row per therapist with a checkbox, colour dot, name and day summary, an "Only" shortcut, Show all and Done) because the popover could run off a narrow screen; desktop and iPad keep the popover. The ⋮ menu (`ScheduleMenu`) is a bottom sheet on phones — rows 52px tall with an icon, label and one-line hint, grouped View (Find a time, Show cancelled), Do (Send reminders, Add to waitlist) and Manage (Set closed days, Shifts and hours; admin and front desk only) — and a compact popover with the same groups on tablet and desktop (plus Keyboard shortcuts on pointer devices). `PhoneStatusLine` sits under the week strip: "Today · 2 booked · 1 to come", "Tue, 20 Oct · No appointments" or "19 – 21 Oct 2026 · 3 booked", with "↩ Today" at its right end only when away from today. The Monday–Sunday week strip (`MiniCalendarStrip`) is always shown on phones and is the date navigation (tap a day, ‹ › or swipe for the week); in 3-Day it highlights the three visible days as one connected range (`rangeDays`). **Book** on phones is a round floating button (`BookFab`) above the bottom nav that slides away while scrolling down and returns on scroll up; the tab-row "+ Book" starts at `tab:`. The URL `mode` stays `day|week` (3-Day is phone-only local state). **Who admin / front desk see by default** (Day, no therapist in the link): the therapists they last chose on this device (`localStorage` `theranet:schedule-therapists:<clinicId>`, written whenever they change the filter; "Show all" clears it), else everyone, minus anyone with no working time and no appointment that day (`defaultTherapistSelection`, `workingTodayIds`). It is display-only (the URL is not rewritten, so no history entry) and the status line says "2 off · Show" (tablet and desktop add "today" when viewing today); tapping it, or choosing "Show all", shows everyone for the session without touching the saved choice. Week and therapist logins keep today's behaviour (therapists default to themselves). The pure helpers are in `src/features/schedule/schedulePhoneHelpers.ts` (`densityFor`, `phonePxPerMinute`, therapist selection, 3-day dates). Below `tab:` the List view is `AgendaList` (time-ordered rows, now divider, free gaps inline when one therapist is in view) and "Find a time" shows `FindTimePanel` (free start times as buttons per therapist). In Week view the desktop left panel is hidden so the day columns get its ~240px (`showRail` is false when `mode=week`); the toolbar headline opens the month calendar (`MiniMonth`, also available in Day), the therapist chip shows at every width, and the booking-requests strip replaces the rail's requests card. Week view (from `tab:`) is `WeekTimeGrid`: 7 day columns with one shared time axis, drag across days. With one therapist in view it is that therapist's week. With several (no cap) the same grid shows everyone's appointments at their real times: each block carries a therapist pill (short name; the therapist's colour is the left edge), simultaneous appointments sit side by side, at most 3 lanes per cluster (`capLanes` in `src/domain/laneCap.ts`) with a "+N" chip that opens a list (therapist, patient, time; tap to open details), and lanes narrow the content in steps: 72px and up show therapist pill, patient and start time; 40–72px show the patient's first name with the therapist's short name under it; under 40px only the patient's initials (every block keeps a full accessible name). Free time is tinted where at least one therapist the viewer can book for is free and working; time nobody works stays blank. Tapping it opens the booking sheet with the date and time set and the therapist list limited to those free then (`onlyTherapistIds`). Dragging keeps the appointment's therapist (it can only clash with that therapist's own appointments); moving to another therapist stays a Day-view action. The Day/Week toggle and the `w` shortcut are always available from `tab:`; phones never show Week (they have Day and 3-Day, above). The old 7-card week board was removed.
    - **Colours** (existing tokens only, never colour alone): block left bar = therapist (`therapistColor`, the `chartColors.ts` palette by roster order); fill = status (`APPOINTMENT_BLOCK_STYLE`: confirmed teal-light, rescheduled teal-light + ↻, arrived moss-light + ✓, no-show rust-light + ✕, cancelled slate-light struck through and hidden unless "Show cancelled"); free time moss-light; closed = slate hatch + label; now line rust.
    - **Telling same-name patients apart**: the Patient ID (`mrno`) shows beside the name in the appointment panel, Today's appointments and History (`usePatientDirectory.mrnoFor`), and every patient picker (Book, Start note, Log visit) lists name · ID · age sex · condition · phone. Creating a patient in Log visit, Book or Start note runs `findSimilarPatients` (same phone by last 10 digits, or a name at least 85% similar, up to three, hidden patients skipped) and shows `SimilarPatients`: each match with ID, age and sex, condition and last visit, plus **Use this patient** and **Different person**. Saving is blocked until one is chosen; Log visit and Start note then also require age and sex for a different person (Book has no such fields, so it only records the choice). **Clinic region and server times**: Settings → General → **Region** sets `clinics.timezone` (default Asia/Kolkata) and `clinics.default_country_code` (default +91). The **Time zone** field (`timezoneGroups` in `domain/clinicRegion.ts`) is a native select with about 55 common zones grouped by region and named by place ("India (UTC+5:30)", India first), plus **Not listed? Show all time zones** for the rest of the browser's list; every zone appears once under its current name (`canonicalTimezone`: Chrome's "Asia/Calcutta" reads and saves as "Asia/Kolkata", "Asia/Katmandu" as "Asia/Kathmandu"), a saved zone outside the list is kept, and an old-name-for-the-same-zone is not a change, so it does not ask to confirm. The Region fields open with **Change** and the same button reads **Cancel** while they are open (it drops any edit and closes the panel, whether or not anything was changed); a successful save closes them too. Every server-side "today", "8 pm" or clock time is computed in the clinic's zone through `supabase/functions/_shared/zoned.ts` (edge functions run in UTC, which once made a 9 AM booking read "3:30 am" in an email); the public booking page gets the zone from `get_booking_clinic_info` and `clinicNow(date, timeZone)`; `restore_cancelled_appointment` checks closed days on the clinic's local date. Staff screens still use the device's clock. **Push notifications** (`send-push`) name what happened and when ("New appointment · Ananya Rao · Tomorrow, 10:00 am"), one notification per change except that bookings for one therapist inside five minutes share a tag and read "3 new appointments"; tapping opens `/schedule?…&date=…&appointment=<id>` (the schedule opens that appointment's panel once, `?appointment=` in the route's search); nothing is pushed from 11 pm to 6 am clinic time except changes to today's appointments, so booking requests that arrive overnight are summed up in one "N new booking requests came in overnight" push to admin and front desk in the first quarter hour after 6 am (`send-agenda`'s 15-minute run calls `send-push` with `overnight_requests`, which counts pending `appointment_requests` since 11 pm and also those still pending after more than a day, so the note can read "2 new booking requests came in overnight, 3 waiting over a day" or just "3 booking requests waiting over a day"; no names; nothing is sent when both are 0); a subscription that answers 403 is deleted when other sends in the same batch worked (`subscriptionsToRemove`); people with `hide_patient_names` get the time without the name. **Daily agenda** (the clinic's choice: Settings → General → Region and daily email, `clinics.agenda_enabled`, default on, and the send hour `clinics.agenda_hour`, default 8 pm, chosen from 4 pm–10 pm; therapists only choose their own per-appointment email in Notifications): pg_cron calls `send-agenda` every 15 minutes; for a clinic whose local hour equals `agenda_hour` it emails each therapist with a login one list of tomorrow's appointments plus one `.ics` (event UIDs match the per-appointment invite), once per therapist per day (`agenda_log`). **Therapist colors**: a therapist's schedule color (`therapists.color`, default = a palette color picked from the ID by `therapistColor`) is chosen with `TherapistColorPicker`: the eight validated swatches from `chartColors.ts` (each marked with the therapist already using it), a "Custom…" color that must have a contrast of at least 1.8 against white (`isReadableColor`), and a live preview. It appears in Team → People → edit, and in a `TherapistColorSheet` opened by tapping a therapist's color dot in the schedule's column header (admins for anyone, a therapist for their own column; the server's therapists update policy enforces the same). New roster-only and onboarding therapists get `nextUnusedColor` so two therapists don't share a color; Team → People shows a notice (`colorClashes`) when active therapists do, with "Give X a new color". With more than eight therapists colors repeat. **Phone entry**: every staff-side phone field (Book, Start note, Log visit including the alternate phone, the waitlist sheet, Edit patient and its alternate phone, the clinic phone in Settings and Create clinic, and therapist phones in Settings, My account and onboarding) uses `PhoneField` (a compact "+91 ▾" country picker plus the number). The value stays one string in the stored form `"+91 9876543210"` (`joinPhone`/`splitPhone` and the code list live in `src/domain/countryCodes.ts`, shared with the public booking form); numbers saved without a code read as the default country's, and phone comparisons use the last 10 digits. The default code is +91 until a per-clinic setting exists. **`AppointmentDetailsPanel`**: tapping a block/row opens a right-side panel (tab+) or bottom sheet (phone) holding every action. Facts first, in reading order: the patient (condition and the patient's request note in a soft card; the phone number is not printed, Call dials it and shows it as a tooltip), then the therapist (dot + name, with a small **Message** button on the same line when they have a phone), then the booking ("Thu, 1 Oct · 10:00–11:00 AM · 60m", `lengthLabel`) and "Moved from" only when a reschedule actually changed the time. Then **one main action by state** — "Mark arrived" (moss) before arrival; once arrived, "Complete visit" (teal) — with **Add note**, **Create visit** and, on an arrived appointment for clinical roles, the same note pill as Today (**Continue draft** / **+ Assessment** / **+ Session note**) side by side as the secondary row (Create visit becomes the teal Complete visit after arrival). Below a rule, a row of four icon quick actions: Call, Remind (WhatsApp), Reschedule and No-show (manage rights only). The footer holds Copy details and, for managers, a rust "Cancel appointment" text link (via `ConfirmDialog`); a one-line hint asks managers to add the therapist's phone when it's missing. Close is an ✕ icon. Blocks and rows themselves only show name, time, length and status.
    - **Grid file layout** (`src/components/schedule/`): `TimeGrid.tsx` holds the grid frames (`ResourceDayGrid`, `WeekTimeGrid`, `TimeAxis`); one column is `DayColumn.tsx`; touch/mouse drag and resize is `useGridDrag.tsx`; their shared types and constants (`GridColumn`, `DragGhost`, `PX_PER_MINUTE`, …) are in `gridShared.tsx`. `TimeGrid.tsx` still re-exports the old names, so imports from it keep working.
    - **Grid behaviour**: free time carries a light tint on every device (moss green, slate outside working hours), with "+ time" on hover and a faint "+" on touch screens; the grid opens at the top and only auto-scrolls when "now" (today, within booking hours) or the first appointment would be off-screen (`initialScrollTop`), and only once per date — never while the user is scrolling. Free-time offers (agenda gaps, Find a time) start on the clinic slot grid (`freeGaps(…, { alignToSlots: true })`), not at "now" or right after a 45-minute booking. Below `desktop:` the header drops Today/‹/› (the week strip has them) and Show cancelled / Set closed days move into a ⋮ menu. Declining a request uses `ConfirmDialog`.
    - **Patients list "Book"** opens the same `BookSlotSheet` with the patient pre-selected (`prefilledPatientId`) and their last therapist pre-picked; the old `BookAppointmentDialog` (free datetime field, "No preference" therapist the server now rejects) was removed, along with the unused `bookingService.createAppointmentStaff` wrapper — the RPC remains for older clients.
    - **Keyboard (tab+)**: `t` today, `d` / `w` day/week, ←/→ previous/next, `?` shortcuts help, Esc closes panels and sheets.
    - **Notifications (in-app, no calendar feed)**: WhatsApp via wa.me, one tap per recipient. Wording lives in `src/domain/bookingMessages.ts` (tested); therapist messages use the patient's first name + surname initial only. The booking/reschedule toast offers "WhatsApp patient" and "Notify therapist" (needs `therapists.phone`); the details panel has "Remind", "Message therapist", and after a cancel "Message patient" / "Message therapist". `ReminderSheet` (header "Reminders" on desktop, ⋮ → Send reminders elsewhere; admin/front desk) lists a day's live appointments with a Send per patient and a "Send list" day summary per therapist, ticking to Sent for the session.
    - **Install nudge**: `useInstallPrompt` + `InstallAppBanner` on Schedule and Workspace — phones and tablets (`app/device.ts`; an iPad's Safari calls itself a Mac, so touch tells it apart), not already installed (standalone), from the second visit, "Not now" snoozes 14 days (localStorage, per device). Android/Chrome uses the captured `beforeinstallprompt`; iPhone shows Share → Add to Home Screen.
    - **Attendance warnings** (`summariseAttendance` + `attendanceLevel` in `src/domain/schedule.ts`; every screen counts through them): past appointments from the last 6 months. **High** (red, "Call to confirm") 2+ no-shows; **medium** (amber) 1 no-show; **low** (amber, "Consider calling to confirm") 3+ cancellations that outnumber visits attended; otherwise nothing, so one cancellation is silent. Three attended visits in a row clear earlier lapses, a cancelled repeat series counts once, and a removed walk-in never counts. The details panel and booking sheet show `AttendanceNote` at all three levels; list and calendar flags only high and low. A booking moved 3+ times gets a quiet "moved N times" line in the details panel. The app does not record who cancelled or when, so clinic-side and late cancellations cannot be told apart yet. The booking sheet also warns when the patient already has an upcoming appointment (`nextAppointmentFor`).
    - **Requests inbox**: `RequestsInbox` — a collapsible "N booking requests · oldest 2h" strip above the calendar below `desktop:`, and a Requests section in the rail on desktop; Confirm opens the booking sheet on the requested date (if not past) with the preferred therapist; Decline uses `ConfirmDialog`. **Chrome: two rows.** (1) `ScheduleTabs` (`src/features/schedule/ScheduleTabs.tsx`): Schedule ("My schedule" for therapists) · History · Feedback (admins) on the left, page actions on the right (My hours for therapists, Reminders from `tab:` for admin/front desk, + Book). The page title is screen-reader only. URLs are unchanged (`?tab=bookings&view=schedule|history`, `?tab=feedback`). (2) The day toolbar, in the grid column so the desktop rail lines up with it: ‹ › (from `tab:`), the date as a display-font headline ("Thu, 1 Oct" on phones) with a "Today" marker, a plain summary line ("10 booked · 5 to come · 3 arrived · 1 no-show"), a Today button when away from today, then `TherapistFilter` (below `desktop:`, a popover of checkboxes replacing the old name-chip row), Day/Week, and ⋮ (show cancelled, send reminders on phones, closed days, working hours per therapist, keyboard shortcuts). Below `desktop:` the week strip (`MiniCalendarStrip`) is one row: ‹ days ›, with appointment counts as up to three dots (exact count in the label). **Therapist load**: each grid column header and rail row shows `LoadLine` (`src/components/schedule/LoadLine.tsx`), a capacity bar (booked ÷ working minutes) with a caption from `dayLoad()` in `src/domain/schedule.ts` that says the next useful thing. Today: "4 free now", "3 free from 2:30 PM", "Break till 2:00 PM" (between two working intervals), "1 free from …" (the amber bar says nearly full), "Fully booked"; once the day's working hours are over, a quiet recap "Finished · 6 seen" (no-shows not counted) or "Finished today". Other days: "6 free", "1 free", "Fully booked". Any day: "Off today" / "Day off" (no working hours), "Closed". `tone` colours the bar and caption: the therapist's colour, amber from 70% booked or one slot left, rust when full, grey (`done`) once today's hours are over, no bar when off or closed.
    - **Patient flags and condition** (`src/domain/patientFlags.ts`, loaded once per screen by `usePatientFlagContext` in `src/components/schedule/`): `patientFlags()` → "New patient" (unlinked, or no visits on record), "Package 3/6" (the session this appointment is), "Balance due" (the patient has a visit with money still owed, by the same per-visit rule as the Workspace Dues tile and the Ledger's Not collected filter: `dashboardService.patientIdsWithDues`, not just invoices marked outstanding), "N no-shows" or "N cancelled" (only the high and low levels of **Attendance warnings** below; a rust dot in lists). `PatientFlagPills` shows up to 2 in Today rows and the phone agenda, 1 in History, all in the details panel. `appointmentReason()` gives the condition on file (primary condition, else the latest visit's), else the booking request's note as "Patient says: …"; it's the second line of Today, agenda and History rows, on grid blocks its own line from 45 minutes, beside the name on shorter blocks at least 200px wide, and always in the tooltip (never on a colleague's column), and "Condition" / "Patient says" in the details panel. Grid blocks show the time range only (no "· 1h"). **Calendar block dots** (`BlockFlagBadges`): the corner dots (teal new, plum package, amber balance, rust may-not-show) appear only while the appointment is still to be seen (`showsFlagDots`: no logged visit, not cancelled, not a no-show), the two shown are the most urgent first (may-not-show, balance, new, package), every flag is in the hover title and screen-reader text, and a "What do the dots on appointments mean?" disclosure (`FlagLegend`) sits under the Schedule grid.
    - **History** (`HistoryView`, `src/components/schedule/HistoryView.tsx`): two control rows. (1) A Past / Upcoming pill switch (teal when selected, as the Ledger's) beside the search field. (2) One row — scrolling sideways on phones — of pill selects (Last / Next 7, 30 or 90 days or a chosen date, whose date input then sits inline; status; therapist for admin / front desk) and, after a thin divider, the past's tappable outcome counters (attended / no-shows / cancelled; a zero counter is hidden unless it's the active filter). Then rows grouped by day ("Yesterday", "Tue, 29 Sept") in one bordered list with the Schedule colour code, flags and condition, and "Show more" every 50.
    - **Phones**: the tabs row shows Schedule · History · Feedback and + Book (Reminders from `tab:`, in ⋮ on phones); "Find a time" lives in ⋮ and in the empty-day card; on a closed day with nothing booked the empty card is the closed notice ("Closed every Thursday. Public booking is off. You can still book here.") instead of a banner plus a card. **Blocks show status by fill** (`appointmentFill`, shared with Workspace's Today rows): upcoming = white card with the therapist's edge; arrived without a visit = tinted in the therapist's colour; visit logged = grey; no-show = rust; cancelled = struck through. `.chip-row` sits in `@layer components` in `index.css` so Tailwind display utilities can hide it (unlayered, it beat `desktop:hidden`). There is no Requests tab: "See all" / "All" (and `?view=requests`, e.g. Workspace's Review link) opens the full list in a `Panel`.
    - **History**: Past / Upcoming toggle, a since/until date, day headings, outcome counts (attended / no-show / cancelled), search, status and therapist filters.
    - **Booking sheet extras**: "First available →" (`firstAvailableSlot`, next 21 days, respects closures, working hours and length); the submit button carries the summary ("Confirm booking · Thu, 1 Oct, 10:30 AM · 30m"); sticky footer on phones.
    - **Working hours and booking outside hours** (`therapists.working_hours`, see schema): the grid shades non-working time (paper) and offers free slots inside it as normal, while off-hours empty cells remain clickable with a dimmer look and explicit aria-label. Staff can visibly book outside hours in both `BookSlotSheet` and the schedule grid. In `BookSlotSheet`, slot generation covers an extended day window based on `bookableWindow`: clinic hours ± `staffBookingBufferHours` (default 3, clamped 0–12; 0 disables booking outside clinic hours) plus the therapist's own hours (if their shift extends further), and the hard `runsPastClose` disable is removed (past times and occupied slots stay disabled). Outside-hours slots are grouped into a single toggle button "Outside hours (N)" that expands into Morning, Afternoon, and Evening groups (auto-expanded if the therapist has no working hours that day or if an outside slot is selected). Booking or rescheduling to an off-hours slot shows a `ConfirmDialog` ("Outside Dr X's hours... Book anyway?" or "Outside clinic hours. Book anyway?"); cancel keeps the sheet open. Dragging or moving an appointment to an off-hours slot in the grid asks the same confirm via `pendingMove`. The schedule grid dynamically extends its vertical hours (`displayHours`, computed via pure `displayHoursFor`) by the staff booking buffer (`staffBookingBufferHours`; Settings label "Staff can book outside opening hours", a dropdown from "No, opening hours only" to "Up to 6 hours before opening and after closing") on both sides of clinic hours — so a block can be dragged or stretched past closing/before opening (drag and resize clamp to the grid range) — and further to cover the working hours of the therapists in view (a shift running past clinic hours still gets rows) and any early or late bookings beyond that so they are not clipped, strictly filtering to the current week in week mode. Closed days and past times remain blocked; double-booking is still prevented by occupancy checks. Single bookings may go outside therapist or clinic hours after a confirm; repeat (series) bookings cannot. Public booking remains strictly restricted to working hours. Admin/front desk configure the staff booking buffer in Settings → Hours & closures, and assign shifts or Custom hours directly from Team → Shifts, a person's page or the schedule kebab.
    - **Repeat bookings**: booking sheet "Repeat this booking" — weekday chips + session count (defaults to sessions left in the patient's open package via `dashboardService.openPackages`), a per-date preview (`seriesDates`, `seriesProblem`) marking clashes / outside hours / past with "Find a time" or "Skip" per date; submits via `confirm_booking_series` (all-or-nothing). The details panel shows "Session k of n" and offers "Cancel this and later sessions…" (`cancel_appointment_series`), in Schedule and in Workspace alike (`appointmentSeries` in `src/domain/appointmentSeries.ts` gives both the label and the number of open sessions). Single bookings may go outside therapist or clinic hours after a confirm; repeat (series) bookings cannot.
    - **Start times vs. length** (always 15 minutes, `START_STEP_MINUTES` / `startStepMinutes()` in `schedule.ts`; there is no setting, and the old `clinics.start_step_minutes` column is no longer read): `slot_duration_minutes` is the default appointment length (and the length of legacy rows with none); the start step is how often *staff* can start one, so 30, 45 and 60 minute sessions all fit. The schedule grids (`stepMinutes` prop on `ResourceDayGrid` / `WeekTimeGrid` / phone grids → free-time tint and tap-to-book), Find a time (`FindTimePanel`), the phone free-gap list (`freeGaps` `alignStep`) and the `BookSlotSheet` time list use the step; free time must still hold the default length where a booking is made. The booking sheet's length chips are 15 / 30 / 45 / 60 / 90 (plus the clinic default and a rescheduled appointment's own length). **Public online booking is unchanged and keeps `slot_duration_minutes`.** When an appointment is being moved in the all-therapists Week view, tap targets count only the moving appointment's own therapist (its own time is free, the whole length must fit), not "any therapist is free". `firstAvailableSlot` takes the same step (`stepMinutes`) and an optional `timeOfDay`. **Booking sheet extras**: an optional *Visit type* picker (services that have a session length; sets the length only, nothing is stored on the appointment) and a `prefilledLengthMinutes` the multi-therapist week grid passes when nobody is free for the whole slot (`onBookFree` carries `lengthMinutes`, the longest stretch anyone is free for, so the sheet opens on a length that fits). **Confirming a request with no usable day or time** (flexible, or its day has passed) opens the sheet on the earliest free slot in the patient's morning / afternoon / evening wish (looking only within the day if one was named), not on whatever day is on screen.
    - **Drag (tab+)**: mouse/pen drag a block to move it (15-minute snaps, across therapist columns in Day view, across days in the single-therapist Week view) or drag its bottom edge to resize; a dashed ghost shows the target and turns red when it isn't free / is closed / past (`dropAllowed`, which allows off-hours slots). Touch (phones and iPad): a swipe scrolls as usual; press and hold a block for 300 ms (a short buzz) to lift it, then drag it with the finger in the same 15-minute steps, across columns too (`useGridDrag` in `TimeGrid.tsx`; a non-passive `touchmove` listener on the grid stops page scrolling only while a block is lifted). Lifting and letting go without moving enters "Tap a free time to move …" mode instead: its targets come every 30 minutes (`PLACE_STEP_MINUTES`, so each is a full finger-height whatever the clinic slot) and only where the appointment's whole length fits, before closing, ignoring its own current time. While dragging (mouse or touch) the grid auto-scrolls near the top/bottom 60px of the visible area (`edgeScrollSpeed`; page scroll on phones, the grid's box elsewhere), faster closer to the edge, and the scrolled distance counts toward the drop time; a lifted block held still never auto-scrolls. The clinic's `slot_duration_minutes` still sets booking targets and default length, not drag steps. Same-therapist in-hours drops save at once with a 10 s Undo toast; dropping on another therapist, another date, or an outside-hours slot asks to confirm via `pendingMove`. Only confirmed/rescheduled appointments the viewer can manage are draggable; therapists can't reassign (server-enforced).
    - **OP / Home care on one calendar:** the schedule outside IP shows both kinds of appointment, except that a therapist who does not work in the department you are viewing keeps their other-department appointments there (they used to show as "Unassigned"). If one of them is booked *in* this department (e.g. a home visit given to an OP therapist) they get their own named column; booking pickers still list only the department's people.
    - **Involved side per region (assessment):** R/L highlighting, the default side for findings and strength LSI follow the side of *that region's* complaint (`complaintSideFor`, `domain/assessment/complaintSide.ts`): the chief complaint, else the secondary complaint for that region; a region with no complaint follows the chief complaint. To change a highlight, change that complaint's side. The printed report's R/L column marker still follows the chief complaint.
    - **Department-scoped Schedule & Booking (`useDepartment()`)**:
      - The Schedule tab and calendar grid display appointments strictly for the active department (`inDepartment(department, a)`).
      - Operating hours, slot durations, and start steps resolve per department via `departmentHours(clinic, department)`: OP defaults to clinic base settings (`slot_duration_minutes`, `start_step_minutes` defaulting to 15m), Home care defaults to 60m slots and 30m steps (or overrides in `clinics.home_booking_slots`), and IP (ward) defaults to 30m slots and 15m steps (or overrides in `clinics.ward_booking_slots`).
      - Clinic closed dates can restrict scope to specific departments via `clinic_closed_dates.departments` (`closedDateAppliesTo(closedDate, department)`).
      - Therapist columns and selector chips scope to clinicians assigned to the department (`therapistsInDepartment(department, therapists)`).
      - In `BookSlotSheet`, the legacy Place radiogroup is removed; booking location matches the active department (`'clinic'` for OP, `'home'` for Home care). For home care, the patient's home address note is surfaced.
      - In IP (`department === 'ward'`), "+ Book", `BookFab`, and empty grid slots open an admitted patient picker (`PickAdmittedPatientDialog`) to select an active stay and book ward rounds via `bookingService.bookWardRounds` with `appointments.admission_id`. (Migration `20261109100000_department_booking_slots.sql`).
    - **`BookSlotSheet` keeps the time you picked**: a time opened from a calendar click stays selected when a patient is chosen (the follow-up auto-fill of the patient's last length and therapist only applies while no time is picked yet), and changing the therapist, length or day above the time keeps it as long as it still works there (`timeStillWorks`: not a closed day, not in the past, no clash for that therapist and length, and inside what that therapist can be booked for); it clears only when it no longer does. Before, choosing a returning patient or touching any of those controls wiped the time.
    - **A device in another time zone than the clinic** (`domain/deviceZone.ts`, `TimeZoneNotice`): the Schedule and the booking sheet show times in the device's zone, so both say so, and saving a booking, a reschedule or a dragged move first asks "Is this the right time?" with the same moment at the clinic. Nothing shows when both zones read the same time that day. The public booking page is not covered yet: a patient abroad still sees times in their own zone.
    - **`BookSlotSheet` layout (phone-first)**: a fixed header (title, close ×) and footer (what will be booked, "Fri, 2 Oct, 11:00 AM · 30m · Dr Aishwarya", then a full-width action), with the body scrolling between them; 94dvh bottom sheet on phones, centred dialog from `sm:`. Sections: Patient (Existing / New toggle), Therapist and length (therapist chips with their Schedule colours, length chips), Day (7 day cards, closed days greyed, "Other date" for the calendar), Time (Morning / Afternoon / Evening groups, 4 columns on phones; taken or past times faded; "First available"), then a "Repeat this booking" switch. A request being confirmed shows what the patient asked for at the top.
    - **`BookSlotSheet`**: one sheet for "+ Book", grid/agenda/free-time clicks, request confirmation, and **reschedule** (`rescheduleAppointment` prop: patient and therapist fixed, the moved appointment is ignored when checking occupied time, submits `reschedule_appointment`). A length picker (30/45/60/90 minutes, plus the clinic slot if different — always labelled in minutes via `lengthLabel()`, never "1h"/"1h30") drives the occupied check; times that already passed or overlap the therapist's bookings for the chosen length are disabled. Therapist defaults to the logged-in therapist or the only therapist, and is locked for therapist logins. Closed weekdays and holidays show a warning but can still be booked. A patient with no phone must have one entered. State resets on every open; the reschedule snapshot is taken at open time so a sync mid-edit can't reset the form. `onBooked` returns `{ kind: 'booked' | 'rescheduled', appointmentId, scheduledAt, durationMinutes, … }`; the toast offers WhatsApp and auto-dismisses after 15s.
    - **Clinic closures**: weekly closed days stay in Settings, shown as an "Open days" strip (`OpenDaysStrip`: seven connected cells, Mon first, filled = open, with "Closed on Sun" in words under it) at the top of Hours & closures (`clinics.closed_weekdays` still stores the closed ones); one-off dates and ranges (holidays) are set from the calendar (`ClosedDaysSheet`, admin / front desk) and shown in the rail, strip, grid, booking sheet and the public `/book/$slug` form. Existing appointments on a newly closed day are kept. `isClosedDay` (holiday wins over weekday) and `groupClosedRanges` live in `src/domain/schedule.ts`.
    - **Public form layout**: time first, then details — header (clinic initial/logo, visit length, hours), step 1 "Choose a time" (clinician chips "Anyone available" / each therapist, a scrollable 14-day strip with uniform day cards and "Closed" days, "More dates" inline month, time grid), step 2 "Your details" (name, phone with compact country picker, optional email and reason), and a summary + "Request appointment" bar pinned to the bottom on phones (safe-area padded). The clinic clock is fixed to `Asia/Kolkata` and refreshed every minute via `useClinicNow`. Day status evaluates past, far, closed, holiday, therapist off, and finally end-of-day cutoff. Phone input normalises leading zeros, spaces/dashes, and pasted `+91` or `91` (when 12 digits), storing standardized `+<code> <digits>`.
    - **Workspace header**: one compact card (about 150–180px tall on a phone) — the greeting (therapist's first name when linked) with the short date ("Thu, 1 Oct") beside it on the same line, "+ Book" (opens `BookSlotSheet`; therapist-locked for therapists) and "+ Log visit", the stat strip (see Today-First Workspace), then a "needs you" line **only when something needs attention that the page doesn't already list**: the therapist's **N notes pending** (their open drafts, any age, plus their own visits from the last 7 days still without a note, `pendingNotesFor` in `domain/pendingNotes.ts`; clinical roles with clinical docs on only, hidden at 0 and for front desk; it opens `PendingNotesSheet` — **Drafts to finish** with Continue, **Visits needing a note** with a `pillSmAccent` button named by `noteTargetFor` for that patient (**+ Assessment** / **+ Session note**, both carrying `visitId` and `from=/workspace`), **Add the missing notes (N)** to the batch page when one patient has 2+ session-note visits, and a footer **+N older → Ledger (Needs a note)** only when older pending visits exist, landing on `/ledger?tab=visits&filter=not_documented`, which applies the Not documented filter like the Dues landing does: every date, remembered filters untouched), new feedback, and visits not synced yet (amber). Visits in progress and booking requests aren't repeated there — the Today card right below lists both (with Complete / Confirm). With nothing to show, the line is hidden rather than saying "All caught up"; the header's sync dot covers the synced state. Book / Log visit carry icons. While setup is incomplete (or on the day it finishes), an admin sees the **Finish setting up** card (`FinishSettingUpCard`) above this card.
    - **Workspace Today card**: one card with tabs "Appointments (n) | Visits (n)" (tab remembered per device) instead of separate "Expected today" and "Today's visits" cards. Appointments (`TodayAppointments`) use flat divided rows at the same density as the Visits list, coloured like the Schedule grid (`appointmentFill` in `scheduleColors.ts`: therapist-colour left edge; white = upcoming, therapist tint = arrived, grey = visit logged, rust = no-show) (time, name, therapist and length from `sm:`, a small status pill; "Next" pill on the next appointment): in-progress visits first (arrived, no visit yet, today's plus any left open in the last 7 days) with a compact "Complete visit" button (and, for clinical roles with clinical docs on and a patient file, a `pillSmAccent` note button beside it: **Continue draft** when the viewer has an open assessment draft, else **+ Assessment** / **+ Session note** by `noteTargetFor`, straight to the editor with `{ appointmentId, from: '/workspace' }`; the notes come from Workspace's one `consultationNotes` query via the `arrivedNote` prop, `arrivedNoteAction` in `domain/pendingNotes.ts`), then the next 5 upcoming with "Show all", finished ones (visit logged / no-show) folded under "Done (n)". For admin / front desk, **Requests to confirm (n)** comes first: the oldest three pending public booking requests (`RequestsInbox variant="list"`, "See all" → `/schedule?view=requests`) with Confirm (Workspace's `BookSlotSheet` on the requested date if not past, with the preferred therapist, name/phone, notes and time wish — same as Schedule) and Decline (`ConfirmDialog` → `declineAppointmentRequest`); the Appointments tab count includes them. Each request row (`RequestsInbox` `rows` layout) wraps instead of truncating (day, time and therapist stay readable), shows the patient's reason (`notes`) and a tap-to-call phone. After any booking from Workspace (new booking, confirmed request, reschedule) the shared `BookedStrip` (`components/schedule/BookedStrip.tsx`, also used by the Schedule page) offers the one-tap "Message patient" / "Message therapist" WhatsApp via `bookingService.messagePatient` / `messageTherapist` (booking never messages anyone by itself); it dismisses after 15 s.
    - **Booking requests on the calendar and in the confirm flow**: a pending request whose time can be read (`clockTextMinutes` reads the public form's slot label, "10:30 AM") is drawn on the Day / Week grid as a quiet dashed amber marker (`RequestGhostBlock`, via `GridColumn.ghosts`) in the requested therapist's column (or the clinic's only active therapist); it takes no time, blocks nothing, can't be dragged, shrinks to a small "Req" tab when an appointment is already at that time, and opens Confirm / Decline on tap. Requests with no readable time, day or column appear only in the sidebar. A bar above the Day grid (`PendingRequestsBar`, desktop with the side panel; elsewhere the collapsible strip) stays up on every day while any request waits, showing the most urgent one (soonest requested date, then longest waiting) with Confirm / Decline / Show on calendar and "+N more" (it replaced the old "N on the waitlist could fit today" bar, which only appeared on the requested day). On Workspace each request is two lines: name, how long ago and phone; then day, time, therapist and the reason.
    - **Enquiries (Workspace; was Awaiting)** (`EnquiriesList.tsx`, `EnquiryActions.tsx` (Update, Contact history and Change-to-appointment sheets and the `useEnquiryActions` hook both screens share), `domain/enquiry.ts`, `domain/awaiting.ts`, `AddToWaitlistSheet.tsx`, `AwaitingOpenedStrip.tsx`): one list for everyone who asked for an appointment (an **Appointment request**, no time yet) or only asked a question (a **General enquiry**: no day, time or therapist) — public booking requests and staff entries together (one `appointment_requests` table), shown to admin and front desk only (the database already enforces this) and for every clinic, with or without the online booking page. **Layout (2026-12-19):** the list is its own **Enquiries** card on Workspace (admin and front desk only, clinic department), placed after **Today's visits**, not inside the Appointments card; `TodayAppointments` no longer renders requests. The card is collapsible (`SectionCard` props `collapsible` + `storageKey`, optional `expandSignal`; a chevron button with `aria-expanded`; state kept per device in `localStorage` key `theranet:workspace:enquiries-collapsed`; with nothing stored it is open from `tab:` up and collapsed on phones). Its header keeps the count chip, an amber **N over 24 h** chip (`countOpenOverHours`) and **+ Enquiry** (opens the add sheet) when collapsed. The stat strip gets an **Enquiries** tile (the count of open ones) for the same viewers (amber when anything is over 24 h) that scrolls to the card and expands it. On screen the word is **Enquiries** (status words Open / Booked / Closed); component, file, table and type names keep Awaiting / `appointment_requests`. Phases A and B of `docs/superpowers/plans/2026-12-19-enquiries.md`. **Tabs (Phase B):** the list has **Open / Booked / Closed** tabs with counts (`enquiriesForTab`; Booked and Closed list the latest 20, newest first). A Closed row shows its reason (or **Closed automatically**, `lapsed`, set by the server's hourly job; **Not recorded** on rows closed before reasons existed), the note and the date, and a **Reopen** pill (`reopen_enquiry`; not for a row that was booked). Rows show name, a **how long ago** chip (`ageLabel`: "27 h ago", "3 days ago"; on a New row amber over 24 h and rust over 3 days, `ageClass`; quiet once there is a contact or a reminder), a left stripe (`rowUrgency` in `domain/enquiry.ts`: by age while New, then by the reminder: none until it is due, amber on the day, rust when overdue), phone, the day and part of the day ("Fri, 6 Nov, morning"), the therapist if chosen and the note, oldest first; an entry whose day has passed sinks to the bottom marked "Preferred date passed (3 Nov)", is still bookable and stays until it is booked or closed. **Actions (2026-12-26):** every open row has **Update**, **Book** and **WhatsApp**; the filled one is Book for an Appointment request and Update for a General enquiry (`primaryAction`). Book on a general enquiry first opens **Change to appointment request** (day, time of day, preferred therapist; `set_enquiry_kind`), then the normal booking sheet, because the server refuses to book a general enquiry. WhatsApp on an appointment request says "Hi Suresh, this is {clinic}. We've noted your request for an appointment and will call you as soon as a time is free." (never promises a slot; the "confirmed" message stays with the booking strip); on a general enquiry "Thank you for getting in touch. We will call you shortly." (`awaitingMessage` with `kind`). **Update** (`UpdateEnquirySheet`, "What happened with {name}?") is one sheet for every outcome: **Spoke, call again** and **No reply** ask **Remind me to call again** (Tomorrow / In 3 days / In a week / Pick a date / No reminder; a choice is required, No reply starts on Tomorrow, and a later reminder already set is offered again instead of being wiped, since `log_enquiry_contact` always replaces the date); **Wants to book** logs the call with a reminder for today, so an unfinished booking stays on the list, then opens booking; **Not going ahead** shows the reasons (`CLOSE_REASONS`: Chose another provider, Cost, Timing or location, Not suitable for our services, Unable to contact, Information only, Duplicate, Other) and closes it (`close_enquiry`; Other needs a note; no call is logged). For a general enquiry the closing choice reads **Nothing more needed** and starts on Information only. An optional note goes with any of them. After **No reply** is saved the sheet offers **Open WhatsApp** ("We tried to call you about your enquiry. Please reply here or call us when it suits you.", `awaitingMessage` with `missedCall`; a separate tap because browsers block a window opened after a save; not offered for a `do_not_message` patient); the row's WhatsApp uses the same text while the latest result is No reply. Each open row has a status chip that says what to do next (`enquiryStatus`): **New**, **Call again 29 Dec**, **Call today**, **Overdue since 18 Dec**, or **No reminder**, and a **Last contact** line with its note. An open row's earlier contacts are inside Update (**All contacts**); **History** is a button on contacted Booked and Closed rows; a Booked row shows its appointment's day and time (`bookedAppointmentLabel`). Schedule's side list, top bar and calendar marker have the same **Update** and **Book** and show the same status chip (`EnquiryStatusChip`); the top bar (`PendingRequestsBar`) leaves out anyone whose reminder is for a later day. Closing an appointment request still offers the one-tap "Message patient" strip; closing a general enquiry does not. Rows also show **Source: {name}** (the clinic's Referral source, `referring_source_id`, not the online/staff origin) and, for a general enquiry, a **General enquiry** chip and its topic. The add sheet (`SheetDialog`) has an **Appointment request | General enquiry** switch (default Appointment request; titled "New enquiry", button "Add enquiry", for both; the preferred day starts empty, which means any day); a general enquiry hides day, time and therapist and shows **Topic** chips (Fees, Condition or service, Availability, Other); **Source** is a dropdown of the clinic's active Referral sources (`useReferralSources`; optional, "Not recorded" when left); the name box doubles as a patient search that fills the phone; a phone is required, a number under 7 digits is refused and an Indian one that is not 10 digits gets a quiet note (`phoneProblem` in `domain/countryCodes.ts`) (the RPC needs it, so a walk-in with no number cannot be added and the sheet says so); online only (`add_enquiry`; `add_waitlist_entry` and `decline_appointment_request` stay on the server for older app versions), the offline message shows and the sheet stays open (every Phase B sheet behaves the same). When an appointment is cancelled (from the appointment panel, `onCancelled`) or moved to another time or therapist (the reschedule sheet, or a drag on Schedule), `matchingWaitlistEntries` (appointment requests only: a general enquiry never fits a freed time) finds Awaiting entries for that day, therapist and part of the day and a strip says "Suresh has an open enquiry for this time" / "2 people have open enquiries for this time" with **Book** for the oldest. Schedule's "Enquiries (N)" panel is the same `EnquiriesList` (tabs and all actions); the sidebar, the strip, the calendar marker and the top bar show appointment requests only (**Update / Book**, and WhatsApp in the side list). A row whose phone has an upcoming appointment says "Already booked for Fri, 6 Nov, 9:30 am" (`bookedNoteFor`), so a booking seen on the calendar isn't mistaken for the entry. **Show on calendar** on a request without a day, a readable time and a therapist column marks nothing on the grid and says so. The booking sheet opened from an Awaiting entry shows a read-only **Asked for** line ("Fri, 6 Nov, morning" or "Preferred date passed (3 Nov)"), so the person's own wish stays in view when the sheet opens on a different time. WhatsApp (the row button and the "Message patient" after Close) is hidden on Workspace and Schedule for a number that belongs to a `do_not_message` patient. Rows from the public booking page carry an **Online** tag (`appointment_requests.source`, 'online' by default; `add_waitlist_entry` writes 'staff'; migration `20261105120000`). Adding someone whose number already has an open enquiry or has an upcoming appointment shows a quiet note (`awaitingDuplicateNotes`) and still allows it. **Book** from the "a time opened" strip opens the sheet on the freed day, time and therapist. An entry with no preferred day fits any opening; a time already past frees nothing. **Book** opens on the existing patient when exactly one has the same phone and a near-identical name (`certainPatientMatch`), with no duplicate warning; otherwise staff choose. WhatsApp is hidden when the number belongs to a patient with `do_not_message`. A general enquiry cannot be saved by staff without a topic (the sheet asks for one; the database still allows none). **New enquiry with a next step (2026-12-31, replaces the add sheet, the Update wording and the full page's filters above):** the sheet asks for phone and name, **Reason for enquiry** (Appointment, Fees, Condition or service, Availability, Other: anything but Appointment is a general enquiry with that topic), **Mode of enquiry** (`appointment_requests.contact_mode`: walk_in, phone, whatsapp, social; optional), **Referral source**, and a **Next step** that is always set: Book appointment, Check in, Schedule follow-up (a date is required) or Close enquiry; day, time, therapist and notes are behind **+ Preferences and notes**. It saves in one call, `record_enquiry` (through `add_enquiry`, `log_enquiry_contact` and `close_enquiry`, which keep their rules and stay for older app versions). Book opens the booking sheet and Check in opens `CheckInSheet` with the name and phone filled in (a patient with the same phone and name is chosen already); until either is finished the enquiry is an appointment request due today, and `enquiry_checked_in` marks it booked with the walk-in's appointment. The same sheet works on the Enquiries page, Workspace and Schedule. The Enquiries page's Open tab is grouped: Follow-up due, New enquiries, Scheduled follow-ups, No follow-up date. Update is titled "Call outcome: {name}" with **Spoke, follow up**, **No answer**, **Book appointment** and **Close enquiry**; status chips read **Follow-up today**, **Follow-up 2 Jan**, **No follow-up date**. Migration `20270213100000`.
    - **Clinic hours with a midday closure** (`clinics.operating_hours`, `domain/operatingHours.ts`, `ClinicHoursInput` / `clinicIntervals` / `clinicGaps` in `domain/schedule.ts`): Settings → Schedule & Booking → Hours & closures (`OperatingHoursEditor`) sets one or two sessions a day (a Continuous | Split switch, the same as the shift editor: Split cuts the day in two for you to adjust, Session 1 and Session 2, with a day bar showing the closed stretch), the same on every open day or different each day ("Usual hours" (the set most open days share) plus a "Different hours" card for each other set; while every open day matches there is just one plain card (headed "Opening hours"). A Different hours card shows its days as small square letter tiles that really toggle: tap a day to give it these hours, tap it again to send it back to the usual hours, and "Remove" sends all its days back. "+ Add different hours for some days" starts a card copied from the usual hours; its day tiles can be picked before or after the times are changed (either order works: "Pick the days below, then set the times"), and the hours are applied to the picked days only once the times differ from the usual hours ("Set times that differ from the usual hours for Sat"); the card exists until that happens or it is cancelled; `groupDays` / `daysLabel` in `operatingHours.ts`), with a day timeline with no text on it (`DayBar`): every card shares one range, the week's opening to closing widened by the staff-only hours (`barRange`), with sessions in teal, a closure hatched in amber and the staff-only stretch at each end in light teal; an hour ruler from start to end sits under it (`rulerTicks`) and a legend (Open / Closed / Staff can book) appears once under the cards and a "8h open · Closed 1:00 PM – 2:00 PM (1h)" line, which turns into the problem in red on the card itself when the times do not work. Reopening a weekday copies the first open day's stored hours to it (`withOpenDays`), so a day is never saved open with no hours (which would hide it from online booking). The Continuous | Split switch is the shared `Segmented` control (`components/ui.tsx`), also used by the shift editor and the closed stretch spelled out ("Closed 1:00 PM – 4:00 PM") and Save refusing a second session that starts before the first ends. A plain whole-hour block stays the old two-hour setting with no stored hours. The grid's outer envelope is derived from the sessions (editor and trigger). **Effects:** a therapist with no hours of their own works the clinic's sessions (`workingIntervals`), and "Set working hours" starts a therapist on the same sessions (`defaultWorkingHours`); the Day / Week grids shade the closure in every column, even over a therapist whose own hours run through it (`closuresFor` → `GridColumn.closures` → "Clinic closed"); `slotHoursStatus` (with `clinicWorking`) calls a time that runs into the closure outside clinic hours, so staff booking, a move or a drag asks first ("The clinic is closed 1:00 PM – 4:00 PM. Book anyway?") and the sheet lists those times under "Outside hours"; `firstAvailableSlot` never offers one; **the public booking page offers no time that runs into the closure** (`isPublicSlotTaken` with `operating`) and shows the sessions ("9 AM–1 PM · 4 PM–8 PM") instead of one long range. Nothing refuses a booking request or a staff booking on the server (a closure only hides times from the public page); a therapist who saved their own hours keeps them and stops following later clinic changes. The sidebar card (`RequestsInbox` rail) shows the full day, time, therapist, reason and phone with Confirm / Decline in a row underneath; tapping the name/time jumps to the requested day, adds the therapist's column if the grid was filtered, scrolls to and rings the marker (`showRequestOnCalendar`). Confirm opens `BookSlotSheet` with the requested time already selected when that therapist is free then (`requestedSlotTime`), else the sheet notes "now booked, pick another time". After confirming, `BookedStrip` offers the one-tap WhatsApp; after declining, `RequestDeclinedStrip` offers a polite message (`requestDeclinedMessage`) — nothing is sent automatically. The Workspace Appointments card counts only today's appointments ("Appointments · 1 left" / "all done" / "none today"); pending requests show as an amber "N requests to confirm" pill.
    - **Visit in progress (notes before the service)**: a "draft visit" is an **arrived appointment with no `visit_id`**, never a row in `visits` (whose service/price/split snapshots feed invoices, payouts and reports). `StartVisitSheet` (appointment panel "Add note", Log visit's "Start a note first") finds or creates the patient, then either **Start note** — for a booked appointment it marks it arrived; for a walk-in it calls `start_walk_in` (arrived appointment now, `source = 'walk_in'`, no overlap check, accepts a not-yet-synced patient by name/phone) — and opens the Core Assessment with `?appointmentId=`, or **Log visit now** (normal New Visit). The note stores `appointment_id`; when New Visit later saves with that `appointmentId`, `consultationNoteService.linkAppointmentNotesToVisit` sets the notes' `visit_id` (and marks the visit documented if a note is completed). "Mark arrived" stays optional — logging a visit marks arrival anyway. Workspace loads appointments even with patient comms off, so a walk-in in progress shows under Today → Appointments (the tab appears only while one is open). A "New patient" created by a Start note attempt that then fails (e.g. offline) is reused on retry, not duplicated.
    - **Patient form**: Name, Phone, Age, Sex, Primary condition, Referring source, then a collapsed "More details (optional)" with Email, Alternate phone and Patient ID (blank = auto-generated; fill only to keep an old record's number) — in the **Add patient sheet** (`features/patients/AddPatientSheet.tsx`) and the Edit patient modal. **Add patient is its own sheet, never part of the visit form:** Log visit's search shows "+ New patient" (and opens it by itself with the name and phone when an appointment for someone not on file sends `prefillName`/`prefillPhone`); saving closes the sheet and selects the patient in place, exactly like picking an existing one, so a half-filled patient form can never sit beside a visit form (that used to end in "Choose a patient first" at Save). The Patients page has **+ Add patient**, which saves and stays on the list with the new patient searched for (each row already offers Log visit and Book; "Save and start visit" was removed on purpose, a better way is to be worked out). Look-alikes must be answered ("Use this patient" / "Different person") before saving, and closing after typing asks "Discard this new patient?". Search matches the alternate phone too.
    - **App header & Layout container**: `Shell` wraps the header and main content in `max-w-7xl` (`1280px`, widened from `max-w-6xl` to provide horizontal breathing room for multi-column tables on desktop without awkward horizontal scrolling, while keeping edge-to-edge compact density on iPad Mini landscape); TheraNet mark on the left (`BrandMark`, icon on mobile, wordmark from `desktop:`, links to Workspace) — the product; nav in the middle (`Workspace`, `Schedule`, `Ledger`, `Reports`, labels from `tab:`/`desktop:`, leaving room for upcoming HEP/Assessment/Attendance/HR views); on the right cluster: first the **clinic badge** (`ClinicSwitcher`: clinic's uploaded logo or 2-letter `initialsFor` badge on mobile & iPad portrait `< desktop:`, adding the clinic's first word on desktop & iPad landscape `desktop:`; a dropdown with a caret at all widths for anyone with several clinics and for an admin with one, a static badge otherwise — `Add another clinic` is in this dropdown, for admins only), then the **universal Place switcher** (`DepartmentSwitch`: one place that is OP shows nothing, one place that is not OP (e.g. a home-only clinic) shows a plain non-interactive badge, and a switch appears only with 2+ places; 2 places on wide desktop uses the 1-click segmented toggle while mobile uses a compact dropdown; when 3 places are enabled — OP, Home, IP — it shifts to the compact `OP ▾` / `Home ▾` / `IP ▾` dropdown on all viewports listing `Outpatient (OP)` / `Home care` / `Inpatient (IP)` to conserve header room for upcoming modules and separate clinic identity from the user avatar), then `NotificationBell` + `SyncBadge` (quiet green dot when synced, expanding on offline/syncing/pending/failed; below `desktop:` the bell and badge share one fixed-width slot (when the role has a bell), so while the badge shows a message it overlays the bell, which goes invisible but keeps its space, and no other header item moves; the TheraNet logo shows on every phone of 340px or more), and the **account menu trigger** (`AccountMenu`: initials avatar alone below `desktop:` (never a cut-off name), full `Name` over `Role` (`shrink-0`, truncated) from `wide:` (a third breakpoint, `--breakpoint-wide: 80rem` in `src/index.css`, added 2026-12-18 so the header fits an iPad in landscape; between `desktop:` and `wide:` the avatar stands alone and the HEP "Coming soon" pill is hidden), housing five blocks, the same on every device (bottom sheet on phones, dropdown from `sm:`): the header (photo, name, role), a **clock line** for anyone who clocks in themselves (see Attendance round 1), `My account` (profile, signature, password and, for a therapist on a plan with `teamPay`, payslips), `Clinic settings` for admins with the setup bar and a small **Reopen** pill while setup is unfinished, a **tile strip** (`Hours`: opens the working-hours sheet, with its "updated" dot; `Leave`: `/my-leave`, for a therapist or support-staff record with HR on; `Ask for leave for…`: the shared desk login with HR on; no strip when the login has none) and a footer of pills (`Help`, `Alert settings` (the push switches; the bell in the header is the inbox), `Install` when offered, `Sign out`, `Refresh app`) over the version line). No date in the header (Workspace shows it). Per-row care location pills are context-aware: omitted in department-filtered lists (`WorkspacePage`, `LedgerPage`) where the active department badge already frames the view, and shown only in mixed lifetime timelines (`PatientProfilePage`).
    - **TheraNet branding**: `src/components/BrandMark.tsx` — `BrandMark` (header, account menu footer "TheraNet · v{version}" from `__APP_VERSION__`, defined in `vite.config.ts` from package.json), `AppLoading` (full-screen loading / "Preparing…" in `Shell`), `PoweredBy` ("Powered by TheraNet" under the public booking and feedback forms). Sign-in/reset use `AuthBrandHeader`, which renders `BrandMark`. The clinic's own logo appears only in the clinic pill, on the public forms' header and on printed documents.
    - **Public form** (`BookingFormPage.tsx` + `src/domain/publicBookingDays.ts`): dates more than 90 days out aren't offered (availability is only fetched that far), and a failed availability fetch no longer blocks the whole form. A start time is hidden when it overlaps the preferred therapist's bookings for their full length; with no preference, only when every therapist is busy (`isPublicSlotTaken`). Past times today are hidden. Only the server's own refusal (`BookingClosedError`) says the page is closed; any other failure shows "Couldn't load the booking page" with **Try again**.
      - **Clinician availability**: availability under "Anyone available" is computed across *bookable* clinicians (`list_booking_therapists`). Clinicians with default clinic hours (null working hours) are treated as working clinic hours, fixing false "off" statuses when custom-hours clinicians are off.
      - **Today closing & waitlist**: once the last bookable time or clinic closing time has passed, today is marked unavailable. Waitlist submissions for an ended day are blocked, while fully booked future days or a day with remaining time keep the waitlist option intact.
      - **Clinic timezone**: today and current time are evaluated in `Asia/Kolkata` (`clinicNow()`) rather than the local device clock.
      - **Validation & accessibility**: client-side phone validation (+91 requires 10 digits; international requires 6–15 digits; custom code requires leading '+' and 8–15 digits) and RFC-compliant optional email validation. Touch targets meet `min-h-11` on mobile, calendar cells have descriptive `aria-label`s with availability states, and errors link to form fields via `aria-invalid` / `aria-describedby` with autofocus on the first error.
      - **Book another**: confirmation screen provides a complete reset for booking additional appointments while preserving the country code.
    - **Public form** (`BookingFormPage.tsx`): dates more than 90 days out aren't offered (availability is only fetched that far), and a failed availability fetch no longer blocks the whole form. A start time is hidden when it overlaps the preferred therapist's bookings for their full length; with no preference, only when every therapist is busy (`isPublicSlotTaken`). Past times today are hidden.
    - **History**: `HistorySurface` — search by name/phone, status and therapist filters (therapist filter hidden for therapist logins), 30-day paging; rows open the same details panel.
  - **Workspace "Expected today"** — a new section (not a replacement of
    anything, per the point above), sourced from
    `dashboardService.todayAppointments`, scoped the same way "Seen
    today" already is (clinic-wide for admin/front_desk, own-therapist
    otherwise). Row actions: "Mark arrived" (any clinic member, matching
    the RPC's own membership check), "No-show"/"Cancel"
    (admin/front_desk only), "Create visit" (once `visit_id` is still
    unset). Reschedule is deliberately Schedule-only, not offered inline
    on Workspace — a more deliberate action than a single click, better
    suited to the dedicated management surface. The Schedule's History table carries the same "Create visit" condition (found
    missing in review — an appointment manually marked arrived without a
    visit yet had no way back to New Visit once it wasn't "today" anymore
    and had dropped off Workspace's list; History's table has no
    date-scoping, so it's the recovery path for that case). A second banner
    surfaces the pending-booking-request count for admin/front_desk, linking to
    `/schedule?view=requests`.
  - **Settings** gained a booking-link field in the same Patient
    communications section (client-validated lowercase-alphanumeric-plus-
    hyphens pattern; the DB only enforces uniqueness) with a "Copy link"
    button, alongside the existing module toggle and Google review URL.
  - **`message_log` gets its first writer via the Phase 9 wiring below** —
    every send action, `shareTherapistNotify` included as of the
    `therapists.phone` addition below, now goes through the Business API
    path first (when a recipient phone number is known), and a successful
    send there writes a `message_log` row server-side. Until a clinic
    actually configures the Business API and has an approved template,
    every send still falls through to the share sheet — which still
    doesn't log anything, same gap as before.
  - **A "Book" action on each Patients-list row** (`BookAppointmentDialog.tsx`)
    — same `create_appointment_staff` RPC as the Bookings tab's own "New
    booking" card, reachable straight from a patient's row instead of a
    detour through Requests. Pre-fills name/phone from the patient record
    (phone stays editable — some patients predate having one on file) and
    defaults Therapist to whoever ran their last visit, since "book with
    the same therapist" is the common case. Gated on
    admin-or-front_desk (`canBook` in
    `PatientsPage.tsx`) — the RPC itself rejects any other role, so the
    role check isn't optional the way the comms-flag check is; a plain
    therapist never sees the button at all, same as Requests → Bookings'
    own gate.
  - **Optional `patient_id` linking at booking/confirm time** — both
    `create_appointment_staff` and `confirm_appointment_request` grew a
    trailing `p_patient_id uuid default null` parameter (drop+create, not
    `create or replace` — see §3c), used at exactly the two entry points
    where identity is already unambiguous, without relaxing the documented
    "`appointments.patient_id` stays null until arrival" rule for every
    other path (a public form submission or a hand-typed name still
    carries real duplicate-name risk, so it still waits for Log visit's
    own search-or-create typeahead):
    - The Patients-list "Book" action above always passes it —
      `BookAppointmentDialog` opens from an already-clicked patient row,
      so there's no name to match and no ambiguity to defer.
    - The Bookings tab's Confirm mini-form (`SchedulePage.tsx`) grew a
      third, optional field alongside Scheduled-for/Therapist: a
      `SearchableSelect` "Link to existing patient · optional" picker
      (options built from `repos.patients.list`, broadened from
      admin-only to admin-or-front_desk for this). Left blank — the
      default — it's exactly today's behavior, identity resolves later.
      Staff only fill it in when they explicitly recognize the requester
      (by the name/phone already shown on the request card) as someone
      already on file; nothing else on the form depends on it.
    Both RPCs check the passed id belongs to the same clinic before
    trusting it. `bookingService.confirmAppointmentRequest` and
    `.createAppointmentStaff` both take the new id as a trailing optional
    parameter, defaulting to `null`, so every existing call site is
    unaffected.
  - **Every "Create visit" link now passes `patientId` through when the
    appointment already has one** (Workspace's "Expected today", both
    mobile card and desktop table, plus Requests → Bookings' Appointments
    table) — found in review right after the two entry points above
    shipped: `NewVisitPage.tsx`'s `?patientId=…` search param already
    pre-selects that exact patient (`repos.patients.get`, skipping the
    typeahead entirely — the same fast path Patient Profile's own "New
    visit" button and the repeat-visit flow use), but every "Create
    visit" `Link` still only passed `prefillName`/`prefillPhone`, on a
    now-stale assumption (a comment on the desktop-table one said so
    outright) that `patientId` is only ever set alongside `visitId`. Once
    the Book/Confirm-picker linking above could set it earlier, that
    assumption broke: a patient already linked at booking time would hit
    "Create visit" and land in the create-new-patient form instead of
    being recognized, risking a duplicate patient record for someone
    already correctly identified.
  - **`NewVisitPage.tsx`'s Condition/Treatments fields collapse behind a
    "+ Add condition / treatments (optional)" disclosure for front_desk
    only** — reception usually doesn't know either at log time (that's
    the therapist's own read of the patient after seeing them, not
    something a booking or walk-in carries), so their path is Patient →
    Therapist → Service → Payment, the four things they always have,
    without two clinical fields sitting in the middle of it. Still one
    click away, and admin/therapist never see it collapsed — this is a
    front_desk-only default, not a permission: the fields were never
    access-gated, only de-prioritized in the one role that usually can't
    fill them in yet. **Auto-expands the moment either field gets a
    non-empty value from anywhere else** — "Repeat last visit" and the
    `?patientId=` prefill (a patient's own `primaryCondition`) both set
    `condition` programmatically, and without this a value could sit
    filled in behind the still-collapsed button and get submitted without
    front desk ever seeing it (found in review, not the shipped behavior).
- **WhatsApp Business Cloud API — wired, pending real templates (Phase 9)**
  — built ahead of the clinic actually having Meta credentials, so that
  turning real sending on is a config step, not a code change.
  - **`clinic_whatsapp_config`** — `phone_number_id`, `access_token`
    (a real Meta secret), `enabled`. Carries **no SELECT policy for any
    client role at all** (RLS enabled, zero policies) — only
    `service_role`, used exclusively inside the Edge Function below,
    can ever read it. Two RPCs give the client everything it legitimately
    needs without exposing the token: `set_whatsapp_config(...)`
    (admin-only write; a `null` access token argument leaves the stored
    one untouched, so re-saving the phone number ID or flipping `enabled`
    doesn't force re-entering the secret) and
    `get_whatsapp_config_status(...)` (admin-only read of `enabled` /
    `phone_number_id` / `has_token: boolean` — never the token itself).
  - **`supabase/functions/send-whatsapp-template/index.ts`** — the one
    place in the app that would ever call Meta's Graph API
    (`https://graph.facebook.com/v20.0/{phone_number_id}/messages`),
    structurally mirroring `invite-therapist/index.ts` (JWT-verified
    caller, a `clinic_members` membership check, a service-role client
    for the privileged read). Template-shaped from the start — the
    caller supplies `templateName`/`languageCode`/`bodyParams`, never
    freeform text — because Meta requires an approved template for any
    business-initiated message outside a 24h customer-service window;
    this function has no opinion on what a given clinic's approved
    template actually says. Returns `{ configured: false }` (not an
    error) when the clinic has no config row or hasn't enabled it. On a
    successful send, writes a `message_log` row (`channel:
    'wa_business_api'`) — see the note above.
  - **Settings** gained a collapsed-by-default "WhatsApp Business API
    (advanced)" sub-block in the Patient communications section
    (`WhatsAppBusinessSubsection` in `SettingsPage.tsx`) — enable toggle,
    phone number ID, and a password-type access-token field that's never
    re-populated with the real value, only a "Connected ✓" / "Not
    connected" status line. Its own small save/status state, not part of
    the section's shared `useClinicSectionForm` dirty-tracking — this is
    a separate table with write-only semantics, not a few more `Clinic`
    columns.
  - **`src/lib/whatsappSend.ts`'s `sendWhatsAppMessage()`** is now the one
    place any send action decides *how* to send: try
    `whatsappBusinessService.sendViaBusinessApi()` first when a recipient
    phone number is known, and fall back to the existing
    `shareTextViaWhatsApp` share sheet whenever the clinic hasn't
    configured it, there's no phone number, Meta rejects the send (e.g. an
    unrecognized template name), or the request fails outright — so
    turning this on for real is purely a Settings config change plus a
    template-name/param swap in `WHATSAPP_TEMPLATES`, not a code change.
    All seven patient/staff-facing send actions (`askForFeedback`,
    `resend`, `askForGoogleReview`, `sendStalePackageReminder`,
    `sendReturnReminder`, `shareBookingConfirmation`,
    `shareTherapistNotify`) go through it, reading the recipient's phone
    off `Patient.phone` (added to `VisitCardData` as `patientPhone`,
    `OpenPackageRow` as `phone`, and threaded through `NewVisitPage`'s
    post-save state and `SchedulePage`'s `justConfirmed` state to reach the
    call sites) or, for `shareTherapistNotify`, off the new
    `therapists.phone` column (nullable text; `RosterCard`'s edit form in
    Settings, next to Registration no. — absent still means share-sheet-
    only for that therapist, exactly like every other action falls back
    when its recipient's phone is unknown).
  - **Template names are hardcoded placeholders** (`WHATSAPP_TEMPLATES` in
    `whatsappSend.ts`, e.g. `'feedback_request_v1'`) — Meta assigns the
    real name when a clinic's own template is approved, and it has no
    relationship to this string; an unrecognized name is exactly what
    makes Meta return `{ configured: true, success: false }`, which this
    wrapper treats the same as "not configured" and falls back to the
    share sheet. Swap these for the clinic's actual approved template
    names (and adjust `bodyParams` ordering to match that template's own
    `{{1}}`, `{{2}}`, ... variables) once real ones exist — there's no way
    to know a template's variable shape in advance, so `bodyParams` here
    is a best-effort guess at "the same information the share-sheet text
    already sends," in the same order.
  - **Phone numbers are normalized, not validated** —
    `normalizePhoneForWhatsApp()` in `whatsappSend.ts` strips non-digits
    and prepends `91` to a bare 10-digit number (this app's phone fields
    are free text with no format enforced, and a 10-digit local number is
    what staff overwhelmingly type); anything else passes through as-is
    and Meta's own validation is the real backstop.
- **Trends review print** (`/insights/trends-print?period=&year=&month=`, linked from
  Reports → Trends as "Print / PDF review") — **internal team review** handout,
  **not** the official **Monthly statement** (`/insights/print`, per-therapist
  Bill/BM/TDS/split for hospitals/partners/therapists). Carries the same
  `period` window as the on-screen trend bar, a focus-month KPI snapshot,
  `RevenueTrendPanel`, therapist dual-bar + `TherapistComparisonTable` when
  enabled, and live retention lists. **No** `MonthlyReportTable`, **no**
  conditions (deferred — free-text condition field would not produce a useful
  pie). `/insights/performance-print` redirects here. Same admin/front_desk gate
  as Reports.
  - **Clinic totals** — `reportService.monthly` for the focus month (revenue +
    visits vs prior month).
  - **Per-therapist breakdown** — dual-bar + comparison table for the focus
    month only (retention % + packages via `repeatVisits` / `monthlyNewCounts`).
  - **Retention follow-ups** — live `singleVisitPatients` and stale
    `openPackages`, labeled as-of today, not historical to the focus month.
- **Trends dashboard's "at a glance" KPI strip gained a Visits card** —
  `ReportsOverviewPage.tsx`'s `KpiCard` strip already had month-over-month
  trend badges on Revenue, Repeat visits, New patients, and Packages
  (`pctChange` against the `revenueTrend` array's last two entries, no
  extra query); raw visit count — "are we busier or quieter," not a
  rate/quality metric like everything else in the strip — was the one gap.
  `visitsThisMonth`/`visitsLastMonth` reuse the same already-fetched
  `trend` array the Revenue card reads from. Grid went from 5 to 6 cards,
  and its breakpoint moved from `lg:grid-cols-6` (1024px) to
  `xl:grid-cols-6` (1280px) — six cards at the narrower width squeezed the
  Revenue card's longest value ("₹1,84,500 ▲ 12%") into wrapping past its
  own card edge; `sm:grid-cols-3` already covers every width from 640px up
  with two comfortable rows of three in the gap between.

---

### 9b. Account menu (personal settings, every role)

Everything about the signed-in person lives in the header avatar menu, separate from the clinic-wide, admin-only Settings page. A bottom sheet on phones, a dropdown from `sm:` up.
- **My account** (sheet): *Profile* (display name for everyone; for a linked therapist also name on invoices, registration no., phone, photo (a chosen picture is placed in the circle first: drag, pinch or slide to zoom, `PhotoCropDialog`, saved as a square JPEG of at most 512 px on white; it shows "Saving…" until uploaded; the same on a person's page in Team); email read-only) and *Security* (change/set password, sign out of other devices via `auth.signOut({ scope: 'others' })`).
- A therapist's photo also shows on the attendance, leave, approvals and shift lists (`PersonAvatar`, ringed in their schedule colour) and on the Schedule (therapist list and column headings, not the narrow phone columns). Without a photo, or when it cannot load, the initials or colour dot show as before. Support staff have no photo.
- **My hours**: a linked therapist's `ShiftRequestSheet`: their week, Monday to Sunday, with the shift name and times of each day, the hours a week, who changed it last, a pending request, a declined one with the admin's note, and `BreakPlacementControl` ("Lunch starts at", at once, no approval; the gap of a split shift is not a lunch and is not offered). **Ask for a change** opens the same `WeekEditor` the clinic uses on their current week, lists what they are asking for, says how many of their own bookings fall in the time they want off, and takes a reason (`note`). `planRequest` sends it as one shift type with its days when only one type changes, else as the whole week in Custom times (said on the sheet), since a request row holds one or the other. The account menu row displays a one-line subtitle (`useMySchedule`: effective hours summary or "Request pending") and an "Updated" dot until opened (tracked via device `localStorage` `myHoursSeen:<therapistId>`). A therapist can no longer write `working_hours` directly; see **Shift-based scheduling**.
- **Notifications**: this device's push switch, a **"Which alerts do you want?"** list of switches for the alerts that apply to the person (booking requests for admin / front desk, changes to my appointments for anyone linked to a therapist profile, low-rated feedback for admin; on by default, per clinic, all devices; stored in `user_push_preferences`) and, for a linked therapist, "Email me appointment updates".
- **Settings**: admins only. Install app and Help & feedback for everyone.
- The avatar shows the linked therapist's photo, otherwise initials.

### 10. Push Notifications

Web Push alerts reach staff and therapists when the app is closed. Opt-in per device from the account menu → Notifications, available to every role (not the admin-only Settings page).

- **Therapist:** confirmed, rescheduled, or cancelled appointment on their own schedule.
- **Admin and front desk:** every new public booking request for the clinic.
- **Admin only:** 1–2 star feedback responses.
- **Admins and managers:** a leave request waiting for a decision. **Anyone with a login:** their own leave approved, not approved or cancelled (switch: "Leave requests and replies", category `leave`; never carries the type or reason).
- **Content rule:** therapist and feedback payloads carry no patient data (time only, or fixed text). Booking-request payloads carry the patient's name, preferred date, and the chosen slot time (`H:MM AM/PM`), since the staff member chose to see these on the lock screen. The slot is validated server-side and dropped if it isn't a slot label; the name is capped at 60 characters with control characters removed.
- **Shared devices:** signing out removes this browser's subscription, so the next login doesn't receive the previous user's alerts. A single browser subscription can only ever belong to one user, so `register_push_subscription` intentionally reassigns it to whoever enables push most recently on that device — correct for a kiosk, but it used to leave the *previous* user's Settings screen claiming "On for this device" even though their alerts had silently stopped. `pushState()` (`src/features/notifications/pushSubscription.ts`) now also checks that the server-side `push_subscriptions` row for this device's endpoint still belongs to the signed-in user (RLS scopes the check to their own rows) before reporting "on", so a bumped-off user correctly sees the enable prompt again instead of a stale "on" status.
- **Turning it on right after opening the app or a deploy:** a service-worker registration exists before its worker is *active*, and the browser refuses `pushManager.subscribe` until it is (raw error: "no active service worker"). `enablePushForThisDevice` therefore waits for an active worker (`whenWorkerActive`, up to 10 s) and otherwise says "Still getting ready. Try again in a few seconds."
- **iOS:** push works only after the app is added to the Home Screen; Settings shows an install prompt instead of the enable button until then.
- **Delivery:** triggers on `appointments`, `appointment_requests`, and `feedback_responses` call the `send-push` edge function asynchronously via `pg_net`. Recipients are resolved at send time from clinic membership. Subscriptions returning 404 or 410 are removed.

### 11. Home Exercise Programs (HEP)

Therapists prescribe a home exercise program, hand it to the patient (link and PIN, WhatsApp, print) and watch adherence. The 2026-11-14 redesign set the Library, exercise form, picker, program sheet and Programs list as described here. The base tables and RPCs are documented under "Home Exercise Program (HEP) Tables" in Database Schema (source `supabase/migrations/20261113200000_hep_module.sql`); this section records the redesign and what it added. **Clinic beta gate:** `hepAvailableForClinic` (`src/domain/hep.ts`) restricts HEP (`canUseExercises`) to clinics with **early access** (`clinics.early_access`; section "Early access") while mobile layout and starter-library refinements are finished; all other clinics see the HEP tab disabled with a **Coming soon** badge (`Shell.tsx`, `MorePage.tsx`) and are redirected from `/hep`.

**Exercise types and session order.** Exercises have six types plus Other, in this order (`EXERCISE_TYPES`): Mobility, Stretching, Activation, Strengthening, Balance, Functional (the six main types, `isMainType`), and `other`. `SESSION_ORDER` (in `src/domain/hep.ts`) is the one order every list, print and patient view follows: warm-up, the six main types, Other, cool-down. **Warm-up and Cool-down are program blocks, not exercise types**: they are stored on `program_items.phase` (and template items) as `warm_up` / `cool_down`. A legacy exercise whose own `phase` is `warm_up` or `cool_down` still opens, shows a Warm-up/Cool-down pill and saves untouched. Each type has a tone colour (`EXERCISE_TYPE_TONE`, a dot) and a plain-language definition (`EXERCISE_TYPE_DEFINITIONS`). **Multi-select types (`also_phases`):** Exercises keep one primary `phase` (drives section grouping and default dosage) and an optional `exercises.also_phases text[]` (`alsoPhases?: ExercisePhase[]`, migration `20261118100000_hep_exercise_also_phases.sql`, 28-arg `save_exercise(..., p_also_phases)`) so Library/Picker filters (`exerciseInPhase`, `facetCounts`) match any secondary type too; `TypeTag` displays secondary types alongside the primary dot.

**Position (staff-only filter).** `exercises.positions` holds zero or more of Standing, Sitting, Supine, Prone, Side-lying, Quadruped, Kneeling (`HEP_POSITIONS`). It is a Library filter and search term only and is never shown to patients. Not required to save an exercise. Starter-set exercises carry positions.

**Library tab (labelled "My exercises" in the tab bar; the `library` key and `?tab=library` are unchanged).** One flat list (no group headings). One filter component: a left rail at container width >= 760px, wrapping chip rows below that. Filters: Region, Type (tone dots), Position, Equipment (menu), each with counts that follow the other active filters; removable chips plus "Clear all". Sort select (`sortLibrary`), and a Grid/Table toggle remembered in localStorage (`hep-library-view`). List thumbnails (`listThumbKey`, `Thumb`) use `object-contain` on a bordered surface tile and serve the End position photo (explicit `"End"` caption, else the last still photo; falling back to `mediaKeys[0]` for single stills and keeping static `thumbKey` for GIFs), while `createThumbnailBlob` defaults to `HEP_THUMB_SIZE = 480` (`0.82` quality). The table (`LibraryTable`) drops columns under `@[820px]` of container width and moves facts under the name. The empty state offers the TheraNet Library (`StarterSetSheet`, titled "TheraNet Library"; table `starter_exercises`) or creating your own. **TheraNet Library curation (`20261118110000_hep_starter_library.sql`):** `starter_exercises` holds shared Starter items (merged with unshadowed `STARTER_EXERCISES` defaults in `starterLibraryService.ts`, or full `STARTER_EXERCISES` offline); `is_starter_curator` (`isStarterCuratorClinic`) checks `clinics.starter_curator` (`clinic.starterCurator`, platform-managed and write-protected by `clinics_protect_starter_curator`) so curator clinics can publish/update/remove saved exercises from `ExerciseForm` via `publish_starter_exercise` / `unpublish_starter_exercise` and `hep-media` `clone_to_starter` (`starter/exercises/{id}/...`, blocked when `hidePicturesInLists` is on). `StarterSetSheet` previews Starter thumbnails via `mint_starter_view_urls` and clones selected media into the receiving clinic (`clone_from_starter`). **Curating (`20261118130000_hep_library_curation.sql`):** publishing asks where the pictures come from (`PublishToLibraryDialog`: own photography, AI-generated, illustration or licensed; an optional note of up to 200 characters; a tick that the movements are shown correctly for AI pictures; and a tick that the clinic may share the pictures with all clinics). `publish_starter_exercise` stores `image_source` / `image_note` and refuses pictures without a source. In the Library's select mode a curator clinic also gets **Add to TheraNet Library** (`starterLibraryService.publishMany`: one exercise at a time; archived exercises and ones that hide pictures in lists are skipped with a reason and stay selected). Republishing an exercise that was removed from the library reuses its row (one row per clinic exercise); curator clinics can read their own removed rows. A **Coverage** toggle in the library sheet (curators only; `LibraryCoverage`, `coverageGrid` in `hepCoverage.ts`) shows exercises per body region and type, with how many have pictures, and shades empty cells. Adding from the library records where each copy came from (`record_exercise_origin`, table `exercise_origins`; built-in items are not recorded) and the exercise form shows "Copied from the TheraNet Library on {date}". On a capped plan the library sheet shows how many more exercises fit and stops ticking beyond it: every library import counts against the free-plan exercise limit (public-library imports will too), and the server enforces it. In the app the clinic's own tab is labelled "My exercises" (the `library` key and `?tab=library` are unchanged). `exercise_use_counts` counts program items per source exercise (not distinct programs); it drives the "Most used" sort and the Used (n×) column. **Select mode (Library tab only, `selectable` prop on `LibraryBrowser`; the picker has none).** A "Delete / archive" button beside Grid/Table shows a checkbox on each card/row and a sticky "Bulk actions" bar (`LibrarySelectionBar`): Select all shown, Print PDF / Sheet (standalone handout via `PrintSheet` without creating a patient program), Archive, Delete, Cancel (Escape also leaves). Delete checks `hepService.exerciseUsage` per exercise and, after a confirmation stating the split, deletes unused exercises and archives used ones (same rule as the exercise form), via `saveExercise(exerciseToSaveInput(...))` one at a time; failures stay selected. Online only.

**Exercise form** (`ExerciseForm`, `ExerciseFormSections`). A wide sheet with four folding cards: Exercise details, Media and instructions, Default dosage, Classification. Each card has a status dot (number, or a check once done) and, when folded, a one-line summary. A new exercise opens with only Exercise details open; an existing one opens fully folded. Opening one card folds the others; "Next: <title>" opens the next unfinished card. Folded bodies stay mounted (hidden) so picture object URLs are not revoked until the sheet closes. Region, primary Type, and `Additional types` (`alsoPhases`, multi-select) are pills (Other region... adds a custom region); Position is a pill group in Classification (also equipment, additional regions, alternative names). On desktop a sticky "Patient view" column shows the live phone preview (`ExercisePreviewPhone`); below desktop a header "Preview" button opens it in a dialog (via the optional `SheetDialog` `headerAction` prop). Cancel/Esc/backdrop on a changed form asks "Discard unsaved changes?". Footer: Cancel, Create progression (existing exercise only), Save; Archive/Delete/Restore stay at the bottom of the body. Save needs a name, a region, a valid dose and an allowed picture count (none, one GIF, or 1 to 4 photos — 1 photo shows the non-blocking hint "Two or more photos show the movement better.", via `20261116100000_hep_allow_single_photo.sql` + `hepMediaKeys.ts`); not a type and not Position. Copy: "Exercise name", "Photos or GIF", "Instructions", "Precautions" (shown to the patient as "Stop if: ..."), "Dosage type" (Repetitions / Repetitions with hold / Timed, `DOSE_KIND_LABELS`), "Frequency" (1x / 2x / 3x daily), Side "Not applicable".

**Picture consent and "Hide pictures in lists" (staff side).** Pelvic-floor pictures are no longer hidden automatically (`isSensitiveExercise` is gone); pictures show everywhere unless the exercise's own `hidePicturesInLists` is on. The flag hides list thumbnails only (Library, picker, program and template rows, the Home program tab's By exercise table, the patient checklist); the exercise's own page, staff preview or patient, always shows its pictures. In Media and instructions, with at least one picture, the form shows a consent checkbox ("I have consent from the person shown to use these pictures with patients." / "Recorded with your name and the date.") and the "Hide pictures in lists" switch (`SwitchRow`). Rule, mirroring the server: consent is needed only when a save introduces pictures (a new exercise, Create progression, or a different set of pictures from the saved one: added, removed-to-another-set or adjusted; reorder and captions do not count). Without the tick the save is refused in the form, Media opens and the box turns amber ("Tick consent to save these pictures, or remove them."). A tick covers the pictures present when it was made and clears if they change. Unchanged pictures with `pictureConsentAt` show "Consent recorded {date}" (clinic zone, `formatDateDM`) instead of a box; a legacy exercise with pictures and no consent opens with an unticked box and a gentle note and still saves untouched. `pictureConsent: true` is sent only when newly ticked; `hidePicturesInLists` is sent on every save (Archive/Restore/Delete resend it unchanged via `exerciseToSaveInput`). Thumbnails (`Thumb`, `useThumbUrls`, Library grid and table, picker packs, program/template rows) skip an exercise with the flag; program and template rows and the staff preview take it from the source exercise in the cache, and a sourced preview row holds its thumbnail back until the cache has loaded.

**Picker** (`ExercisePicker`, `PickerPacks`). Tabs: Exercises, Templates, and "{first name}'s earlier programs" (when opened for a patient; loaded with `since = clinicToday`, excluding the program being edited). An "In program" badge marks exercises already added (`disabledIds`); "Add all" adds the visible/ticked exercises, never duplicates and never ones already in the program. Each card has a small info button (`Details for {title}`) that opens a lightweight dialog with its first signed photo (via `useThumbUrls`, shown even when `hidePicturesInLists` is on), steps, default dose (`describeDose`), equipment, and an Add/Remove button without toggling the card. A single basket (side panel on desktop, bottom strip on phone) shows "About n more minutes per session". The title follows the target block: "Add exercises", "Add to the warm-up" or "Add to the cool-down". Template and earlier-program picks return meta (`templateId`, `suggestedTitle`) so the program keeps `sourceTemplateId` and fills a blank name only.

**Program sheet and template editor** (`ProgramSheet`, `TemplateEditor`, shared `ProgramItemsEditor`, `ProgramSettingsPanel`). Three blocks: Warm-up (optional, "Done first"), Main exercises (type sections in `SESSION_ORDER`, each with an "Optional" checkbox), Cool-down (optional, "Done last"). Each row stays compact on 360px phones (truncating title + `shrink-0` controls) with direct up/down buttons (`Move {title} up` / `down` within its section), a row menu (the app's vertical-dots `KebabMenu`, "More for {title}": Move to warm-up / main exercises / cool-down), plus a remove button. "Move to main exercises" restores the source exercise's type via `mainPhaseFor` (else Other). Pure helpers live in `hepItems.ts` (`programBlocks`, `moveToBlock`, `intoBlock`, `blockOf`). Tapping a row opens its dosage editor and (programs only) "Note to patient". Settings panel: Patient, Program name, Frequency, Duration, Start date, Review in ("No review"), Prescribed by, More settings (Session feedback, Completion target, Custom PIN); on desktop a side panel, below desktop a summary card with Edit/Done that starts open when no patient is chosen. "Preview as patient" (`ProgramPreviewDialog`) renders the same patient components, nothing is saved. Footer: Cancel, Preview as patient, Print sheet (`TemplateEditor` also offers `Print sheet` for standalone handouts without a patient or QR code), "Save and share" / "Save changes". New programs on the Starter plan show a "Starter plan - n of {limit} active programs" line using `hepService.countActivePrograms` and `TIER_LIMITS[tier].activePrograms` (hidden when enforcement is off, offline, or the count fails; the server still enforces the cap). The old "Start from" control and section collapse were removed. With no exercises the sheet shows quick starts (Add exercises, Start from a template, Repeat an earlier program). Templates tab: region chips with counts (derived from item regions), the whole card opens the editor, the card lists exercise names.

**Programs list** (`ProgramsTab`, `programRows.ts`, `DayStrip`, `HepPage`, `useClinicPrograms`, `hepSignals.ts`). `/hep` waits for `useExercises` to settle (`LoadingRows` while `undefined`) when no explicit `?tab=` is given so `Library` does not flicker before switching to `Programs` once the library has at least one exercise (explicit `?tab=` renders immediately). When the user can access HEP and is online, `HepPage` fetches clinic programs once (`useClinicPrograms`, refreshed on `reloadKey` and `hep:pain-reviewed`) and reuses that single load for both the `Programs` tab `attention` count pill (`countAttentionPrograms`, hidden when zero, errored, or offline) and `ProgramsTab`'s list (avoiding a duplicate `listClinicPrograms` fetch). `ProgramsTab` offers `+ New program` in its top row (opening `ProgramSheet` in new mode with patient search). Clicking "Open" or "Open Home program" opens `HomeProgramTab` in-place inside an xl `SheetDialog` (with a "Patient chart →" link in `headerAction`), refreshing the programs list when closed; tapping the patient's name still opens the full chart. `Shell` (`DesktopNav`) and `MorePage` show a small rust dot on the HEP item when any non-completed clinic program has an unreviewed high-pain signal (`useHepPainDot` via lightweight `hepService.listPainAlerts` / `hasClinicPainAlert` in a module-level shared store so `Shell` and `MorePage` share one query, refreshed on `hep:pain-reviewed`, window focus/visibility throttled to 60 s, and every 5 min while visible and online). Columns: Patient, Program, Today, Adherence, last 14 days (colour strip, `DayStrip`, same colours as the chart), Alerts, Last active, row action. Buckets/filters: Needs attention, Active, Ending this week (`ending` bucket, `ProgramRow.ending/days`), Recently ended, Archived (what used to be "Past"); My patients / All therapists. Adherence shows a muted % or "Not enough data". The row's primary action follows the first alert: a red alert with a patient phone shows Call (a `tel:` link built by `telHref` from `splitPhone` + `clinicCountryCode`), an amber alert shows Message, otherwise Open; an ended program keeps "Prescribe next". `PROGRAM_SELECT` joins `patients(name, phone)` and the bundle carries `patientPhone`. Hand-over dialog title is "Share with patient" and the PIN is behind "Show PIN". Mark-completed confirmation says the program moves to "Archived".

**Home program tab on the patient chart** (`HomeProgramTab`, with `ProgramCard`, `ProgramLinkLine`, `ProgramDays`, `ProgramTrend`, `ByExerciseTable`; pure helpers in `homeProgram.ts`). Top to bottom: (1) program chips, one per active or paused program ("{title} · active" / "· paused" / "· ended", the same status as the card's pill via `programStatusKey`; a rust dot on another program's chip when it has a pain report nobody has reviewed), an "Earlier (n)" chip that unfolds the earlier list, and "+ New program"; (2) alert banners: a red one for a waiting pain report (7+ not yet reviewed, from `buildProgramRow`) with **Call** (`telHref`, clinic country code) and **Mark reviewed** (`markPainReviewed`, marks it seen for everyone; the banner stays for this visit as "Reviewed ✓ just now"; on failure it goes back to waiting and shows the error; on success `notifyPainReviewed(patientId)` fires a window event so `useHomeProgramDot`, the red dot on the profile's Home program tab, reads again and clears; opening the tab no longer marks it by itself), and amber ones for check-in due / no activity / link not opened (Message patient) and ended (Extend, Mark completed, Prescribe next); (3) the program card: title, status pill, Edit program, Message patient, the ⋮ menu (Print sheet, Duplicate, Save as template, Extend, Pause/Resume, Mark completed, Prescribe next when ended or completed, Reset PIN…, Stop sharing / Start sharing again), one sub line ("{once/twice/3 times a day} · n exercises · about n min · completion target n% · prescribed by … · review in n days" from `checkinOn`, `reviewLabel`), a "Day N of M" progress bar with the date range (`programDateRange`, `formatDateDM`), and the patient link line ("Patient link on · opened today 09:10 · PIN set" in the clinic's zone; Copy link, Send on WhatsApp, Reset PIN…, Stop sharing); (4) stats: Today, Adherence, Streak, Last active, Pain · effort; (5) from `desktop:` two columns (stacked below): the Last 14 days strip (tap a day) with a legend and "Pain and effort after each session" (`trendChart` over `trendSeries`: rust pain and sky effort lines, each line's last point as a round HTML dot over the stretched SVG so a single report still shows, a screen-reader sentence such as "Pain went from 3 to 7 over the last 7 days.", or "No session feedback yet."), beside the chosen day (Today by default, session by session, with "Yesterday: 3 done, 1 skipped (Pain)" from `daySummary`); (6) By exercise, last 7 days, grouped Warm-up / Main exercises / Cool-down (`programBlocks`, empty groups hidden), a table from `tab:` and cards on phones: Exercise (picture only when the source exercise has one and "Hide pictures in lists" is off), Dose, Done ("n of 7 days", days with every session ticked), a 7-cell strip (completed / partly done / skipped / missed / to do / not due, dated tooltips) and flags "pain ×n", "felt hard ×n" (session checks) and "skipped ×n" (skip logs), all from `itemWeek`; the By section percentages sit under its heading; (7) "Earlier programs (n)", folded, each with its date range and adherence; tapping one shows it.

**Patient page (`/p/...`, public).** Timer band sits in flow under the picture (`HepTimerLayer`); `useHepTimer` runs one set and notifies completion on hold/timed runs (rest runs do not): completing a hold/timed set ticks the next set circle automatically, prompts rest between remaining sets (`"Set {n} of {sets} done..."`) and prompts `✓ Done` only on the final set. A sticky Start/Continue button; rows have a trailing ›; "All done" and "Skip" appear only when 2 or more exercises are still open (R9); on the sign-in screen an iPhone tip ("On iPhone, open this link in Safari so it remembers you. Links opened inside WhatsApp may forget.", `HepSignIn`). `HepChecklist` rows show a thumbnail only when the item has pictures and `hidePicturesInLists` is false (no letter tile when there is none: tick, name, dose, ›); there is no pelvic-floor auto-hiding on the patient page or in the program preview (the preview takes the flag from each row's source exercise). `vercel.json` sends `X-Robots-Tag: noindex` for `/p/(.*)`. Staff previews (`PatientPreview.tsx`: `PhoneFrame`, `ProgramPreviewDialog`, `ExercisePreviewPhone`, helpers in `patientPreview.ts`) reuse the real patient components with services stubbed; Start/Done are interactive but nothing is saved (an in-frame toast says so). "Today" in the preview is `clinicToday`.

**Patient portal tabs (`PublicHepPage`, `HepExercises`, `HepHome`, `HepTabBar`).** After sign-in the page has a header (clinic logo or initial, clinic name, 🔔 reminder, 📞 call) on both tabs and a bottom tab bar, Home first then Exercises (56px, active tab teal top border); the page opens on Home and the tab survives a program switch. **Home** (`HepHome`): "Hi {first name}" / "Here is where things stand."; a Today card (program title, "From {prescribedBy} · n exercises · once a day / twice a day / 3 times a day", Day N of M, "x of y done" with a bar, "Start my exercises" / "Continue my exercises" which opens the first unfinished exercise in the current session directly — or the Exercises tab when today is complete — plus a "See exercise list" button to open the checklist); This week (Mon to Sun of the clinic's week from the page's 14 days of logs, `weekStrip`: done / partly done / missed / to do / not due, today outlined); Next visit (`formatAppointmentWhen` in the clinic's zone, "With {therapist} · {clinic}", or Home visit / Ward visit); Your package ("{name}", "{left} of {total} left", bar, "Valid until {DD/MM/YY}"); Other programs (other active ones, Open switches the shown program) and folded "Earlier programs (n)" (title and date range); "Book a visit" (`/book/{bookingSlug}`, only when the slug is non-null) and "Call clinic" (`tel:` from `clinic.phone`). Each card shows only when it has data. **Verify once:** `get_public_hep` runs first (and the remembered-device token is made then); only after it succeeds does the page call `getPublicHome`, once per sign-in or reload, with the credential it already holds (device token if remembered, else the same PIN), never on refresh or program switch. If Home fails (any failure, `pin_needed` included, or the RPC missing) the tab shows only the Today card and nothing else changes. **Exercises**: the program title (a select when there are several), Day N and Today count, the checklist, the session check (`HepSessionCheck`: two 0–5 / 6–10 rows with a `text-sm text-slate-700` anchor directly under each row on phones and one 11-button strip from `sm:`), "Rate this session". **Exercise page** (`HepExerciseScreen`): the picture area only when the item has pictures (no title tile; tapping a photo opens a full-screen dark lightbox — contained inside the frame in preview — with `touch-action: pinch-zoom` (switching to `pan-x pan-y pinch-zoom` with scrollable 200% sizing when zoomed), double-tap 1×/2× zoom, trapped Tab focus across Close/Previous/Next, focus restore on close, Escape, and swipe/next navigation); Sets / Reps (or seconds) and Hold or Rest boxes (2 boxes when neither hold nor rest applies; screen readers get the dose in words); "Sets · tap each one when done" circles when sets > 1, held in memory in `HepExercises` by program item id and session for the current day (not logged, not saved; Undo resets them to 0 and timer completion skips auto-ticking if the patient already ticked a set during that run); then Start / Rest, the timer band, steps, therapist note, Stop if, Skip / ✓ Done · Next. **Program preview** (`ProgramPreviewDialog`) opens on the Exercises tab with the same tab bar; its Home is built from the program being edited (Today card only), with no Home RPC call. `ExercisePreviewPhone` shows the exercise page only.

**Schema changes (migration `20261114200000_hep_exercise_positions.sql`, applied live 2026-11-15).**
- `exercises.positions text[] not null default '{}'`, with `exercises_positions_check` (`positions <@` the seven allowed values).
- `save_exercise` gains a 25th parameter `p_positions text[] default '{}'` (the 24-argument overload is dropped so only one exists); positions are written on insert and update, `null` becomes `{}`. Grants: authenticated only.
- New RPC `exercise_use_counts(p_clinic_id uuid) returns table (exercise_id uuid, uses int)`: count of `program_items.source_exercise_id` per exercise for the clinic; security definer, guarded by `is_hep_staff`, so non-staff get no rows; authenticated only.
- `exerciseToSaveInput` always sends the exercise's current positions so Archive/Restore/Delete never wipe them.

**Schema changes (migration `20261115100000_hep_photo_consent_and_portal_home.sql`; APPLIED LIVE 2026-11-15; no India-only surface was added in this round).**
- `exercises.picture_consent_by uuid` (→ `auth.users`), `exercises.picture_consent_at timestamptz` (null = no consent recorded; rows from before keep their pictures), `exercises.hide_pictures_in_lists boolean not null default false`.
- `save_exercise` gains a 26th and 27th parameter, `p_picture_consent boolean default false` and `p_hide_pictures_in_lists boolean default false` (the 25-argument overload is dropped). Consent is needed only when a save brings in pictures: a new row with pictures (Create, Duplicate, progression) or an existing row whose `media_keys` change to a different non-empty set (compared as a set). Then `p_picture_consent` must be true, else it raises `Consent is needed for these pictures.`, and consent is recorded fresh (`picture_consent_by = auth.uid()`, `picture_consent_at = now()`; the old consent does not cover new pictures). Every other save (Restore, Archive, Delete, edits that keep the same pictures, including older pictured rows with no consent recorded) needs none and leaves the consent columns unchanged; a tick on unchanged pictures with none recorded still records it. A save that leaves `media_keys` empty clears both consent columns. `hide_pictures_in_lists` is written on every save, so `exerciseToSaveInput` sends it back unchanged (Archive/Restore/Delete keep it). Grants: authenticated only, `is_hep_staff` guard as before.
- `get_public_hep` (same signature, grants and payload) adds `hidePicturesInLists` to each item, from the item's source exercise (false when it has none).
- New `get_public_hep_home(p_token, p_pin, p_device default null) returns jsonb` for the patient Home tab: same `hep_rate_ok`, `hep_verify` (PIN or remembered phone, lockout) and `{ ok: false, reason, attemptsLeft }` failure shape as `get_public_hep`; anon + authenticated. Returns `{ ok, firstName` (first word of `patients.name`), `bookingSlug` (`clinics.booking_slug` only while `clinics.online_booking_enabled`, else null), `nextVisit: { at, therapistName` (first name, like `prescribedBy`), `location } | null` (earliest `appointments` row of this patient with `scheduled_at >= now()` and status confirmed or rescheduled), `package: { name, done, total, expiresOn } | null` (the newest open package from `visits`, the same rule as `groupOpenPackages` / `packageExpiresOn`: live sessions short of `package_total`, not past first live visit + `package_validity_days`; name from `service_catalog`; no prices), `programs: [{ id, title, status, startDate, durationDays, itemCount }] }` (active, paused and completed, newest first; `itemCount` counts items not removed). Client: `publicHepService.getPublicHome`.

**India-only surfaces:** none added by this redesign (no `₹`, GST, UPI, +91 or Asia/Kolkata assumptions; the Call link uses the clinic's country code via `splitPhone`).

## Application Architecture

### Directory Structure

```
src/domain/              Pure business logic (no framework imports)
                         Money, splits, fiscal year, clinical assessments
                         Unit-tested, fully offline-capable

src/repositories/        Data-access interfaces + Dexie implementations
                         UI reads/writes local only; sync handles remote

src/sync/                Outbox push / delta pull engine
                         Against Supabase realtime & storage

src/services/            Orchestration layer (no React imports)
                         Visit, invoice, report, patient, dashboard,
                         consultation-note, therapist, advance services

src/features/            UI pages and components (React + TanStack Router)
  ├── workspace/         WorkspacePage (Today, Recent, Open Packages, Pending)
  ├── visits/            LedgerPage at /ledger (Visits/Invoices/Daybook sub-tabs); DaybookPage; NewVisitPage
  ├── patients/          PatientsPage, PatientProfilePage, NoteEditorDispatch
  ├── reports/           ReportsPage at /insights (Trends + monthly statement +
                         performance report), MonthlyLedgerPrintPage,
                         MonthlyPerformancePickerPage, MonthlyPerformanceReportPage
  ├── settings/          SettingsPage at /settings; CreateClinicForm
  ├── invoices/          InvoicePrintPage
  ├── import/            Historical Excel visit import (preview + commit)
  ├── auth/              Login, reset-password
  ├── schedule/          SchedulePage at /schedule (Feedback tab, admin;
                         Bookings tab, admin + front_desk); scheduleSignals.ts
                         (the "new response" count + the front-desk Google-
                         review-eligibility hook, kept out of SchedulePage
                         itself so Workspace's eager bundle can read them
                         without pulling in the route-code-split page)
  ├── publicFeedback/    FeedbackFormPage at /f/$token (anonymous, no Shell)
  ├── publicBill/        SharedBillPage at /b/$token (anonymous, no Shell)
  ├── publicBooking/     BookingFormPage at /book/$clinicSlug (anonymous, no Shell)
  └── more/              Mobile-only overflow nav page

src/components/          Shared UI components — VisitCard (shared card/table
                         list), BodyChart, ScaleWidget, IssueInvoiceDialog,
                         TakePaymentDialog, RevenueShareEditor, UpiQrModal, SyncBadge,
                         BarChart/PieChart/IndexedTrendChart, MonthlyReportTable,
                         TherapistComparisonCard, SearchableSelect, ui.tsx
                         (shared primitives: Pill, buttons, table cells)

src/lib/                 Utilities (Supabase client, errors, image resize, db)

src/app/                 Shell, router, hooks (useClinicRole, usePermissions,
                         useVisitColumnPrefs, useWorkspaceScope)

supabase/                SQL migrations, RLS policies, RPCs, realtime
                         publications, seed data
```

### App Routes

| Route | Purpose | Access |
|-------|---------|--------|
| `/workspace` (default) | Today's work, recent history, open packages, pending items | All roles |
| `/visits/new` | Log visit entry | All roles (billing fields gated by `canBill`) |
| `/ledger` | Historical visit records, patients list, invoices & daybook, URL-addressable sub-tabs (`?tab=visits\|patients\|invoices\|daybook`) | All roles (Invoices/Daybook tabs require billing access) |
| `/patients` | Redirects to `/ledger?tab=patients` | All roles |
| `/patients/$patientId` | Individual patient profile, visit history, payments summary, clinical notes, and (where the viewer may see bills) an Invoices tab, `?view=invoices` (Back returns to `/ledger?tab=patients`) | All roles |
| `/patients/$patientId/notes/new`, `/patients/$patientId/notes/$noteId` | Core Assessment note editor (Initial/Follow-up); with `/notes/new-session` one page (`NoteEditorDispatch`), so the first save keeps the open editor | Therapists & admins (`canViewClinicalNotes`) |
| `/patients/$patientId/notes/$noteId/print` | Printable consultation note | Therapists & admins |
| `/insights` | Dashboard + monthly per-therapist statement (`?tab=monthly`) + monthly performance report picker (`?tab=performance`) | Admins & front_desk (monthly statement and performance report sub-views further gated admin-only, same `canViewPayouts` check) |
| `/insights/print` | Printable monthly ledger (portrait A4) | Admins & front_desk |
| `/insights/performance-print` | Printable monthly performance report — clinic totals, per-therapist chart + table, referral/condition mix, retention follow-ups (portrait A4) | Admins & front_desk |
| `/invoices/$invoiceId/print` | Printable Bill/Bill Cum Receipt (A4/A5) | Anyone who can reach the invoice |
| `/settings` | Clinic configuration, MRNO settings, billing mode, rate setup, feature toggles (in main header nav for admins) | Admins only |
| `/settings/import-visits` | Historical Excel visit import | Admins only |
| `/more` | Mobile-only overflow nav: Numbers (admin/front desk), Settings (admin) — icon rows. Booking requests aren't listed; the Schedule tab carries their badge and inbox | All roles |
| `/schedule` (`?tab=feedback\|bookings`, `?view=schedule\|requests\|history`, `?mode=day\|week`, `?date=`, `?therapist=`) | Clinic calendar (see Patient Communications → Schedule), booking requests, appointment history; Feedback tab | Calendar + History: all roles (therapists scoped to their own appointments). Requests: admins + front_desk. Feedback: admins only |
| `/reset-password` | Password reset | Unauthenticated |
| `/f/$token` | Public patient feedback form (Patient Communications, Phase 0) | Unauthenticated — token-scoped, no clinic membership |
| `/b/$token` | A patient's own bill, from the link sent on WhatsApp | Unauthenticated — token-scoped, 30 days |
| `/book/$clinicSlug` | Public booking request form (Patient Communications, Phase 5) | Unauthenticated — slug-scoped, no clinic membership |
| `/archive`, `/setup`, `/setup/import-visits`, `/invoices`, `/reports`, `/reports/print` | Legacy redirects for old bookmarks | All roles |

### Security hardening (edge functions and browser)

- **Internal hooks fail closed.** `send-push`, `send-agenda`, `notify-therapist` and the plan request path of `brevo-mailer` (database-triggered, `verify_jwt = false`) accept a call only with the `x-hook-secret` header equal to the `EDGE_HOOK_SECRET` function secret (`_shared/hookAuth.ts`). With no secret set every call is refused, so the secret (same value as the vault's `edge_hook_secret`) must exist before these functions are deployed.
- **`brevo-mailer` needs a signed-in user, or the database's hook secret** (plan requests only). The emails are written in `_shared/supportEmails.ts` and sent by `_shared/sendSupportEmail.ts` (three tries). Reply goes to the customer's **confirmed** address (`replyTo`), never to one the browser names; the clinic's name and phone are read as that person, so a clinic they are not in stays unnamed. For a signed-in user it verifies the login (`auth.getUser`), takes the sender's id and name from it, accepts only the `bug`/`feature`/`support` categories, and caps every field's length. `src/lib/errorReporting.ts` sends only a sanitised path (`sanitizeUrl`: no query/hash, tokens and ids replaced) and only while signed in; the message and stack go through `scrubText`, which removes phone numbers, emails, ids, tokens, dumped records and the values a database error quotes. It works by shape and cannot recognise a bare name, so never put patient details in an error message.
- **CORS.** Functions the browser calls (`invite-therapist`, `brevo-mailer`, `send-whatsapp-template`, `hep-media`) answer only the app's own origins (`_shared/cors.ts`, `applyCors`): the `ALLOWED_ORIGINS` secret (comma-separated exact origins) or, when unset, the production URL and localhost 5173/5174. Add a new domain or preview URL to the secret before using it, or the browser blocks its calls. Other origins get no `Access-Control-Allow-Origin`.
- **HTTP headers (`vercel.json`).** Every page gets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (camera, microphone and geolocation off) and HSTS, plus an **enforced** `Content-Security-Policy` (since 2026-12-24) that allows only the app, Google Fonts, Supabase (https and wss) and the R2 picture host. `/f/`, `/p/`, `/b/` and `/pay/` links also get `X-Robots-Tag: noindex, nofollow`; `/b/` also `Referrer-Policy: no-referrer`. The page has no inline script (the blank-page recovery code is `public/blank-recovery.js`); a new third-party host or inline script needs the policy updated, or the browser blocks it (test the built app with these headers: the dev server sends none).
- **CSV exports** (`src/domain/csv.ts`): every export cell goes through `csvQuoted`/`csvMinimal`, which prefix text starting with `=`, `+`, `-` or `@` with an apostrophe; numbers and numeric text are left alone.


---

## Database Schema

*Verified against the live schema (`information_schema.columns`), not
hand-maintained from memory — if this section and the actual database ever
disagree again, trust the database and fix this doc, not the other way
around.*

### Core Tables

#### `clinics`
```sql
id                          uuid PRIMARY KEY
name                        text NOT NULL
address, phone, email, gst_no, logo_path  text (NULLABLE)
tagline                   text (NULLABLE, max 60) — optional line under the clinic's name on its letterhead
partner_hospital_name, partner_hospital_logo_path  text (NULLABLE)
invoice_prefix              text NOT NULL (e.g., "BM") — the Clinic code (invoice half); made from the clinic name at sign-up
ip_invoice_prefix           text (NULLABLE) — custom prefix for IP invoices (e.g. "BMIP"); defaults to {invoicePrefix}IP
clinic_split_pct            numeric NOT NULL (default 75)  — it and tax_pct are 0 to 100: the Partner card clamps them and a check refuses anything else (20270208100000)
tax_pct                     numeric NOT NULL (default 10)
tds_basis                   text NOT NULL CHECK (IN 'gross_bill', 'bm_share')
fy_start_month              int NOT NULL (default 4 = April) — edited in Settings → General → Region and daily email
clinic_type                 text (NULLABLE) — 'individual' | 'multiple'. LEGACY: no longer read or edited anywhere (the Settings "Therapist Setup" select was removed); kept for old rows
has_partner                 boolean NOT NULL
billing_mode                text NOT NULL — legacy, maps to clinic_type+has_partner
enable_therapist_split      boolean (NULLABLE)
own_share_label, partner_share_label  text (NULLABLE) — default "BM"/"HV"
last_split_change_at        timestamptz (NULLABLE) — stamped whenever an
                             admin changes hasPartner/bmSplitPct/taxPct/
                             tdsBasis; Workspace shows a 14-day
                             "your split changed on X" banner off this
billing_enabled              boolean NOT NULL — legacy: no longer read or editable (billing is always on); server invoice checks still read it (all true)
partner_collects             boolean NOT NULL DEFAULT false — the partner collects patients' payments (only with has_partner)
default_payment_method       text NULL — LEGACY: no longer read or edited (the Settings default payment method was removed; screens start from partner-collects, else the device's last-used method, else UPI); kept for old rows
invoicing_access            text NOT NULL — 'everyone' | 'billing_staff'
invoice_policy              text NOT NULL DEFAULT 'on_request' — LEGACY: no longer read or edited (the "Bills after a visit" setting was removed); kept for old rows
clinical_docs_enabled       boolean NOT NULL DEFAULT true — new clinics start on (migration 20261025110000); existing clinics keep their value
note_reminders              text NOT NULL DEFAULT 'key' CHECK ('key','every') — which visits get a note reminder (migration 20270102100000; see "Which visits get a note reminder")
show_therapist_comparison   boolean NOT NULL — legacy, no longer read (the comparison shows by rule)
walk_in_mrno_prefix         text (NULLABLE, default 'W') — the Clinic code (Patient ID half); set from the clinic name at sign-up through the normal outbox push (the create RPC does not take it)
visit_column_prefs          jsonb (NULLABLE) — legacy, superseded by per-user
                             Dexie prefs (useVisitColumnPrefs); no client code
                             reads/writes this column today
upi_vpa, upi_payee_name, upi_qr_path  text (NULLABLE)
upi_qr_enabled               boolean (NULLABLE) — all four UPI fields are set in Settings → General → Payments ("UPI collection": show-QR switch, UPI ID, payee name, QR image), so every plan reaches them, Starter included; Billing & invoicing no longer holds them
signature_path               text (NULLABLE)
signatory_name              text (NULLABLE) — the clinic's authorised signatory, printed under the clinic signature image (and under the blank line when none is uploaded) on invoices, advance receipts and session logs. Clinical records (Assessments, notes) are signed by the treating therapist instead (see "Who a document names and who signs it"). Set in Settings → General → Clinic profile (migration `20261112100000_clinic_signatory_name.sql`)
registration_no             text (NULLABLE) — the clinic's own (establishment) registration number; printed per `registration_print` (migration `20261126100000_document_identity.sql`)
registration_print          text NOT NULL DEFAULT 'therapist' — CHECK in ('therapist', 'clinic', 'both'): which registration number every document prints — the therapist's own, the clinic's in its place, or the clinic's under the letterhead plus the therapist's in the signature block
invoice_signatory           text NOT NULL DEFAULT 'clinic' — CHECK in ('clinic', 'partners'): who signs bills and receipts. 'partners' = a bill whose single therapist is a clinic admin with their own signature carries that partner's signature; staff and shared bills keep the clinic signatory. Separate from `invoicing_access` (who may issue a bill)
refund_policy               text NOT NULL DEFAULT 'none' — CHECK in ('none', 'allowed', 'no_line'): the refund line bills print (`refundLine()` in `domain/refundPolicy.ts`): "All payments are final and non-refundable.", "Refunds are given at the clinic's discretion.", or nothing (the Terms heading goes too). Older bills print the current choice. Printing only: who may record a refund is unchanged (migration `20270216100000_refund_line_on_bills.sql`)
slot_duration_minutes        integer NOT NULL (default 30) — 15|30|45|60
start_step_minutes           smallint NULL — LEGACY, no longer read or shown: staff start times are always every 15 minutes (`START_STEP_MINUTES`). Kept so old rows and migrations stay valid; drop in a later cleanup.
timezone                     text NOT NULL DEFAULT 'Asia/Kolkata' — IANA zone for every server-sent time (emails, push, the agenda, the public booking page); a trigger rejects names Postgres does not know (migration `20261021100000_clinic_region.sql`)
default_country_code         text NOT NULL DEFAULT '+91' — `^\+[0-9]{1,4}$`; the code a phone number without one belongs to (`PhoneField`)
care_locations               text[] NOT NULL DEFAULT '{clinic}' — where the clinic sees patients: any of clinic, home, ward, never empty. Read through `clinicCareLocations` (`domain/careLocations.ts`). One location means no location choice anywhere; home and ward are off until a clinic turns them on (migration `20261106120000_care_locations.sql`)
place_splits                 jsonb (NULLABLE) — split rates that differ by place: `{ home?: Rule, ward?: Rule }`, `Rule` = `{mode:'same'}` | `{mode:'keep_all'}` (clinic keeps 100%, no tax) | `{mode:'own', clinicSplitPct, taxPct, tdsBasis}`. Null / absent = every place uses `clinic_split_pct` / `tax_pct` / `tds_basis`. OP always uses the clinic rates. Read through `splitRatesFor` (`domain/split.ts`) (migration `20261210100000_clinic_place_splits.sql`; apply BEFORE the app that saves the Partner card, because every save of that card writes the clinic row with this key)
currency_code                text NOT NULL DEFAULT 'INR' — INR, USD, GBP, EUR, AED, AUD, CAD or SGD. **Stored only**: no screen reads it yet (`clinicCurrencyCode` falls back to INR). Never change it per clinic by hand: a clinic set to GBP would still see rupees (migration `20261106110000_clinic_currency_tax.sql`)
tax_regime                  text NOT NULL DEFAULT 'GST_IN' — GST_IN, GENERIC_TAX or NO_TAX. **Stored only**, same rule (`clinicTaxRegime`, `isGstIndia`)
agenda_enabled               boolean NOT NULL DEFAULT true — the clinic sends the evening agenda email (migration `20261021130000_clinic_agenda_switch.sql`)
agenda_hour                  smallint NOT NULL DEFAULT 20 — 0-23, the clinic-local hour `send-agenda` mails tomorrow's appointments (migration `20261021120000_daily_agenda.sql`)
booking_start_hour, booking_end_hour  integer NOT NULL (default 9, 17) — the
                             Schedule grid and every slot picker (staff + public). The OUTER ENVELOPE:
                             when operating_hours is set a trigger derives these from it (earliest start
                             rounded down, latest end rounded up), so the two never drift
operating_hours              jsonb (NULLABLE) — the real open intervals per weekday for a clinic that closes in
                             the middle of the day (a lunch break, or morning + evening sessions): same shape as
                             therapists.working_hours, {"0".."6": [[startMinute, endMinute], ...]}, ≤ 4 per day,
                             in order, no overlaps (trigger clinics_apply_operating_hours validates it). NULL, or a
                             weekday with no entry = one block booking_start_hour..booking_end_hour (the old
                             behaviour). Weekly closed days and holidays are separate. get_booking_clinic_info
                             returns it as operatingHours. Migration 20261101200000_clinic_operating_hours.sql
staff_booking_buffer_hours   smallint NOT NULL (default 3, range 0–12) — hours
                             before opening and after closing staff may book in
                             BookSlotSheet; 0 disables outside-clinic booking
closed_weekdays              integer[] NOT NULL (default '{}') — 0 = Sunday;
                             weekly closed days (Settings → Online Booking)
wards                        text[] (NULLABLE) — preset wards/units for inpatient admissions (e.g. ICU, HDU, Neuro, Ortho, General); configured in Settings → Places of service (migration 20261110010000_inpatient_wards_and_billing.sql)
ip_billed_by_partner         boolean (NULLABLE, default false) — when true, partner hospital bills inpatients directly; TheraNet suppresses per-session collection and stay invoices, logging sessions and amounts for split tracking only
charges_patients             boolean NOT NULL DEFAULT true — "Do your patients pay you?" (onboarding screen 2). false = the hospital bills the patients or the service is free: services are saved at 0 and the setup guide counts prices as done. Existing clinics read true (migration `20261113100000_one_screen_onboarding_rpc.sql`)
onboarding_completed_at      timestamptz (NULLABLE) — set when admin finishes
                             the post–create-clinic wizard (wizard removed 2026-12-06; no longer read)
created_by, updated_by       uuid (FOREIGN KEY → auth.users.id, NULLABLE)
updated_at                  timestamptz NOT NULL
```

#### `clinic_members`
```sql
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
user_id         uuid NOT NULL (FOREIGN KEY → auth.users.id)
role            text NOT NULL CHECK (IN 'admin', 'therapist', 'front_desk')
departments     text[] (NULLABLE) — care locations this login sees ('clinic', 'home', 'ward'). NULL = all clinic departments (admins always see all). Migration 20261108140000_departments_access.sql
title           text (NULLABLE)
display_name    text (NULLABLE)
shared_desk     boolean NOT NULL DEFAULT false — the clinic's SHARED DESK login (an
                account, not a person; Team C1c, 20261218100000_team_shared_desk_and_desk_leave.sql).
                CHECK: only role = 'front_desk'. Set only by an admin through
                set_member_shared_desk(p_clinic, p_user, p_on), which refuses a login linked
                to a clinic_staff record or an active therapist row; the role guard trigger
                refuses a non-admin change and clears it when the role leaves front_desk.
                is_shared_desk(clinic) answers for the caller; list_clinic_members_with_email
                returns it. The reverse is refused too: triggers on clinic_staff and therapists
                (refuse_person_link_to_shared_desk, 20261218110000, fixed by 20261218120000)
                stop a record being newly linked to a shared desk login; an existing link
                (an old inactive therapist row) keeps syncing.
last_active_at  timestamptz (NULLABLE) — set by touch_last_active(p_clinic_id) RPC,
                called at most once per device per calendar day (Dexie db.meta
                throttle keyed by BOTH clinic and user id, so a staff member's
                ping on a shared/kiosk device never suppresses a second staff
                member's ping that same day). Team → People shows a plain
                "Active today" badge from it — no "N minutes ago" granularity,
                since a once-daily write can't honestly support that precision.
created_by, updated_by  uuid (NULLABLE)
updated_at      timestamptz NOT NULL
PRIMARY KEY (clinic_id, user_id)
```

#### `therapists`
```sql
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
name            text NOT NULL
active          boolean NOT NULL (default true)
care_locations  text[] (NULLABLE) — care locations this therapist works in ('clinic', 'home', 'ward'). NULL = all clinic departments. Migration 20261108140000_departments_access.sql
user_id         uuid (FOREIGN KEY → auth.users.id, NULLABLE) — linked login
photo_path      text (NULLABLE)
registration_no text (NULLABLE) — the therapist's council registration; printed per `clinics.registration_print`
qualification   text (NULLABLE) — printed after the name in a signature block ("MPT (Ortho)") (migration `20261126100000_document_identity.sql`)
designation     text (NULLABLE) — printed before the registration number ("Senior Physiotherapist"); blank prints "Physiotherapist"
signature_path  text (NULLABLE) — the therapist's own signature image in `clinic-assets`. Only the therapist can set it (the `guard_therapists_self_update` trigger refuses anyone else, admins included; an admin may clear it). Written only by `therapistSignatureService` straight to the server; the sync engine leaves it out of therapist upserts (like `working_hours`) so a stale local copy cannot write an old signature back
email_appointment_updates boolean NOT NULL DEFAULT true — when false, `notify-therapist` skips the new-booking / moved-booking email (push and the manual WhatsApp button are unaffected). The linked therapist sets it from account menu → Notifications.
email_daily_agenda boolean NOT NULL DEFAULT true — no longer read: the agenda is switched per clinic (`clinics.agenda_enabled`, migration `20261021130000_clinic_agenda_switch.sql`). Since `20261021120000_daily_agenda.sql` the DEFAULT of `email_appointment_updates` is false (new therapists get the agenda, not a mail per booking); existing rows keep their value
phone           text (NULLABLE) — lets `shareTherapistNotify` use the WhatsApp
joined_date     date (NULLABLE) — optional joining date for HR tenure / Phase 2a leave proration / Phase 3 utilisation clamping (HR Phase 1.5, migration `20261214100000_hr_phase1_5_staff_recurring_expenses_and_pay_defaults.sql`). Edited in `Team → People` (`TeamSection.tsx`); omitted from client payloads when unchanged for pre-migration safety.
                Business API instead of always falling back to the share sheet
profile_confirmed_at timestamptz (NULLABLE) — set when linked login finishes
                `/onboarding/profile`; NULL triggers profile onboarding
working_hours   jsonb (NULLABLE) — weekly hours: {"0"–"6": [[startMin, endMin], …]},
                gaps are breaks, a missing weekday is a day off, NULL = clinic
                booking hours. Admin/front desk can still write it directly
                via `set_therapist_working_hours` (a therapist can no longer
                write their own — see Shift-based scheduling below). The
                shift-template paths (`assign_shift`,
                `approve_shift_assignment` on a shift request,
                `set_break_placement`, `update_shift_template`'s cascade)
                derive this same JSON shape via `derive_working_hours()`;
                the custom-hours paths (`assign_custom_hours`,
                `approve_shift_assignment` on a custom-hours request) write
                the submitted `custom_hours` JSON verbatim, or NULL for
                "Clinic hours". Either way it stays the single source of
                truth every downstream consumer (TimeGrid, booking form,
                slot generation) already reads — those never needed to
                change. Always validated by `working_hours_valid`. CHECK
                therapists_working_hours_valid (NOT VALID: new writes only)
                guards the column too, and the sync push drops working_hours
                from therapist upserts so a stale local row can't revert it
                (`src/sync/engine.ts`). Client `workingIntervals` reads a
                malformed day as "not working" instead of throwing
created_by, updated_by  uuid (NULLABLE)
updated_at      timestamptz NOT NULL
```

#### Shift-based scheduling (`shift_templates`, `therapist_shift_assignments`)

Replaces a therapist's own direct editing of `working_hours` with an admin-controlled model: admin assigns (immediately) a reusable shift template or custom hours; a therapist can request a change (admin-approved) and self-service move their break's placement within an already-approved shift, no approval needed (moving a fixed-duration break never changes total capacity). Both tables are RPC-gated like `appointment_requests` — reads sync normally, no insert/update/delete RLS policy exists on either, every write goes through a `security definer` RPC. A single `derive_working_hours()` function builds the exact same JSON shape `therapists.working_hours` already held, so every downstream consumer (TimeGrid, the booking form, slot generation) needed zero changes.

```sql
-- shift_templates: clinic-defined, reusable envelopes (admin CRUD, Team → Hours).
id                          uuid PRIMARY KEY
clinic_id                   uuid NOT NULL (FOREIGN KEY → clinics.id)
name                        text NOT NULL
start_minute                integer NOT NULL
end_minute                  integer NOT NULL
break_duration_minutes      integer NOT NULL (default 0)
default_break_start_minute  integer (NULLABLE; required whenever break_duration_minutes > 0)
active                      boolean NOT NULL (default true) — deactivated, not deleted
created_at, updated_at      timestamptz NOT NULL

-- therapist_shift_assignments: one row per "which shift (or custom hours) +
-- which weekdays", request/approval history kept, not deleted.
id                  uuid PRIMARY KEY
clinic_id           uuid NOT NULL (FOREIGN KEY → clinics.id)
therapist_id        uuid NOT NULL (FOREIGN KEY → therapists.id)
shift_template_id   uuid (FOREIGN KEY → shift_templates.id, NULLABLE) — exactly one
                    of this or custom_hours is set
custom_hours        jsonb (NULLABLE) — same shape as therapists.working_hours;
                    replaces it wholesale on approval (unlike a shift
                    assignment, which merges by weekday). The JSON-null
                    literal 'null'::jsonb is a sentinel used only on a
                    *pending request* for "Clinic hours" (SQL NULL would
                    violate the exactly-one-of check); the client sees it
                    as `customHours === null` with `shiftTemplateId === null`
                    and labels it "Reset to clinic hours"
weekdays            integer[] (NULLABLE) — required iff shift_template_id is set;
                    NULL on the custom_hours path (weekdays live inside that JSON)
day_shifts          jsonb (NULLABLE) — custom_hours path only: the weekdays of a
                    mixed week that are on a shift type,
                    {"1": {"templateId", "breakStartMinute"}} (0 = Sunday).
                    custom_hours still holds the whole week's times. NULL = a
                    row saved before 20270207100000 or by an older app copy
                    (times only)
break_start_minute  integer (NULLABLE) — shift-template path only; NULL = the
                    template's own default_break_start_minute
status              text NOT NULL — 'pending' | 'approved' | 'declined' | 'superseded'
                    (superseded: another approved assignment claimed some/all
                    of this row's weekdays, or a custom-hours assignment
                    replaced it entirely — kept as history, not deleted)
note                text (NULLABLE)
decision_note       text (NULLABLE) — admin note recorded when declining a request;
                    decline RPC writes this without touching the therapist's request note
requested_by, decided_by  uuid (FOREIGN KEY → auth.users.id, NULLABLE)
decided_at          timestamptz (NULLABLE)
created_at, updated_at  timestamptz NOT NULL
```

RPCs (all `security definer`, revoked from `anon`): `create_shift_template`/`update_shift_template` (admin/front_desk; the latter cascades — re-derives `working_hours` for every `approved` assignment bound to the edited template, resetting a break placement to the template's new default if it no longer fits; since `20270207100000` also for the days on it in every mixed week, `day_shifts`, approved or still waiting), `assign_shift`/`assign_custom_hours` (admin/front_desk, immediate — the admin is already the approver; `assign_shift` takes an optional `p_replaces`, the approved shift row being edited, which is superseded whole so a day the admin unticked goes off, while a call without it only trims overlaps on the therapist's other rows; migration `20261104100000`), `request_shift_assignment`/`request_custom_hours` (`is_own_therapist` only, pending; a new request supersedes an existing unactioned one), `approve_shift_assignment`/`decline_shift_assignment` (**admin only** since migration `20261025100000`, widened to managers with HR on by `20261217140000` — front desk can still assign shifts directly but cannot review a therapist's request; the Schedule "N shift requests pending · Review" banner (opens Team with Approvals showing) and the shift requests in Approvals follow the same rule: admins, and managers with HR on; decline writes `decision_note` while leaving the therapist's `note` intact; approving a request for a shift type the therapist is already on **replaces every approved row of that type**, so a day left out of the request goes off, while rows of another type are only trimmed where they overlap, migration `20270206100000`), `set_break_placement` (`is_own_therapist` or admin/front_desk, immediate, only on an `approved` shift-template assignment — bounds re-validated against the template's current `start_minute`/`end_minute`/`break_duration_minutes` at call time, never cached). A newly-approved assignment's weekdays supersede any overlap on the therapist's other approved shift assignments (`supersede_overlapping_weekdays`); approving a custom-hours assignment supersedes every other approved assignment for that therapist (`supersede_all_assignments`), and assigning/approving a shift supersedes an approved custom-hours row (`apply_shift_hours` checks for one first; if found it is superseded and the shift's hours are derived from `'{}'` rather than merged into the old custom hours — safe because an approved custom-hours row can never coexist with an approved shift row) — custom hours and shift templates are mutually exclusive per therapist. **Days with no shift are days off:** otherwise `apply_shift_hours` builds `working_hours` from the therapist's remaining approved shift assignments only (`rebuild_working_hours_from_shifts`) plus the new shift, never from whatever was stored, so hours set before shifts existed can't linger on days an admin left out (migration `20261012100000`, which also rebuilt existing therapists once). The Team weekly-coverage grid mirrors the schedule: a day missing from stored hours reads as Off, and clinic default hours apply only when a therapist has no stored hours at all.

**"Clinic hours" (NULL working hours).** Clinic hours on every open day (`ShiftSheet`) sends `null`. `assign_custom_hours(therapist, null)` inserts no assignment row: it supersedes every approved assignment and sets `therapists.working_hours = NULL` directly, returning NULL (a therapist with zero approved assignments simply uses whatever `working_hours` is). `request_custom_hours(therapist, null)` stores the `'null'::jsonb` sentinel on the pending row; approving it does the same supersede-all + `working_hours = NULL`, never passing the sentinel to `apply_custom_hours`.

**Internal helpers are not callable by clients.** `derive_working_hours`, `supersede_overlapping_weekdays`, `supersede_all_assignments`, `apply_shift_hours`, `apply_custom_hours`, `rebuild_working_hours_from_shifts` have no authorization check of their own, so `execute` is revoked from `public`/`anon`/`authenticated`; the authorized `security definer` RPCs call them as the function owner. `set_break_placement` rejects a NULL break start (it would otherwise delete the break — a capacity increase with no approval).

**Sync.** Both tables carry a `before update` trigger (`set_shift_scheduling_updated_at()` — updated_at only; the shared `set_updated_at()` also writes `updated_by`/`created_by`, which these tables don't have), and every RPC UPDATE also sets `updated_at = now()`, so the sync engine's `updated_at > cursor` pull sees approve/decline/supersede changes. Client mirror: Dexie `version(22)` adds `shift_templates` (`id, clinicId, active`) and `therapist_shift_assignments` (`id, clinicId, therapistId, status, shiftTemplateId`), read-only sync like `appointment_requests`.

**UI.** Team → **Shifts** (`ShiftsTab.tsx`, a tab of its own with or without HR) has two parts, **Week** and **Shift types**. *Shift types* (`ShiftTemplatesSection`: one list, a row per type with its letter, hours a day, a bar drawn against the clinic's own day (`DayBars.tsx`), its times and "Used by …"/"Not used yet", "+ Add" and a tap on a row open one `SheetDialog`; the name goes through `nameCheck` — an exact match blocks, a hidden match offers "Make it active again", a near match only notes; the sheet (`TypeSheet`) is in the shift sheet's style: the shift drawn on the clinic's day as it is typed, 1. Name, 2. Times, then **What changes** for the people on it, an amber line for bookings left outside the new times (only the ones not outside already; the button then says "Save anyway"), and a line naming people whose mixed week keeps its own times; Make inactive / Make active below that (a line says anyone on the type keeps their hours), inactive types in a `HiddenItemsFooter` "Inactive (N)", "Delete this shift type" at the bottom of the sheet and refused while anyone is on it; the colours are eight `--shift-n-bg/-ink/-line` tokens in `index.css`, picked by the type's id and moved on when two types of a clinic would share one (`templatePalettes`), and the letters come from the name (`templateCodes`: M, E, or HA and HP when two start alike); the times are edited in `ShiftTimesEditor` as **One stretch** — start, end and an optional lunch — or **Split** — first and second session; `shiftDraft.ts` maps both to the same four fields, `start_minute` = session 1 start, `end_minute` = session 2 end, `default_break_start_minute` = session 1 end, `break_duration_minutes` = the gap, with no schema change; Split needs a gap of at least 2 hours and a One stretch lunch must be under 2 hours so the card's "SPLIT SHIFT" label (`formatShiftSummary`, break ≥ 120) always matches the mode it was edited in; a clinic with no templates is offered "Add suggested shifts" — Morning 8:00–4:30, Evening 12:30–9:00, Split 8:30–1:00 & 4:30–8:30 — once, except on a one-login plan).

*Week* (`ShiftWeekView.tsx`) is the usual week, everyone in one list: therapists, then support and front-desk staff (read only with HR, `useSupportStaff`). **By person:** on phones a line counting the therapists each day (amber "None"), then a strip of seven boxes per person with the shift type's letter and colour, or the times for Custom and clinic hours, and a key; from the tablet width (`tab:`, 744px) one table with names, times and weekly total. An amber line names the days no therapist works, and the morning or evening session nobody covers at a clinic that shuts at midday. **By day:** a bar per person along the day (`DayBars.tsx`), who is off, and the hours no therapist covers (`uncoveredTimes`; a break under 2 hours is lunch, not a gap). Leave and holidays are not shown there, and hours on a day the clinic is closed are not counted. A tap on a person opens the shift sheet; **Set for several** opens it for a group. A clinic with one active therapist and no support staff sees `SoloWorkingHours` instead (their week and "Edit hours").

**One sheet sets the usual week** (`ShiftSheet.tsx`, on the shared `SheetDialog`, loads its own data): from Team → Shifts, a person's page, Staff and Schedule's ⋮ → **Shifts and hours…**, for a therapist (active or not), a support-staff member, or several people. It holds `WeekEditor.tsx`: **1. pick** a shift type, **Custom** (own times, `TimesEditor`, up to three breaks), **Off** or **Clinic hours**, **2. tap the days**; a second tap puts a day back, "All open days" sets the week, and an untouched day keeps what it has (for several people, what each of them has). It then lists what changes ("Sat: Morning 9–1 & 2–5 to off"), says when a request of theirs is still waiting (saving closes it), and shows in amber how many upcoming appointments the change newly leaves outside their hours (`bookingsLeftOutside`), with **Save anyway**; it never blocks, and the appointments stay booked. "Change lunch time" appears for a type with a lunch under 2 hours and must fit the shift. After saving, leave that no longer matches is offered for a recount.

**What is stored** is worked out in `shiftWeek.ts`. A therapist is on shift-type rows (one per type, with its weekdays), or one custom row (the whole week), or clinic hours (no row); those do not mix. So `planTherapistSave` returns: clinic hours (`assign_custom_hours(null)`), the fewest `assign_shift` calls that reach the week (a type that only loses days to another is trimmed by the server), or the whole week as custom hours. A week mixing shift types with Custom or clinic-hours days is a **mixed week**: one custom row with the whole week's times, plus `day_shifts` naming the days that are on a shift type. `assign_custom_hours` / `request_custom_hours` take them as an optional `p_day_shifts` and set those days' times from the shift type itself (`resolve_day_shifts`), and `update_shift_template` moves them with it, so they follow like shift rows do; Custom and clinic-hours days keep their times. The app always sends `p_day_shifts` (empty for a week with no shift days), so a Custom day that happens to have a type's times stays Custom. A custom row without it is only times: each day is named by its times (`namedWeek`: an active type's, else the clinic's own unless every open day has them, else Custom), it does not follow a type, the sheet offers "Make them follow" and the shift type form names the person (`onlyNamedByTimes`). Once only shift types and Off are left, it is saved as shift rows again. After a save, `bookingService.readBack()` waits (up to 4 seconds, never failing) for the change to reach the device, so a sheet opened straight away starts from the week just saved. An inactive type stays on its days until something else is picked for them; as the server refuses to assign it as a shift row, changing its own days saves the week as a mixed week. `delete_shift_template` refuses a type any mixed week is on.

**Approvals** (`PendingShiftRequestsStrip.tsx`) shows the week now and the week asked for as two strips, the change in words, the therapist's reason, and in amber the appointments left outside (with a link to the first on the Schedule) and any open day no other therapist works. The Schedule view shows admin and front desk a "N pending shift request(s). Review" banner. `hoursAfterTypeEdit` asks before new times are saved on a shift type in use (naming the people and the bookings left outside), and moving a break onto a booking asks first too. Staff cards and pages show real schedule summaries (`describeSchedule`: the shift and its days, "Custom hours", or "Clinic hours", listing the clinic's own sessions when it closes at midday). **Breaks are kept while a time changes:** `TimesEditor` holds them itself, so one that stops fitting for a moment comes back; one that still doesn't fit is left out and says so.

#### `user_seen_markers`

Per-user "I have seen X up to <time>" markers behind the notification bell's "new" counts, so they follow a person to every device (migration `20261018120000_user_seen_markers.sql`, Dexie `version(24)`). One row per (user, clinic, marker): `id text` (**deterministic** `"<user_id>:<clinic_id>:<marker_key>"`, enforced by a check constraint, so two devices write the same row), `user_id`, `clinic_id`, `marker_key` (`feedback` | `therapist_appointments`), `seen_at`, `created_at`, `updated_at`. RLS: a user selects/inserts/updates only their own rows (`user_id = auth.uid()` and `is_clinic_member`); no delete policy. A `before insert or update` trigger (`user_seen_markers_guard`) makes `seen_at` **only move forward** and never more than 5 minutes past `now()` (a stale device can't undo a newer look; a wrong clock can't silence the bell), and sets `updated_at`. In `ALL_SYNCED_TABLES` and `CLIENT_WRITABLE_TABLES` (outbox), published to realtime. **Client:** `repos.userSeenMarkers.markSeen/get`; `scheduleSignals.ts` hooks (`useNewFeedbackResponseCount`, `useNewLowRatingFeedbackCount`, `useNewTherapistAppointmentCount`) take the user id and count items newer than `effectiveSeenSince(marker, legacy)` (`domain/seenMarker.ts`): the newest of the synced marker and any old per-device `db.meta` value (carried over into the synced marker once, then deleted), or, with neither, only the **last 30 days** so a cold device never shows years of feedback as new. Counts read **0 until this device has synced once** (no flash). `SchedulePage` stamps the marker on open.

#### `user_push_preferences`

Per-person switches for push alerts (migration `20261018150000_user_push_preferences.sql`, Dexie `version(25)`). A fourth category, **`hide_patient_names`**, was added by `20261021110000_push_hide_patient_names.sql` and is the one switch that is **off by default** (a row with `enabled = true` means "hide"; `PUSH_CATEGORY_DEFAULT` in `send-push/preferences.ts`). **Everyone is on by default; a row exists only once someone has chosen**, so a new alert type needs no backfill. One row per (user, clinic, alert): `id text` (**deterministic** `"<user_id>:<clinic_id>:<category>"`, enforced by a check constraint), `user_id`, `clinic_id`, `category` (`booking_request` | `appointment_changes` | `low_rating_feedback`), `enabled`, `created_at`, `updated_at`. RLS: a user selects/inserts/updates only their own rows (`user_id = auth.uid()` and `is_clinic_member`); no delete policy (switch back on with `enabled = true`); a `before insert or update` trigger keeps `updated_at` server-authoritative. In `ALL_SYNCED_TABLES` and `CLIENT_WRITABLE_TABLES` (outbox), published to realtime; partial index on the "off" rows for the lookup below. **Server:** `send-push` resolves recipients as before, then `withoutSwitchedOff()` drops anyone with an explicit `enabled = false` row for that kind's category in that clinic (**fails open**: a lookup error sends the alert rather than losing it). **One shared mapping:** `supabase/functions/send-push/preferences.ts` (dependency-free) holds the categories, the `kind -> category` map (all four `appointment_*` kinds are `appointment_changes`), the screen copy and `pushCategoriesFor(role, hasTherapistProfile)`; the edge function and the app (`src/domain/pushPreferences.ts` re-exports it) both import it, and a typecheck guard in `pushPreferences.test.ts` fails if a `PushKind` has no switch. **Client:** `repos.userPushPreferences.listForUser/setEnabled`; `MyNotificationsSheet` shows the switches. Email (`therapists.email_appointment_updates`) is a separate switch.

#### `service_catalog`
```sql
id               uuid PRIMARY KEY
clinic_id        uuid NOT NULL (FOREIGN KEY → clinics.id)
category         text NOT NULL — free text, autocompleted client-side
name             text NOT NULL
session_count    int NOT NULL (default 1, package pricing)
base_price_paise bigint NOT NULL
active           boolean NOT NULL (default true)
default_location text NOT NULL DEFAULT 'clinic' — clinic, home or ward: where this service usually happens
duration_minutes smallint (NULLABLE, 1–480) — optional length of one session
default_location  text NOT NULL (default 'clinic'; clinic|home|ward) — where the service usually happens: the starting Place on a booking, set in the service form's "Usually done at" (only shown when the clinic has more than one place)
                 (per session for a package); snapshotted onto visit_items
validity_days    smallint (NULLABLE, 1–730) — package only: optional "Valid for (days)"; null = no expiry
home_price_paise bigint (NULLABLE, >= 0) — one-visit services only: the price at a home visit. NULL = same as base_price_paise; 0 = free at home (always `??`, never `||`). For a package it is the price of the whole package at home (no schema change; existing packages have it null = the OP price). Read only through `priceAt` (`domain/servicePrice.ts`) (migration `20261210110000_service_place_prices.sql`; apply BEFORE the app that saves the Services form)
ward_price_paise bigint (NULLABLE, >= 0) — the same for an inpatient (ward) visit
departments      text[] (NULLABLE) — department ids (clinic, home, ward) offering this service; null or all = everywhere
created_by, updated_by  uuid (NULLABLE)
updated_at       timestamptz NOT NULL
```

#### `patients`
```sql
id                    uuid PRIMARY KEY
address               text (NULLABLE) — one optional free-text address, for home visits
clinic_id             uuid NOT NULL (FOREIGN KEY → clinics.id)
mrno                  text NOT NULL
mrno_source           text NOT NULL — 'hospital' | 'auto'
name                  text NOT NULL
age                   int (NULLABLE) — typed age; when date_of_birth is set the app writes the age worked out from it on every save
date_of_birth         date (NULLABLE) — optional (2026-12-09, `20261209100000_patient_dob_athlete_profile.sql`); check >= 1875-01-01. Screens show age from it (`patientAge` in `domain/athleteProfile.ts`), else the typed age
athlete_profile       jsonb (NULLABLE) — the patient's athlete profile, one per patient across episodes (sports spec §5). camelCase keys, typed by `athlete_profile_is_valid(jsonb)` (check `patients_athlete_profile_valid`): required `sport` (1–60 chars) and `level` ('recreational'|'club'|'state'|'national'|'professional'); optional `position` (≤ 60), `seasonPhase` ('off_season'|'pre_season'|'in_season'|'post_season'), `legDominance` ('right'|'left'|'both'), `targetEvent` {name ≤ 80, date YYYY-MM-DD}, `shankLengthCm` (15–80), `sessionsPerWeek` (0–28), `hoursPerWeek` (0–80), `matchesPerMonth` (0–60); unknown keys refused; ≤ 2 KB. Any level, Recreational included, unlocks the Sport pack (later step)
sex                   text (NULLABLE) — 'M' | 'F' | 'Other'
phone                 text (NULLABLE) — searchable everywhere, but only
                       *displayed* on Patient Profile, not the Patients list
email                 text (NULLABLE) — "More details" section
alt_phone             text (NULLABLE) — alternate phone; also matched by search
address               text (NULLABLE) — one optional free-text address for home visits; asked and saved only while the clinic has Home visit on (`homeCareOn`)
primary_condition     text (NULLABLE)
referring_source      text (NULLABLE) — legacy fixed enum, kept only so
                       patients tagged before referring_source_catalog
                       existed keep displaying correctly; no longer written
referring_source_id   uuid (FOREIGN KEY → referring_source_catalog.id, NULLABLE)
                       — current source of truth for new/edited patients
referring_source_detail text (NULLABLE)
referred_by_patient_id uuid (NULLABLE, FOREIGN KEY → patients.id ON DELETE SET NULL) — the registered patient who referred this one
                       (R1, 2026-12-06). CHECK ≠ id; trigger `patients_referrer_same_clinic` rejects a referrer from another clinic (23514).
                       Set → `referring_source_detail` is left empty (store the id only, so renames never go stale). Partial index
                       `idx_patients_referred_by_patient (clinic_id, referred_by_patient_id)`. The app leaves the key off the row when unset
                       (never writes null except to clear an existing link) so a write never names the column before a database has it.
no_return_reason_id   uuid (FOREIGN KEY → no_return_reason_catalog.id, NULLABLE)
follow_up_on          date (NULLABLE) — a review the patient was asked to come back for: a target date, not a held slot
follow_up_note        text (NULLABLE, ≤ 200 chars)
follow_up_therapist_id uuid (FOREIGN KEY → therapists.id ON DELETE SET NULL, NULLABLE) — who should see them
follow_up_set_on      date (NULLABLE) — the day it was set; a visit or confirmed/rescheduled/arrived appointment strictly after it fulfils the follow-up (derived in `domain/followUp.ts`, never stored). Clearing the four columns dismisses it. Index `patients_follow_up_idx (clinic_id, follow_up_on) WHERE follow_up_on IS NOT NULL`.
deleted_at            timestamptz (NULLABLE) — soft delete
created_by, updated_by  uuid (NULLABLE)
updated_at            timestamptz NOT NULL
```

#### `visits`
```sql
id                    uuid PRIMARY KEY
clinic_id             uuid NOT NULL (FOREIGN KEY → clinics.id)
patient_id            uuid NOT NULL (FOREIGN KEY → patients.id)
therapist_id          uuid NOT NULL (FOREIGN KEY → therapists.id)
visit_date            date NOT NULL
condition, treatment_notes  text (NULLABLE)
                       domain/treatmentUsage.ts's rankTreatmentsByUsage) into
                       a "Frequently used" group plus an alphabetical "All
                       treatments" rest — only once there are enough
                       treatments (8+) and some usage history to rank by;
                       otherwise it's a single alphabetical list as before.
service_catalog_id    uuid NOT NULL (FOREIGN KEY → service_catalog.id)
catalog_price_paise   bigint NOT NULL — snapshot at billing time
actual_bill_paise     bigint NOT NULL
adjustment_paise      bigint NOT NULL — actual − catalog
adjustment_reason     text (NULLABLE)
session_index, package_total  int (NULLABLE)
package_group_id      uuid (NULLABLE)
package_validity_days smallint (NULLABLE, 1–730) — copied onto every session; null = never expires (optional package expiry)
shared_therapist_id   uuid (FOREIGN KEY → therapists.id, NULLABLE) — internal
                       revenue-split assist, reporting only
shared_pct            numeric (NULLABLE)
clinic_split_pct, tax_pct, tds_basis  NOT NULL — rate snapshot at billing
bm_share_paise, post_tax_paise, tds_paise, hv_paise  bigint NOT NULL — computed
invoice_id            uuid (FOREIGN KEY → invoices.id, NULLABLE)
pending_payment_note  text (NULLABLE) — "collect later" reason
patient_consent_confirmed  boolean NOT NULL
patient_signature_url text (NULLABLE)
clinical_status       text NOT NULL — 'pending' | 'documented' | 'reviewed'
consultation_note_id  uuid (FOREIGN KEY → consultation_notes.id, NULLABLE)
reauthorization_required  boolean NOT NULL
location              text (NULLABLE) — 'clinic' | 'home' | 'ward' (check `visits_location_check`); null, on most older visits, reads as clinic (`locationOf`). 'ward' only with an admission (check `visits_admission_ward_check`)
admission_id          uuid NULL → admissions(id) — the inpatient stay this visit is a round of; set <=> location = 'ward'; must be the same patient's and clinic's (`check_visit_admission`)
credits_mode          text NOT NULL (default 'auto') — 'auto' | 'manual': whether the
                       visit_credits rows follow the service lines or were edited by hand
service_lines_count   smallint (NULLABLE, >= 0) — how many live visit_items the visit was saved
                       with (set by visitService.create / updateLines); null = older visit, no
                       check. Read by the invoice builder only (since 20261024100000)
deleted               boolean NOT NULL (default false)
created_by, updated_by  uuid (NULLABLE)
updated_at            timestamptz NOT NULL
INDEXES: clinic+date, patient, clinic+updated
```
RLS (since `20261023100000`): select/insert any clinic member; **update** admin, front desk or the
visit's own therapist (`visits_update`); delete admin or own therapist (`visits_delete`). The soft
delete (an update setting `deleted = true`) follows the delete rule: trigger `visits_guard_soft_delete`
(`guard_visit_soft_delete()`, since `20261024100000`) refuses it with 42501 unless the caller is an
admin or the visit's own therapist (the therapist before the update), or there is no signed-in user.

Triggers:
- `visits_enforce_package_limit` (`enforce_package_session_limit()`): ensures a package cannot exceed its total session limit. Since `20261028210000`, excludes the row itself (`id != new.id`) so upserts (`INSERT ... ON CONFLICT DO UPDATE`) when editing an existing visit session never falsely count the row being updated.
- `visits_enforce_plan` (`enforce_clinic_plan_on_visit_insert()`): checks monthly visit quotas per clinic plan; also excludes `id != new.id` so editing existing visits does not count against new-visit quotas. Since `20270209100000_plan_limits_allow_corrections.sql` a visit already there is let through (same month, or being removed), also on a past due or read-only plan; bringing back a removed visit counts as new, and a move into a month with no visits left is refused. SQL checks (rolled back, 19): `supabase/tests/plan_corrections_checks.sql`.

#### `admissions` (inpatient stays; migration `20261108120000`)

```
id, clinic_id, patient_id (→ patients, on delete cascade),
ipd_no, ward_bed, admitting_doctor        text, all optional ("Ortho ward, bed 12" is one free-text field)
admitted_on date NOT NULL, discharged_on date NULL (check: not before admitted_on; null = still admitted)
notes, deleted, created_by, updated_by, updated_at
```

One OPEN stay per patient: partial unique index `admissions_one_open_per_patient` (clinic, patient) where `discharged_on is null and not deleted`, so two devices admitting the same patient offline cannot both win; the second push is refused. A bed move edits the row in place (no history). A stay can be soft-deleted only while it has no live visits (`check_admission`). **Plan gate (server):** adding a stay needs a plan with the `inpatient` feature (Practice and Practice Pro; `check_admission` refuses Starter and Solo and a read-only plan; the platform kill switch `tier_enforcement_enabled()` turns it off); editing or discharging an existing stay is never refused, and a re-put of an existing id (sync retry, backup restore) passes. RLS: any clinic member reads, adds and edits (like patients); only an admin hard-deletes. Synced like visits: soft delete, tombstone trigger, audit trail, realtime. Client: `Admission` type, Dexie table `admissions` (v27), `repos.admissions` (`get`, `listByClinic`, `listByPatient`, `listOpen`, `put`), in `ALL_SYNCED_TABLES` and `CLIENT_WRITABLE_TABLES`, in the backup (`admissions`, restored after patients and before visits so the outbox pushes a stay before its visits). **Plan feature `inpatient`** (`PlanFeature`; `minimumTierFor('inpatient')` = clinic) & **Where it is turned on**: Settings › Modules. A clinic without early access sees **Coming soon**, one on a lower plan sees "Practice and above"; a clinic that already has it on keeps it and can only turn it off. `offersBookingChoice` (more than one *bookable* place) drives the Place pickers and filters, so Clinic + Inpatient alone is no choice. **Admit and discharge (I2).** `admissionService` (`admit`, `update`, `discharge`, `reopen`, `deleteMistaken`, `visitsOf`) writes through the outbox like a visit; pure rules are in `domain/admissions.ts` (`openAdmissionOf`, `dayOfStay` where the admission day is day 1, `admissionDateProblem`, `isDuplicateOpenAdmission`, `repointVisits`). `admit` refuses a patient who already has an open stay on this device; `discharge` refuses a date before the admission or before the stay's last session and a second discharge; `reopen` undoes a discharge unless the patient was admitted again; `deleteMistaken` soft-deletes only while no live visit is on the stay. The patient profile has a **ward stay bar** (`PatientAdmissionBar`, since the 2026-11-15 profile layout the rail's "Stay" card): "Admitted · IPD no · ward/bed · Day N" with Edit stay (`AdmissionSheet`, which also holds the quiet "Delete this stay (entered by mistake)" link, shown only with no sessions) and Discharge (`DischargeSheet`); when not admitted, "Admit to ward" (needs Inpatient on and a plan with `inpatient`; an already open stay can always be edited or discharged) and a "Last stay … Reopen" line. **Offline double-admit:** the server's one-open-stay index refuses the second push (`23505`, `admissions_one_open_per_patient`); `sync/engine.ts` then fetches the patient's open stay from the server and `sync/admissionMerge.ts` moves this device's visits onto it (queued to sync, so the foreign key holds), drops the losing stay and its queued pushes in one transaction, and tells staff. A server refusal for the plan (`42501`) reads as a friendly message (`lib/errors.ts`). **Ward rounds (I3).** Workspace → **Inpatients** (`InpatientsCard`, between Appointments and Today's visits) shows only when Inpatient is on (and, on a plan without the feature, only while someone is still admitted): open stays grouped by ward (`wardOf`: the text before the first comma or a trailing "bed 12", case-insensitive; none reads "No ward set"), each with the patient (linked to the profile), bed, IPD no, "Day N", a "Seen today (N sessions)" badge and **+ Log session** / **+ Log another session**. It lists everyone on the ward, not narrowed by All | Mine or Place; it shows loading rows until its data is in. **+ Admit patient** (plans with `inpatient` only) opens `AdmitPatientPicker` (search; a patient already admitted is listed but not pickable) or the Add patient sheet, then the same `AdmissionSheet` as the profile. **Log session** opens `/visits/new?patientId=&admissionId=&repeatVisitId=` (the repeat is the stay's last session): New Visit loads the stay (`activeAdmission`, only while the chosen patient is the stay's own), shows an "Inpatient · ward/bed" tag instead of the Clinic / Home toggle, starts on "Collect later" (inpatient sessions are billed at discharge), and saves with `visitService.create({ admissionId })`, which makes the visit `location = 'ward'` with that `admission_id`; Inpatient without a stay, or a stay of another patient or clinic, is refused there as it is on the server. **Billing a stay (I4; no migration: the clinical snapshot is free-form jsonb).** The ward stay bar's **Bill this stay** (billing access only; while admitted, and after discharge from the last-stay line) opens `IssueInvoiceDialog` with the stay's live sessions that are not on a bill (`visitIds`; refused with "nothing to bill" when they total ₹0; `alreadyCollected` false, so settlement is chosen when issuing: the normal methods, advances, or "Collected by {partner}" when the clinic has a partner that collects). Discharging then asks "Generate bill now / Bill later" when billing access and billable sessions exist. When every billed visit is on one stay the issued invoice's `clinicalSnapshot.admission` (`InvoiceAdmissionBlock`: IPD no, ward/bed, admitting doctor, admitted and discharged dates; `admissionBlockFor`) is a frozen copy, so editing the stay later never changes an issued bill; Edit details keeps it (`EditInvoiceDetailsDialog`) and amend carries the original snapshot. The printed bill's clinical header shows those rows (`admissionRows`) after Place of service, which now reads **Inpatient** (was "Ward"); a bill mixing places names them ("Clinic and Home and Inpatient"). **Hospital slip** (`/invoices/$invoiceId/slip`, `HospitalSlipPrintPage`, `domain/hospitalSlip.ts`): shown as a "Hospital slip" button on a bill with a stay or Inpatient place (`hasHospitalSlip`); an A5 voucher built only from the issued bill (one row per bill line: dates, service × sessions, therapists, charge; total; stay rows; a signature line per therapist and one for the hospital counter), so it always equals the bill. Admit, discharge and ward rounds are built on this in later steps (I2 to I4).

**Inpatient billing rules (I5; migration `20261110010000_inpatient_wards_and_billing.sql`).** Inpatient sessions (`v.location === 'ward'` or `v.admissionId`) are never collected or invoiced individually per session:
- **Zero per-session collection:** in `VisitPaymentDisplay`, `SharedVisitCard`, `NewVisitPage`, and `LedgerPage`, inpatient sessions suppress the `Collect ₹X` button, `Ask billing` chip, `Give bill` kebab option, and WhatsApp payment reminders. In `NewVisitPage`, inpatient rounds force `paymentDue = 0` and `showBill = false`, rendering `✓ Added to IP bill · ₹X` (clinic stay billing) or `✓ Session logged · ₹X` (hospital partner billing).
- **Hospital-billed vs Clinic stay-billed:** when `clinics.ip_billed_by_partner` is true (or clinic has a partner that collects and `ip_billed_by_partner !== false`), the hospital partner handles all inpatient billing. TheraNet only logs sessions and charges for therapist split and clinical documentation: status renders `Logged`, stay billing actions (`Bill this stay`, discharge bill prompt) are hidden, and the Ledger hides Invoices and Daybook tabs in ward view and omits unpaid invoice cards. When `canBillInpatientStay` is true (clinic/rehab centre bills the stay), sessions accumulate as running charges, status renders `IP Bill`, and the stay is invoiced as a batch at discharge or interim. On the Ledger Visits tab, the Unpaid Invoices card is hidden in ward mode (stay bills are managed under the Invoices tab), and the totals bar de-duplicates IP totals to display `IP Bill ₹X` (or `Logged ₹X`).
- **Workspace department scoping:** in ward mode (`department === 'ward'`), outpatient follow-up reviews and multi-session package tracking are hidden on the Workspace.
- **Preset wards:** `clinics.wards` (`text[]`) defines preset wards/units in Settings → Care locations (e.g. ICU, HDU, Neuro, Ortho, General Ward). Admission sheet splits entry into structured Ward / Unit (select preset or type custom) + Bed / Room (input).

#### `visit_items` / `visit_credits` (multi-service, multi-therapist visits)

Migration `20261023100000_visit_items_and_credits.sql`, Dexie `version(26)`. Both hang off a visit
(`visit_id → visits.id ON DELETE CASCADE`), sync through the outbox like visits (in `ALL_SYNCED_TABLES`
and `CLIENT_WRITABLE_TABLES`, published to realtime), soft-delete with `deleted`, carry
`created_by/updated_by/updated_at` set by `set_updated_at()`, and have the sync tombstone and audit
(`audit_row_change`) triggers. A visit with no `visit_items` rows (all older visits) is read as one
implicit line built from its own columns; no backfill.
```sql
-- visit_items: one row per service on a visit
id, clinic_id, visit_id   uuid NOT NULL
position                  int NOT NULL — display order; position 0 = the visit's main service
service_catalog_id        uuid NOT NULL (FOREIGN KEY → service_catalog.id)
service_name              text NOT NULL — snapshot at entry
catalog_price_paise       bigint NOT NULL — snapshot at entry
price_paise               bigint NOT NULL — the line's price before the visit-level adjustment
assisting_therapist_id    uuid (FOREIGN KEY → therapists.id, NULLABLE) — null = the visit's
                           primary delivered it; set = assistant tagged on this service
duration_minutes          smallint (NULLABLE, 1–480) — snapshot of the service's duration
is_package_line           boolean NOT NULL (default false)
session_share_therapist_id uuid (FOREIGN KEY → therapists.id, NULLABLE) — "Share": a colleague who helped
                           with this service (never the one who did it = assisting_therapist_id ?? visit therapist)
session_share_pct         smallint (NULLABLE, 1–99) — their % of this service; whoever did it keeps the rest. Both
                           set or both null. On a PACKAGE line the money moves through package attribution (payBase);
                           on any other line through the visit's revenue shares (autoCredits). Migrations
                           20261026100000 (package lines), 20261026110000 (any service). Names kept for sync
deleted                   boolean NOT NULL (default false)
INDEXES: visit_id; (clinic_id, updated_at, id); UNIQUE (visit_id) WHERE is_package_line AND NOT deleted

-- visit_credits: one row per therapist credited on a visit
id, clinic_id, visit_id   uuid NOT NULL
therapist_id              uuid NOT NULL (FOREIGN KEY → therapists.id)
amount_paise              bigint NOT NULL (>= 0) — share of the visit's actual_bill_paise
deleted                   boolean NOT NULL (default false)
INDEXES: visit_id; (clinic_id, updated_at, id)
```
- A line's **deliverer** is `assisting_therapist_id ?? visits.therapist_id`, so changing the primary
  needs no line updates. Trigger `check_visit_item` rejects an assistant equal to the visit's
  therapist (not checked on a deleted line), a line whose `clinic_id` differs from its visit's, and an
  assistant who isn't a therapist of that clinic; `check_visit_credit` does the clinic check for shares
  and requires the credited therapist to be of that clinic (all errcode 23514).
- **Invoiced visits freeze their lines**: `protect_invoiced_visit_items` rejects insert/update/delete
  of a line whose visit has `invoice_id` (errcode 42501, "This visit is on an invoice; its services are
  frozen."; a delete cascading from a visit/clinic delete is let through, for `admin_delete_clinic` /
  `admin_wipe_clinic_data`). Since `20261024100000` an UPDATE is refused only when a content column
  changes (`visit_id`, `service_catalog_id`, `service_name`, `catalog_price_paise`, `price_paise`,
  `assisting_therapist_id`, `duration_minutes`, `is_package_line`, `deleted`, `position`). The sync and
  backup restore push with an upsert (INSERT … ON CONFLICT DO UPDATE): an upsert of an EXISTING line skips
  the insert check and is judged as an update, so one that changes no content column is accepted; a new
  line, or a changed content column, on an invoiced visit is refused. Shares stay editable after invoicing (internal, not on the invoice; the audit trail logs it).
- Invariants kept by the app (not the server): Σ line `catalog_price_paise` = `visits.catalog_price_paise`;
  Σ line `price_paise` + `adjustment_paise` = `actual_bill_paise`; Σ live credits = `actual_bill_paise`,
  the primary always has a row.
- RLS (both): select any clinic member; **insert** admin, front desk, the parent visit's own therapist,
  or whoever created the visit (`visits.created_by = auth.uid()`, stamped by `set_updated_at()` on the
  server insert, so a therapist logging a visit for a colleague can add its lines and shares, also when
  pushed later from offline; since `20261024100000` only while the visit is not invoiced) — helper
  `can_add_visit_children(visit_id)`; **update/delete** admin, front
  desk or the parent visit's own therapist (`can_edit_visit_children(visit_id)`; update's `with check`
  applies it to the new row, so a line or share can't be moved onto a visit the caller couldn't edit).
  An assisting or unrelated therapist cannot add, change or delete lines or shares, so nobody can credit
  themselves on someone else's visit.
- Client: `repos.visitItems` / `repos.visitCredits` — `listByVisitIds(ids)`, `listByClinic(clinicId,
  range?)` (range = the parent visit's date, inclusive; deleted visits skipped), `bulkPut(rows)` (rows +
  outbox entries in one transaction). Reads skip `deleted` rows, except `listByClinicIncludingDeleted(clinicId)`
  (only for "does anything still reference this?" checks). Dexie indexes: `visit_items: id,
  clinicId, visitId, [clinicId+updatedAt]`; `visit_credits: id, clinicId, visitId, therapistId`.
- **Saving visits (`visitService`)**: `create` takes `lines: {serviceCatalogId, assistingTherapistId?,
  packageContinuation?}[]` (the old single `serviceCatalogId` input still works and becomes one line) and
  writes the visit, its lines and its auto shares (`autoCredits`; a clinic with the therapist split off
  gets one primary share = the bill) through `repos.visits.putWithChildren(visit, items, credits)` — ONE
  Dexie transaction, outbox entries queued visit, then lines, then shares. `visits.service_catalog_id` =
  first line; package columns come from the package line (a continuation, or a multi-session service).
  **On a bill**, a package line counts what each session was charged (`price_paise`: the package once, then ₹0), never
  `catalog_price_paise`, which every session of a package keeps in full (`listPricePaise`, `domain/invoiceLine.ts`).
  Both `create` and `updateLines` set `visits.service_lines_count` to the number of live lines written.
  A package continuation (on a line, or the old input's `packageGroupId`) must belong to the same patient
  ("That package belongs to another patient.").
  `updateLines(visitId, lines, adjustment)` refuses invoiced visits ("its services are frozen"), writes
  only rows that changed, recomputes bill and rate snapshot as `updateBilling` does, rewrites shares in
  `auto` mode and returns `sharesOutdated: true` in `manual` mode. `setShares(visitId, rows)` (allowed on
  invoiced visits) requires Σ = bill, no negative share, the package holder (deliverer of the package
  line; the primary with split off) never below that line's net, the primary present, everyone in the
  visit's clinic, and sets `credits_mode = 'manual'`; `recalculateShares` returns to `auto` (both refuse a
  deleted visit: "This visit was deleted.").
  `updateBilling` follows a bill or primary change (auto shares rewritten, manual → `sharesOutdated`);
  a line tagged with the new primary has its tag cleared. **Push order matters** (the server rejects
  some intermediate states permanently and the sync would revert the local row): a line that frees the
  visit's single package slot (removed, or no longer the package line) is queued BEFORE the one that
  takes it (known gap: the sync merges queued entries for a row at its oldest position, so a slot-taking
  row that already had an older pending entry can invert this; the server answers 23505 and the row
  reverts), and a tag-clearing line write is queued before the visit row as a safety ordering
  (`putWithChildren` option `itemsFirst`; the server doesn't require it). `updateLines` without an
  explicit bill keeps the visit's adjustment (new subtotal + old adjustment, reason kept; cleared only
  if that would go below ₹0), refuses deleted visits, keeps an existing line's package flag, and refuses
  to remove a package purchase line while later sessions of that package exist. In manual mode a primary
  change moves the old primary's share row to the new primary when they had none. Legacy `setSplit` still
  writes `shared_therapist_id/shared_pct` and now also two manual share rows (assistant = bill × pct
  rounded to the rupee, primary = remainder); clearing it returns the visit to auto shares.
- **Catalog "never used"**: `visits.countByService` counts visits on the service plus live `visit_items`
  on it (a service used only as a later line of a multi-service visit can't be hard-deleted).
- **Deleting a therapist**: `hard_delete_therapist` (redefined in `20261024100000`) counts, as linked
  records, each visit the therapist is on once — as its therapist, the old split's shared therapist, an
  assistant on a line, or the holder of a share (live and soft-deleted lines/shares: a soft-deleted row
  still references the therapist) — plus their notes and invoices, and refuses with "therapist has N
  linked record(s); deactivate instead of deleting" rather than a raw foreign-key error. Team → People
  checks the same first (`features/settings/therapistLinks.ts` `countTherapistLinkedRecords`).

#### `invoices`
```sql
id                  uuid PRIMARY KEY
clinic_id           uuid NOT NULL (FOREIGN KEY → clinics.id)
invoice_no          text NOT NULL — `PREFIX/FY-LABEL/NNNN`
fy_label            text NOT NULL (e.g., "26-27")
seq                 int NOT NULL
issued_at           timestamptz NOT NULL
patient_snapshot    jsonb NOT NULL — patient details at issue time
line_items          jsonb NOT NULL — see "Invoice line items (v2)" below
total_paise         bigint NOT NULL
payment_mode        text NOT NULL — 'Cash' | 'Card' | 'UPI' | 'Insurance'
therapist_id        uuid (FOREIGN KEY → therapists.id, NULLABLE)
supersedes_invoice_id uuid (FOREIGN KEY → invoices.id, NULLABLE) — set on an amendment
clinical_snapshot   jsonb (NULLABLE) — see "Clinical context on the bill" below
created_by, updated_by  uuid (NULLABLE)
updated_at       timestamptz NOT NULL
```
Immutable once issued (DB trigger) — with one narrow exception:
`clinical_snapshot` alone can be corrected in place afterward, see "Editing
clinical details after issuance" below and §3d. Payment status is **not** a
column here — see `invoice_payments` below.

**Invoice line items (v2).** `line_items` is opaque jsonb — a legacy invoice's
entries have only the original 6 fields (`serviceName`, `sessionCount`,
`sessionDates`, `catalogPricePaise`, `adjustmentPaise`, `adjustmentReason`,
`totalPaise`); every invoice issued or amended since the Billing & Notes
Rebuild Phase 1 gets a v2 entry, marked by `lineItemVersion: 2`, adding
`billedSessionCount`, `authorizedSessionCount` (null = not a package),
`ratePerSessionPaise` (snapshotted, never re-derived from live catalog
prices), `rateBasis`, `adjustmentReasons` (a merged group can span more than
one), and `therapistIds` (ditto). `sessionCount`'s meaning is unchanged
(`authorizedSessionCount ?? billedSessionCount`) so old readers of the raw
field still work. All build- and print-side code goes through
`src/domain/invoiceLine.ts` (`isV2Line`, `lineRatePerSessionPaise`,
`sessionCountLabel`, `lineReconciles`, `normalizeAuthorizedCount`,
`invoicePeriod`) rather than reading either shape directly, so the two
sides can't drift the way the invoice-print page and the insurer-packet
summary once did.

**Bill by service, not just by package.** Invoice line grouping
(`invoiceService.ts` → `invoiceLine.ts`'s `groupVisitsForInvoicing`) keys on
`packageGroupId` when present, otherwise on `service + catalog price` — so
several independently-logged (non-package) visits of the same service at
the same price collapse into one line reading "10 sessions," not ten
separate ₹0-context rows. A merged line's `catalogPricePaise` is always the
**sum** of every visit's own snapshot in the group (not one visit's), which
is what keeps `catalogPricePaise + adjustmentPaise = totalPaise` holding
exactly for every line, by construction.

**One invoice line per service.** Billing units, not visits, are what get
grouped: a visit with live `visit_items` contributes one unit per line,
carrying that line's net (`lineNets` — the visit's bill spread pro rata, whole
rupees, exact sum); a visit without live lines is one unit and prints exactly
as before. A unit's catalog snapshot is the line's `catalogPricePaise` and its
adjustment is net − catalog price (with the visit's adjustment reason), so
`lineReconciles` stays true. Only the PACKAGE line groups by `packageGroupId`
(and takes `authorizedSessionCount` from the visit's package total); an add-on
line on a package visit groups by `svc:{serviceCatalogId}:{catalogPricePaise}`
like any other service. The invoice shows only the primary therapist: line
`therapistIds` and the invoice-level `p_therapist_id` (highest total billed
wins) are computed over the visits' primaries, never assistants. Issuing and
amending refuse ("Some of these services are still syncing…") while any of
the visits, their lines or their shares still has an outbox entry
(`pendingVisitSync`; an entry the server refused, i.e. with `error` set, gets its own message telling the user to fix or discard it from the unsynced changes notice), because the server freezes a visit's lines once it
has an invoice and a line pushed afterwards would be rejected and reverted.
They also refuse ("This visit's services haven't all arrived on this device yet. Try again in a
moment.") a visit whose live lines on this device are fewer than its `serviceLinesCount`: its lines
reached the server after the visit and haven't been pulled here yet, so billing it now would bill the
wrong services and freeze the late lines out. Preview, issue and amend share this check (`buildLineItems`);
visits without a count (older ones) are not checked.

**Long-running packages (e.g. post-op TKR/THR rehab, 20-30+ sessions).**
Nothing in the schema or invoicing logic caps a package's session count —
a 24-session package invoices through the exact same line-item build as a
3-session one. The one place volume affects the printed layout: a line's
"Dates of service" column would otherwise list every individual date,
wrapping into an unreadably dense cell past a handful of sessions.
`sessionDatesDisplay()` (`src/domain/invoiceLine.ts`) condenses to a
"from – to (N sessions)" range once a line has more than 8 session dates;
at or under that it still lists every date. Used by both
`InvoicePrintPage.tsx` table variants (legacy and v2); the Insurer Packet's
invoice summary and the issue-invoice preview step never showed the date
list in the first place — they already use the compact `sessionCountLabel`
— so neither needed a change. `SessionLogPrintPage`'s trend grid is
unaffected by volume in a different way: it's one row per session with no
condensing, since a clinical trend genuinely needs every date as its own
row; print pagination (not this page) is what splits a long table across
pages.

**Partial-package printing.** A package billed in full but only partly
delivered prints its real total (not a fabricated partial amount), with a
caption under the service name whenever the row's own arithmetic doesn't
reconcile (`lineReconciles()` — checks `billedSessionCount ×
ratePerSessionPaise + adjustmentPaise = totalPaise` exactly, catching both
a genuine partial delivery and a plain rounding mismatch on a fully-billed
package). The Sessions column itself reads "N delivered of M authorised" on
a non-reconciling row so the printed numbers don't invite the reader to
multiply Rate × the smaller number and land on the wrong answer.

**Clinical context on the bill.** `clinical_snapshot` (nullable jsonb, old
invoices predate it) holds `diagnosis`, `diagnosisIcdCode`,
`referringPhysician`, `physicianRegistrationNo`, `placeOfService`
('clinic' | 'home'), `treatmentPerformed`, `sourceNoteId` (provenance), and
`editedByBiller`. Pre-filled in `IssueInvoiceDialog` from the visit's own
completed note, falling back to the patient's most recent completed heavy
(initial/follow-up) note — a light session note (see Light Session Notes
below) has no referral field to pull from. Editable before issuing, then
frozen with the rest of the invoice (never re-read from the note
afterward). **Multi-visit billing.** Patient Profile's select-visits bar shows the running total ("14 selected · ₹21,000") and one button. For billing users it opens `IssueInvoiceDialog` with `target.visitIds` (all selected, not yet invoiced), which previews and issues ONE invoice via `issueForVisits` and, with "Collected now", records the payment through `collectInvoiceNow` (split across the visits oldest-first) — issue and collect in one step; the same clinical pre-fill and payment-mode choice as a single visit apply. Without billing (Starter) the same bar offers "Collect ₹X", opening `BulkCollectDialog`: one direct payment per owing visit, in full, one method and date; a mid-way failure keeps the earlier ones and says how many. A row's own "Collect ₹X" opens `TakePaymentDialog` on the profile (previously a dead click). **Give bill right after New Visit (2026-12-12).** Log visit's saved screen keeps its one **Give bill** button; it opens `IssueInvoiceDialog` with `offerUnbilled`, and when the patient has other unbilled visits in the same place the dialog shows **What to bill**: **All unbilled visits** (the default, with count and total, each visit listed with date, service and amount and ticked, so the biller confirms the list; the visit just saved cannot be unticked) or **This visit only**. Visits older than `RECENT_UNBILLED_DAYS` (60) are listed behind "+ N older unbilled visits, not included" and start unticked. The candidates come from `unbilledVisitsFor` (`domain/unbilledVisits.ts`), the same rule as Visit history's ticks: same patient and place, not on an invoice, not deleted, not paid entirely at the partner's counter, not a ₹0 session of an already-invoiced package, never an inpatient (ward) visit. Already-paid amounts are shown and stay recorded against their visits. Review stays disabled until the list has loaded, so the bill never goes out narrower than shown. Every other caller of the dialog (profile, Ledger, Workspace, Invoices) passes no `offerUnbilled` and runs no extra query. Review fixes (2026-12-12): when several visits are combined, "Collected now" defaults to off unless every picked visit is already paid (it would otherwise record the whole rest as received today), and the bill issued is exactly the list that was reviewed even if a sync changes the visits meanwhile.

**One window to give a bill (2026-12-31).** `IssueInvoiceDialog` shows the lines and total (`invoiceService.previewLineItems()`,
the same line-item build `issueForVisits` calls, so what is shown can never drift from what is issued), what was already
paid or how it is paid now, and the insurance details folded to one line that says what will print. "Give bill · ₹700" is
the only tap that makes the bill; it waits until the lines match the ticked visits. Then `BillReadyActions`
(`features/invoices/`) offers Send on WhatsApp, View or print, and Done. `useBill` (the bill as it prints) and `useSendBill`
(the link and the chat) are shared with `InvoicePrintPage`. Here the link is made as soon as the bill is ready, so the tap
opens WhatsApp at once: browsers may refuse a window that opens only after waiting for the server.

**Editing clinical details after issuance.** Once issued, `clinical_snapshot`
alone can still be corrected — a typo'd diagnosis, a missed physician
registration number — without reopening the financial record. **Change
bill › Edit insurance details** on `InvoicePrintPage` opens `EditInvoiceDetailsDialog`
(`src/components/EditInvoiceDetailsDialog.tsx`), pre-filled from the
invoice's existing snapshot, calling the `update_invoice_clinical_details()`
RPC (§3d). This is deliberately narrower than an amendment: the amount,
line items, and invoice number are untouched and no new invoice number is
minted — for those, "Add a missed visit" (§3b) is still the only path. The
clinical-fields form itself (`InvoiceClinicalFieldsForm`,
`src/components/InvoiceClinicalFields.tsx`) is shared between this dialog
and `IssueInvoiceDialog` rather than duplicated.

**Send on WhatsApp (a bill link).** A `wa.me` link opens the patient's own chat but carries only text, so the button sends a private link instead of a file:
`billLinkService.create` → `create_bill_link()` (migration `20270217100000_bill_links.sql`), then `openPatientWhatsAppChat` with the bill's one-line summary, `/b/$token` and its last day, to the
patient's present number. What the link shows is `BillView` (`features/invoices/billView.ts`: plain data, only what the bill prints), drawn by the same `BillDocument` as the clinic's own page and the PDF.
`SharedBillPage` (`features/publicBill/`) needs no login, shows the full A4 page shrunk to the phone's width (`FitPage`, the same layout as the PDF; pinch to zoom), offers **Save PDF**, and says so when the link has ended or the bill was voided or replaced. The link lasts 30 days; sending the bill again
keeps the link and refreshes both. It shows the bill as it was when last sent, so a payment taken later shows after sending again. Not offered for a voided or superseded bill. Needs a connection.
With no number on file, the tap opens the patient's details to add one. WhatsApp previews a link from the page's own head and runs no scripts, so `/b/` is served `dist/b.html`: the app's page under "Your bill from the clinic"
(`billPageHtml`, written by `vite.config.ts`, rewrite in `vercel.json`).
Table `bill_links` (`invoice_id` pk, `clinic_id`, `patient_id`, `token`, `bill` jsonb, `expires_at`): no direct access, only the two functions (`get_shared_bill()` is public, rate-limited); rows go with
their bill, patient or clinic. Checks: `supabase/tests/bill_link_checks.sql`.

**Share PDF.** Builds a real PDF on the device (`renderElementToPdf` in `src/lib/pdfShare.ts`, via `html2canvas`
+ `jsPDF`, dynamically imported), in colour, from an off-screen copy laid out as a fixed A4/A5 page, so it matches
whichever device issued it. Pages are cut between rows (`computePageSlices`), never through one. Building takes seconds
and browsers refuse the share sheet that long after a tap, so `useBillShare` works like this: a device that can share
files prepares the PDF while the page is idle and one tap sends it; if it isn't ready, the first tap prepares and
`ShareBillDialog` offers "Send PDF" (a fresh tap). A desktop downloads the file and then offers "Open WhatsApp chat",
since a `wa.me` link can't carry a file. A refused share never turns silently into a text message; text only is an
explicit choice after a failure. **Never send a bill without its styles:** the drawn copy asks for the stylesheet again, which is gone in a tab left
open across an update, so `restoreAppStyles` writes the tab's own rules into the copy, and fails if it can't. **Never send a stale bill:** a prepared PDF is used only while `freshnessKey` still
matches; the key is the whole `BillView`, so anything printed on the bill is in it. The share sheet can't pre-select a contact, so the dialog
names the patient.

**UPI listed and defaulted first.** `PAYMENT_MODES` in `IssueInvoiceDialog`/
`AmendInvoiceDialog` and `PAYMENT_METHODS` in `NewVisitPage`'s direct-
payment collector all list UPI before Cash, and `IssueInvoiceDialog`/
`NewVisitPage` default their selection to UPI — the most common collection
method at an Indian clinic front desk. `AmendInvoiceDialog` is the one
exception: its default still carries over the original invoice's own
`paymentMode` rather than defaulting to UPI, since it's correcting an
already-issued bill's record, not starting a fresh collection.

#### `invoice_counters`
```sql
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
fy_label        text NOT NULL
series          text NOT NULL default 'main' — 'main' or 'ip'
next_seq        int NOT NULL (default 1)
PRIMARY KEY (clinic_id, fy_label, series)
```

---

### Financial Tables

#### `invoice_payments`
```sql
id              uuid PRIMARY KEY
invoice_id      uuid NOT NULL (FOREIGN KEY → invoices.id)
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
status          text NOT NULL — 'paid' | 'outstanding' | 'void'
paid_at         timestamptz (NULLABLE)
void_reason     text (NULLABLE) — only on a void row
voided_at       timestamptz (NULLABLE) — only on a void row
created_by, updated_by  uuid (NULLABLE)
created_at, updated_at  timestamptz
```
Lives apart from `invoices` (which is immutable once issued). A missing row
for an invoice reads as **paid** — see the payment-state note in Key Design
Patterns below. Deliberately has **no amount column** — flipping `status` is
the only write this table itself supports; a partial amount toward an
invoice is tracked via `payments` below instead (see
`paymentService.recordInvoicePayment()`), keyed to the invoice's own
constituent visits.

`'void'` is reachable only through `void_invoice()` (see §3c): the
`guard_invoice_void` trigger rejects a client writing it directly and makes
it final.

#### `payments`
```sql
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
visit_id        uuid NOT NULL (FOREIGN KEY → visits.id)
amount_paise    bigint NOT NULL
method          text NOT NULL — 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque' | 'partner' (collected by the partner; not cash in hand)
received_date   date NOT NULL
notes           text (NULLABLE)
advance_id      uuid (FOREIGN KEY → patient_advances.id, NULLABLE — see below)
created_by, updated_by  uuid (NULLABLE)
updated_at      timestamptz NOT NULL
```
A payment toward one visit's bill — cash/UPI collection recorded without
requiring an invoice, and supports partial payments (an amount less than
the visit's bill). No `invoice_id` column: this same table is also how a
*partial* payment against an **invoiced** visit's bill is recorded (an
invoice itself has no amount-paid field — see `invoice_payments` above),
so a payment stays keyed to the visit it was collected for either way. For
an invoice spanning several visits, one entered amount is allocated across
those visits' `payments` rows in date order — the shared
`allocateAcrossVisits()` helper in `src/services/advanceService.ts` (both
`paymentService.recordInvoicePayment` and advance draw-down use it, so the
two paths can't allocate differently). `advance_id` is set only when this
payment was drawn down from a patient's advance balance rather than
collected fresh; `visit_id` still stays required either way, so
`computeVisitPaymentState` needs no special-casing for advance-funded
payments.

#### `patient_advances`
```sql
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
patient_id      uuid NOT NULL (FOREIGN KEY → patients.id)
amount_paise    bigint NOT NULL (> 0)
department      text NOT NULL default 'clinic' — 'clinic' | 'home' | 'ward': department the advance belongs to
method          text NOT NULL — 'cash' | 'upi' | 'card' | 'bank_transfer' | 'cheque' | 'partner' (collected by the partner; not cash in hand)
received_date   date NOT NULL
receipt_no      text (NULLABLE) — no numbered series yet, see below
notes           text (NULLABLE)
status          text NOT NULL default 'open' — 'open' | 'exhausted' | 'refunded' | 'void'
deleted         boolean NOT NULL default false
created_by, updated_by  uuid (NULLABLE)
updated_at      timestamptz NOT NULL
UNIQUE (id, clinic_id) — backs the composite FK on payments.advance_id below
```
Money received ahead of treatment. **Not a `payments` row until drawn
down** — `computeVisitPaymentState` and everything derived from it (badges,
the needs-receipt queue, dashboard KPIs) stays untouched by an advance
until a real `payments` row is written against a real visit
(`advanceService.applyAdvance`), which stamps that row's `advance_id` and
flips this row's `status` to `'exhausted'` once the balance reaches zero.
Remaining balance is computed, not stored:
`amount_paise − Σ payments.amount_paise where advance_id = this.id`.
`payments.advance_id` is a **composite** FK to `(id, clinic_id)` rather
than a plain `references patient_advances(id)`, so a payment can never
reference a different clinic's advance even by a client bug — RLS already
scopes reads correctly, but this closes the write-side gap outright.
`method` uses the `PaymentMethod` vocabulary (`'cash'|'upi'|…`), not the
older `PaymentMode` (`'Cash'|'Card'|'UPI'|'Insurance'`) that belongs only
to `Invoice.paymentMode` — easy to confuse. **No gap-free numbered receipt
series yet** — `receipt_no` exists but is unused; the printed
`AdvanceReceiptPrintPage` identifies a receipt by date + a short slice of
its id instead. A real counter can be added later with no data migration
if it turns out to matter. Entry point: Patient Profile's "Record advance"
button; `TakePaymentDialog` also surfaces "₹X advance available — apply"
and draws down (oldest advance first) when a patient with an open balance
is being collected from elsewhere.

#### `settlements`
```sql
id                     uuid PRIMARY KEY
clinic_id              uuid NOT NULL (FOREIGN KEY → clinics.id)
year, month            int NOT NULL
amount_received_paise  bigint NOT NULL
received_date          date (NULLABLE)
notes                  text (NULLABLE)
created_by, updated_by uuid (NULLABLE)
updated_at             timestamptz (NULLABLE)
```
Per-month partner-hospital (HV) settlement record, for the Monthly Report's
variance tracking. **Deprecated single-entry model** — superseded by
`settlement_payments` below; left in place (not dropped) for audit/rollback,
and its rows were backfilled into `settlement_payments` as each period's
first tranche (migration `20260912070000_settlement_payments.sql`).
`settlementService.get`/`.save` still read/write it for backward
compatibility, but no UI writes new rows to it anymore.

**Who owes whom (`domain/partnerSettlement.ts`, `settlementBalance`):** `partner_collects` is only the usual arrangement, because any visit can be settled the other way. The settlement card starts from the usual figure (partner share to pay, or post-tax share expected), then each visit held the unusual way moves it by that fraction of (partner share + post-tax share): one side stops owing and the other starts. It shows the adjustment and one net figure, and the direction can flip ("Net due from {partner}"), which also flips the payment form and the Still to pay / Variance line. A month with nothing crossing shows exactly the usual figure and no net lines.

#### `therapist_pay_rules` and `therapist_pay_payments`
Private therapist pay (plan 2026-12-10, part 3; migrations `20261210120000_therapist_pay.sql` and `20261211100000_therapist_pay_server_only.sql`). **Server-only (2026-12-11):**
- Never in Dexie (v30 dropped the v29 stores and any queued pushes), the outbox, sync, realtime or the backup bundle. Older backups that carry `therapistPayRules` / `therapistPayPayments` restore without them.
- The client reads and writes through PostgREST in `repositories/payRemote.ts`, and pay screens need a connection.
- **RLS: only a clinic admin (`is_clinic_admin`) reads or writes**. The therapist own-read policies were dropped; a therapist's own pay will come through a locked-months-only RPC (plan `2026-12-11-payouts-and-therapist-pay.md`).
- The trigger `therapist_pay_stamp_actor` sets `created_by` / `updated_by` from `auth.uid()`, requires the therapist to belong to the row's clinic, and refuses moving a row to another clinic or therapist.
- Both tables are soft-deleted (`deleted`).
```sql
therapist_pay_rules:    id, clinic_id, therapist_id, effective_from date CHECK (day = 1), monthly_salary_paise bigint NULL,
                        components jsonb  -- { clinic|home|ward: {kind:'covered'} | {kind:'percent', basis:'clinic_share'|'post_tax', pct} | {kind:'per_visit', amountPaise} }
                        default_pt_paise bigint NULL (>= 0), default_tds_pct numeric(5,2) NULL (0..100)  -- HR Phase 1.5 (20261214100000), versioned per effective_from row
                        deleted, created_by, updated_by, updated_at;  unique live (therapist_id, effective_from)
therapist_pay_payments: id, clinic_id, therapist_id, year, month, amount_paise > 0, paid_date, notes, method NULL ('cash'|'bank'|'upi'|'cheque'|'other'), reference NULL (migration 20261211130000), deleted, created_by, updated_by, updated_at
```

#### `pay_adjustments`, `pay_months`, `pay_month_lines`, `pay_audit` (lock the month)
Migration `20261211110000_pay_month_lock.sql` (plan `2026-12-11-payouts-and-therapist-pay.md`, step 3). Server-only like the pay rules; the client code is `repositories/payRemote.ts` (`remotePayMonths`), `domain/payAdjustments.ts` and `therapistPayService`.
- **`pay_adjustments`** (split RLS since `20261213120000_pay_rls_manager.sql`: read = admin or `hr_can_manage`; write = admin, or `hr_can_manage` for colleagues only via `not is_own_therapist` so Clinical Managers cannot self-approve; soft-deleted, same actor-stamp trigger): `therapist_id, year, month, kind, amount_paise > 0, note, days`. **`days`** (`20270106100000_loss_of_pay_days.sql`; `loss_of_pay` only, null when typed by hand) is the list of days the deduction stands for: `[{date, part: full|am|pm, why: unpaid|absent}]`. The trigger `pay_adjustments_check_days` refuses a day already on another live row of the same therapist, **whichever month that row sits in**, so a day is deducted once; removing a row frees its days. It runs with the caller's rights, so it tells nobody who cannot read pay which days are deducted. `bonus` and `reimbursement` add to the pay; `advance_recovery`, `professional_tax`, `tds`, `loss_of_pay` and `other_deduction` come off. A trigger refuses any insert, update or delete while the month is **locked**. Same split RLS applies to `therapist_pay_payments`; `therapist_pay_rules` is read-widened to `hr_can_manage` while writes stay admin-only; `pay_months` / `pay_month_lines` / `pay_audit` reads are widened to `hr_can_manage` while `lock_pay_month` / `unlock_pay_month` stay admin-only.
- **`pay_months`** (admin read): one row per clinic month, `status` `locked` | `open` (an unlocked month; its old lines stay until the next lock so the re-lock diff has something to compare), `locked_at/by`, `unlocked_at/by`, `unlock_reason`.
- **`pay_month_lines`** (admin read): the snapshot per therapist: `therapist_name`, `plan_text`, `visit_counts`, `earnings jsonb` (the earnings lines, sent by the app), `adjustments jsonb` (copied by the server from `pay_adjustments`, never sent by the client), `total_earnings_paise`, `total_deductions_paise`, `net_pay_paise`, with a CHECK that net = earnings − deductions. **Payments are never in the snapshot**: they stay writable on a locked month and are read live.
- **`clinic_staff`** (HR Phase 1.5, `20261214100000_hr_phase1_5_staff_recurring_expenses_and_pay_defaults.sql`, **server-only** via `repositories/clinicStaffRemote.ts` — never in Dexie, realtime, outbox, or backup export, Invariant P1): non-clinical support & operations staff roster (`id`, `clinic_id`, `user_id` nullable FK → `auth.users(id)` validated against `clinic_members`, `name`, `role_kind` in `'front_desk' | 'manager' | 'housekeeping' | 'attendant' | 'other'`, `phone`, `joined_date`, `shift_schedule jsonb`, `active`, `deleted`, actor-stamp trigger `clinic_staff_before_write`). RLS: `SELECT` = `hr_can_manage(clinic_id)`; `INSERT` = `hr_can_manage` (linking `user_id` is Admin-only); `UPDATE` = Admin, or `hr_can_manage` with `not is_own_staff(clinic_id, id)` anti-self-edit guard. `shift_schedule` is written only by `clinicStaffService.updateShifts` (which reports an error when the server changed no row); saving a name, phone, role or status never sends it, so a page open since before a shift change cannot write the old shifts back. Managed under `Team → People` (`StaffEditSheet.tsx`, warning on name clash with active clinicians via `clashesWithActiveTherapist`) and `Team → Shifts` (`ShiftWeekView.tsx`, support staff in the same list as therapists, sharing `shift_templates`, never counted as therapists working; each day stores its own value, so shift types, Custom, Off and clinic hours mix freely, but a Custom day is one start and one end with no break; `StaffShiftsCard.tsx` on their own page; `ShiftTemplatesSection.tsx` includes support staff names in `"Used by …"`). **One roster row per person** (HR Phase 2c, `20261216120000_one_roster_row_per_person.sql`): a login is never on the active therapist roster and the active support-staff roster of one clinic at once (leave and attendance would count them twice; a therapist who manages stays on the therapist roster only). The support-staff side is a trigger, `clinic_staff_one_roster_row` (insert, or an update that links a login, reactivates or undeletes a row, is refused with 23514 when that login has an active `therapists` row). The therapist side is deliberately **not** a trigger on `therapists` (those writes go through the sync queue, and a refused write would fail on every retry); it is checked where the link is made: the `invite-therapist` edge function skips the roster row and returns a warning for someone on the support roster, and Team → People refuses to turn on "Treats patients" for such a login before saving anything (`onSupportRoster` / `ONE_ROSTER_MESSAGE`, `teamLinking.ts`). The support-staff link list (`linkableSupportMembers`, `TeamSection.tsx`) offers admin, front desk and manager logins that have no active therapist row (an employed admin who does not treat patients is tracked through a support-staff row).
- **`leave_requests`, `leave_request_events`, `therapist_leave_days`** (HR Phase 2a-1, `20261217100000_hr_leave_records.sql`, plus `20261217110000_booking_availability_leave.sql`, `20261217120000_leave_push_and_decision_note.sql` and `20261217130000_leave_no_overlap.sql`): `leave_requests` (`id`, `clinic_id`, exactly one of `therapist_id` / `staff_id`, `leave_type` in `casual|sick|earned|comp_off|unpaid`, `start_date`, `end_date`, `days numeric(5,1)`, `day_list jsonb` of `{date, part}`, `reason`, `status` in `pending|approved|rejected|withdrawn|cancelled`, `requested_by`, `decided_by`, `decided_at`, `decision_note`, `asked_at_desk` (true when the shared desk asked on the person's behalf; `20261218100000_team_shared_desk_and_desk_leave.sql`)) and the audit trail `leave_request_events` are **server-only** (read-only RLS: admin/manager see all, a person sees their own; written only through the RPCs). `therapist_leave_days` (`id`, `clinic_id`, `therapist_id`, `request_id`, `leave_date`, `half_day` in `full|am|pm`, `deleted`, `updated_at`; tombstone trigger, realtime publication) holds the days of approved leave of **treating therapists only** and is the one leave table the app pulls (Dexie `version(31)`, pull-only). RPCs (security definer, all online): `request_leave`, `request_leave_for` and `desk_leave_people` (shared desk only), `log_leave`, `edit_leave`, `decide_leave(p_request, p_approve, p_note)`, `end_leave(p_request, 'withdraw'|'cancel'|'shorten', p_new_end)`, `leave_recount(p_request, p_days, p_expected_updated_at)` (`20270101110000_leave_recount.sql`: HR managers, not one's own leave unless admin, waiting or approved only, refuses a stale `updated_at`, days inside the leave and not overlapping other leave, days before the clinic's today must stay exactly as stored — "Days already taken can't change." — and an empty list is refused — "No working days are left in this leave. Cancel it instead."; sets `day_list` and `days`, logs a `recounted` event "4 → 3 days" and rewrites `therapist_leave_days`; SQL checks `supabase/tests/leave_recount_checks.sql`, 13); internal helpers `leave_check_days`, `leave_log_event`, `leave_write_days`, `leave_is_own` (not callable by clients); `hr_is_on(clinic)`. Support-staff leave writes no `therapist_leave_days` rows. See "Leave records" in §6.
- **`my_staff_record(p_clinic uuid)`** (`20261219100000_my_staff_record.sql`; security definer, authenticated only): returns at most one row (`id, clinic_id, user_id, name, role_kind, shift_schedule, active`), the caller's own active, non-deleted `clinic_staff` row (a deactivated person gets nothing, so My leave hides), so a support-staff login can see its own hours for My leave while `clinic_staff` stays readable only by `hr_can_manage`. Raises `Not authorized.` when HR is off. The app maps it with `rowToDomain` in `remoteClinicStaff.mine`; `clinicStaffService.mine` returns null on any failure (offline, HR off).
- **Attendance round 1: desk PINs and sessions** (`20261220100000_attendance_desk_pins_and_sessions.sql`). Tables: `desk_pins` (a hashed PIN per therapist or staff row; **no client access at all**, every read and write goes through the RPCs) and `attendance_sessions` (one row per clock-in; read by managers and by a login for its own; written only by the RPCs; at most one open row per therapist, per staff and one open `at_desk` row per clinic). Clinic columns: `attendance_buffer_min` (default 30), `attendance_last_chance_min` (120), `attendance_late_grace_min` (10), mapped on the `Clinic` type as `attendanceBufferMin` / `attendanceLastChanceMin` / `attendanceLateGraceMin`. RPCs (all take `p_clinic` first and raise `Not authorized.` for the wrong caller): `desk_pin_people`, `start_desk_pin` (returns the 6-digit code), `set_desk_pin`, `remove_desk_pin`, `desk_sign_in`, `desk_clock_out`, `desk_request_leave` (`p_clinic, p_therapist, p_staff, p_pin, p_type, p_start, p_end, p_days, p_reason`: checks the person's PIN, then records a pending leave request as the desk does; returns `{id}` or `{error}`), `desk_still_here`, `desk_current` (the front desk person at the desk, at most one row), `attendance_open` (everyone clocked in now), `attendance_admin_clock`. **A wrong PIN or code is returned, not raised**: the RPC answers `{"error": "<message>"}`, and `deskService` (`src/services/deskService.ts`) turns that into a thrown `DeskError(message)`; PIN calls are online-only (`DeskError('Clocking in needs a connection.')` when offline). pg_cron job `attendance-auto-close` runs every 15 minutes. Device side: `DeskPresenceProvider` (`src/app/DeskPresence.tsx`, mounted in `Shell`) fetches `desk_current` and `attendance_open` only when `isSharedDesk && hrOn` (`usePermissions().isSharedDesk` = front desk role and `clinic_members.shared_desk`, read by `useClinicRole().sharedDesk`), refreshing every 60 s and on focus, and keeps the module-level `getCurrentDeskStaffId()` in step. `shiftTimesToday(person, clinic, now)` (`src/domain/shiftTimes.ts`) gives today's first start and last end as ISO instants in the clinic zone. **Own-login clocking** (replaced the automatic mark-in on 2026-12-18; `record_self_presence` is now a no-op): `selfClockService` (`src/services/selfClockService.ts`: `status`, `clockIn(clinicId, {start,end})`, `clockOut`, `stillHere`, `setDeskPinOnly`; online-only, `{error}` becomes `DeskError`) and `SelfAttendanceProvider` / `useSelfAttendance()` (`src/app/SelfAttendance.tsx`, mounted in `Shell` around `DeskBar`; inert unless `hrOn && !isSharedDesk` and a user; refreshes every 60 s and on focus; exposes `eligible`, `deskPinOnly`, `open`, `lastToday`, `dayOff`, `shiftToday`, `busy`, `error`, `clockIn/clockOut/stillHere`). The desk PIN sheet and the admin clock on a person's page follow the same rule (no server call, "Still loading their schedule. Try again in a moment.", until the person's schedule row is found; only a found person with no shift sends `null/null`). Switching clinic resets the provider's status, error and busy. `clockIn` passes today's shift from `shiftTimesToday` (`null/null` on a day off or closed day, which makes an **off-day** session) and refuses with "Still loading your schedule" until the schedule has loaded, never guessing a day off. The **clock line** in the account menu shows "Not in yet" / "Day off" with **Clock in**, or "In since 9:02 AM" with **Clock out** (plus "Day off: counts toward comp off once an admin approves it" on an off-day session), or "Clock in with your PIN at the desk" with no pill for a PIN-only person who is not clocked in (when an admin or the desk has clocked them in, the normal "In since" line and a Clock out pill show). **`SelfClockBanner`** (`src/features/desk/SelfClockBanner.tsx`, under `DeskBar` in `Shell`) shows: "Your shift starts/started at 9:00 AM" with Clock in (from 30 min before the start to the end, only on a working day, not after clocking out); "Your shift ended at 5:00 PM. Still working?" with Still here (30-minute snooze) and Clock out (`scheduled_end`) once `endOfShiftState` says ask; on an off-day session with no scheduled end, "You have been clocked in for 9 hours. Still working?" with Still here and Clock out. It never shows for the shared desk (that is `DeskBar`'s job) or for a PIN-only person who is not clocked in (a clocked-in PIN-only person still gets the shift-ended and off-day questions, never the clock-in prompt). **Desk bar and PIN sheet** (`src/features/desk/`): `DeskBar` renders under the header in `Shell` only when `isSharedDesk && hrOn`: amber "Nobody has clocked in yet" with "Clock in with PIN", or a green bar "<name> at the desk" with "since 9:02 AM · also in: ..." (other open sessions by first name) and pills Switch (front desk people only), Clock in / out (anyone) and a one-tap Clock out (`clockOut(id,'now')`, no PIN). **End of shift**: `endOfShiftState(session, now, bufferMin)` is `ask` once `scheduledEndAt + clinic.attendanceBufferMin (default 30)` has passed and any `snoozedUntil` has expired; the bar (30 s tick) then asks "<name>, your shift ended at 5:00 PM" with Still here (`desk_still_here`, asks again in 30 min), Clock out at <end> (`scheduled_end`) and Clock out now. `PinSheet` is a `SheetDialog`: name chips (front desk first), 4-dot keypad that submits on the 4th digit; a person already in `openSessions` is clocked **out** with their PIN, otherwise **in** with `shiftTimesToday` (staff hours via `staffWorkingOn`, therapist hours via `useLeavePeople`); a `DeskError` message is shown verbatim and the dots clear. A person with no PIN gets "set up your PIN": 6-digit code, new PIN twice, `setPin`, then sign-in. Push: `send-push` handles `desk_pin_locked` (row_id = `desk_pins.id`; to the clinic's admins; "Desk PIN locked"); it is deliberately **not** a `PushKind`, so it has no Settings switch and cannot be muted. **Rules the RPCs enforce** (migration `20261220100000`, guard in `20261221100000_attendance_auto_close_guard.sql`): *Setup code* — `start_desk_pin` makes a 6-digit code, one use, valid 24 hours; "Set a new PIN" deletes the old PIN at once. *Lockout* — 5 wrong tries (PIN or code, one shared counter) lock that person for 10 minutes; the count is kept because the RPC returns the error instead of raising; a right PIN is still refused while locked; each lock pushes `desk_pin_locked` to the admins. *Handover* — a front desk sign-in ends the previous at-desk session (`end_kind = 'handover'`); a front desk person already clocked in elsewhere (an admin clock-in) takes the desk when they clock in at the desk (the Switch sheet clocks them in, it does not clock them out). *Clock-out* — only the person at the desk can be clocked out without a PIN (one tap); anyone else needs their own PIN. `attendance_admin_clock` is open to admins and to managers with HR on. *Auto-close* (`attendance_auto_close`, every 15 min) — a desk or admin session closes at `greatest(scheduled end, start)` once `attendance_last_chance_min` has passed (`end_kind = 'auto'`, `needs_check`), unless snoozed; an own-login session closes at the same instant when the shift ends (`scheduled_end`); a session with no scheduled end closes 12 hours after it started. *Deactivation* — deactivating or deleting a therapist or staff row closes their open session (deleting keeps the history, see the next entry) (`end_kind = 'deactivated'`, triggers `attendance_close_on_deactivate`, which never raise because these tables sync). **Clocking in yourself** (`20261222100000_attendance_self_clock.sql`, decisions of 2026-12-18; replaces the automatic mark-in, so `record_self_presence` is now a no-op kept for devices on the old app): a therapist or staff member with their own login (HR on, not the shared desk) clocks in and out themselves. RPCs: `self_attendance(p_clinic)` (jsonb, never raises: `{eligible, desk_pin_only, open: {session_id, source, started_at, scheduled_end_at, snoozed_until, off_day} | null, last_today: {started_at, ended_at, end_kind} | null}`), `self_clock_in(p_clinic, p_scheduled_start, p_scheduled_end)` (works on any day; returns `{session_id}` (the open one if already in, also after a double tap) or `{error}` when the person is PIN-only), `self_clock_out(p_clinic, p_at 'now'|'scheduled_end')` (ends the caller's own open session however it was started; no PIN), `self_still_here(p_clinic)` (snooze 30 min). **Off days:** a session with no scheduled shift has `attendance_sessions.off_day = true` (trigger `attendance_sessions_off_day`, every source); these are the comp-off candidates (built: an admin or HR manager approves half or a full day; see the "Comp-off credits and balance" paragraph). **PIN at the desk only:** `therapists.desk_pin_only` / `clinic_staff.desk_pin_only` (default false), set only through `set_desk_pin_only(p_clinic, p_therapist, p_staff, p_on)` (admins, HR on) — never sent by the row mappers, so sync leaves it alone; when true `self_clock_in` refuses. **Desk PIN for a PIN-only person with a login** (`20261223100000_desk_pin_for_pin_only_logins.sql`): `desk_person` (used by `start_desk_pin`, `set_desk_pin`, `desk_sign_in`, `desk_request_leave`, `attendance_admin_clock` checks) accepts a person with a login only while `desk_pin_only` is true; `desk_pin_people` lists them; `set_desk_pin_only(…, false)` also deletes their desk PIN. On the person page an admin then sees the Desk PIN card for a PIN-only login person, beside the "Clocking in" card; a person with a login who is not PIN-only never has a desk PIN. On a person's page the admin's Desk PIN card shows for a person without a login and for a login person who is PIN-only (the Clocking in card and the PIN gate share one `useDeskPinOnly` read; the server migration `20261223100000` lets `desk_pin_people`, `start_desk_pin`, `set_desk_pin` and `desk_sign_in` accept PIN-only login people). `attendance_admin_clock` now takes anyone on the team, with or without a login (the session carries their login so they can clock themselves out). **Forgotten clock-outs, every source:** `attendance_auto_close` closes at `greatest(scheduled end, start)` once the last-chance window has passed (unless snoozed), or 12 hours after the start with no scheduled end, always with `needs_check`. Before that, a person with a login gets ONE push `clock_out_reminder` (`attendance_sessions.reminded_at`) once the shift end plus `attendance_buffer_min` has passed, or 9 hours after the start on an off day; "Still here" (desk or own) clears `reminded_at`, so another reminder follows the snooze. Push category `attendance` (Settings switch "Clock-out reminders", offered to every login except a therapist login with no linked therapist profile; on by default) was added to `user_push_preferences`; `send-push` handles `clock_out_reminder` (row_id = the session; only while it is open; to the person's own login; "Still clocked in" / "<first name>, you are still clocked in. Tap to clock out.", opens Workspace; skipped during quiet hours (11 pm to 6 am clinic time); the cron still closes the session). Its kind type is `AttendancePushKind`, kept apart from `PushKind` like the desk alert.
- **Attendance: fix times, tracking, undo, history** (`20261224100000_attendance_fix_times_and_tracking.sql`, Decision 15 of 2026-12-18). SQL checks (rolled back, 34): `supabase/tests/attendance_checks.sql`. *History survives deletion:* `attendance_sessions.person_name` keeps the name at clock-in (trigger `attendance_sessions_person`, which also requires exactly one person on every new row); the therapist and staff links are `on delete set null` (the table check is now `num_nonnulls(therapist_id, staff_id) <= 1`), and a `before delete` trigger on `therapists` / `clinic_staff` (`attendance_close_on_delete`, never raises) closes an open session first. Reads show `coalesce(live name, person_name)` with a null `kind` / `person_id` for a deleted person. *Track attendance:* `therapists.track_attendance` / `clinic_staff.track_attendance` (nullable; null = the default, which is **tracked, unless the person's login is a clinic admin**), set only through `set_track_attendance(p_clinic, p_therapist, p_staff, p_on)` (admins, HR on; never sent by the row mappers, so sync leaves it alone); `attendance_tracking(p_clinic)` lists `(kind, person_id, tracked, explicit, first_session_day)` for HR managers; `first_session_day` (since `20270101100000`) is the clinic day of the person's first attendance session ever, null when they never clocked in (`TrackingEntry.firstSessionDay`). An untracked person: `self_clock_in` and `desk_sign_in` return `{error: 'Your clinic does not track your attendance.'}`, `desk_pin_people` leaves them out, `self_attendance` returns `{eligible:false, tracked:false}` unless they have an open session (an admin can still clock them in, and they can then clock out); the Attendance tab must never show them as Late or Not in yet. `self_attendance` also returns `tracked`. *Fix times* (HR managers; a manager can never fix their own sessions, "Ask an admin to fix your own times.", an admin can): `attendance_fix_session(p_session, p_started_at, p_ended_at, p_reason)` (`p_ended_at` null keeps the current end; an end on an open session clocks it out; the same times = a **confirm**, no reason needed; anything else needs a reason) and `attendance_add_session(p_clinic, p_therapist, p_staff, p_started_at, p_ended_at, p_reason, p_scheduled_start, p_scheduled_end)` for a session nobody recorded (source `admin`; schedule times kept only within a day of the start, so a past off day stays an off day). Both clear `needs_check`. Rules (raised as the message to show): start not in the future and within the last 120 days, end after start and not in the future, at most 24 hours, no overlap with another session of the same person, reason up to 500 characters. *Log:* every change, confirm, request and undo writes `attendance_edits` (`kind` fix / confirm / add / request / undo, `edited_by`, old and new start and end, `reason`); no client access, read with `attendance_session_edits(p_session)` (HR managers or the session's own person). *Ask for a fix:* `attendance_fix_requests` (no client access; status pending / accepted / declined / withdrawn; one pending request per session; at most 20 pending per person). `self_request_fix(p_clinic, p_session | null, p_started_at, p_ended_at, p_reason, p_scheduled_start, p_scheduled_end)` (own login; null session = a missing session, which needs an end; reason required), `self_withdraw_fix(p_request)`, `my_fix_requests(p_clinic)` (pending plus the last 90 days), and for HR managers `attendance_fix_requests_open(p_clinic)` and `attendance_decide_fix(p_request, p_accept, p_note)` (accept applies the change through the same rules and logs it as `request` with reason "Asked: <their reason>"; the same self-rule as fixing). *Undo a clock out:* `self_undo_clock_out(p_clinic)` reopens the caller's own plain Clock out (`end_kind = 'clock_out'`, `ended_by` = them) made in the last 2 minutes; `desk_undo_clock_out(p_session)` does the same at the shared desk for a desk clock out; both return `{session_id}` or `{error: 'Too late to undo. Clock in again.'}`, refuse when the person is already clocked in again, and log `undo`. "Left at shift end" (`scheduled_end`) cannot be undone. *Reads:* `attendance_day(p_clinic, p_from, p_to)` (HR managers; at most 62 days) returns **every session overlapping the range** (a night shift that started yesterday shows today): `session_id, kind, person_id, name, source, at_desk, started_at, ended_at, end_kind, needs_check, off_day, scheduled_start_at, scheduled_end_at, clocked_by_name, ended_by_name, edited, pending_request`. `my_attendance(p_clinic, p_from, p_to)` gives the caller's own sessions the same way (any source). *Comp-off rule (built; see the "Comp-off credits and balance" paragraph):* only a closed `off_day` session with `needs_check = false` can earn credit, and credit always needs an admin's approval. *Off day stays client-derived:* the server keeps the shift times the app sends (bounded by `attendance_sane_time`); working hours live in shift templates, weekly hours, department hours and closed dates, and re-deriving them in SQL would fork that logic. A forged off day only reaches an admin's approval. All of this is online-only. Review fixes (`20261225100000_attendance_undo_desk_and_review_fixes.sql`): a desk undo puts a front desk person back at the desk (`at_desk`) when nobody has taken it since, and the desk bar refreshes at once; `edited` in `attendance_day` / `my_attendance` ignores a person's own `undo`, so only real fixes say "Fixed by an admin"; admins still see untracked people in `desk_pin_people` (only the shared desk list hides them); adding a past session locks the person's row so two adds at once cannot overlap. A missing session accepted from a request with no schedule times is an off day and so a comp-off candidate: it earns nothing until an admin or HR manager approves a credit for it (see *Comp-off* below). *Attendance tab (Team page, HR managers):* `src/features/team/attendance/` (`attendanceRows.ts` pure rows and counts, `AttendanceTab.tsx`, `FixTimesSheet.tsx`, `attendanceTime.ts` clinic-zone helpers), `src/services/attendanceService.ts` (the RPCs above, camel-cased, server messages shown verbatim). It is the first Team tab and the default one with no tab asked, during clinic hours, unless Leave requests are waiting (`resolveTeamTab`, `clinicOpenNow`). Rows: not in yet, late, in / at the desk, left, on leave, off; **late** = first start of the clinic day more than `attendanceLateGraceMin` (10) after the shift start, never for a night shift from yesterday or an off-day session; "today" and every time are read in the clinic zone. An untracked person is never late or not in yet, and is listed under a collapsed "Not tracked (n)", as a row like the others, with **Start tracking** for an admin (`set_track_attendance`). **Today (2026-12-23):** the date, then people in groups (`DAY_GROUPS`, `dayGroup`): Not in yet (past the grace), Here now, Still to come, Left, Not working today; empty groups are left out and there are no counts. Each row says when they came and went and how many minutes late (kept after they leave, `lateMin`), with their day as a bar from `tab:` up (`DayTimeline`: the shift pale, time in teal, lateness amber, a line at now) and a ⋯ menu (Fix times, Add session). With an approved **morning off** a person is expected from the second half of their working minutes (`dueAt` / `dueEnd` through `subtractLeave`, as Schedule counts it, so a split shift is right), so they are not shown late or missing before it. Refresh every 60 s, on focus and on `LEAVE_CHANGED_EVENT`. What waits on a decision is in **Approvals**, not on the tab. The person page has an admin-only **Track attendance** On / Off row (`TrackAttendanceCard`, `attendance_tracking` / `set_track_attendance`, hint "Off by default for admins" while nobody has chosen). *Visit-mismatch checks (server side, Decision 16 of 2026-12-19,* `20261226100000_attendance_mismatches.sql`*):* `attendance_mismatches(p_clinic, p_from, p_to)` (HR managers, same gate as `attendance_day`; clinic dates, both inclusive, at most 31 days, "Choose up to 31 days."; null `p_from` = the last 7 days, null `p_to` = yesterday; today and later are never flagged) returns `(kind, therapist_id, name, day, detail)` per kind + therapist + clinic day, in the clinic's time zone, therapists only and only those `attendance_tracked`, skipping a day covered by an approved `leave_requests` row. Kinds: `visit_no_clock` (a non-deleted visit as `therapist_id` or `shared_therapist_id` and no session overlapping the day; `detail {visits}`), `appt_outside_clock` (at least one session that day and an `arrived` appointment whose `scheduled_at` is inside none of them; `detail {appointments, first_at}`, never patient names), `clocked_no_visit` (a closed session started that day, `needs_check` false, not `off_day`, 4 hours or more, on a day with no visit and no arrived appointment; the first such session, `detail {session_id, started_at, ended_at, hours}`). Constants (4 h, 7-day window, 31 days) live in the function. `attendance_dismiss_mismatch(p_clinic, p_kind, p_therapist, p_day, p_note)` (HR managers, including for their own row) stores a dismissal in `attendance_mismatch_dismissals` (unique per clinic + kind + therapist + day, optional note up to 500 characters, `dismissed_by`, `dismissed_at`; no client access; therapist delete cascades); dismissing again updates the note; a dismissed card never comes back. Errors are raised as the message to show ("Unknown check.", "That day has not happened yet.", "Keep the note under 500 characters.", "That person is not on the team."). No notification to the therapist. *Mismatch rows in Approvals (built 2026-12-19):* in Approvals under Clock times, "Visits and clock-ins don't match" (hidden when empty; HR managers, read-only) lists one card per row of `attendance_mismatches` (`attendanceService.mismatches` / `dismissMismatch`, `MismatchCards.tsx`, pure text in `mismatchCards.ts`), newest day first, with the person, the clinic day and a sentence: "3 visits logged, no clock-in.", "2 appointments attended outside clocked-in time (first at 10:15 AM).", "Clocked in 7h 30m (9:00 AM-4:30 PM), no visits logged.". Pills: **Fix times** (clocked_no_visit; opens the session) or **Add time** (the other two; opens the add sheet on that day), and **Record leave** where there was no clock-in at all, all disabled with "Ask an admin" on a manager's own row, and **Dismiss** (optional note, kept with the dismissal; the card goes away; a server refusal is shown in the sheet). Loaded with the tab's 60 s / on-focus refresh, separately from the rest: a failed load shows "Couldn't load checks." and leaves every other section alone. *Month register and CSV (Decision 17, built 2026-12-19, no migration):* the Attendance tab has a **Today | Month** switch (default Today). On screen a normal day is a dot and a day off is only shaded grey, so only exceptions carry letters: the leave's own code in the person's colour, A, ½ and a solid ? (needs a check); the CSV codes are unchanged. **New look (2026-12-24, on screen only; `registerView.ts`, `SessionLines.tsx`):** totals sit under each name ("17½ in · 1 leave · 2 absent") and Hours stays at the right from tablet up; an amber line above the table counts the days that need a check, with a button for the first three (`daysToCheck`, a night shift counts once); days ahead are narrower and show approved leave, which is **not** counted in the totals or the CSV; blank days before the first clock-in are explained (`startGap`: "Started 14 Dec", or "Hasn't clocked in yet"; nothing is claimed when the person has no tracking entry); the key lists only the marks in use. **Tap a name** for that person's whole month (`PersonMonthSheet`, latest first: times, hours, absences, leave, **Fix times**, returning to the list afterwards). Both CSVs are under one **Export** menu. Month (`MonthRegister.tsx`, pure `monthRegister.ts` `buildRegister`, `csv.ts`) shows one clinic-zone month at a time (Previous / Next, never past this month), tracked people down the side (untracked listed nowhere), days across, from one `attendance_day` read for the month plus the tab's leave (`leaveService.list`, approved days only), tracking and each person's working hours and closed days. Codes: **P** clocked in; **½** worked under half the scheduled shift (exactly half is P; no schedule is P); **A** scheduled past workday with no session and no approved leave (today only once the shift has ended); **L** approved leave (a session on a full leave day shows P; a half-day leave with a session shows **½L**); **WO** no scheduled shift and no session; **H** clinic closed and no session; blank for a future day. `*` after a code is work on a day off (judged on sessions that start that day, so a night shift's next morning is plain P; ½ is not judged while the shift is still running); a session with `needs_check` reads `?` in the grid and code + `?` ("P?") in the CSV. Approved leave is read for the shown month by `leaveService.listApproved` (not the capped 500-newest list). A session counts on every clinic day it overlaps (a night shift is on both days, its hours split at clinic midnight) and an open one counts to now. Totals per row: present days, absent days, leave days (a half day is 0.5) and hours. Tapping a cell lists that person's sessions that day with **Fix times** (the same `FixTimesSheet`; disabled with "Ask an admin" on a manager's own row). **Export register** (`attendance-register-YYYY-MM.csv`: one row per person, one column per day, totals) and **Export sessions** (`attendance-sessions-YYYY-MM.csv`: person, date, in, out, hours, source, how it ended, needs check, edited; clinic-zone times) are built client side; RFC 4180 quoting, a cell starting with = + - @ tab or CR (after any leading spaces or tabs) gets a leading apostrophe, UTF-8 BOM for Excel. Online only ("The month register needs a connection."); a failed load reads "Couldn't load the month." with a retry pill, and a stale month load is dropped by a request counter. *My attendance and undo (employee side):* `src/services/myAttendanceService.ts` (`list` -> `my_attendance`, `requests` -> `my_fix_requests`, `requestFix`, `withdraw`, `edits`, `undoClockOut`, `deskUndoClockOut`; online-only, server messages verbatim, an undo `{error}` is thrown as a `DeskError`). Anyone who can clock themselves in (`useSelfAttendance().eligible`, not the shared desk) sees a **My attendance** row under My account in the account menu, which opens `src/features/me/MyAttendanceSheet.tsx`: one clinic-zone month at a time (`myAttendanceTime.ts`: `monthBounds`, `formatHours`; Previous / Next, never past this month), each session with its in and out times, hours ("7h 40m"), tags ("Day off, extra", "Auto-closed, please check", "Fixed by an admin" which opens the change log), a month total, **Ask for a fix** (sessions started in the last 120 days; while a request is waiting it reads "Fix requested" with **Withdraw**), **Add a missing session**, and "My requests" (waiting / accepted / declined with the admin's note). `AskForFixSheet.tsx` checks the server rules as you type and needs "What happened?". A missing session is sent with that day's own shift (`useSelfAttendance().shiftOn(date)`, null = a day off), so asking for a forgotten working day is not saved as a day off (no false comp-off card or extra mark); while the schedule is still loading the sheet waits ("Still loading your schedule"). *Undo:* `SelfAttendanceProvider` holds `undo` (`{ endedAt }`) for 2 minutes after the person's own plain Clock out (chip, menu pill or banner, never "Left at <shift end>", never an admin's clock out of someone else; in memory only, not Dexie or localStorage); `SelfUndoNote` (mounted in `Shell`, `src/features/desk/useUndoClockOut.tsx`) shows "Clocked out at 5:02 PM." with an **Undo** pill. At the shared desk `DeskBar` shows "<name> clocked out." with **Undo** (`DeskUndoNote`, `desk_undo_clock_out`) for 2 minutes after the one-tap Clock out. *App-side fixes (2026-12-20):* **My leave** shows Withdraw / Change only on leave the person asked for themselves (`requestedBy` = their login); leave a manager recorded reads "Recorded for you by your manager". **HR settings** refuses to save when "Ask about clocking out" is not strictly less than "Close a forgotten clock-out after" (the question would never come first). **The shift-ended banner** (`SelfClockBanner`) offers "Clock out at <shift end>" and "Clock out now" like the desk bar (only "now" keeps the extra time and can be undone). **Fix times** and **Ask for a fix** have an "Ends the next day (a night shift)" tick that overrides the end's date (so an 18:00 auto-close can really end at 12:30 AM). **Month register:** only a session that starts on a day makes it present; the morning after a night shift is judged on its own (WO, H, L or A) but its hours stay in that day's cell and the totals; a half day (½, and the present half of ½L) counts 0.5 in "Present days", in the screen and the CSV. **No absence before the first clock-in (2026-12-22):** a missed workday before the person's `first_session_day` is blank, not A, and someone who never clocked in has no A at all (tracking switched on long after they joined no longer marks every earlier workday absent; a person with no tracking entry loaded is treated the same). **Half-day leave with no session** stays L but counts 0.5 leave and 0.5 absent once that day's shift has ended (before the first clock-in, 0.5 leave only); it used to add a whole leave day. The register's A is the one absence rule: the leave calendar reads it rather than deciding absences itself. **Team leave:** approving a half day lists only the appointments in that half (morning = before the middle of that day's shift, else 1:00 PM), and the appointment day and time are read in the clinic zone. *Hardening migration (`20261228100000_attendance_leave_hardening.sql`, 2026-12-20):* **Desk PIN lock-out** escalates: 5 wrong tries lock that person for 10 minutes, the next lock-out for 1 hour, then 24 hours (`desk_pins.lock_level`, reset only by a correct PIN or when the PIN or setup code is changed; messages like "Locked for 1 hour after repeated wrong tries."; a lock of 2 hours or more says "Ask an admin to reset it."); a desk-wide throttle (`desk_pin_fail_log`, no client access) refuses every try, even a correct PIN, after 15 wrong tries at one clinic in 10 minutes ("Too many wrong tries at this desk. Wait a few minutes, or ask an admin."). **Leave:** `end_leave` now separates **cancel** (only leave that has not started; "Part of this leave has already been taken. End it early instead.") from **shorten / end early** (on leave that has started the new last day must be yesterday or later, "Days already taken stay on the record. Choose yesterday or a later day."); `end_leave` withdraw and `edit_leave` refuse leave asked at the desk (`asked_at_desk`; "Leave asked at the desk is changed by an admin or manager. Ask them.") for anyone who is not an admin or manager; `decide_leave(p_request, p_approve, p_note, p_expected_updated_at default null)` refuses a decision when the request changed after the approver opened it ("This request was changed after you opened it. Reload and check it again."). **Own records:** a non-admin HR manager cannot dismiss a mismatch card about themselves ("Ask an admin to dismiss a check about you.") or clock themselves in or out through `attendance_admin_clock` ("Clock yourself in or out from your own menu, or ask an admin."). **Needs a check window:** `attendance_needs_check(p_clinic, p_days default 60)` (HR managers, at most 120 days) returns the `attendance_day` columns for sessions with `needs_check` only, so an old auto-closed session does not fall out of the 7-day Attendance read. *App side:* `leaveService.decide(id, approve, note, expectedUpdatedAt)` sends the `updatedAt` the approver loaded (Team leave and the person page), and a refusal reloads the list; **Team leave** menus show **End leave early** (a last-day picker from yesterday to the day before the current end, calling `end_leave` shorten) for leave that has started, and **Shorten leave** / **Cancel leave** only for leave that has not; the **Needs a check** list in Approvals joins `attendanceService.needsCheck` (60 days, falling back to the 7-day read if it cannot be read) with this week's sessions; **Dismiss** on a mismatch card is disabled with "Ask an admin" on a manager's own row, as Fix times already is. *Later fixes (2026-12-20):* the **month register** (screen and CSVs) keeps a person who is no longer on the roster (made inactive) but clocked in during the shown month, under the name kept on their sessions; their schedule is gone, so each day they clocked in reads plain P (never `*` or ½) and other days WO; they never count toward the clinic's closed days. **Mismatch cards** are shown only for therapists still on the roster (the Add / Fix pills would be refused for an inactive one). *Comp-off revoke and review, waiting count, leave export (`20261229100000_comp_off_revoke_and_waiting.sql`, 2026-12-20):* `comp_off_credits.status` gains **`revoked`** (the row stays with `revoked_by` / `revoked_at`; the session cannot be decided again; a revoked credit counts for nothing) and `review_needed`. `comp_off_revoke(p_credit, p_note)` (admins and HR managers; a manager cannot change their own, "Ask an admin to change your own comp-off.") revokes an approved credit only while **none of it is used on leave** (the same allocation as the balance; "Part of this credit is already used on leave. Keep it, or cancel that leave first."), under the person's comp-off lock; returns `{credit_id, status}` or `{error}`. A trigger on `attendance_sessions` (`attendance_sessions_comp_off_flag`, never raises) sets `review_needed` on the APPROVED credit of a session whose start, end or day-off flag changes; `comp_off_keep(p_credit)` clears it, `comp_off_review_list(p_clinic)` lists flagged credits with what is left. The amount is never changed automatically. `attendance_waiting(p_clinic)` (HR managers) returns `{fix_requests, needs_check, mismatches (therapists still active), comp_off, comp_off_review, total}`. *App side:* Approvals has **Comp-off to review** (Keep / Revoke; Revoke is off once any is used; both disabled with "Ask an admin" on a manager's own row); a person's comp-off **history sheet** shows Revoke (admins and HR managers, not on their own record) on an approved, unexpired credit none of which is used, plus a Revoked tag and a "changed after approval" note; the **Team nav badge** (header, More) counts leave requests waiting **plus** `attendance_waiting` (`useTeamLeaveNav` returns `pending`, `waiting`, `total`; refreshed every 5 minutes, on focus and on `LEAVE_CHANGED_EVENT`, which the Attendance tab also fires after each load and action), and the Attendance tab carries the attendance part as its own badge. **Team leave** has **Export leave** (`leave-YYYY-MM-DD.csv`, the loaded list: name, type, status, first and last day, days, reason, asked at the desk, decision note; same CSV rules as the attendance exports).
- **Hours keep a start date** (`20270210100000_hours_keep_a_start_date.sql`, 2026-12-30). SQL checks (rolled back, 39): `supabase/tests/hours_start_checks.sql`. Past days are judged by the hours that applied THEN, never by today's. *Table* `work_hours_history` (server-only, no direct grants): each row is an OLD value (`value` jsonb) with the first clinic day it no longer applied (`applies_before`), per `kind` (`clinic`, `therapist`, `staff`, `shift`) and `subject_id`. What applied on a day = the live row (`replaced_at` null) with the earliest `applies_before` after it; none = the current value. `after update` triggers on `therapists` (hours, care locations), `clinic_staff` (shift schedule), `shift_templates` (times; on delete the last times are kept to `9999-12-31`) and `clinics` (opening hours, closed weekdays, department hours) write it, so every way of changing hours is covered. A change counts from the clinic's today; the first change of a day keeps the old value. *Moving the start:* `set_hours_start(clinic, kind, subject, from)` (admin or manager, HR on; today or up to 366 days back, never ahead; a manager not for themselves or a type they are on) replaces changes dated after it; for a shift type it also moves the therapists on it, no further back than the day they came onto it; returns false when no earlier hours are kept. *Reading:* `work_hours_history_read(clinic)` (members; support staff's rows only for admin/manager and the person). *App:* `domain/hoursHistory.ts`, `services/hoursHistoryService.ts`; `useLeavePeople(…, { pastHours: true })` gives `workingOn`/`closedOn` per day as they were. **Anything that judges past days must ask for `pastHours` and check `pastHoursState` first** (month register, loss of pay, leave calendar): until they are read, nothing is counted as absent. *Screens:* `HoursStartField` ("These hours count from", today filled in) in the shift sheet, a shift type's sheet and shift requests in Approvals, only with attendance on; a wrong start day is put right with "Change the day these hours count from" on the person's week. Clinic opening hours always count from the day they are saved. Schedule, booking and utilisation still use the current hours. No old hours exist from before this went live.
- **Comp-off credits and balance** (`20261227100000_comp_off.sql`, Decision 18 of 2026-12-19; the screens are described at the end of this paragraph). SQL checks (rolled back, 21): `supabase/tests/comp_off_checks.sql`. *Earning:* a credit comes only from ONE closed `off_day` session with `needs_check = false`, of a person `attendance_tracked`, started in the last 120 clinic days, and only when an admin or HR manager approves it, choosing **0.5 or 1 day** each time (no hours rule). Candidates are **derived, never stored**: `comp_off_candidates(p_clinic)` (HR managers) returns `session_id, kind ('therapist'|'staff'), person_id, name, work_date (clinic zone), hours, started_at, ended_at` for every such session with no decision yet. `comp_off_decide(p_session, p_approve, p_amount, p_note)` (HR managers; jsonb) writes one `comp_off_credits` row per session (unique `session_id`), approved with `amount` and `expires_on = work_date + clinics.comp_off_expiry_days`, or declined; it returns `{credit_id, status, expires_on}` or **returns** `{error}`: "This day has already been decided.", "Ask an admin to decide your own comp-off." (a manager on their own session; an admin may), "This session cannot earn comp-off." (rules re-checked), "Choose half a day or a full day.", "Choose approve or decline.", "Keep the note under 500 characters."; only a wrong caller is raised ("Not authorized."). *Table:* `comp_off_credits` (`id, clinic_id, therapist_id, staff_id, person_name, session_id, work_date, amount numeric(3,1) in 0.5|1.0, status approved|declined, note <= 500, decided_by, decided_at, expires_on`; RLS on, **no client access**, read only through the RPCs; person links and the session link are `on delete set null` with the `person_name` snapshot, so history survives deleting a person). *Expiry:* `clinics.comp_off_expiry_days` (int, default 90, 1 to 365), a normal clinic column (sync carries it; the generic row mapper maps it to `Clinic.compOffExpiryDays`); fixed on each credit when approved, so changing it does not move old credits; expired credits stay in the history. *Time off only:* no payout, no money. *Using it:* a normal leave request of type `comp_off` (label "Comp-off", already in `LEAVE_TYPES`; leave is HR-only). A pending or approved comp-off request holds its days; rejected, withdrawn and cancelled free them, and shortening never needs a check. The check lives in ONE place: trigger `leave_requests_comp_off` (before insert or update of type, days or status on `leave_requests`, which is server-only, so it may raise) calls `comp_off_check`, so `request_leave`, `request_leave_for`, `desk_request_leave`, `log_leave` and `edit_leave` all refuse with "Not enough comp-off. You have X day(s) available." (X on the first day asked, e.g. "1.5", "0"). *Balance rule:* credits are matched to the person's comp-off leave days in date order, each day taking from the credit that **expires first** among those valid on it (`work_date <= day <= expires_on`); a half day counts 0.5. Helpers (not callable by clients): `comp_off_allocate`, `comp_off_available(p_clinic, p_therapist, p_staff, p_day, p_exclude_request)`, `comp_off_check`, `comp_off_is_candidate`, `comp_off_person_summary`, `comp_off_today`. *Reads:* `comp_off_balances(p_clinic)` (HR managers; one row per person with an approved credit: `kind, person_id, name, available, expiring_on, expiring_amount`, available as of today in the clinic zone); `my_comp_off(p_clinic)` (own login, HR on; jsonb `{available, expiring_next: {date, amount} | null, credits: [...], uses: [...]}` for the last 12 months; zero and empty lists for a login with no team record); `comp_off_ledger(p_clinic, p_therapist, p_staff)` (HR managers or that person; same shape, all history). A credit item is `{id, session_id, work_date, status, amount, remaining, expires_on, expired, note, decided_by_name, decided_at}`; a use is `{request_id, status, start_date, end_date, days, day_list, created_at}` (every comp-off request, any status). All online-only; dates are clinic days in the clinic's time zone. *Comp-off screens* (`src/services/compOffService.ts`; a returned `{error}` is thrown as a `DeskError` with the server's message): Approvals shows a **Comp-off waiting** group (HR managers, hidden when empty, loaded on its own so a failure only says "Couldn't load comp-off.") with one card per candidate and the pills **Half day** and **Full day** (one tap, no note) and **Decline** (optional note in a small sheet); a manager's own row is disabled ("Ask an admin") and a server refusal shows on that card only. The person page has a **Comp-off** card (HR managers and the person themselves; balance such as "1.5 days" and "Expires 12 Mar: 0.5") with a **Show history** sheet (credits with work date, amount, expiry, Expired, Declined and its note; and the leave that used them), read through `comp_off_ledger`. My attendance shows a one-line balance (when anything is available or any credit exists) that opens the same history from `my_comp_off`. The leave form offers **Comp-off** only when the balance is above 0 (read when the form opens; if it cannot be read, or at the shared desk where it cannot be, the type stays on offer and the server's refusal is shown) and shows "Available: X days" once it is picked. Team › Attendance › Leave and attendance rules has **Comp-off expires after (days)** (1 to 365, blank is 90, saved with the attendance minutes).
- **Early access** (`20270108100000_clinic_early_access.sql`, 2026-12-25): `clinics.early_access` (boolean, not null, default false) marks the clinics that see features still being tested. The list of those features is `IN_TESTING` in `domain/earlyAccess.ts` (Sports, Exercises, Inpatient), read through `sportsAvailableForClinic`, `hepAvailableForClinic` and, for the Modules page, `moduleState`; plan features and roles still apply on top. **To open a feature to every clinic, remove it from the list. For a new feature being tested, add it there; never check a clinic's name** (an unrelated clinic is also called "Physio clinic"). The mark is given only by SQL on the database: `clinics_keep_early_access` (before insert or update) keeps the stored value for anyone signed in. It does not raise an error, because the app saves the whole clinic row and an older version would send the column back; `domainToRow` also drops it. It decides what the app shows, it is not a data rule (RLS is unchanged). Set for Beyond Mechanics, Physio Clinic and Neoflex. Checks: `supabase/tests/early_access_checks.sql`.
- **Minimum therapists in** (`20270101100000_clinic_min_therapists_in.sql`, 2026-12-22): `clinics.min_therapists_in` (int, null = off, check 1 to 50), set by an admin in Team › Attendance under Leave and attendance rules ("Minimum therapists in (per day)", blank = no warning; `Clinic.minTherapistsIn`, saved with the other attendance settings and synced like them). The leave calendar uses it to warn when approving leave would leave fewer treating therapists in on a day than this; with it blank there is no warning, only the counts.
- **`clinic_expenses` & `clinic_recurring_expenses`** (HR Phase 1 `20261213130000_clinic_expenses.sql` + Phase 1.5 `20261214100000_hr_phase1_5_staff_recurring_expenses_and_pay_defaults.sql`, **server-only** via `repositories/expenseRemote.ts` — never in Dexie, realtime, outbox, or backup export, Invariant P1):
  - `clinic_expenses`: `expense_date`, `category` (`rent`, `utilities`, `supplies`, `equipment`, `marketing`, `software`, `maintenance`, `housekeeping` labeled `"Cleaning & housekeeping supplies"`, `staff_salaries` labeled `"Staff salaries"`, `other`), `amount_paise > 0`, `vendor`, `payment_mode`, `note`, optional `recurring_id` (FK → `clinic_recurring_expenses`), `recurring_month` (`YYYY-MM`, unique live `(clinic_id, recurring_id, recurring_month)`), `staff_id` (FK → `clinic_staff`, same-clinic trigger `clinic_expense_links_same_clinic`), `deleted`. **Privacy boundary:** RLS restricts `category = 'staff_salaries'` strictly to `is_clinic_admin(clinic_id)` on both `clinic_expenses` and `clinic_recurring_expenses` (Operations Managers never read, create, edit, or post support-staff salaries).
  - `clinic_recurring_expenses`: operating monthly templates (excludes `'equipment'`), carrying `day_of_month` (`1–31`), `starts_from` (`date`, 1st of month), `active`, `staff_id`, `vendor`, `payment_mode`, `note`, `deleted`.
  - **RPC `post_recurring_expenses(p_clinic, p_year, p_month, p_template_ids, p_overrides)`:** `SECURITY DEFINER`, calls `hr_assert_manage(p_clinic)`, rejects future months via `clinics.timezone`, filters `active`, `not deleted`, `starts_from <= v_month_start`, Admin-only `'staff_salaries'`, clamps `day_of_month` to month end, applies optional `p_overrides` amount map (`Pick & edit`), and inserts atomically with `ON CONFLICT DO NOTHING`.
  - Surfaced as the 4th top-level tab **Numbers › Expenses & P&L** (`/insights?tab=expenses`, `ExpensesPage.tsx`, gated on `canManageHr`). **Admin (`canViewPnl`)** sees the Monthly P&L card (`domain/expenses.ts`) with 4 unified cards: `Revenue` / `Clinic share`, `− Team & salaries` (combining `Therapist pay` + `Staff salaries`, with breakdown), `− Clinic overheads` (non-salary operating expenses), and `= Operating net` (excluding `equipment`, shown on its own line below), plus Provisional vs Paid-so-far toggle on open months, optional `"Include withheld TDS & PT"` checkbox, and P&L CSV export. **Both Admin and Operations Manager** get the ready-to-post recurring banner (`Post all` + `Pick & edit` variable-bill checklist, visible even when one-off expenses exist), collapsible `Monthly recurring` management drawer (Pause / Edit / Remove), `"Repeat every month"` toggle on the form (stamping `recurringId` + `recurringMonth` on the immediate month's row), month total + clickable category breakdown pills, `<datalist>` vendor autocomplete, mobile list-first layout (`+ Record expense` toggle on `< desktop:`), and itemised `Export expenses (CSV)` (`expensesLedgerCsv`). Admin `Staff salaries` offers a `clinic_staff` picker and warns if a custom payee name clashes with an active therapist.
- **`pay_audit`** (admin read): every lock and unlock, with the unlock reason.
- **RPCs** `lock_pay_month(clinic, year, month, lines)` and `unlock_pay_month(clinic, year, month, reason)`: clinic admin only, security definer. Locking refuses a clinic on Starter or Solo (the `teamPay` feature; same `tier_enforcement_enabled()` switch as other plan checks) or a read-only plan, a month that has not started, an already-locked month, and a therapist who is not in the clinic; the server works out every total itself. Unlocking needs a non-blank reason (NULL-safe) and a locked month. Execute is revoked from `anon` (`20261211120000_pay_month_lock_grants.sql`).
- **App rules:** a locked month reads its snapshot (`therapistPayService.earnings`); an open one is worked out live from the plans and this device's visits. Standalone `PayoutsPage` defaults to `'therapists'` (`Therapist pay`, matching `ReportsPage`). The Payouts month sheet shows a banner (Open/Locked, who is still to pay, Lock month / Unlock…). Locking is refused while this device has unsynced changes or no successful sync in the last 10 minutes (`lockBlockedReason`), and warns before locking if any therapist has `visits > 0` with no pay plan (`₹0 pay`) or unpaid leave is still not deducted ("Not deducted: Meera, 2 days unpaid leave.", or that it could not be checked); both only warn. `AdjustmentForm` shows an anti-double-deduction hint when `kind === 'advance_recovery'`. `PayPlanSheet` supports optional versioned statutory defaults (`default_pt_paise` gated on `isGstIndia && +91`, `default_tds_pct` labeled `TDS %` / `Tax withheld %`), surfaced on open months via `+ Apply plan PT & TDS` (`pendingStatutoryAdjustments`) with a `Skip` dismissal; the suggested TDS is worked out on earnings **after** the month's loss of pay (a tax line already added is not changed). On locked rows, `TherapistEarningsCard` offers a phone-validated `WhatsApp` payslip summary link (`buildPayslipWhatsAppUrl`, omitted when phone is missing/invalid — never bare `wa.me/?text=`). A locked month shows "Visits changed since the lock: Asha −₹360" when live figures drift; re-locking after an unlock shows the same diff in the confirm. Net pay is `payTotals(earnings lines, adjustments)`, computed once; the year views read it from the snapshot for locked months.
- **`list_my_pay(p_clinic)`** (migration `20261212100000_list_my_pay.sql`, step 6b): the one door a therapist has to pay data. Security definer, any clinic member may call it, execute revoked from `anon`. If the clinic has turned off `clinics.therapists_see_own_pay` it returns `[]` to a non-admin. It takes **no therapist argument**: it works from `auth.uid()` and the roster rows linked to that login (`therapists.user_id`), and returns a jsonb array, newest month first, of that person's **locked** months only (snapshot line + live payments; payment notes are not returned). An open month is never returned. The app reads it through `remotePayMonths.myPay` → `therapistPayService.myPay`.
- **Payslip requests** (`20261214120000_payslip_requests.sql`): table `payslip_requests` (clinic, therapist, year, month unique; `status` pending/issued/declined, `requested_at`, `decided_by`, `decided_at`, `decline_note`). RLS: admin read only; nobody writes directly. RPCs (security definer, execute revoked from `anon`): `request_payslip(p_clinic, p_year, p_month)` (the caller's own locked month only; re-asking after a decline resets it to pending and pushes the admins), `decide_payslip_request(p_request, p_issue, p_note)` (admin only, pending only; pushes the therapist), `list_payslip_requests(p_clinic)` (admin inbox), `list_my_payslips(p_clinic)` (the caller's locked months with request status and decline note, never an amount, so nothing is readable before issue; migration `20261214130000_list_my_payslips_no_amount.sql`; admins see every month as issued). **`list_my_pay` now returns only issued months** (admins keep every locked month of their own) and no longer reads `therapists_see_own_pay`. `user_push_preferences.category` also allows `payslip`. **Re-lock after issue** (`20261214140000_payslip_revised.sql`): `list_my_payslips` also returns `revised_at` (the re-lock time when it is later than the issue), shown as "Issued · revised <date>" on My payslips, and trigger `pay_month_relock_notify` on `pay_months` sends the therapist the payslip push again when a month with issued slips is locked again. Admins get a Preview link on each request (that therapist's slip only), and the request card re-reads when the screen comes back into view.

#### `settlement_payments`
```sql
id                     uuid PRIMARY KEY
clinic_id              uuid NOT NULL (FOREIGN KEY → clinics.id)
year, month            int NOT NULL
amount_received_paise  bigint NOT NULL
received_date          date (NULLABLE)
notes                  text (NULLABLE)
created_by, updated_by uuid (NULLABLE)
updated_at             timestamptz NOT NULL
```
One row per partner-hospital payment **tranche** for a month — replaces
`settlements`' assumption that a month settles in one lump sum. A real
payout is often an advance plus a final payment, sometimes with a deduction
that only makes sense noted against the specific tranche it applied to.
Any number of rows can share `[clinic_id, year, month]`; the month's total
received is their sum (`settlementService.totalReceived`), computed
client-side, not stored. `SettlementCard` (`PartnerSettlement.tsx`, shown by `PartnerSettlementPanel` on the Payouts tab) lists
every tranche with edit/delete, and a form to record another.

---

### Clinical Documentation Tables

#### `consultation_notes`
```sql
id                        uuid PRIMARY KEY
clinic_id                 uuid NOT NULL (FOREIGN KEY → clinics.id)
patient_id                uuid NOT NULL (FOREIGN KEY → patients.id)
therapist_id              uuid NOT NULL (FOREIGN KEY → therapists.id)
visit_id                  uuid (FOREIGN KEY → visits.id, NULLABLE)
appointment_id            uuid (FOREIGN KEY → appointments.id, NULLABLE) — note
                           started from an appointment / walk-in before the
                           visit existed; visit_id is filled in when it's logged
enrollment_id             uuid (FOREIGN KEY → patient_module_enrollments.id, NULLABLE)
note_mode                 text (NULLABLE) — 'initial' | 'followup' | 'session'
                           ('session' = light SOAP note, everything else is
                           the heavy Core Assessment editor; null = legacy
                           row predating this field, treated as heavy)
status                    text NOT NULL — 'draft' | 'completed' | 'archived'
reopened_at               timestamptz (NULLABLE) — set while a completed note is
                           reopened for editing (`consultationNoteService.reopen`);
                           cleared to null on Finish editing (`finishEditing: true`)
edited_after_completion_at timestamptz (NULLABLE) — server-stamped by
                           `consultation_notes_completed_lock` when content of a
                           completed note changes after completion (client value ignored)
patient_summary           jsonb (NULLABLE) — the therapist's edits to the patient's
                           Visit Summary (`PatientSummaryEdits`: per-block text and
                           hidden flags, removed exercise names, show-memo flag).
                           Not in the completed-note lock's column list, so it stays
                           editable on a completed note without a reopen and without
                           the "Edited after completion" stamp; sent to the server only
                           when set (migration 20261207140000)
assessment_payload        jsonb (NULLABLE) — either the whole Core Assessment
                           form (history, pain, PSFS, body chart, objective
                           exam, treatment/HEP) or, when note_mode='session',
                           domain/sessionNote.ts's small SOAP payload — one
                           versioned/upcastable blob either way, shape keyed
                           off note_mode, not separate columns per section
authorized_session_count  int (NULLABLE)
notes_text                text (NULLABLE)
nrs_score                 int (NULLABLE) — derived, for outcome tracking
psfs_mean                 numeric (NULLABLE) — derived
red_flag_count            int NOT NULL — derived
created_by, updated_by    uuid (NULLABLE)
updated_at                timestamptz NOT NULL
```

**`visits.consultation_note_id` only ever points at a *completed* note —
a draft never gets written back onto the visit row.**
`consultationNoteService.saveAssessment()` deliberately updates
`visits.clinical_status`/`consultation_note_id` only when `status ===
'completed'` ("a draft save deliberately does not — the note isn't
finished yet, so the visit should keep prompting until it is"). So any
UI that wants to show a visit's note status (draft vs. completed vs.
none) — the Ledger/Workspace/Patient-Profile visit-row "Note" column —
can't trust the visit's own field alone; it has to join against
`consultation_notes` on `visit_id` (`VisitCardData.consultationNoteId`/
`noteStatus`, computed independently at each of those three call sites,
same pattern as `packageInvoicePending` above). Ledger/Workspace fetch
`consultationNotes.listByClinic()` once (clinic-wide, skipped for a
viewer without `canViewClinicalNotes`) and index it by `visitId`; Patient
Profile already loads the patient's full note history via
`listByPatient`, so it just re-indexes what it has.

#### `patient_module_enrollments`
```sql
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
patient_id      uuid NOT NULL (FOREIGN KEY → patients.id)
module_type     text NOT NULL, CHECK in ('gut_screening', 'return_to_sport',
                 'scoliosis_screening', 'face_scale', 'facial_palsy',
                 'consultation_notes')
status          text NOT NULL, CHECK in ('active', 'completed', 'discharged') — episode state; the app only ever writes 'active'
created_by, updated_by  uuid (NULLABLE)
care_setting            text (NULLABLE, CHECK in ('clinic', 'home', 'rehab'); NO column default — NULL is read as 'clinic' in code) — migration `20261201100000_enrollment_session_settings.sql`
progress_every          jsonb (NULLABLE, `{visits, days}` or `'off'`; NULL = default 6 sessions / 14 days) — migration `20261201100000_enrollment_session_settings.sql`
enrolled_at, updated_at  timestamptz NOT NULL
```
Only `'consultation_notes'` is actually written client-side today
(`consultationNoteService.ts`) — the other five values are schema-permitted
(matching the five region-module response tables above) but nothing in
`src/` creates an enrollment with them. Session notes (`SessionNotePayload`
v1.1 in `src/domain/sessionNote.ts`) support routine **S · O · I · P**
visits (`noteDepth: 'visit'`) and periodic **Progress reviews** (`noteDepth:
'progress'`, placing **A — Progress review** directly below **O — Objective**
so measures and clinical interpretation sit together). **S — Subjective**
opens with `"How are they doing?"` (`sinceLast`) and an always-visible
subjective note (`subjective.oneLiner`), with `Pain (NRS 0–10)` collapsed
behind `+ Pain (0–10)` by default unless already scored (owner decision, 2026-12-01: pain stays behind `+ Pain`). **O — Objective**
shows pinned assessment measures (`★`) when present plus `+ Add measure`
quick pills (`ROM`, `Strength / MMT`, `Functional test`, `Balance`, `Tone (MAS)`,
`Special test`, and `+ Custom measure`) with optional post-treatment values. **I — Intervention**
starts a **new** note with the treatments ticked on its visit (`visitTreatmentLabels`; shown as
"From this visit", tap to remove or put back; a name equal to a standard pill lights that pill).
Only treatments are carried over: "since last session" and the safety screen are never
pre-answered. Saved notes and drafts keep what they recorded. It supports standard pills, custom `+ Other` tags, free-text `intervention.note`
(sufficient on its own for completion), `Repeat last session` carry-forward
for pills, note and (pathway patients) exercises with doses, see Step D1 in the Sports / ACL section, and optional `+ Progression / response`. Clinical
picture recency, progress-review cadence, and `SessionLogPrintPage` order
notes by clinical visit date (`visitDate` via `visitId`, falling back to
`updatedAt`) and surface retrospective `(edited DD/MM/YYYY)` annotations.
Home-visit blocks appear when `care_setting = 'home'`, `nextVisitMemo`
surfaces as `"Memo for today"` on `PatientClinicalPicture` and `"Planned focus"`
on the next session, and `PatientStatusStrip` collapses Billed/Collected into
a mobile disclosure below Outstanding on narrow screens. **Review fixes (2026-12-01):** There are no v1.0 session notes any more (the four test notes were deleted 2026-12-02, with the compatibility code): a stored payload with no `noteDepth` reads as a visit note, and a progress review is `isProgressReviewPayload` = `noteDepth: 'progress'`; a save always writes `version: '1.1'`, and a visit-depth note carries no review fields (`assessment`, `plan`, `goalCheckins`, `planOfCare`, `outcomes`: upcast ignores them). The review table's **Baseline** is the assessment's own value (`pinnedMeasures(latestAssessment)`), "Last" for outcomes is the previous review's, a `+ Re-score assessment scales (n)` chip seeds the Objective outcomes, and goal check-ins cover ALL active goals, keyed `goal-<index>-<hash>` with the goal wording stored in `description`. `Repeat last values` and `Repeat last session` MERGE (they never replace what is already entered). "Last session", last values and the visit number come from the same-episode sessions strictly before this note's clinical date. `SessionLogPrintPage` and `InsurerPacketPage` date and order sessions by the clinical visit date in the clinic zone and print a `Session details` line per session (safety flags and action, measures before → after, response, progression, HEP adherence, home block, next-visit memo); a review block also prints Outcomes and Goals. The Context card starts closed below 1000 px. A failed `patient_module_enrollments` push shows `Not synced` in the session editor.

#### `ai_generation_log`
```sql
id                uuid PRIMARY KEY
clinic_id         uuid NOT NULL (FOREIGN KEY → clinics.id)
consultation_id   uuid NOT NULL (FOREIGN KEY → consultation_notes.id)
raw_ai_output     text NOT NULL
model_name        text NOT NULL
created_at        timestamptz NOT NULL
```

#### Region-module response tables
Each region module (opt-in extensions to Core Assessment) has its own
response table, all following the same shape: `id`, `clinic_id`, `patient_id`,
`enrollment_id` (FK → `patient_module_enrollments.id`, NULLABLE), a `responses
jsonb` blob, one or two derived score/category columns, `created_by`/
`updated_by`, `updated_at`.

- **`screening_responses`** — `computed_score numeric`, `triage_level text`
- **`return_to_sport_responses`** — `computed_score numeric`, `risk_category text`
- **`scoliosis_screening_responses`** — `cobb_angle numeric`, `severity_level text`
- **`face_scale_responses`** — `side_affected`, `visit_label`, `vas_movement`,
  `vas_qol`, `domain_scores jsonb`, `total_score numeric`
- **`facial_palsy_assessments`** — `side_affected`, `visit_label`, `hb_grade`,
  `sunnybrook_resting/voluntary/synkinesis jsonb`, `sunnybrook_score numeric`,
  `synkinesis_total int`

None of the five has a Dexie table, repo, sync entry, or any UI anywhere in
`src/` — they're reserved schema for modules that haven't been built, not
available features. Only `face_scale_responses` and
`facial_palsy_assessments` even have `can_use_module()`-gated RLS on insert/
update (see `clinic_module_settings`/`clinic_entitlements` below); the
other three (`screening_responses`, `return_to_sport_responses`,
`scoliosis_screening_responses`) have no entitlement check at all — any
clinic member can write to them.

#### Consent tables
```sql
consent_form_templates:
  id, clinic_id, consent_type, version, locale, title, body_text, purpose,
  is_active, effective_from, created_by, updated_by, updated_at

consents:
  id, clinic_id, consent_type, template_id (FK), subject_type,
  patient_id (NULLABLE), therapist_id (NULLABLE), granted, granted_at,
  granted_via, evidence_url, withdrawn_at, withdrawn_reason, captured_by,
  created_by, updated_by, updated_at
```
`current_consents` is a **view** (not a table) over `consents` exposing the
latest, still-in-force consent per subject (`is_in_force boolean`). It runs with the
reader's own access (`security_invoker`, `20270104100000_current_consents_access.sql`), so
only that clinic's members see its rows and signed-out callers are refused. Any new view
over a clinic table needs `security_invoker = true` too: without it the table's RLS is skipped.

---

### Home Exercise Program (HEP) Tables

Created by `20261113200000_hep_module.sql` (tables, RPCs, RLS), `20261113200100_hep_pain_push.sql` (pain push), `20261114100000_hep_exercises_audit_columns.sql` (adds `created_by`/`updated_by` to `exercises`, which the shared `set_updated_at()` trigger needs) `20261114200000_hep_exercise_positions.sql` (`positions`, `exercise_use_counts`), `20261115100000_hep_photo_consent_and_portal_home.sql` (photo consent, hide-in-lists flag, `get_public_hep_home`), `20261116100000_hep_allow_single_photo.sql` (allow 1 still photo), `20261118100000_hep_exercise_also_phases.sql` (`also_phases`), `20261118110000_hep_starter_library.sql` (`starter_exercises`, `is_starter_curator`, `publish_starter_exercise`, `unpublish_starter_exercise`), and `20261118120000_hep_pin_options.sql` (`clinics.hep_require_pin`, `patient_hep_access.pin_code`, `get_patient_hep_pin`), and `20261118130000_hep_library_curation.sql` (`starter_exercises.image_source` / `image_note`, `publish_starter_exercise` with the picture-source rule, `exercise_origins`, `record_exercise_origin`). Detail: section 11.

**Tables**
- `exercises`: the clinic's own library (no seed; the TheraNet Library is copied in on request). `title`, `body_region`, `also_regions[]`, `phase` (primary exercise type; legacy `warm_up`/`cool_down` still allowed), `also_phases[]` (secondary exercise types for multi-type filtering), `equipment[]`, `positions[]` (staff-only filter), `picture_consent_by` / `picture_consent_at` (who confirmed consent from the person shown, and when), `hide_pictures_in_lists` (lists show the name only), `other_names[]` (max 6), `instructions`, `stop_if`, `media_type` none/gif/stills with `media_keys[]` (0, 1 or 1 to 4; migration `20261116100000_hep_allow_single_photo.sql` is live) and `media_captions[]`, `thumb_key`, dose defaults (`dose_type` reps/hold/timed with `default_sets/reps/hold_seconds/duration_seconds/rest_seconds` under a shape check, `default_sessions_per_day` 1 to 3, `side`), `is_favorite`, `active` (archived = false), `deleted`, `version`, audit columns. In the realtime publication with a tombstone trigger (offline sync).
- `exercise_templates` (`title`, `note` max 120, `deleted`) and `exercise_template_items`: a template's exercises, snapshotted from the library with the same dose, media and `phase` (block) columns, `sort_order`, `optional`.
- `programs`: one prescription for a patient. `patient_id`, `therapist_id`, `source_template_id`, `title`, `status` active/paused/completed, `start_date`, `duration_days` (1 to 90 or null), `target_pct`, `checkin_on`, `feedback_default` pain/effort, `sessions_per_day` 1 to 3, `pain_reviewed_through`, `first_opened_at`.
- `program_items`: the snapshot the patient sees (title, region, `phase` block/type, media, dose, `side`, `optional`, `special_instructions` = note to patient, `sort_order`, `sessions_per_day` and a dated `sessions_schedule`, `source_exercise_id` back-reference). `added_on` / `removed_on` keep history, so edits never rewrite past days. A new frequency starts the next day: `sessions_per_day` keeps today's number and the last `sessions_schedule` entry is the chosen one, so editing or copying a program starts from `chosenSessionsPerDay()` (`domain/hep.ts`), never from `sessions_per_day` alone.
- `starter_exercises` (the TheraNet Library) and `exercise_origins`: see "TheraNet Library curation" in section 11. `starter_exercises.image_source` is own_photography / ai_generated / illustration / licensed and `image_note` is up to 200 characters; both are set only through `publish_starter_exercise`. `exercise_origins` (one row per copied exercise: `exercise_id`, `clinic_id`, `source_kind` library or public, `source_id`, `source_published_at`, `imported_by`, `imported_at`) is readable by that clinic's HEP staff and written only by `record_exercise_origin`.
- `patient_hep_access`: one row per patient: URL-safe `token` (the link), `pin_hash`, `pin_code` (staff-viewable 4 digits, never granted directly and read only via `get_patient_hep_pin`; new links use a random 4-digit PIN), `link_revoked_at`, `failed_attempts` / `locked_until` (5 wrong PINs lock for 15 minutes), `open_count`, `last_opened_at`. `clinics.hep_require_pin` (default true) lets clinics disable PIN checks so links open directly. `hep_device_sessions`: remembered phones (hash of a random device token, 30 days of use); no policies, definer functions only.
- `program_logs`: one row per item, day and session slot (`log_date`, `session_index` 1 to 3, unique), `skipped` and `skip_reason` (pain, no_time, too_hard, forgot, didnt_understand, other). `program_session_feedback`: the end-of-session Pain / Effort check (`pain_score`, `effort_score` 0 to 10, `pain_item_ids[]`, `hard_item_ids[]`), unique per program, day and slot. A pain score of 7 or more fires the `hep_high_pain` push (trigger `program_session_feedback_pain_push`, category added to `user_push_preferences`); `message_log.kind` also gained HEP kinds.

**RLS model.** `is_hep_staff(clinic)` = clinic member and not front desk; every HEP policy and RPC uses it, so front desk has no access. Staff tables are select-only through RLS; all writes go through the RPCs below (security definer, authenticated only). The public patient page never reads tables: it calls the anon-callable RPCs, which check token and PIN themselves and never raise on a bad PIN. `patient_hep_access.pin_hash` is not selectable by anyone (column grants expose the link state only); `hep_device_sessions` has no grants.

**Starter caps.** `hep_tier_limits(tier)` returns `(exercises, active_programs)`: Starter 10 and 5, every other plan unlimited (null). `clinic_has_unlimited_hep(clinic)` is true for an active paid plan, a current subscription payment, or when tier enforcement is off. `save_exercise` enforces the exercise cap; `create_program`, `update_program` (reactivating) and `set_program_status` enforce the program cap. The numbers come from `platform_admin.plan_versions` (see "Prices and limits have one home").

**RPCs (staff, authenticated)**
- `save_exercise` (create, edit, archive, restore, delete; 27 parameters including `p_positions`, `p_picture_consent` and `p_hide_pictures_in_lists`; refuses a save that brings in new pictures without consent), `toggle_exercise_favorite`, `exercise_use_counts(clinic)` (program items per source exercise).
- `save_template`, `duplicate_template`, `copy_template_to_program`, `save_program_as_template`.
- `create_program` (also creates or revives the patient's link and PIN; a revoked link stays dead and a new one is issued), `update_program`, `duplicate_program`, `set_program_status`, `extend_program`, `mark_pain_reviewed`. Since `20270208100000_home_program_and_share_fixes.sql`: `duplicate_program` and `save_program_as_template` copy the chosen times a day (the last `sessions_schedule` entry), and a duplicate keeps the note to the patient (a template does not); `extend_program` counts from the last day while a program runs and from today once it has ended, and refuses a length that goes past 90 days from the start, saying how much room is left. The Extend dialogs show the new last day for each length by the same rule (`extendChoices`, `ExtendChoices`). SQL checks (rolled back, 19): `supabase/tests/home_program_fix_checks.sql`.
- `hep_link_status`, `revoke_hep_link`, `reset_hep_pin`, `rotate_hep_token`.
- Helpers: `is_hep_staff`, `clinic_has_unlimited_hep`, `hep_tier_limits`, `hep_item_keys_ok` (item picture keys must sit in the clinic's own `clinics/<id>/exercises/` folder).

**RPCs (public patient page, anon + authenticated, token and PIN checked inside)**
- `hep_clinic_brand(token)` (clinic name and logo before the PIN), `hep_remember_device`, `get_public_hep` (the program, items with `hidePicturesInLists`, today's logs; verifies the PIN or a remembered device), `get_public_hep_home` (the Home tab: first name, booking slug, next visit, open package progress, programs), `submit_exercise_log`, `undo_exercise_skip`, `submit_hep_session_feedback`. `hep_verify`, `hep_rate_ok` and `hep_rate_ok_ip` (service role, used by the edge function) are internal and not callable by anon.

### Additional Tables

#### `feedback_requests` / `feedback_responses` / `message_log` (Patient Communications, Phase 0–3)
```sql
-- feedback_requests: one row per "ask this patient for feedback" action
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
visit_id        uuid NOT NULL (FOREIGN KEY → visits.id)
patient_id      uuid NOT NULL (FOREIGN KEY → patients.id)
therapist_id    uuid NOT NULL (FOREIGN KEY → therapists.id) — denormalized from the visit for RLS
token           text NOT NULL UNIQUE — 256-bit, base64url, server-generated default
status          text NOT NULL — 'pending' | 'responded' | 'expired'
expires_at      timestamptz NOT NULL (default now() + 21 days)
created_by, updated_by  uuid (NULLABLE)
created_at, updated_at  timestamptz NOT NULL
-- one pending request per visit — unique partial index on visit_id where status = 'pending'

-- feedback_responses: the patient's submission (only written by
-- submit_feedback_response(), a SECURITY DEFINER function — no client INSERT policy exists)
id           uuid PRIMARY KEY
request_id   uuid NOT NULL UNIQUE (FOREIGN KEY → feedback_requests.id)
clinic_id    uuid NOT NULL (FOREIGN KEY → clinics.id) — denormalized so admin-only RLS needs no join
rating       smallint NOT NULL (1-5)
comment      text (NULLABLE)
created_at   timestamptz NOT NULL
updated_at   timestamptz NOT NULL (default now()) — always == created_at;
             the row is immutable, this column exists only because the
             sync engine hardcodes updated_at as every table's delta
             column (Phase 2 migration)

-- message_log: shared audit trail for every send action across all four
-- patient-comms workflows (only feedback_request is wired up so far)
id                    uuid PRIMARY KEY
clinic_id             uuid NOT NULL (FOREIGN KEY → clinics.id)
kind                  text NOT NULL — 'feedback_request' | 'booking_confirmation' | 'therapist_notify' |
                        'google_review' | 'reminder_stale_package' | 'reminder_single_visit' |
                        'payment_reminder'
recipient_patient_id  uuid (NULLABLE, FOREIGN KEY → patients.id)
recipient_phone       text (NULLABLE)
channel               text NOT NULL — 'wa_share' | 'wa_business_api'
sent_by               uuid (NULLABLE, FOREIGN KEY → auth.users.id)
sent_at               timestamptz NOT NULL
```
RLS: `feedback_requests` is member-visible (status carries no rating/comment
content) but only admin/front_desk/own-therapist can insert or update it —
same shape as the visits table's own admin-or-own-therapist policies.
`feedback_responses` SELECT is `is_clinic_admin()` only — front desk and
therapists get zero visibility into ratings/comments, at the database layer,
not just hidden in the UI. Two SECURITY DEFINER RPCs — `get_feedback_request_by_token()`
and `submit_feedback_response()` — are explicitly granted EXECUTE to `anon`;
every other function in this schema either relies on `is_clinic_member()`
failing for an anonymous caller or explicitly revokes that default. A
`public_rpc_rate_limit` table (self-pruning, no cron dependency) throttles
both by client IP.

`feedback_requests` is a synced Dexie table (`ALL_SYNCED_TABLES`, pulled
like any other clinic data) but **not** in `CLIENT_WRITABLE_TABLES` — staff
creation and resend both go through online-only RPCs
(`create_feedback_request`, `rotate_feedback_request_token`) rather than
the outbox, so the local write is always a `putLocal` caching a
server-confirmed row, never a queued push. (An earlier version created
through the outbox with `token` left unset for the column default to fill
in; that meant the token — and so the ability to share it — didn't exist
until the next sync pull, so the very first "Ask for feedback" click never
opened a share sheet. See `create_feedback_request` below.)
`feedback_responses` (Phase 2) is also synced, but read-only client-side —
`ALL_SYNCED_TABLES` without `CLIENT_WRITABLE_TABLES`, same shape as
`invoices` — since a response is only ever written by the anonymous
patient's own SECURITY DEFINER RPC call; it needed an `updated_at` column
added (a permanent alias for `created_at`, purely so the sync engine's
hardcoded delta-column assumption holds) since the row is otherwise
immutable. `message_log` has no Dexie table or repo at all — the app never
reads or writes it directly.

`create_feedback_request(p_visit_id uuid) returns table(...)` (Phase 1,
added after the outbox-creation gap above was found) — `security invoker`,
EXECUTE revoked from `public`/`anon` and granted only to `authenticated`.
Derives `clinic_id`/`patient_id`/`therapist_id` from the `visits` row
rather than trusting client-supplied values, then inserts a new
`feedback_requests` row — or, on `ON CONFLICT (visit_id) WHERE status =
'pending'` against the existing `feedback_requests_one_pending_per_visit`
partial unique index (a double-click race), rotates the existing pending
row's token instead of erroring — and returns the full row in one round
trip. The existing `feedback_requests_insert` RLS policy is the real
authorization boundary.

`rotate_feedback_request_token(p_request_id uuid) returns text` (Phase 1) —
`security invoker`, EXECUTE revoked from `public`/`anon` and granted only
to `authenticated`. Rotating an existing row's token is an UPDATE, where
column defaults never fire, so "resend" needs this small RPC rather than
the outbox; the existing `feedback_requests_update` RLS policy is the real
authorization boundary, same as any other invoker-security RPC in this
schema.

**`clinics.google_review_url`** (Phase 3) — nullable text; unset means the
Google review nudge never shows, on either the public thank-you page or
the staff visit-row action, regardless of rating.
`submit_feedback_response(p_token text, p_rating int, p_comment text)
returns text` (was `returns void` through Phase 0-2) — now returns the
clinic's `google_review_url` when `p_rating >= 4` and one is configured,
`null` otherwise; the public thank-you page conditions "Leave a Google
review" on this return value instead of a second round trip. Return-type
changes require dropping the function first (grants don't survive a drop,
so the migration re-states them).

`list_google_review_eligible_requests(p_clinic_id uuid) returns setof uuid`
— `security definer` (unlike `rotate_feedback_request_token` above, this
one must bypass RLS on purpose), EXECUTE revoked from `public`/`anon` and
granted only to `authenticated`. Lets a front_desk caller — who has zero
RLS visibility into `feedback_responses` at all, not just a filtered view
of it — ask "which requests currently qualify for a Google review nudge"
without the function ever returning a rating or a comment, just bare
`request_id`s where `rating >= 4`. The function body re-implements its own
narrower check (`is_clinic_member`) rather than relying on RLS, since RLS
itself is what's being deliberately bypassed here.

#### `appointments` / `appointment_requests` / `clinic_closed_dates` (Patient Communications, Phase 5 + Schedule MVP)
```sql
-- appointments: one confirmed expected attendance (not a billed visit)
id                     uuid PRIMARY KEY
clinic_id              uuid NOT NULL (FOREIGN KEY → clinics.id)
patient_id             uuid (NULLABLE, FOREIGN KEY → patients.id) — resolved at arrival
patient_name, patient_phone  text NOT NULL — raw values, kept after patient_id resolves
therapist_id           uuid (NULLABLE, FOREIGN KEY → therapists.id)
scheduled_at           timestamptz NOT NULL
source                 text NOT NULL (default 'booking') — 'booking' | 'walk_in'
location               text NOT NULL (default 'clinic') — 'clinic' | 'home' | 'ward'. Set by `p_location` on `confirm_booking_slot`, `confirm_booking_series` and `start_walk_in` (optional; the app omits it for a clinic booking). Public online booking is always clinic until staff confirm it
                        (start_walk_in: a visit in progress started at the desk)
series_id              uuid (NULLABLE, indexed) — shared by the sessions of one
                        repeat booking (confirm_booking_series)
duration_minutes       integer NOT NULL (default 30, CHECK 5–240) — Schedule MVP;
                        backfilled from clinics.slot_duration_minutes
status                 text NOT NULL — 'confirmed'|'rescheduled'|'no_show'|'cancelled'|'arrived'
request_id             uuid (NULLABLE, FOREIGN KEY → appointment_requests.id)
visit_id               uuid (NULLABLE, FOREIGN KEY → visits.id)
location               text NOT NULL (default 'clinic'; clinic|home|ward) — where it happens; set by the booking sheet's Place row (`defaultBookingLocation`) or in-form toggle in New Visit (`[ OP | Home ]`), carried by the booking RPCs' `p_location`. In the schedule timeline, therapists see both OP slots and Home visits on their agenda with Sky Blue Home markers (`HomeBadge`/`HomeGlyph`), preventing double booking across places. Patient records and visit history display semantic place badges (`OP` teal, `Home` sky blue, `IP` plum).
reschedule_count       integer NOT NULL (default 0)
previous_scheduled_at  timestamptz (NULLABLE)
created_by, updated_by uuid (NULLABLE)
created_at, updated_at timestamptz NOT NULL

-- clinic_closed_dates: one row per closed calendar day (holiday / one-off closure)
id           uuid PRIMARY KEY
clinic_id    uuid NOT NULL (FOREIGN KEY → clinics.id)
closed_date  date NOT NULL — UNIQUE (clinic_id, closed_date)
label        text (NULLABLE) — "Diwali", "Staff training"
removed_at   timestamptz (NULLABLE) — soft delete: the sync pull only sees
             upserts, so "reopen" sets this instead of deleting the row
created_at, updated_at  timestamptz NOT NULL (set_updated_at trigger)
```
**`appointment_requests` enquiry columns (Enquiries Phase B, migration `20261225110000_enquiries.sql`; applied live 2026-12-19
).** `kind` text not null default `'appointment'` (`appointment` | `general`); `referring_source_id`
→ `referring_source_catalog` (the clinic's Referral source, shown as "Source"; not to be confused with `source`, the
row's origin `online` | `staff`); `topic` (`fees` | `condition_or_service` | `availability` | `other`, general only);
`first_contact_at` (set once); `last_contact_result` (`spoke` | `no_reply`), `last_contact_at`, `last_contact_by`,
`last_contact_note` (latest only); `follow_up_on` date; `closed_reason` (`chose_another_provider` | `cost` |
`timing_or_location` | `not_suitable` | `unable_to_contact` | `information_only` | `duplicate` | `other` | `lapsed`;
only on `declined` rows; null on legacy declines = "Not recorded"), `closed_note`, `closed_at`, `closed_by` (null for
lapsed). `status` keeps pending (Open) / confirmed (Booked) / declined (Closed). RPCs (security definer, admin or front
desk of the row's clinic, authenticated only): `add_enquiry(clinic, kind, name, phone, email?, therapist?, notes?,
date?, time_of_day?, referring_source_id?, topic?) → uuid` (general refuses day/time/therapist; source must be an
active one of the clinic; `source = 'staff'`), `log_enquiry_contact(request, result, note?, follow_up_on?)` (open
rows; follow-up not in the past, clinic date; replaces the follow-up), `close_enquiry(request, reason, note?)` (open
rows; `other` needs a note; `lapsed` refused), `reopen_enquiry(request, follow_up_on?)` (declined and never booked →
pending, clears `closed_*`), `set_enquiry_kind(request, 'appointment', therapist?, date?, time_of_day?)` (open general
→ appointment only). `confirm_booking_slot` (with `p_request_id`) and `confirm_appointment_request` refuse a general
enquiry. `add_waitlist_entry` and `decline_appointment_request` stay for older apps (the latter now also stamps
`closed_at`/`closed_by`). `submit_appointment_request` preselects the clinic's active "Online" source (name match,
case-insensitive). `enquiry_auto_lapse()` (pg_cron `enquiry-auto-lapse`, hourly at :05) closes an open row as
`lapsed` once the clinic's today reaches 7 days after the later of `preferred_date` and `follow_up_on`, or, with no
preferred date, 30 days after receipt if that is later; partial index `(clinic_id, preferred_date) where status =
'pending'`. The `appointment_requests_push` trigger now fires only for `source = 'online'` and `kind = 'appointment'`.
Managers (2026-12-30, `20261230100000_enquiries_managers_and_reopen.sql`): every enquiry function above (add, contact,
close, book, decline, set kind, waitlist) and the SELECT policy also accept `is_manager`, matching the app, where a
manager sees the Enquiries card. `reopen_enquiry` sets `follow_up_on` to today + 3 when the row would lapse again at
once (today at or past `preferred_date` + 7, or created + 30 with no preferred date) and no date was sent; the app
sends that date explicitly (`reopenFollowUp` in `domain/enquiry.ts`). App side: "needs attention" (`needsAttention`:
open, with a follow-up due or overdue, or New and over 24 h old) drives the Workspace Enquiries tile, the card's
amber "N need attention" chip, and the Open list order (`workOrder`: needs-attention rows first, then the rest,
past-day rows last, oldest first within each); a later reminder keeps even a never-contacted row out of it. The Schedule
badge and the notification bell count `enquiryAlerts` instead: enquiries nobody has contacted, from the moment they arrive,
plus calls due or overdue ("2 new enquiries, 1 enquiry call due"); people waiting for a later call are not counted. Every enquiry date
(today, closed date, duplicate and booked notes) uses the clinic's zone, not the device's.
Mode and next step (2026-12-31, `20270213100000_enquiry_next_step.sql`): `contact_mode` (`walk_in` | `phone` | `whatsapp` |
`social`, null on online and older rows). `record_enquiry(clinic, kind, name, phone, next, follow_up_on?, contact_mode?,
therapist?, notes?, date?, time_of_day?, referring_source_id?, topic?) → uuid` adds, logs the contact and applies the next
step in one transaction (`book` | `check_in` | `follow_up` | `close`; a general enquiry that is booked or checked in becomes an
appointment request and keeps its topic). `enquiry_checked_in(request, appointment)` confirms it with the walk-in's appointment.
Enquiries page (`/enquiries`, `features/enquiries/EnquiriesPage.tsx`; admin, front desk and manager; reached from the
Workspace card's **See all**): the same `EnquiriesList` in `full` mode (columns from iPad up; `EnquiryCard`s on phones, in the Schedule panel and in the Workspace card on a computer), so every open row is listed with kind chips (All
open / Needs attention / Appointment requests / General enquiries), a search over name, phone digits, notes, topic and Source, Booked and Closed history paged 20 at a
time (**Show N more**), a "N need attention" chip and **+ Enquiry**. From iPad up (`tab:`) the rows are a 6-column table (Name with phone / Asked for with note / Received with source / Status with last contact, or Appointment, or Outcome / Contact: Call and WhatsApp / Action at the right edge: Update and Book, or History and Reopen) under a header row, in the same style as the Appointments table; the Workspace card uses the same table (`table` prop). Phones and the narrow Schedule panel stack the same parts. Book opens the booking sheet there; closing from this
page does not offer the "tell them" message (the Workspace and Schedule do). Numbers → Enquiries adds **Usual time to first contact** (median)
(`firstContactAt` minus `createdAt`) and **Calls overdue** (open rows whose follow-up date is before the clinic's
today), and the card is shown to managers too.
Hardening (2026-12-31, `20261231100000_enquiries_hardening.sql`): `appointment_requests` has a NOT VALID length check
(name 200, phone 40, email 200, notes 2000, preferred time text 100); `submit_appointment_request` also refuses over-long
fields with a friendly message, a 4th open online enquiry from the same phone at one clinic, and more than 40 online
enquiries per clinic per hour (on top of the per-IP limit). Trigger `appointments_reopen_enquiry`
(`enquiry_reopen_on_cancel`, never raises): when an appointment linked to a booked enquiry is cancelled, the enquiry goes
back to Open with follow-up due today (clinic date) and `appointment_id` cleared. **SQL checks** (rolled back, 36): `supabase/tests/enquiry_checks.sql` (add, contact log, close, reopen, auto-lapse, who may use them). **Retention:** `enquiry_retention()`
(pg_cron `enquiry-retention`, daily 03:20, not callable by app roles) deletes enquiries closed without a booking more than
one year ago (the tombstone trigger carries the delete to devices); booked enquiries are kept. Phone matching in the
enquiry screens (duplicate and booked notes, the page search, do-not-message) goes through `phoneKey(value, countryCode)`
in `domain/phoneDigits.ts` (national number without the country code or a leading 0) instead of the last 10 digits;
`lastTenDigits` remains in the schedule, similar-patient and patient-flag code until those are moved over.
Patient match and link booking (client only): in the Add enquiry sheet, a typed number that belongs to a patient shows "This
number belongs to <name>, an existing patient" with **Use this patient** (fills the name). In the booking sheet
(`BookSlotSheet`, admin / front desk / manager, single new booking only), when the person's number matches an open
appointment request (`linkableEnquiry` in `domain/enquiry.ts`, oldest wins) a checkbox "Also mark <name>'s open enquiry
as booked" is on by default and sends that request id to `confirm_booking_slot`, so the enquiry leaves the open list.
Contact log (2026-12-31, `20261231110000_enquiry_contact_log.sql`): table `enquiry_contacts` (request_id cascade, clinic_id,
result `spoke`/`no_reply`, note ≤ 2000, contacted_at, contacted_by; RLS SELECT admin / front desk / manager, no write
policy). `log_enquiry_contact` still updates the latest `last_contact_*` on the enquiry and now also inserts a row; the
existing latest contacts were backfilled. `list_enquiry_contacts(request)` returns them newest first (authenticated;
admin / front desk / manager). The table is not synced to devices: **All contacts** in Update and the **History** pill on a contacted Booked or Closed row (`ContactHistorySheet`)
read it online, through the shared `ContactHistoryList`. Numbers → Enquiries has a **By type** block (`EnquiryStats.byKind`: appointment
requests with received / booked % / attended, general enquiries with received / closed / open). Phone matching: `phoneKey`
now also drives `patientAttendance`, `nextAppointmentFor`, `findSimilarPatients`, `certainPatientMatch` (optional
`countryCode`, the clinic's code passed from the booking, start-visit and patient sheets) and the unlinked-patient key in
`patientFlags`; the "same person" test is a national number of 7+ digits instead of exactly 10.

RLS: `appointments` SELECT is clinic-member-wide; `appointment_requests`
SELECT is admin/front_desk/manager; `clinic_closed_dates` SELECT is clinic-member-wide
(RLS was missing entirely on this table until `20261001100000`). None of the
three has a write policy — every write is a SECURITY DEFINER RPC:
`confirm_booking_slot`, `create_appointment_staff`, `reschedule_appointment`,
`cancel_appointment`, `mark_appointment_no_show` (all gated by
`can_manage_appointment`, overlap checked by `therapist_has_overlap` using each
row's `duration_minutes`), `mark_appointment_arrived` / `link_appointment_visit`
(any clinic member), `confirm_booking_series` (same rules as a single booking,
all-or-nothing; clashes listed as UTC ISO times the client localises) /
`cancel_appointment_series(series, from)`, `set_therapist_working_hours`
(admin/front_desk only — see **Shift-based scheduling** for
`create_shift_template`, `update_shift_template`, `assign_shift`,
`assign_custom_hours`, `request_shift_assignment`, `request_custom_hours`,
`approve_shift_assignment`, `decline_shift_assignment`, `set_break_placement`,
all on `shift_templates`/`therapist_shift_assignments`, the same RPC-gated,
no-direct-write pattern as this table),
`start_walk_in(clinic, therapist?, name, phone?, patient?, location?)` (arrived
walk-in, no overlap check; own therapist or admin/front desk/manager; a null
therapist = "Any therapist", admin/front desk/manager only; a repeat for the
same person and therapist today returns the walk-in already waiting; an
unknown patient id raises "not saved yet"; migration `20261216100000`),
`clinic_has_desk(clinic)` (any member: is there a front desk login or a
non-treating manager; shows or hides Check in only), `restore_appointment_slot`
(drag Undo, see Review fixes below), and
`set_clinic_closed_dates` /
`remove_clinic_closed_dates` (admin/front_desk, ranges up to 366 days). The
public `get_booking_availability(slug, start, end)` returns weekly closed
days, live (`removed_at is null`) closed dates, and non-cancelled
appointments with their `duration_minutes`, plus `therapistHours` (id → working_hours
for active therapists with custom hours). `reschedule_appointment(id, at, duration?, therapist?)`
(drop-and-recreate, pattern 3c): reassigning needs `can_manage_appointment` for both the
current and the new therapist. Only a new start time or date is a move (`20261231130000_reschedule_counts_time_changes_only.sql`):
a pure resize, or handing the same slot to another therapist, leaves `reschedule_count`, `previous_scheduled_at` and
the status alone.
**Transferring a booking to another therapist** is admin / front desk only: the therapist's name in the appointment
details panel is a dropdown (`ChangeTherapist`, shows "Unassigned" when nobody is; same date and time, therapists already booked
then are disabled, off-hours is allowed with a warning, and only people in the booking's own department are offered), or dragging the block into the other therapist's column and
confirming. The reschedule sheet keeps the therapist fixed.
**Review fixes** (`20261004100000_schedule_review_fixes.sql`):
- **No double booking under concurrency**: trigger `appointments_overlap_guard`
  (BEFORE INSERT OR UPDATE on `appointments`) takes a per-therapist
  `pg_advisory_xact_lock` and re-runs `therapist_has_overlap`, so two bookings at the
  same moment can't both commit. It skips walk-ins (`source = 'walk_in'`), cancelled
  rows, unassigned rows and updates that don't change the time, length or therapist
  (status changes, sync re-saves).
- `confirm_booking_series` compares requested starts by position, so duplicate
  timestamps in one request are flagged as clashes.
- `cancel_appointment_series` requires `can_manage_appointment` for **every** session it
  would cancel (sessions can have been moved to another therapist).
- `restore_appointment_slot(id, at, duration, therapist|null, status, reschedule_count,
  previous_scheduled_at)` backs the calendar's Undo after a drag. It restores the exact
  previous state, including Unassigned (admin / front desk only), and can only wind
  `reschedule_count` back, never forward.
- The `clinic_closed_dates` dedup in `20261001100000` breaks `created_at` ties on
  `ctid`, so a rebuild with duplicates from one transaction no longer aborts.
All three are synced, read-only Dexie tables (`ALL_SYNCED_TABLES` without
`CLIENT_WRITABLE_TABLES`); `clinic_closed_dates` arrived in Dexie `version(20)`,
and `repos.clinicClosedDates.listByClinic` filters out soft-deleted rows.
**Deploy order**: apply the migration before shipping the client — the sync
pull of `clinic_closed_dates` needs its `updated_at` column.

#### `audit_log`
```sql
id           bigint PRIMARY KEY
clinic_id    uuid (NULLABLE, no foreign key: rows outlive a deleted clinic)
table_name   text NOT NULL
row_id       uuid NOT NULL
action       text NOT NULL — 'insert' | 'update' | 'delete'
old_data, new_data  jsonb (NULLABLE)
changed_by   uuid (NULLABLE, FOREIGN KEY → auth.users.id)
changed_at   timestamptz NOT NULL
```
RLS: only the clinic's **admins** read it (`20270112100000_audit_log_admin_only.sql`), because `old_data`/`new_data` hold
whole rows, clinical notes included. Nobody writes it directly; `audit_row_change()` does. Not in realtime, not read by
the app. Any new table that copies clinical rows needs the same care. Checks: `supabase/tests/audit_log_checks.sql`.
**Deleting is complete:** when a patient or clinic row is deleted, by any route, the deferred triggers
`patients_purge_audit` / `clinics_purge_audit` remove their copies here at the end of the transaction
(`purge_patient_audit()`), so a deleted patient cannot be recovered from the log. Invoice copies are kept for a deleted
patient, as the invoices are. Edits, and removing one visit or payment, stay logged. `screening_responses`,
`return_to_sport_responses`, `scoliosis_screening_responses`, `face_scale_responses`, `facial_palsy_assessments` and
`ai_generation_log` follow the `consultation_notes` rule: not readable by front desk or a manager who does not treat.

#### `no_return_reason_catalog`
```sql
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
name            text NOT NULL
is_closed       boolean NOT NULL
active          boolean NOT NULL (default true)
created_by, updated_by  uuid (NULLABLE)
updated_at      timestamptz NOT NULL
```
Every clinic gets an 8-item starter set (Moved away / relocated, Discomfort
with treatment, Cost / could not afford, Recovered — no longer needed care,
Switched to another provider, Lost contact / unreachable, Scheduling
conflict, Referred elsewhere) — seeded by `create_clinic_with_admin()` for
new clinics and by a one-time backfill migration for existing ones. Fully
editable afterward from Reports' "Manage reasons" panel (add / deactivate /
mark "counts as closed"); the starter rows aren't locked, just pre-filled.

#### `referring_source_catalog`
```sql
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
name            text NOT NULL
detail_label    text (NULLABLE) — label for the follow-up detail field this
                source needs (e.g. "Referring doctor"), null if it needs none
is_patient_referral boolean NOT NULL (default false) — the source whose form offers a registered-patient picker
                (R1). A per-row flag, not a name match (admins can rename). Backfilled for "Word of mouth"; trigger
                `referring_source_catalog_patient_referral` sets it on any new row named "Word of mouth" (covers every seeding path).
active          boolean NOT NULL (default true)
created_by, updated_by  uuid (NULLABLE)
updated_at      timestamptz NOT NULL
UNIQUE (clinic_id, name)
```
Clinic-editable list of referral channels (with an "A patient referred them" switch in Settings → Referral sources toggling `is_patient_referral`, RF5; `searchReferrers` matches name, Patient ID, phone and alternate phone, RF4; R2 scopes `<datalist>` detail suggestions per source, normalises doctor/hospital names via `normalizeReferrerName`, and reports clinic-wide Option A conversion — registered, visited ≥ 1 visit, returned ≥ 2 visits or a package [RF3] — hidden under a department filter [RF1], with 0-visit sources kept out of the pie and labelled `N registered` [RF2]) shown when adding/editing a
patient (Settings → General → Referral sources; it used to be a view of the Services tab), same add / hide-not-delete / edit
pattern as `no_return_reason_catalog`. A source's `detail_label` is its optional follow-up question (the extra box on the patient form). Seeded with the app's original six
labels (Hospital referral, Doctor referral, Walk-in, Word of mouth, Online,
Other) for every clinic — new via `create_clinic_with_admin()`, existing via
a backfill migration. `patients.referring_source_id` is the source of truth
for patients tagged after this catalog existed; the legacy
`patients.referring_source` enum column is kept (not backfilled) so older
patients keep displaying via the old `REFERRING_SOURCE_LABELS` fallback —
see `domain/referralStats.ts` for how both are reconciled.
Every clinic also has **Google** and **Social media** (which asks which one), beside Online, which the public booking page
uses: `20270214100000_google_and_social_media_sources.sql` adds them once where a clinic has no source of that name (a hidden
one stays hidden), and the `clinics_seed_google_and_social_sources` trigger gives them to new clinics.

**Patient-to-patient referrals (R1/R2, 2026-12-06; migration `20261206120000_patient_referred_by_patient`).** When the chosen source has `isPatientReferral` (fallback for rows cached before the column: the name "Word of mouth"), Add/Edit Patient shows a **Referring patient** search (`ReferringPatientPicker`: name, Patient ID start or phone digits; never the patient being edited; archived patients not offered) and keeps the typed name only as the fallback ("Or type the name if not registered"). Picking stores only `referredByPatientId`; switching the source clears it. Profile header: "Referred by <link>", `Name (archived)` for a soft-deleted referrer, `Referred by a patient (not found)` for a missing one, and a quiet "Referred N patients" list (non-deleted) on the referrer's profile (`src/domain/patientReferral.ts`). Other sources' detail field suggests names already saved for that source (native datalist, spellings merged). `patientService.update` refuses a self-referral and a referrer from another clinic. `push()` upload order is not changed: a referred patient can reach the server before its referrer (FK `23503`, not a permanent failure) and simply retries.

#### `treatment_catalog`
```sql
id              uuid PRIMARY KEY
clinic_id       uuid NOT NULL (FOREIGN KEY → clinics.id)
name            text NOT NULL
active          boolean NOT NULL (default true)
created_by, updated_by  uuid (NULLABLE)
updated_at      timestamptz NOT NULL
UNIQUE (clinic_id, name)
```
Clinic-editable list of treatment types (Manual Therapy, Exercise Therapy,
Kinesio Taping, ...), managed from Settings → Services & treatments →
Treatments (chips, most used first; referral sources moved to General as
"Referral sources" card). Independent of
the billing-side `service_catalog` — one visit is
billed under one service package but can record several treatment types
performed via `visits.treatment_ids`, picked from the catalog on both the
visit-logging and edit-visit forms — plus a free-text add-on
(`visits.treatment_notes`, the same field clinical shorthand notes always
used) for anything not in the list, grouped under one "Treatments" field
on both forms. Displayed as a single combined "Treatments" column/cell
everywhere the visits table shows it (Ledger, Workspace, Patient Profile)
— catalog names joined by commas, then the free-text add-on after a dash
if present (`treatmentsDisplayText` in `components/VisitCard.tsx`) — not
two separate columns. Independent of Core Assessment/clinical docs too, so
it works for every clinic regardless of `clinicalDocsEnabled`. Patient
Profile's Care plan card shows a per-package breakdown (e.g. "Manual
Therapy: 4 · Exercise: 6") computed client-side from the patient's own
visits — no separate
aggregation query. Seeded with a 6-item starter set for every clinic.
Also shown as a toggleable "Treatments" column/row on the Visits table
(Ledger, Workspace, Patient Profile) — a separate `VisitColumnKey` from the
pre-existing free-text `'treatment'` (treatmentNotes) column.

#### `clinic_module_settings`, `clinic_entitlements` — live at the RLS layer, zero client integration
Not dead — `can_use_module(clinic_id, module_key)` (defined in
`20260718000001_module_registry.sql`, revised in
`20260721000001_entitlements_audit_log.sql`) checks `clinic_entitlements`
(fail-open: no row = entitled) then `clinic_module_settings` (fail-closed
otherwise, further gated by the caller's `clinic_members.role` against
`allowed_roles`), and is called from the insert/update RLS policies on
`consultation_notes`, `face_scale_responses`, and `facial_palsy_assessments`.
Every write to those three tables runs through it today.

What's genuinely missing is the **client side**: no Dexie table, no repo,
no sync, no UI anywhere in `src/` reads or writes either table — so nothing
in the app currently sets a narrower entitlement or surfaces a "this module
is off" state. In practice every clinic reads as fully entitled, because
nothing has ever populated `clinic_entitlements` with a restrictive row,
and every clinic gets a `clinic_module_settings` row for `'consultation_notes'`
seeded `enabled = true` (both the one-time backfill and the
`seed_default_module_settings()` AFTER INSERT trigger, in
`20260721000001_entitlements_audit_log.sql`). This is `can_use_module()`'s
**real, always-on gate for whether a note can be written at all** — but
there's no Settings toggle for it, so it stays on for every clinic by
construction, indefinitely, until someone writes SQL by hand.

**This is easy to conflate with `clinics.clinical_docs_enabled` (client-side,
has a Settings toggle) — but they act at different layers and never
conflict.** `can_use_module()` decides whether a note *can be written*
(server-side, RLS, always on). `clinical_docs_enabled` is a client-side
*visibility* flag deciding which clinical-documentation surfaces render.
Four read it:

| Surface | What `clinical_docs_enabled` gates |
| --- | --- |
| `visitService.ts` | auto-flags a new visit `clinicalStatus: 'pending'` |
| `NewVisitPage.tsx` | the "Add clinical note" / "Add session note" CTA on the post-save screen |
| `LedgerPage.tsx` | the "Needs a note" filter checkbox |
| `ReportsOverviewPage.tsx` | the modality-usage chart (query, nav entry, section) |

**Which visits get a note reminder (2026-12-24, `domain/noteReminders.ts`).** Most clinics do not write a note for every visit,
so `clinics.note_reminders` picks what is asked for. Visits are flagged `clinical_status = 'pending'` exactly as before;
`noteDueVisitIds` decides which pending visits are worth a reminder, so changing the setting applies at once, both ways.
- `key` (default): the first visit; the first after 90 days away; a visit logged with a different condition; the latest visit
  if a progress review was due by then (the patient's own cadence, one reminder, not one per visit). One note covers a day.
- `every`: each visit without a completed note.
- Reminders switched off (`clinical_docs_enabled` false): none. The app leaves `clinical_status` unset then, but the column
  defaults to `'pending'`, so those visits (and every visit logged before reminders were turned on) read as pending.
- A completed assessment that belongs to no visit (started from the Patient page) stands for the patient's first visit; the
  therapist's own open draft of one is listed once in notes pending, as the draft.
- A visit row shows the patient's open visit-less assessment draft only on the first visit (`noteForVisit`), so an old draft
  never hides "+ Session note" on later visits.
- `consultationNoteService` fills in a note's visit on every save when the appointment it was started from has one by then,
  and never drops a link already made; completing it documents that visit.
- A flare-up is known only from a note, so it is not a reminder.
- *Always use this rule* (`useNoteReminders` for lists; `noteDueVisitIds` with **all** the patient's visits elsewhere), never
  `clinicalStatus === 'pending'` alone, for anything that asks for a note: Needs attention and the Notes tab count, notes
  pending, the Ledger's **Needs a note** filter, the amber note button, the main button on Visit logged.
  Each passes the patient's own review cadence (`cadenceOf`). Someone who cannot write notes (front desk) gets no note button
  on Visit logged.
- *A reminder, not a gate:* every pending visit keeps its note button, plain instead of amber.

**One surface differs from those four, deliberately.**
`PatientProfilePage`'s `ConsultationNotePanel` — "New note" / "Continue
draft" — is gated on role (`canViewClinicalNotes`, i.e. every therapist,
never front desk) and *not* on `clinical_docs_enabled`. **Confirmed
intentional, not an inconsistency to fix:** notes access is role-based only
— every therapist always has it, full stop. The `clinical_docs_enabled`
surfaces above are a separate, opt-in layer on top of that baseline: does
*this clinic* want note reminders, the "Needs a note" filter, and
the modality report — a workflow/reporting preference, not an access gate.
A clinic with the flag off still has every therapist able to write notes
from Patient Profile at any time; it just isn't nudged to do so on every
visit or tracked for completeness.

**Rule for any new consultation-notes entry point:** gate on
`canViewClinicalNotes` for access (matches Patient Profile). Gate on
`clinical_docs_enabled` only if the new surface is itself a reminder/filter/
report in the same spirit as the four above — not if it's a place to
actually write a note, which should behave like Patient Profile's baseline
and stay available regardless of the flag.

**Confirmed not tier-gated either** — no `PlanFeature` in `src/domain/plans.ts`
covers clinical notes today, by design (its own docstring excludes
"anything clinical-note- or advanced-module-content-shaped ... still open
design work"). **Tier restriction — note printing:** Starter cannot print or save-as-PDF a clinical note, session log or insurer packet. `PlanFeature` `notePrinting` (Starter off, Solo and above on) feeds `usePermissions().canPrintNotes`; `NotePrintPage`, `SessionLogPrintPage` and `InsurerPacketPage` render a `LockedSectionNotice` instead of the document (so a typed URL gets the same answer), and the entry links (note editor "Print", patient profile "Session log / Insurer packet") become a disabled "· Solo+" label. Writing notes is never gated. Display-level only — printing is client-side.

Note also that no admin-facing control exists for the *real* gate: turning
consultation notes genuinely off for a clinic means flipping
`clinic_module_settings.enabled` for `'consultation_notes'` by hand in SQL.
The Settings toggle does not do this, despite reading like it might.

The `modules` reference table these two originally pointed to was dropped
(`20260820000001_drop_unused_modules_table.sql`), taking its FK on
`module_key` with it via CASCADE. Restored as a plain `CHECK` constraint
(`20260823120000_restore_module_key_check.sql`) against the same seven
keys the `modules` table used to hold: `'gut_screening'`,
`'return_to_sport'`, `'scoliosis_screening'`, `'face_scale'`,
`'facial_palsy'`, `'consultation_notes'`, `'invoicing'`. Don't build new
gating logic on top of this without first confirming the tier-subscription
plan is what's meant to populate it — `can_use_module()`'s fail-open
default is backwards for a paywall and would need to change before these
tables can gate a paid tier.

#### `clinic_plans` — the tier boundary, service-role write only
Added as Phase 0 of the tier-subscription plan
(`20260823120001_clinic_plans.sql`). One row per clinic:

```sql
clinic_plans (
  clinic_id             uuid PRIMARY KEY (FOREIGN KEY → clinics.id, CASCADE)
  plan_tier             text NOT NULL, CHECK in ('lite', 'solo', 'clinic', 'clinic_plus')
  status                text NOT NULL DEFAULT 'active', CHECK in ('active', 'past_due', 'read_only')
  max_members           int NOT NULL       -- logins that are NOT front desk (admin, therapist, manager); tunable per clinic, seeded from tier
  visit_cap_per_month   int                -- NULL = unlimited
  max_therapists        int                -- active therapists, with or without a login; NULL = unlimited (20270109100000)
  max_front_desk        int                -- front desk logins; NULL = unlimited (20270109100000)
  max_roster_therapists int                -- no longer enforced; kept equal to max_therapists for older app versions
  updated_at            timestamptz NOT NULL DEFAULT now()
)
```

RLS is deliberately asymmetric: `clinic_plans_select` lets any clinic
member read their own clinic's row, and there is **no write policy at
all**. With RLS enabled and zero write policies, Postgres denies every
`INSERT`/`UPDATE`/`DELETE` from the `authenticated` role outright — only
`service_role` (which bypasses RLS) can write this table. This is the
actual fix for the plan-tier-must-not-be-self-serve-editable problem: a
`plan_tier` column on `clinics` itself couldn't get this property, since
`clinics_update` already grants clinic admins unrestricted column access
and `clinics` rides the client-writable outbox.

Seeded automatically, mirroring `add_creator_as_admin()` and
`seed_default_module_settings()` (both existing AFTER INSERT triggers on
`clinics`): `seed_default_clinic_plan()` inserts a `lite` / `active` / 1
seat / 50 visits-per-month row for every newly created clinic. All four
existing clinics at migration time were backfilled as `clinic_plus` /
`active` / unlimited — a deliberate placeholder that grandfathers today's
de-facto behavior (nothing has ever been gated), not a real tier
assignment; real per-clinic tiers need deciding before enforcement
(seat cap, visit cap, invoicing gate — none of it is wired up yet) lands
on top of this table.

**Read path (Phase 1):** `useEntitlements(clinicId)` (`src/app/useEntitlements.ts`)
is the sole read point. `clinic_plans` has no Dexie table and isn't part of
the sync engine's generic per-table pull (`ALL_SYNCED_TABLES` in
`src/lib/db.ts`) — that loop assumes every table has an `id` primary key,
and this one is keyed by `clinicId`. Instead the hook fetches it directly
via Supabase, exactly mirroring `useClinicRole`'s pattern: cached as JSON in
Dexie's `meta` table (key `plan:${clinicId}`) so the tier survives offline. Plan updates from Studio reach open browsers via the sync engine's realtime channel into `db.meta`; `useEntitlements` uses whichever of the cached and the freshly fetched plan has the later `updatedAt` (`newestPlan`; a tie goes to the fetched plan), so changes apply without a reload, a stale cache can't hide a newer fetch and a failed cache write can't freeze an old plan. All changes to `clinic_plans` are audited in `platform_admin.clinic_plans_audit`. An unresolved fetch never flashes the
least-restrictive default (`lite`/1 seat/50 visits — the same fail-closed
default `DEFAULT_PLAN` uses when nothing has loaded yet). The hook also
returns `members` (the role of everyone with a login, online-only — `null`
when unknown; `seatsUsed` is its length) and `visitsThisMonth` (computed from local Dexie visits via
`repos.visits.list`, so it works offline). `src/domain/plans.ts` holds the
pure tier → feature map (`tierIncludes()`) the hook's `can()` reads, plus `currentMonthRange()`
— both unit-tested.

**Plan names and contents (owner's decisions, 24 and 25 Dec 2026).** The stored codes never change; people see
`PLAN_TIER_LABELS` (SQL: `plan_tier_label()`). Never type a plan name in a screen or message: use the labels, or
`planAndAbove(feature)` ("Solo and above", "Practice Pro").

| | Starter (`lite`) | Solo (`solo`) | Practice (`clinic`) | Practice Pro (`clinic_plus`) |
|---|---|---|---|---|
| Active therapists, with or without a login | 1 | 1 | 5 | 10 |
| Office logins (admins and managers who do not treat patients) | 1 | 1 | 3 | 5 |
| Front desk logins | 0 | 1 | unlimited | unlimited |
| Visits a month | 50 | unlimited | unlimited | unlimited |
| Exercises / active programs | 10 / 5 | unlimited | unlimited | unlimited |
| Bills (`invoicing`), note printing (`notePrinting`) | – | ✓ | ✓ | ✓ |
| Online booking (`booking`), Sports (`sports`) | – | ✓ | ✓ | ✓ |
| Fascial Manipulation in notes (`fascial`) | – | ✓ | ✓ | ✓ |
| Partner hospital share, its settlement, Credits bill detail (`revenueSplit`) | – | ✓ | ✓ | ✓ |
| Therapist pay, month lock, payslips (`teamPay`), Inpatient (`inpatient`) | – | – | ✓ | ✓ |
| Manager role, leave, attendance, expenses, profit (`hr`) | – | – | – | ✓ |

The numbers above are the starting ones; they live in the database (next paragraph). The ticks live in `TIER_FEATURES`
(`domain/plans.ts`) with the server's copy in `tier_has_feature(tier, feature)` (`20270109110000`);
`planLimits.parity.test.ts` fails if those differ. `fascial` has no SQL row: only the app checks it
(`usePermissions().fmLocked`, false while the plan is unknown), because the server saves a note whatever it holds. On
Starter there is no `+ FM` and no automatic FM switch; a note that already holds FM keeps showing it, a draft with FM can
be finished, and a session note can still open the episode's earlier FM to read. No lock shows in the note; Settings ›
Modules offers it. The full MSK assessment, session notes and safety checks are on every plan. The numbers are *defaults for a tier*: enforcement always
reads the clinic's own `clinic_plans` row (one live clinic has 100 logins). `platform_admin.set_clinic_tier` keeps a
clinic's own numbers and moves the rest. The client and the server both stop at the visit cap + 20 (`VISIT_CAP_GRACE`, compared with the trigger's
`v_buffer` by the parity test).
Sports and Inpatient are still being tested with a few clinics (`domain/earlyAccess.ts`): what a plan "adds" or "includes"
leaves them out for every other clinic.

**Everyone in a clinic counts once (`20270125100000_office_logins.sql`):** a *therapist* (active, treats patients; their login is
included, whatever their role), an *office login* (an admin or manager who does not treat), or a *front desk login*. Stored is
still the total of logins that are not front desk (`plan_versions.other_logins`, `clinic_plans.max_members`: 2 / 2 / 8 / 15);
the office logins are that total minus the therapists (`officeLogins()` in `planNumbers.ts`). `enforce_member_seat_cap` holds
the total. **The exact office limit is in the `invite-therapist` function**, which every new login passes through: the login is
saved before its therapist entry, so only the invite knows whether an admin will treat (`bookable`). The app says it first
(`officeCapReached`, `loginLimitMessage` in `domain/seatCap.ts`). Someone who stops treating patients becomes an office login;
nobody is locked out by it. There is no separate limit on admins. Never show the total to anyone.

**Prices and limits have one home (`20270120100000_plan_numbers.sql`).** `platform_admin.plan_versions` has one row per plan and
start day (a new price is a new row, added as data): monthly price, yearly price per month (paise, null for Starter), therapists, front desk, other logins, visits,
exercises, active programs (null = unlimited). `platform_admin.plan_terms` has, by start day, the last day to join at the
launch price (`launch_until`, null = no end) and what an extra clinic pays (`extra_clinic_percent`). The newest row that has
started is in force, by India's date (`platform_admin.today()`). **A request keeps the prices of the day it was made**
(`plan_requests.priced_on`, `20270122100000`): the email, QR code and WhatsApp message with that amount are already with the
customer. Asking again an hour or more after the last email sends new ones at that day's price. The plan sheet shows no price
while a request is open; **How to pay** does. A row that has started cannot be changed or removed (trigger `keep_started_numbers`): it is the history.
**Never type a price or a limit anywhere else.** Who reads it:
- The server's limits: `plan_tier_defaults(tier)` and `hep_tier_limits(tier)`, which are now `stable`.
- The app: `plan_numbers()` (public) through `planNumbersService`, started in `main.tsx`. The last list is kept in
  `localStorage` (`theranet:plan-numbers`) and refreshed at start, when back online and every 6 hours. Read it with
  `tierLimits(tier)` / `planNumbers()` (`domain/planNumbers.ts`), and `usePlanNumbers()` in a screen that shows them. Until a
  device has a whole list it is `null`: show no price and no number, never a guess. What a clinic may do never depends on it.
- The payment email and page: `plan_request_price(request)`, the only place a request's price is worked out. It answers
  `choices` in rupees, or `hold`, the reason a person must decide (`currency`, `paying`, `unchecked`, `covered`, `creator`, `yearly_ended`, `no_price`).
  With credit, `amount` is what is left to pay, next to `price` and `credit`.
- The website: the public `plans` edge function (`/plans.json` is rewritten to it in `vercel.json`; another host needs the same
  rule, or read the function's own address). Its words come from `_shared/planWords.ts`, generated from `planCatalogue.ts`; it
  answers 503 instead of a list with something missing.
- Tests: `src/test/setup.ts` loads the starting numbers out of the migration.

**Every clinic after a person's first is half price** (Terms), whatever plan the first is on: `is_extra_clinic(clinic)`, first =
the earliest `onboarding_completed_at` among clinics with the same `created_by`; null when no maker is recorded.

**Link with the website.** `/?signup=1&plan=<code>` opens the app on Create account. `captureSignupLink()` (called in
`main.tsx` before the router redirects `/`) keeps a paid plan code on the device for 7 days, newest link first, and email
sign-up also puts it in the account's `user_metadata.chosen_plan`, for an email confirmed on another device. When the
account's first clinic is created (`CreateClinicForm`, not the Add clinic dialog) `requestChosenPlan` sends
`request_plan(clinic, code, 'signup')` once, with `p_billing` when the link also had `&billing=yearly` or `monthly` (kept
beside the plan, `user_metadata.chosen_billing`; the email says "Wants to pay: yearly"); a failure never stops the clinic. The clinic starts on Starter, and Workspace
tells the admin so (`ChosenPlanNote`, until dismissed or the plan is set). All in `features/auth/chosenPlan.ts`.
Create account, and the Google button on Sign in, link to the website's Terms and Privacy Policy; the website's address is only in `src/lib/website.ts`.
`/plans.json` is the plan list the website reads: names, prices, limits, features and modules. After changing a name, feature
or module, refresh the words with `npx vitest run src/domain/planCatalogue.test.ts -u` (the test fails until you do) and
deploy the `plans` function. Plan prices are in rupees only.

**Server checks for features.** `clinic_has_feature(clinic, feature)` (security definer; not callable by `anon` or
`authenticated`, so nobody can ask about another clinic) is true for everything while limits are off. Used by
`issue_invoice`, `check_admission`, `lock_pay_month`, and online booking: `get_booking_clinic_name`,
`get_booking_clinic_info`, `list_booking_therapists`, `get_booking_availability` and `submit_appointment_request` answer
"This booking page is not available." for a clinic without it, as when its switch is off, and `get_public_hep_home` leaves
the booking link out. HR functions keep `clinic_has_hr_tier`, which also needs an **active** plan; the app matches it
(`computePermissions` `planActive`), so HR screens hide on a past due or read-only plan.

**People limits.** Therapists: `domain/roster.ts` (`therapistAddBlocked`) and the trigger `enforce_roster_cap` count every
active therapist row; adding one or switching one on past the limit is refused in the app first (the Add forms,
Start treating patients, the Access card's Treats patients box). Logins: `domain/seatCap.ts` (`loginCapReached(plan,
members, role)`) and `enforce_member_seat_cap` count front desk logins apart from all others; the trigger also runs when a
login changes role. Both triggers let through a row that is already counted, because the sync saves with an upsert, so
in a clinic over its limit every edit still works. Nothing is switched off automatically and visits are never blocked.
Team → Staff shows one line, "Your plan: 3 of 5 therapists · 1 of 3 office logins · front desk logins are free" (`teamLimitsLine`). The client
reads `maxTherapists` / `maxFrontDesk` as null (no limit) for a plan cached before the columns existed. SQL checks (rolled
back): `supabase/tests/plan_limits_checks.sql`. Starter hides "Print" and the session-log / insurer-packet links (the
print pages keep `LockedSectionNotice` for typed URLs).

**Locked features and upgrade requests (2026-12-25).** One sheet stands behind every locked feature, used-up limit and plan
name (every plan side by side is **See plans**, below): `PlanSheet` (`src/components/PlanSheet.tsx`), opened by the pill `PlanLock`. It says what you get in three short
lines, what else the plan has, the price, and **Request upgrade**. What it says comes from `domain/planOffer.ts`
(`planOffer(ask, tier, clinic)`, where `ask` is a feature, a limit or a plan; `planAdds`, `includedFeatures`,
`priceLines`). Rules, all in `usePlanLock`: **admins only** (other staff see nothing), never while the plan is still
loading or limits are off, nothing when no bigger plan has it, and nothing opens on its own. Never offered while a note is
being written.

| Where | What an admin sees |
|---|---|
| Visit logged card, plan without bills, a visit with a price | "Send a bill with Solo" |
| A **completed** note (header; phone ⋯ menu for an assessment), and Notes tab with a session log | "Print · Solo", "Print session log · Solo" |
| Numbers → Payouts, Expenses | The tab stays and shows the sheet's content (`PlanPanel`). HR in the plan but switched off: no Expenses tab, as before |
| Team → Staff | "Add another therapist · Practice includes 5 therapists" once every therapist is used; **Upgrade** in Needs attention when over |
| Settings → Modules, Invoicing, Online booking, Partner revenue share, and a typed print link | The plan pill, or "See what you get" |
| Visit limit notice and block | "Request upgrade" |
| Settings → Account | "Practice adds" with **See Practice** / **See Practice Pro**, and "Upgrade to Practice requested on 3 Jan" |

Prices are in rupees only, so a clinic with another `currency_code` sees none (§0e). The yearly price is a launch price for
clinics joining by `launchUntil` (30 June 2027 to start with); after that only the monthly price shows. The yearly total is
always beside its monthly figure.

Requests are rows in **`plan_requests`** (`20270110100000_plan_requests.sql`): `clinic_id`, `requested_tier`, `source`
(`signup | locked | limit | second_clinic | account`), `feature` (what was tapped), `note`, `created_by`, `created_at`,
`handled_at` (null = open), `billing` (`yearly | monthly`, null when not said; `20270111100000_plan_request_billing.sql`). RLS: the clinic's admins read; nobody writes directly. `request_plan(clinic, tier, source,
feature, billing)` is admins only, refuses a plan the clinic already has, and keeps **one open request per clinic and plan** (asking
again keeps the first date and notes the latest thing tapped). Reaching the plan closes its request (trigger
`clinic_plans_close_requests`). Server-only and online: `planRequestService`, not synced.

**The email to support is sent by the database, not the browser** (`20270116100000_plan_request_email.sql`). Saving a request
fires `plan_requests_email`, which calls `brevo-mailer` with the hook secret; the cron job `plan-request-emails` (every 10
minutes, only while one is unsent) calls it again. The mailer takes what is due with `claim_plan_request_emails()` (service
role only; it also marks the try, so two runs never send the same one), tries Brevo three times, logs a failure, and
records success with `mark_plan_request_emailed()`. A failed one waits 10, 20, 30 … minutes, up to 6 hours, for as long as
the request is open. `emailed_at` empty with several `email_attempts` means the email is failing; both are in the owner's
list. Asking again an hour or more after the last email sends a new one.

**The customer is emailed how to pay in the same run** (`_shared/paymentEmail.ts`, `20270117100000_plan_payment_email.sql`):
amount, UPI ID, a QR code attached as a picture, and what to do next. Reply goes to support. The owner still checks the bank and
switches the plan on by hand. It is sent only when the list price is certainly right; otherwise nothing goes to the customer and
the **Payment email** row in support's email says why: a paid plan with no payment recorded, a last payment nobody has checked, credit that pays for it all, no recorded maker (so nobody knows
whether it is an extra clinic), a currency other than INR, no confirmed address, the
yearly launch price has ended, or no UPI ID. The UPI ID and the name shown come from the function secrets **`PAYMENT_UPI_ID`** and
**`PAYMENT_UPI_NAME`** (never in git: the repository is public); without them no customer is emailed. `payment_emailed_at`
keeps a retry of support's email from sending the details twice. The price comes with the request (`plan_request_price`);
an extra clinic's says "half price for an extra clinic". Support's email also has **Send price on
WhatsApp** (`paymentWhatsApp`): a wa.me link, for the owner to press, that opens the same details as a message to the clinic's
number (or asks who to send it to when there is none). It is offered when the price needs a person too, with the amount left
blank to fill in; not for a clinic outside rupees or before the UPI ID is set.

**The payment page, `/pay/<request id>`** (also a clinic's renewal link: see "Agreed price and payments") (`PlanPaymentPage`, public, no login; `20270118100000_plan_payment_page.sql`): clinic,
plan, amount (a yearly/monthly choice when they had not said), **Pay with a UPI app** (a `upi://` link, on touch screens only),
the QR code, the UPI ID to copy, and **I have paid** (or, when a person has to look first, where to email the reference number). Mail apps and WhatsApp do not open `upi://` links, so
the messages link here. Someone who picked a paid plan on the website lands on it as soon as their first clinic is ready
(`CreateClinicForm`, only when it can be paid now, after at most 4 seconds; otherwise Workspace), and **How to pay**
(`HowToPay`) opens it from Workspace, the plan sheet and Settings → Account. Everything on it comes from the **`plan-payment`**
edge function (`plan_request_payment`, service role only): never from the link, so a link cannot show another UPI ID or
amount, and no person's name, email or phone is given out. The request id is the key. It uses the same price rules as the
email: `ask` ("We'll confirm your price") when the price needs a person, `closed` once the request is handled. The page cannot
know that someone paid. The links use the app's address (`APP_ORIGIN` secret, default the live app).

The owner of TheraNet reads `platform_admin.open_plan_requests`. SQL checks (rolled back):
`supabase/tests/plan_requests_checks.sql`.

No UI reads this yet — Phase 1 only builds the read path. Enforcement
(Phase 2) and the Settings `plan` section (Phase 3) are what consume it.

**Enforcement (Phase 2):** four gates, all reading `clinic_plans` directly
(server-side) so none of them can be bypassed by a client that doesn't call
`useEntitlements()`:

- **Invoicing** — `issue_invoice()` checks plan status and tier *before*
  the pre-existing `clinic_entitlements('invoicing')` /
  `billing_enabled` / `invoicing_access` chain. Full precedence: **plan
  status (`read_only` blocks outright) → plan tier (`lite` blocks) →
  `clinic_entitlements` → `billing_enabled` → `invoicing_access`.** Each
  layer raises its own distinct error message.
- **New patients** — `enforce_clinic_plan_on_patient_insert()`, a
  `BEFORE INSERT` trigger on `patients`, blocks while `status <> 'active'`.
  Edits to existing patients are unaffected — only new rows are gated.
  Edits of a patient or visit that already exists always pass, whatever the plan's status (the sync's upsert fires this
  trigger for them too; `20270209100000`).
- **New visits** — `enforce_clinic_plan_on_visit_insert()`, a
  `BEFORE INSERT` trigger on `visits`, blocks while `status <> 'active'`,
  and separately enforces `visit_cap_per_month` **with a +20 buffer**
  (a hard block at the exact cap risks losing a real visit to a
  multi-device offline-sync race — the buffer absorbs that, the client
  pre-check below is the real day-to-day gate). Counted by the visit's own
  `visit_date`'s calendar month, not today's date — this is also what
  makes `importVisitsService.ts`'s bulk historical importer safe with no
  special-casing: it writes through this exact same insert path (no
  separate RPC to exempt), but imported rows are virtually always dated in
  past months, so they don't touch the current month's count. A same-month
  bulk import can still hit the buffer.
- **People limits** — the `invite-therapist` edge function checks the login limit for the role
  and, for someone who will treat patients, the therapist limit, before it creates or re-links an
  account, so nobody is left with a login but no place in the clinic. Fails open if a clinic somehow
  has no `clinic_plans` row (every clinic is seeded one). The same limits are database triggers
  (`enforce_member_seat_cap`, `enforce_roster_cap`), because the insert policies let a clinic admin
  add a row straight through the API. See "People limits" above.
- **Client pre-check** — past the cap, visits still save with a notice, up to the same +20. Then Log visit shows
  `VisitsUsedUp` **instead of the form**, so nobody fills it in for nothing (`useVisitsUsedUp`; never before the plan is
  known, and a form already started stays). `save()` checks again, counting "Also log on other dates".

Deliberately **not** touched: `can_use_module()` / `consultation_notes` /
the five assessment-module keys. `clinics.clinical_docs_enabled` and
`clinic_module_settings('consultation_notes')` were previously suspected of
being two conflicting gates on the same feature; traced precisely, they act
at different layers — server-side write permission vs. client-side surface
visibility — and never conflict. See the dead-infrastructure section above
for the full mechanism, including a real inconsistency it surfaced (Patient
Profile's notes entry point isn't gated by `clinical_docs_enabled` while
three comparable surfaces are) that is still undecided. Adding a third
(plan-tier) gate would need to go through `can_use_module()` specifically,
since that's the one that actually governs whether a note can be written.
The five module keys have zero client code today regardless, so gating them
has no practical effect yet. Deferred to the still-open "advanced modules
content" planning pass.

**Bug fixed during Phase 2 testing:** `clinic_plans_updated` (Phase 0) used
the generic `set_updated_at()` trigger function, which unconditionally sets
`updated_by`/`created_by` — columns `clinic_plans` doesn't have (there's no
write path through an authenticated user's own session for this table).
Every `UPDATE` failed until `20260823130001_fix_clinic_plans_updated_trigger.sql`
gave it its own minimal trigger function that only sets `updated_at`. Caught
by direct testing before anything in production exercised the broken path.

**Settings UI (Phase 3)** — the first user-visible part of the tier plan.
`SettingsPage.tsx` gains an "Account" group with a read-only `plan` section
(`PlanSection`): tier, status, therapists and front desk logins used/limit, visits this month/cap, on Starter with Exercises also exercises
and active home programs ("8 / 10"), and
what is included now and what the next plan adds (`includedFeatures`, `planAdds`), all read from `useEntitlements()`.
The limit on admin and therapist logins still applies but is not listed here; Team says so when it is reached. Practice Pro
is introduced everywhere with `PLAN_HEADLINES` ("Run your clinic without being there") and its HR feature listed as three lines.
Every section resolves to one of three states, per the design in Part 3 of
the tier plan:

- **available** — normal.
- **locked** — above the tier (`billing`, gated on `can('invoicing')`).
  Its card stays, with "Available on Solo and above." and **See what you get** (`LockedCard`), in place of the real form.
- **hidden** — genuinely inapplicable, not a paywall (`partner`, gated on
  `can('revenueSplit')` — a Starter clinic can't have a hospital
  revenue-split relationship at all under its plan). Filtered out of both
  nav lists at render time; a mid-session redirect effect bounces `activeKey`
  away from `partner` if the resolved plan stops including it, mirroring
  the existing pattern `LedgerPage.tsx`/`ReportsPage.tsx` already use for a
  role changing mid-session.

**Starter can collect, not invoice.** `usePermissions().canCollectPayment` (`collectPaymentAllowed`) is `canBill` without the plan term (`invoicingAccess`, plus `billingEnabled` — which is ignored on a plan without invoicing, since Starter cannot reach that switch and collecting cash isn't billing), so a Starter clinic records direct payments on a visit (`Collect ₹X`, the "Due" footer and Not-collected filter all stay meaningful) and is never told to "Ask billing" — that pill shows only when the user can neither invoice nor collect. Log visit's **Payment** card (Collected now / Take payment later, method, UPI QR), the post-save "Take payment" button and Workspace's Dues tile, Patient Profile's "Record advance" and Ledger's **Daybook** tab (a register of payments received, with no invoice dependency; Ledger's Invoices tab stays `canBill`) all follow `canCollectPayment`, so a Starter visit can be saved as collected in the form itself; "Give bill" and the invoice-policy prompt stay on `canBill`. Visit components take a separate `canCollect` prop (defaults to `canInvoice`); issuing an invoice stays on `canInvoice`/`canBill`. **Payments for every clinic (billing is always on).** The "Billing module" off switch is gone: collecting a payment depends only on `invoicing_access` (`collectPaymentAllowed`), never on plan or partner settings. A partner that collects at its own counter is a payment method, `partner`, offered only when `hasPartner` and labelled **"Collected by {partner name}"** (`paymentMethodLabel`, `src/domain/paymentMethods.ts`). It settles the visit (no dues) but is not cash in hand: `isCashInHand()` keeps it out of Workspace "Collected" (`receivedOnDate`), `paymentService.collected*`, and the Daybook total, which shows it on its own muted line ("Not in your drawer — settled with them later"). A visit whose whole bill the partner collected (`isFullyPartnerCollected`, from `VisitCardData.partnerCollectedPaise`) shows a slate "Collected by …" pill instead of the green Paid, is left out of Needs receipt, cannot be selected for an invoice or given a bill, and its advance has no printable receipt. Settings → General **Payments** card: "Who collects patient payments?" (We do / {Partner} does, only with a partner) and "Default payment method". Preselect order in New Visit / Take payment / Bulk collect / Record advance (`defaultPaymentMethod`): partner when it collects → clinic default → the method last used on this device (only when the clinic set no default) → UPI. Migration `20261025120000`. **Partner settlement both ways** (Monthly statement, `SettlementCard`): with a partner and *Partner does* collect, it reads "Expected from {partner}" / "Total received" / "Variance" (expected = the clinic's share); with *We do* it reads "{Partner} share to pay" / "Total paid to {partner}" / "Still to pay" (expected = the partner's share), the same `settlement_payments` rows with "Amount paid / Paid on" labels. It also shows "Collected by {partner} this month ₹X (N visits)" (`dashboardService.monthlyCollection.partnerCollected*`). The direction follows the current setting, so changing it mid-month re-reads that month. A clinic with no partner sees Billed / Collected (with what is still due) / Visits instead of an identical Clinic Share card. Post-save screen: one primary next step (Take payment if owed, else Add clinical note, else Give bill, else Done); the rest are quieter and "Log a separate visit" is a text link. Onboarding accepts ₹0 as a price (`isPricedDraft`) with a "We don't charge patients here — set every price to ₹0" shortcut, so a free clinic never meets the Payment card. **Starter UX around the plan limits.** (1) *Visit cap:* `visitCapStatus` (`src/domain/plans.ts`) is `near` from 80%, `grace` from the cap and `reached` at the cap + 20. `VisitCapNotice` (Log visit page and Settings → Your plan) shows the count to everyone, says how many more can be logged and from which day the next month starts, and gives admins **Request upgrade**; the save error says nothing entered is lost. (2) *Login limit:* reaching it doesn't hide the Add form — `loginsLocked` turns "Invite them to log in" off with a hint, so a therapist without a login can still be added while the plan has a therapist left. (3) *Monthly statement:* `usePermissions().canViewMonthlyStatement` (admin, any plan) gates Reports → Monthly statement; without a partner/therapist split configured it is billed totals, visits and patients. The Attribution audit stays on `canViewPayouts` (`revenueSplit`).

The **Clinical notes** toggle (`clinicalDocsEnabled`) lives on Settings → General (`ClinicalDocsSection`), not in the plan-locked Billing tab.

`usePermissions()` folds `useEntitlements()` into `canBill` (also requires
`can('invoicing')` now, ahead of the pre-existing `billingEnabled`/
`invoicingAccess` checks) and `canViewPayouts` (also requires
`can('revenueSplit')`) — since `LedgerPage.tsx`'s Invoices tab and
the Ledger → Credits tab's Show bill amounts switch both already consume those two
booleans, tier-gating happens there for free. `TherapistComparisonCard.tsx`
uses `useShowTherapistComparison()` ((admin, or Operations Manager with HR on) + `can('revenueSplit')` + 2+
active therapists), not a standalone clinic setting.

Team's Add forms say which limit is reached and cannot be submitted (`planRefusal` in `AddTeamMemberForm`) — a client-side
hint only: `invite-therapist` and the triggers are the real boundary.

**Finish setting up & Guided setup** (`FinishSettingUpCard` on Workspace, `SetupProgressBar` in Settings/account menu, and `/setup`, admin-only; unified from `FirstRunCards`, the Workspace `SetupProgressBar`, and the First-Week Checklist). One step definition in `src/domain/setupGuide.ts` drives all three surfaces in two groups:
- **This device first (2027-01-01).** While setup has not been finished on the device (`useDeviceSteps`): **Add TheraNet to your home screen** (`install`, phones and tablets) and **Turn on alerts** (`alerts`; left out where alerts cannot work or were blocked; on an iPhone or iPad it waits for the home screen app). Each opens its own window (`DeviceSheets.tsx`) and ticks when the device says so, or when the person presses "I have added it" or Skip (kept in the completed steps). Once `setupCompletedOn` is written they are not asked for again, so the card never comes back for a finished clinic. Finding out about alerts never holds the card up for more than 1.5 seconds.
- **Try a practice visit** (`practice-visit`, `PracticeVisitSheet.tsx`, optional, until the first real visit): the clinic's own services and prices with a sample patient, then what a visit gives. It lives in that window only: nothing is saved, sent or counted.
- **Need help setting up?** under the card: **Ask for a call** and **Guides** open Help (`components/help.ts`, a window event the account menu listens to).
- **Finish setting up** (counted, shown on Workspace card and `/setup`): (1) **Log your first visit** (`log-visit`, opens `/visits/new?from=/workspace&fromSetup=1` with a one-line first-visit tip), (2) **Your clinic's address and phone** (`clinic-profile`, all clinics; ticked if filled at sign-up), (3) **Let patients scan and pay by UPI** (`upi`, +91 only on every plan, hidden when `clinic.chargesPatients === false`; ticks when `upiQrEnabled` is on with a valid UPI ID or QR image), (4) **Your registration number** (`registration`, only when owner treats patients and `registrationPrint` includes the therapist's number; ticks when the owner's therapist `registrationNumber` is filled), (5) **Logo and signature on your bills** (`logo-signature`, invoicing plans only; optional — does not block completion), (6) **Check your clinic hours** (`clinic-hours`, completes automatically once `clinics.hours_confirmed_at` is stamped), (7) **Add the therapists who treat patients** (`add-therapist`, only when the owner unticked "I treat patients" and no therapist exists yet), (8) **Invite your team** (`invite-team`, team plans with free logins only) and once someone joins **Match each login to a therapist** (`link-therapist`, only while a therapist login has no therapist matched to it; a therapist without a login is allowed and never counts), (9) **Set a password** (`set-password`, only when `hasPasswordIdentity` is false).
- **More you can set up** (`/setup` only, not counted): price your services (`price-services`), clinical notes (`clinical-notes`), online booking (`booking`), notifications (`notifications`), payments & billing details (`billing`), and backup (`backup`). "Wait for Synced before invoicing" is no longer a setup step — instead `IssueInvoiceDialog` shows a one-line unsynced tip when offline or `pending > 0`.
- Pure logic in `src/domain/setupGuide.ts` (`buildSetupSteps`, `summarizeSetup`, `finishCardMode`, `isEstablishedClinic`); live data in `src/features/setup/useSetupProgress.ts`. Existing step ids and clinic-scoped `db.meta` keys (`firstWeekChecklistCompletedSteps:${clinicId}`, `firstWeekChecklistDismissed:${clinicId}`) are preserved so finished/dismissed clinics stay unchanged. Established clinics that already have visits and all legacy basics never see the card reappear (`setupCardActive:${clinicId}` is only set once the card shows for a new/incomplete clinic or is explicitly reopened).
- **Progress & completion**: headers read **"N of M done"** (never "Step N of M"). When all counted items are done, `useSetupProgress` records `setupCompletedOn:${clinicId}` using `clinicToday(clinic)` (clinic timezone, never UTC); `FinishSettingUpCard` shows **"You're all set"** with a tick for the rest of that clinic day, then disappears for good. Hiding the card writes `setupDismissedKey`; while unfinished, admins see a **Finish setting up** item in `AccountMenu` to reopen it.
- **Focused sheets** (`src/features/setup/SetupActionSheet.tsx`): tapping an item's button on `FinishSettingUpCard` opens just that setting (Address & phone, UPI ID — which also turns on `upiQrEnabled`, Registration number, Logo & signature, Clinic hours, or Set a password via `ChangePasswordDialog`), reusing Settings' save/validation logic (`useClinicSectionForm`, `isValidUpiVpa`, `OpenDaysStrip`, `OperatingHoursEditor`) and returning straight to Workspace. The Clinic hours sheet shows **Save** when edited or **Done** when unchanged; either stamps `clinics.hours_confirmed_at` (`hoursConfirmedAt`) in the same clinic update — matching Settings → Booking → Hours save — so "Check your clinic hours" stays done across all devices even for uniform 9-to-6 schedules (`operating_hours = null`).
One row per subscribed browser (`endpoint` unique), keyed to `auth.users(id)`. Users can insert, update, and delete only their own rows; reads for sending use the service role. Written by the browser on enable, deleted on disable and sign-out, and pruned by `send-push` on 404/410.

Triggers `appointments_push`, `appointment_requests_push`, and `feedback_responses_push` call `notify_push()`, which posts `{kind, clinic_id, row_id}` to `send-push`.

---

## Platform Administration & Subscriptions (Studio)

Founder operations and subscription tracking run entirely through Supabase Studio against a dedicated `platform_admin` schema.

### Schema Isolation & Security
- `platform_admin` is strictly isolated: privileges are revoked from `public`, `anon`, `authenticated`, and `service_role`. Only `postgres` (used in Supabase Studio SQL editor / Table editor) has access.
- It is never added to the API's exposed schemas. Authenticated requests with `Accept-Profile: platform_admin` are refused outright (HTTP 406 `PGRST106`).

### Tables
1. **`platform_admin.subscription_payments`** — Payment ledger.
   - Holds: `id`, `clinic_id`, `clinic_name`, `plan_tier` (`lite`, `solo`, `clinic`, `clinic_plus`), `amount_paise`, `payment_method` (`upi`, `card`, `bank_transfer`, `cash`, `waived`), `payment_reference`, `paid_on`, `valid_until`, `duration_days`, `notes`, `voided_at`, `void_reason`, `created_at`, `created_by`.
   - Payment history outlives the clinic: no foreign key constraint to `public.clinics`, snapshots clinic name at time of payment.
   - Index on `(clinic_id, valid_until desc) where voided_at is null`.
   - Invariant: wrong payments are voided, never deleted or edited (`check ((voided_at is null) = (void_reason is null))`).

2. **`platform_admin.clinic_plans_audit`** — Audit log of every `clinic_plans` change.
   - Trigger `clinic_plans_audit_log` (`AFTER INSERT OR UPDATE OR DELETE ON public.clinic_plans`) fires `platform_admin.log_clinic_plan_change()`.
   - Records: `clinic_id`, `operation` (INSERT/UPDATE/DELETE), `old_tier`, `new_tier`, `old_status`, `new_status`, `old_limits` (jsonb), `new_limits` (jsonb), `changed_at`, `changed_by_user` (`auth.uid()`, null from Studio), `changed_by_role` (`session_user`).

### Views
1. **`platform_admin.clinics_overview`** — Full picture of every clinic, usage, and renewal status.
   - Includes: `clinic_id`, `clinic_name`, `clinic_phone`, `clinic_email`, `onboarding_completed_at`, `admin_email`, `plan_tier`, `plan_status`, `visits_this_month`, `visit_cap_per_month`, `near_visit_cap` (>=80%), `team_seats_used`, `max_team_seats`, `roster_therapists_used`, `max_roster_therapists`, `last_paid_on`, `valid_until`, `days_remaining`, `renewal_status`, `latest_visit_date`, `latest_visit_change`, `therapists_used`, `max_therapists`, `front_desk_logins`, `max_front_desk`, `other_logins` (compare `other_logins` with `max_team_seats`; `team_seats_used` counts every login).
   - Calculated relative to each clinic's own timezone (`clinics.timezone`).
   - Renewal statuses:
     - `exempt_unpaid`: Clinic with no payments recorded. Never counts as overdue; exempt until first payment.
     - `active`: More than 7 days remaining (`valid_until - today > 7`).
     - `renewal_due_soon`: Within 7 days of expiry (`0 <= valid_until - today <= 7`).
     - `in_grace_period`: Up to 7 days past expiry (`-7 <= valid_until - today < 0`).
     - `overdue`: More than 7 days past expiry (`valid_until - today < -7`).

2. **`platform_admin.renewals_due`** — Filtered view of paying clinics needing attention (`renewal_status in ('renewal_due_soon', 'in_grace_period', 'overdue')`), ordered by `days_remaining`.

3. **`platform_admin.open_plan_requests`** — Upgrade requests waiting for an answer, oldest first: clinic, phone, admin email, current and wanted plan, what was tapped, and usage. A request closes by itself when the clinic reaches the plan (`set_clinic_tier`); to answer one without a plan change, `select platform_admin.close_plan_request('<request_id>', 'note')`.

### Operating Functions
- **`platform_admin.clinic_today(p_clinic_id uuid) returns date`**: Current date in the clinic's local timezone.
- **`platform_admin.set_clinic_tier(p_clinic_id, p_tier, p_status default null, p_preserve_custom_limits default true)`**: Updates `clinic_plans`. Custom limits (differing from tier defaults) are preserved unless `p_preserve_custom_limits` is false; standard limits adjust to the new tier defaults. If `p_status` is null, the existing status is preserved.
- **Recording and undoing a payment**: in the owner's panel (`admin_record_payment`, `admin_undo_payment`); the two older SQL functions were dropped in `20270127100000`.
- **`platform_admin.lock_overdue_clinics(p_dry_run default true)`**: Previews or locks overdue clinics past the 7-day grace period to `read_only`. Deliberate manual action only — no automated cron jobs lock clinics.

### Realtime Path & Client Synchronization
- Plan changes reach open browsers without a page reload through the sync engine's single existing realtime channel (`src/sync/engine.ts`).
- `engine.ts` listens for `postgres_changes` on `public.clinic_plans` and invokes `applyPlanChange` (`src/sync/planCache.ts`), which writes the updated plan directly to Dexie's `db.meta` table (`plan:${clinicId}`).
- `useEntitlements` reads `db.meta` via `useLiveQuery` and uses whichever of the cached and the freshly fetched plan has the later `updatedAt` (`newestPlan`; a tie goes to the fetched plan), so a stale cache can't hide a newer fetch and a failed cache write can't freeze an old plan.
- **Rule:** Never open a Realtime channel inside `useEntitlements` (it has 11 call sites). The sync engine's single channel manages all subscriptions, and offline fallback is guaranteed by the Dexie cache.

### Founder Procedures (Studio SQL Editor)
```sql
-- 1. Review all clinics and recent activity
select * from platform_admin.clinics_overview order by latest_visit_change desc nulls last;

-- 2. Check paying clinics due for renewal or overdue
select * from platform_admin.renewals_due;

-- 3. Upgrade or change a clinic's tier manually
select platform_admin.set_clinic_tier('<clinic id>', 'solo');

-- 4. Record or undo a payment: in the owner's panel, on the clinic's page

-- 5. Lock overdue clinics (preview first, then apply)
select * from platform_admin.lock_overdue_clinics();       -- preview (dry run)
select * from platform_admin.lock_overdue_clinics(false);  -- apply (locks to read_only)
```
*Note on unlocking:* Recording a payment automatically sets the clinic's plan status back to `active`.

---

## Key Design Patterns

**The TheraNet logo.** `BrandLogo` (with the name) and `BrandMark` (the T) in `src/components/BrandMark.tsx`, from `src/assets/brand/*.svg`, small enough to be built into the code so they show offline. The app only shows them on light backgrounds; the owner's `logo-on-dark.svg` (website repo) is for a dark one. Emails use `public/logo-email-card.png` (a white rounded card with no border, clear around it, so it looks tidy where a mail app darkens the page; keep it 444×84, the size the emails ask for) by its full address, because mail apps do not show SVG; the four sign-in emails are pasted into the Supabase dashboard and use `logo-email.png`, the same picture. Mail apps keep a copy of a picture by its address, so a changed picture needs a new file name. **When an icon in `public/` changes, raise `?v=` in `vite.config.ts` (manifest), `index.html` and `sw.ts`:** an installed copy takes a new icon only when its address changes. A clinic's own logo is separate and never replaced.

### 0. Deploys and open tabs (`src/sw.ts`, `src/app/registerServiceWorker.ts`, `src/app/updateStore.ts`, `src/app/appUpdate.ts`)
Every route except Workspace is `React.lazy()`, and `cleanupOutdatedCaches()`
deletes the previous precache once a new worker is *active*. A new worker used
to take over open tabs at once (`skipWaiting` + `clients.claim`), so the page
on screen kept old chunk hashes and its next lazy route failed to load.
**The new worker now waits.** `sw.js` only calls `skipWaiting()` when the page
posts `{type:'SKIP_WAITING'}` (and `clients.claim()` runs on `activate`, which
only matters for the very first install). The app registers `/sw.js` itself
(`registerServiceWorker()`, called from `main.tsx`; `vite.config.ts` has
`registerType: 'prompt'`, `injectRegister: false`), so an open tab keeps
running the version it loaded, from the old precache, until it is switched:
- **Banner** (`components/UpdateBanner.tsx`, mounted in `Shell`): "A new version
  is available", the running `v{version} · {build}`, **Refresh** and **Later**.
  Refresh first syncs pending outbox changes (8 s cap, skipped offline), then
  activates the waiting worker; the page reloads on `controllerchange`. Later
  snoozes 4 h; after 8 h of waiting the banner is sticky (no Later). Timings and
  rules are pure functions in `updateStore.ts` (`SNOOZE_MS`, `STICKY_AFTER_MS`,
  `bannerVisible`, `isSticky`). It is not shown when the page already runs the
  version the host serves (`isAlreadyCurrent`: same start file): a page opened
  at an inner address such as `/team` comes from the network, so after a deploy
  it is current before the worker for that version has installed.
- **Safe-moment apply:** a tab hidden for 2 min that has nothing unsynced and no
  open dialog or typed-in field (`isBusyDocument` heuristic) switches itself.
  A tab opened while an update is already waiting switches immediately (once per
  minute at most).
- **Update checks:** `registration.update()` every 30 min while the tab is
  visible and online, and when it regains focus; never closer than 15 min. It
  only re-fetches `sw.js` (about 20 KB, conditional) from the static host — no
  Supabase traffic. `vercel.json` serves `/sw.js` with `no-cache`.
- **Account menu:** footer shows `TheraNet v{package version} · {short commit}`
  (`__APP_VERSION__`, `__APP_BUILD__` from `vite.config.ts`: `VERCEL_GIT_COMMIT_SHA`,
  else `git rev-parse`, else `dev`). "Refresh app" runs
  `checkForUpdateAndReload()` (check, wait for install, sync, switch).
**Bridge:** a worker that finds no `thera-sw-protocol-2` cache marker calls `skipWaiting()` on install (and writes the marker on activate), so pages from before the waiting protocol, which cannot promote a waiting worker, are not stuck on the old version; every later deploy waits for the banner. **Only one tab switches unprompted:** cold-start and background auto-apply first ask other tabs over a `BroadcastChannel` (`tabPresence.ts`) and show the banner instead when another tab answers, since the switch takes over every tab. `activateWaiting` is idempotent, there is one `controllerchange` listener per page (our own switch reloads; a switch made by another tab clears this tab's banner), and a worker that never takes over resets the state (and reloads, on the stale-chunk recovery path).
`installAppUpdateHandling(router)` remains as the safety net: `vite:preloadError`
triggers a reload. The event is not cancelled (that handed the route `undefined` and mailed a misleading "App error");
for 10 seconds the error boundaries show "Updating TheraNet" and `reportError` only logs, and a page still there after
that shows the error screen and is mailed. Also, if another tab switched versions and this one lost
its chunks, the *next in-app navigation* becomes a full load of its target
(immediate if hidden). `reloadForNewVersion()` is the single reload entry point
(60-second cooldown) and first activates a waiting worker, since a plain reload
would otherwise still serve the old version. Not built: a "minimum supported
version" lock for breaking releases. Not browser-tested at the time of writing;
the flow to verify on a real deploy is open app, push, wait for the banner,
Refresh.

### 0a. Dialogs, notices and confirms (`components/dialogBehavior.ts`, `lib/notify.ts`, `components/NoticeHost.tsx`)
Native `alert()` / `confirm()` / `prompt()` are not used for user-facing messages (they look wrong in a
phone PWA and iOS standalone can suppress them). `notify.error()` / `notify.info()` show a dismissable
notice (`role="alert"` / `status`, auto-dismiss) and `askConfirm({ title, message, confirmLabel,
destructive, typeToConfirm })` returns a `Promise<boolean>` for a styled confirm (type-to-confirm replaces
`prompt()`); both work from non-React code, and `NoticeHost` (mounted once in `main.tsx`) renders them: the same message raised again shows a count (×N) instead of a stack of copies, at most 3 notices are on screen (oldest dropped), errors stay 30 s and info 5 s, and hovering or focusing a notice pauses its timer. `notify.error(message, { label, href })` adds a real link and the notice then stays until it is used or closed: used when a browser refuses to open WhatsApp because the tap went stale while the app waited for the server (`notifyWhatsAppOpenFailed`, **Open WhatsApp**). Segmented controls expose their state to assistive tech (`aria-pressed` on the date presets and Patients chips, `role=tablist`/`tab` + `aria-selected` on the Ledger tabs).
`ConfirmDialog` takes `open`/`onConfirm`/`onCancel` for places that own the state. **The main dialogs and sheets use
`useDialogBehavior(open, onClose, canClose?)`** on their `role="dialog"` panel (a dialog that stays mounted while closed must pass its real `open`, and one that can be mid-save passes `canClose` so Escape can't interrupt it); every modal component uses it (payment/invoice/advance dialogs, booking and schedule sheets, account dialogs, `StartVisitSheet`, `AssignShift*`, `UpiQrModal`, the letterhead preview); only the two inline dialogs inside `SettingsPage` and `ScheduleBookingsView` still hand-roll theirs: Escape closes only the topmost
open dialog, Tab/Shift+Tab stay inside it, focus moves in on open and back to the opener on close.
`ErrorNote` is `role="alert"`. The only native dialogs left are the three unsaved-changes route guards
(Settings, session note editor, note editor): the router blocker must answer synchronously.

### 0b. Phone layout conventions
Checked at 375px wide (and 375x640 for pop-ups) with the app booted in headless
Chromium against mocked Supabase responses — a quick way to catch what a code
read misses (clipped pills, tables wider than their card).
- **Pop-up panels use `.dialog-panel`** (`index.css`): capped at the visible
  height (`100dvh`, `100vh` fallback) and scrolling inside. A centered panel
  without it loses its top and its action buttons off-screen on a short phone or
  with the keyboard open, with no way to scroll to them. Long forms (the team
  member edit form) also pin the Save/Cancel footer outside the scrolling body.
- **Charts/cards nested in a `SectionCard` use `.chart-panel`**: a bordered card
  from `sm:` up, a flat divided section on phones, so the chart gets the card's
  full width instead of a box inside a box.
- **Wide tables on phones.** The month breakdown hides secondary columns below
  `tab:` (Month, revenue, MoM %, visits on a phone; all seven from tablet width).
  The therapist comparison stays a real table at every width — sticky Therapist
  column, tighter cell padding, no caption lines, a "swipe sideways" hint — because
  a per-therapist card list read worse than a table. The Monthly statement keeps its
  deliberate sticky-column sideways scroll.
- **Long lists in Reports collapse** (`ShowMore.tsx`: `useShowMore` + `ShowMoreFooter`):
  5 rows by default, then "Show more / Show all /
  Show less". Used by Single-visit patients and the Referral sources patient/partner
  lists, which grow with the clinic; a
  list's `resetKey` (filter, selected source) collapses it back to the first page.
  Footer totals still cover the whole list ("Total (all 43)"). Bounded lists — the
  6-item modalities chart, a handful of therapists, ≤12 months — don't need it.
- **Chart headline numbers are `text-xl font-semibold`** (`text-2xl` on the
  utilisation cards), not bold display size, so they don't dominate the chart under them.
- **A "vs …" KPI label and its comparison figure read as one phrase** ("vs last
  month: ₹26,932"), never "vs last month · Last month: ₹26,932".
- **Don't repeat a heading at several levels** (card title, eyebrow, sub-heading,
  table heading all saying "therapist comparison"): one title per block.

### 0c. Don't show "empty", "locked" or "unlinked" for data that hasn't arrived
Local Dexie data (`useLiveQuery`) resolves long before server calls (the team member
list, `clinic_plans`), and `data ?? []` / a fail-closed default turns "not loaded yet"
into a confident wrong message that flips a moment later.
- **Unlinked therapist** has one rule, `isUnlinked()` (`settings/teamLinking.ts`),
  used by the Team cards, the Unlinked filter and badge, the amber callout, Delete
  record, the edit form's login field and its invite-on-save. A therapist whose roster
  row has a `userId` only counts as unlinked once the member list has loaded and found
  no matching login; a row with no `userId` is unlinked either way.
- **Role in the Team edit form** follows the member's real role until the admin picks one
  (`rolePicked`), and the Role box stays hidden while a linked therapist's role is unknown, so a
  form opened before the member list arrives can't save "Therapist" over an admin or front desk.
- **Lists** show `LoadingRows` (`ui.tsx`) while `items === undefined` — Workspace's
  "Today's visits" and Services — and only then "No visits logged today" / "No services yet".
- **Plan-gated UI** uses `useEntitlements().planPending` (still fetching *and* nothing
  cached on this device) to hold a placeholder instead of the "Invoicing is not in your
  plan" lock. A returning device reads its cached plan at once, so `planPending` stays
  false for it; `can()` itself still fails closed for enforcement.

### 0d. One way to show money (`domain/money.ts`)
Amounts go through **`formatAmount(paise)`** and a symbol typed or labelled by hand through **`currencySymbol()`** ("Price (₹)", "₹0 if free"). Both print rupees for now, with no setting behind them, so a clinic's currency can be honoured in one place later (`clinics.currency_code` and `clinics.tax_regime` are stored but nothing reads them yet). `formatINR` stays only for rupee-only surfaces (`UpiQrModal`). An ESLint **error** (`eslint.config.js`: `no-restricted-syntax` on a typed `₹`, `no-restricted-imports` on `formatINR`) stops both coming back; only `domain/money.ts`, UPI files and tests are exempt. Output for India is byte-for-byte what it was before the rule.

### 0e-2. See plans, and Help (2027-01-01)
- **See plans** (`PlansSheet.tsx`, `planChoices` in `domain/planOffer.ts`): every bigger plan with its price and what it adds to the one before, **Fits your clinic** on the smallest with room for the active therapists, Yearly or Monthly (yearly while that price is offered; no price outside rupees). **Choose** saves the request (`planRequestService.send`) and goes straight to its payment page, `/pay/<id>`. Shown to admins only, with limits on and a bigger plan to go to: in the account menu (with the plan's name and this month's visits), in the visit limit notices and on Settings › Account. A locked feature keeps its own `PlanSheet`.
- **Opening it is counted** (`note_plan_look`, `20270223100000`: clinic and time, once an hour at most, kept 90 days), so the owner sees who may be ready to upgrade. A failure is silent.
- **Help** (`HelpFeedbackDialog.tsx`): short guides to search (`helpGuides.ts`; change one when its button or tab is renamed), then **Write to us**, **Ask for a call**, **Report a problem** and **Suggest an idea**, all sent as before (`brevo-mailer`, type `feedback`). **WhatsApp** shows once `SUPPORT_WHATSAPP` in `lib/website.ts` has a number.

### 0f. The owner's admin page (`/platform-admin`)
For TheraNet's owner, not for clinics: every clinic with where it is stuck, what it used, who to write to, and **Change plan**. Migration `20270119100000_platform_admin_page.sql`, SQL checks (rolled back) in `supabase/tests/platform_admin_page_checks.sql`, app code in `features/platformAdmin/` and `services/platformAdminService.ts`.

- **Who may enter is decided on the server.** Every `public.admin_*` function starts with `platform_admin.assert_owner()`: the login is in `platform_admin.owners` **and** gave an authenticator code (Supabase TOTP, `aal2`) in this sign-in (`20270121100000`): once per device, until it signs out. A new `admin_*` function must do the same, and be added to the grants at the end of its migration: new functions in `public` can be run by `anon` and `authenticated` by default. The check file calls every `admin_*` function as each kind of outsider, so a forgotten one fails there.
- **Becoming the owner, in this order:** sign in, open `/platform-admin?setup=1`, add the authenticator app, then run `select platform_admin.make_owner('<email>')` in the SQL editor. It refuses a login without a confirmed authenticator, because until there is one, whoever knows the password could add their own. A lost authenticator is reset only in the Supabase dashboard, never in the app. `app_metadata.platform_owner` only shows the menu link.
- **Counts only.** No patient's name, phone, note or file. Usage in the last 30 days counts rows of `audit_log` by table and date; `old_data` and `new_data` are never read. Nothing is kept on the device.
- **Words** (`clinicStage.ts`, the one place; the code names are `stuck`, `new`, `inUse`, `quiet`): *Not started* joined 3 or more days ago with no visit; *New* sooner than that; *Active* a visit saved in the last 14 days; *Inactive* had visits but none in 14 days. *Paying* is a payment that is still running (`payGroup`); *Unpaid plan* is a paid plan without one, as plans are also given. Test clinics appear only under Test clinics. Keep the panel's wording short and professional.
- **Prices** (`PricesPage.tsx`, pure model `priceChange.ts`; `20270126100000_admin_prices.sql`): what is in force, a form for every price, limit and offer, a review with old → new before anything is saved, one scheduled change at a time (removable until its day), and the history. `admin_save_prices` checks everything again and inserts rows into `plan_versions` / `plan_terms`. The half-hourly cron `start-plan-numbers` runs `platform_admin.start_numbers()`: on the day, **a higher limit reaches every clinic on the plan that has the standard number; a limit set by hand stays; a lower limit reaches only clinics that get the plan later** (exercises and home programs have no number per clinic, so they change for all at once), then the website is asked to rebuild. `applied_at` marks a row whose day is done. A new list never changes what a clinic already pays: see the agreed price below.
- **Agreed price and payments** (`ClinicPayments.tsx`; `20270127100000_agreed_price.sql`; checks in `agreed_price_checks.sql`). Follows the website's Terms. **`platform_admin.quote(clinic, tier, period, paid_on)` is the one place the next payment is worked out**; `admin_record_payment` works it out again and refuses when the credit has changed.
  - `platform_admin.agreed_prices`: one row per clinic that has paid (plan, period, price, launch or not, since). `list_price()` is the list for a day, half for an extra clinic; `plan_request_price()` uses it too.
  - **On time** = paid up to 7 days after the paid time ends; the renewal then runs on from the old end. **Launch price** (yearly, bought by `launch_until`): kept at every on-time renewal, never needs a notice; late means today's list. **Everyone else:** a higher list price counts only for renewals from `price_notices.effective_from` on, at least 30 days after the email went out, and never above the price in the notice; a cheaper list counts at once. An open plan request keeps its day's price for 30 days.
  - **Credit:** another plan, or Starter (`set_clinic_tier` to `lite`), ends the running payments (`ended_at`, `valid_until` moved back, `bought_until` keeps the old day) and their unused part becomes `credited_paise`. Balance = credited less `credit_paise` used, with no end date. A payment is worth money + credit used, so credit is not lost by a second change. A waived payment uses and gives none.
  - **Undo** (`admin_undo_payment`): the latest payment only; puts back the plan, limits, agreed price and the payments it ended, from `before`. Refused when the plan has changed since. It moves no money.
  - **Notices:** `admin_send_price_notices` (Prices tab or the clinic's page) saves them; `brevo-mailer` sends them (`claim_price_notices`, `_shared/priceNotice.ts`) with the plan request emails' timer. Never sent by themselves.
  - **Renewal link** (`20270128100000_renewal_link_and_receipt.sql`): `platform_admin.renewal_links` has one id per clinic for good, made at its first agreed price and kept when a payment is undone. `/pay/<that id>` is worked out by `plan_renewal_payment()` (service role, through `quote()`) each time it is opened: `paid` until 30 days before the end (7 for a monthly plan, `20270131100000`), then `pay` (the price less credit), `covered` by credit, `ask` (no certain price, or not in rupees), `closed` (off the plan it paid for). **Renewal page** and **Copy renewal link** on the clinic's page, and the ready message from 7 days before the end, use it.
  - **Receipt:** ticked in Record payment when the main contact has a confirmed email; `brevo-mailer` sends it (`claim_payment_receipts`, `_shared/planReceipt.ts`), once, and not for a payment undone before. It is not a tax invoice. Every kind of due email goes through `sendDue()` in `_shared/sendSupportEmail.ts`.
  - **Messages** (`20270204100000_message_clinics.sql`, `MessagesPage.tsx`): one email to many clinics. The page picks clinics (all, a stage, a plan, or by hand); the server (`platform_admin.audience`) picks their admins with a confirmed address, once each, and leaves out test and archived clinics. `{name}` ("there" when the saved name is missing or a job title) and `{clinic}` are filled in per person. **Templates** (`messageTemplates.ts`) fill the subject, message and kind, to be edited; Send stays off while any [square bracket] part is left. Two kinds: **Important notice** goes to everyone chosen; **Product news** carries a link to `/unsubscribe/<email id>` (public, acts only on a button press, `set_product_news`, `platform_admin.news_optouts`) and skips those who stopped. "Send me a test" sends to the owner. Emails queue in `platform_admin.messages` (`broadcast_id`), 20 each run of the 10-minute timer and **at most 200 bulk emails in 24 hours**, so sign-in emails and receipts keep room; an email to a single clinic goes first and is not counted. Each shows in the clinic's history. Functions: `admin_audience`, `admin_send_broadcast`, `admin_send_test`, `admin_broadcasts` (owner only).
  - **Automatic emails** (`20270205100000_automatic_emails.sql`, `AutoEmails.tsx`, Messages › Automatic): `welcome` (clinic set up), `start` (no visit 3 days after joining), `quiet` (no visit saved for 14 days, once per quiet spell) and `upgrade` (an open plan request 3 days old, with `{paylink}`). Each has a switch and wording; **all start off**. `platform_admin.queue_auto_emails()`, run by the 10-minute timer (`send_plan_request_emails`, a fault there never stops the other emails), queues only what **falls due after the switch went on**, to the main contact, into `platform_admin.messages` (`auto_kind`, `auto_key`: never twice). At most one nudge a week per clinic (the welcome does not count), 20 a run; `start` and `quiet` are product news (stop link, skipped for those who stopped); test and archived clinics get none. Switching one off drops what had not gone. Functions: `admin_auto_emails`, `admin_save_auto_email` (owner only).
  - **Setup reminders** (`20270224100000_setup_reminders.sql`, same page and switches, **off** at first): until a clinic's first visit, `alert` (a push the day after joining, 10 am to 6 pm there, once, to admins with alerts on; `send_setup_alerts`, `send-push` kind `setup_reminder`, words fixed in `buildSetupReminderPayload`), `start` (day 3) and `call` (day 7, offers a call; needs only three days since the last nudge). `{pending}` in an email becomes what the server sees is still to do (`setup_pending`: address and phone, services and prices, hours, UPI in India, first visit). Order to release: migration, `send-push`, app.
  - **"I have paid"** (`20270130100000_i_have_paid.sql`, `PaymentChecks.tsx`, `_shared/paymentCheck.ts`): on the payment page, for a plan request or a renewal, the clinic types its 12-digit UPI reference and **its plan is on at once**. `say_paid()` (service role, called by `plan-payment`) works the amount out itself and records an ordinary payment with `said_paid_at` set and `checked_at` empty (`is_unchecked()`). The owner sees it on Home, Clinics and the clinic's page, and is emailed at once and each morning (cron `payments-to-check`) until it is answered. **It never ends by itself.** **Received** (`admin_check_payment`) fills `checked_at` and sends the receipt. **Not received** undoes it like Undo, opens the plan request again and emails the clinic. Limits (`can_say_paid()`): one at a time; after one was not received, not again until the owner has recorded or confirmed a payment, also for the other clinics of the same person; a reference works once, even a refused one. While one waits, Record payment and Undo are refused, so the same money is not counted twice. `platform_admin.record_payment()` and `undo_payment()` are the shared rules; the `admin_*` functions only add the owner check. The three emails wait in `platform_admin.check_mails`; `check_mails_now()` drops one that is no longer true.
  - **Renewal reminders** (`20270129100000_renewal_reminders.sql`, `_shared/renewalReminder.ts`): by email 7 days and 1 day before the paid time ends, once each per end date (`platform_admin.renewal_reminders`), written hourly between 9 and 19 at the clinic (cron `renewal-reminders`) and sent by the mailer's timer. `reminders_now()` is the one rule for who gets one, asked again at the moment of sending: a clinic that has paid, left the plan, or is complimentary or a test gets none. The amount is the payment page's own. Switch: Prices tab, `admin_set_reminders` (`platform_admin.mail_switches`). Each one sent is in the clinic's history.
  - **Upgrade price** (`20270201100000_upgrade_price.sql`): a clinic that pays and asks for a bigger plan sees the list price less its credit, which includes the unused part of the running plan (`credit_on(clinic, day)`). The credit is held at the day of the request for 7 days, so the email, its QR code and the page agree; after that it is the credit of 7 days ago. The new plan starts on the day they pay, for the full period, and the full price is the agreed one. A period that credit pays for whole is not offered; when none is left (`covered`), or a paid plan has no recorded payment (`paying`), the owner does it by hand.
- **Website rebuild:** `ask_website_rebuild()` calls the `website-rebuild` function (hook secret), which posts to the secret **`WEBSITE_DEPLOY_HOOK`** and reports to `website_rebuilds`. Without the secret the screen says "Not connected". A failure never undoes a price; **Try again** asks once more. The address is never shown or logged.
- **Plan and limits** on a clinic's page shows **Plan ends** (`planEnds`, `ClinicList.tsx`): the paid-until date, with `(ended)` once past; without one, `No end date, not yet paid` (`free plan` on Starter, `complimentary` for a clinic marked free). A change to Starter booked for a later day wins: `31/01/27, then Starter`.
- **People** on a clinic's page (`admin_clinic_people`, `20270123100000`): every login with name, email, role and when it last opened the app there, then active therapists without a login. Amber: never signed in, or unused for 60 days. To look at only; no device, place or sign-in history.
- **Four tabs** (`tabs.ts`, kept in the address as `?tab=`): Home, Clinics, Messages, Prices. The figures are read again every minute while the page is on screen.
- **Home** (`AdminHome.tsx`; what belongs in it is worked out in `followUps.ts`). **To do**: payments to check, plan requests, clinics in use that are near or over their limit or looked at the plans, plans ending within 7 days, follow-ups due, emails that did not arrive. A clinic nobody uses is never in it. **In use today**: newest first. **Not using TheraNet**: how many are Not started and Inactive; each opens its list, which says what can be done and has **Email all** (Messages, addressed and with a template; nothing goes until Send). Then the last 7 days against the 7 before (`admin_home`, `20270124100000`), with Growth and Recent folded away. Names and counts only; test clinics are left out.
- **Who uses it now** (`admin_clinic_activity`, `20270223100000`; checks in `admin_activity_checks.sql`): the newest record saved by one of the clinic's own people, or when one of them last opened the app, if later. So it is "last used", not a live list of who is looking. With it: visits today, this week and the week before, looks at the plans, the last email and WhatsApp, and the follow-up day.
- **A clinic's page** (`ClinicPage.tsx`): how to reach them and the last contact on top, then Overview, Plan and payments, and History. **Follow up** (`FollowUpSheet.tsx`, `admin_set_follow_up`) sets a day and a line; on that day the clinic is on Home's list. After a message from the panel a clinic on the list is off it for some days by itself (`follow_up_auto`), and returns only if the reason still stands. Either way it returns at once for a new request, a new look at the plans, or a plan entering its last week or running out (`follow_up_set_at`). Opening WhatsApp from the page is written in the history (`admin_note_whatsapp`): that it was opened, not that a message was sent.
- **Clinics:** one table with a search, groups as chips, the rest under More (`GROUPS`), when each was last contacted, and an order (`SORTS`). What needs the owner is first and in amber (`attention`, `byAttention`): a request, over a limit, a plan ending within 7 days.
- **Writing to a clinic** (`20270203100000_owner_messages.sql`, `SendEmail.tsx`, `_shared/ownerMessage.ts`): **Email** on a clinic's page, and on a login without a clinic, opens the message in the panel; the server sends it as TheraNet (`admin_send_message` → `platform_admin.messages` → `brevo-mailer`), with replies to the support inbox. The address is worked out by the server (main contact, or that login; confirmed only). The clinic's history shows each email from `platform_admin.messages` with what became of it (`20270222100000`): being sent, sent, delivered, opened, delayed, bounced, blocked or spam. `brevo-mailer` keeps Brevo's id and asks Brevo later (`claim_message_checks`, `_shared/mailOutcome.ts`, `save_message_outcome`), first after about 10 minutes, for 7 days at most; Messages counts those not delivered. No mail app on the device is involved; WhatsApp still opens WhatsApp.
- **Clinics nobody uses** (`20270202100000_quiet_clinics.sql`, `admin_quiet`): nothing happens by itself. A free clinic with no record and no open plan request, three months after joining, can be emailed a warning once (`admin_warn_empty_clinic`; `_shared/emptyWarning.ts`, sent by `brevo-mailer`), which names the day 30 days later. A clinic with records, unused for six months (no visit saved, no app opened) and not paying, can be archived (`admin_set_archived`): hidden from every list and count but **Archived**, nothing deleted, back by itself once used. Groups **Never used** and **Archived** on the Clinics tab. `platform_admin.has_records()` is the one list of what counts as a record.
- **Delete clinic** (`admin_remove_empty_clinic`): only a clinic with no records of any kind (patients, also deleted ones, visits, bills, payments, notes, appointments, booking requests, inpatient stays, home programs, expenses, pay, attendance, leave, TheraNet payments), and only with its name typed. Its people keep their logins; `actions` keeps the name. A new table with clinic records belongs in `has_records()`. A clinic with records is deleted only by its own admin (`admin_delete_clinic`, Settings).
- **When a clinic was last used for a visit** is `platform_admin.last_visit_added()`: the newest visit that is still there, by when it was added. Edits do not count, in Last visit, Active and Inactive, or the "quiet" email. "Added in the last 30 days" and Home's visits leave out what was deleted since. Visits this month start again on the 1st, so last month's stand beside them. "Today" and "yesterday" are calendar days on the owner's clock. A complimentary clinic is in its own group, never under Unpaid plan.
- **People in the panel** use the same three words as the app: therapists (and how many have no login), office logins, front desk logins.
- **The plan changer never changes size** when a plan is picked: equal cards, and what changes in a scrolling box of its own.
- **Change plan** (`admin_change_plan`) now or on a later day (`scheduled_plan_changes`, hourly cron `planned-plan-changes`, on the clinic's own date). A planned change is dropped when the plan changed in the meantime. Nothing is deleted by a smaller plan, and limits set by hand are kept.
- `clinic_flags`: billing mark (`normal | free | test`) and who to write to; without a choice, `billing_contact()` takes the clinic's creator while still an admin, else the earliest admin. `actions` logs what the owner did, and their notes.
- Shell shows the page without a clinic around it, as it does `/pay/`; `stillLeaving` keeps the page being left inside its clinic until it is gone.

### 0e. India-only surfaces (the list a future global project starts from)
The app is built for India and works only there today. This is what is India-only, so a later project to serve another country starts here and nothing is a surprise. None of it matters until a clinic outside India is signed; the rule for new code is in `CLAUDE.md`.
- **Money:** every amount goes through `formatAmount` and `currencySymbol()` (section 0d), but both still print rupees. The `*_paise` columns and the `Paise` type mean "1/100 of the currency": **never rename them**. Currencies without 100 minor units (Japanese yen, Kuwaiti dinar) are out of scope by design. `clinics.currency_code` and `clinics.tax_regime` exist but nothing reads them.
- **Plan prices:** `platform_admin.plan_versions` holds paise of rupees, a price starts at midnight in India, and the website's list says `INR`; `priceLines` returns nothing for a clinic whose `currency_code` is not INR. The payment email (`_shared/paymentEmail.ts`: rupees, UPI) is not sent to one either. The payment page (`/pay/…`, `planPaymentService`) asks such a clinic for nothing.
- **UPI:** about 30 files (the QR, the payment method, Settings → Payments), `UpiQrModal` and `upiPay.ts`, which are the only places allowed to name rupees directly.
- **Payment reference hints:** `paymentReferenceField` (`domain/paymentMethods.ts`) says "UTR / transaction ID", "NEFT / IMPS reference" and "004512 · HDFC" on the payment forms.
- **Tax wording:** GST and TDS appear in about 17 files; the partner split's TDS basis (also per place: "Tax / TDS %" and "TDS basis" in `PlaceSplitFields.tsx`); the pay plan's "net revenue after TDS" basis in `PayPlanSheet.tsx` (says "tax" outside GST-India via `isGstIndia`); the pay adjustment kinds "TDS" (reads "Tax withheld" outside GST-India) and "Professional tax" (not offered outside GST-India; the payment method "UPI" likewise, `payMethodsFor`; `adjustmentLabel` / `adjustmentKindsFor` in `domain/payAdjustments.ts`); invoice labels ("Bill cum receipt", GST number, and the 15-character GSTIN placeholder/soft warning in `BillingSections.tsx`); `amountInWords` (rupees, lakh, crore); Indian digit grouping.
- **Pay wording:** the payslip deduction labels (`adjustmentLabel`: Professional tax, TDS), the pay plan statutory defaults (`therapist_pay_rules.default_pt_paise` gated on `isGstIndia(clinic) && clinicCountryCode(clinic) === '+91'`, and `default_tds_pct` labeled `"TDS %"` in India vs `"Tax withheld %"` outside India in `PayPlanSheet.tsx` / `TherapistEarningsCard.tsx`), and the note "not a statutory payslip: no PF, ESI or Form 16" in `PayslipView.tsx` are India-specific; all follow `isGstIndia` (outside India the footer just says it is not a statutory payslip). Planned HR Phase 2a leave category labels (`CL / SL / EL` in India vs `Personal / Sick / Annual` outside India) will likewise gate on `isGstIndia`.
- **Salary split preset:** the "Basic · HRA · Special allowance" starting split in `PayPlanSheet` (`indiaSalarySplit`) is offered only when `clinicCountryCode(clinic) === '+91'`; other countries type their own part names.
- **Address wording:** `ClinicProfileSection` uses "State" / "PIN" labels and Indian example placeholders when `clinicCountryCode(clinic) === '+91'` (and switches to "State / Region" / "Postal code" with neutral placeholders outside India).
- **Onboarding starter prices:** `createDefaultStarterCatalogDrafts` (`domain/onboardingCatalogTemplates.ts`) pre-fills suggested rupee prices only when the detected country code is `+91`; other countries stay blank.
- **Leave labels:** `leaveTypeLabel` (`domain/leave.ts`) says Casual leave (CL) / Sick leave (SL) / Earned leave (EL) when `clinicCountryCode(clinic) === '+91'`; elsewhere Personal / Sick / Annual.
- **Leave calendar codes:** `leaveTypeCode` / `leaveTypeWord` (`domain/leaveCalendar.ts`) say CL / SL / EL / CO / LOP (Casual, Sick, Earned, Comp off, Unpaid) when `clinicCountryCode(clinic) === '+91'`, elsewhere PL / SL / AL / CO / UL (Personal, Sick, Annual).
- **Money text the lint rule cannot see:** `toLocaleString('en-IN')` grouping (`BillAdjustmentFields`, `VisitSharedSplit`), the word "rupee" in text and screen-reader labels ("Every rupee that moved", "Price in rupees"), the letterhead preview's "Rupees … Only", two e2e specs that look for `₹`, and `SHARE_BELOW_ZERO` / `SHARE_MISSING` (`domain/visitLines.ts`), which are fixed when the app loads and so would not follow a per-clinic currency.
- **Changing a clinic's currency later:** `currency_code` is its own setting, not derived from the phone country code (+1 is both the US and Canada, +91 and +971 are one country each, the euro spans many codes, and a clinic's staff may hold foreign numbers). A picker could suggest one from the country. **Visits, invoices and payments carry no currency today**, so a clinic that already has history must not be switched, or its past rupee bills would be relabelled: either stamp each invoice and payment with its currency first, or lock the setting once a clinic has any visit.
- **Phone numbers:** patients are matched by the last 10 digits (`lastTenDigits`), which fails for shorter numbers abroad. WhatsApp links use the clinic's country code (`clinicRuntime`), default +91.
- **Time and region:** `Asia/Kolkata` is only the fallback (`clinicTimezone`); financial years start in April unless `fy_start_month` is set.
- **Hosting:** one Supabase project in Mumbai, and plan prices in rupees. Patient privacy rules (GDPR, HIPAA) and data regions need legal advice and are likely a separate project per region, not a code change. The app reads its project URL from environment settings, which keeps that door open.
- **Language:** English only. No translation layer.

### 1. Offline-First with Outbox Sync
- **Dexie** for local IndexedDB storage
- **Outbox table** (in Supabase) for tracking changes made offline
- **Sync engine** pushes to Supabase when online, pulls deltas to stay in sync
- **Collision handling** — visit/patient/invoice conflicts resolved server-side
- **Sign-out clear must gate on `loading`, not just `!session`** —
  `Shell.tsx` wipes every synced Dexie table plus the outbox on sign-out
  (privacy: prevents one account's cached data leaking to the next login
  on a shared device). `useSession()`'s state starts as `{loading: true,
  session: null}` for one render before the real `getSession()` call
  resolves — that transient `null` is not a confirmed sign-out. The
  clearing effect must check `loading === false` before treating `session
  === null` as "actually signed out"; keying it off `session` alone fires
  the wipe on every app launch/reload, discarding any outbox entry not
  yet pushed to the server (e.g. a patient added while offline, then the
  tab closed before sync ran) with no warning and no way to recover it.
- **Only a deliberate sign-out wipes the outbox** (`src/app/sessionLoss.ts`).
  `signOutSafely` (which already syncs first and warns) marks the sign-out
  voluntary right before `auth.signOut()`. If the session ends any other way
  (expired/revoked refresh token, sign-out in another tab, password change on
  another device) and the outbox is not empty, `Shell` **keeps** all local data,
  stops the engine, and the login screen shows how many changes are still saved
  on the device (`UnsyncedNotice`). `db.meta.lastUserId` records who owns the
  local store. On the next sign-in: same user -> resume syncing; a different
  user with nothing pending -> clear then continue; a different user **with**
  pending work -> `ForeignPendingScreen` (Discard and continue / Sign out) and
  syncing stays off, since the rows would otherwise be pushed under the wrong
  account. `SyncEngine.sync()` also no-ops while stopped. The session effect in `Shell` is keyed by **user id** (not the session object, which Supabase replaces on every token refresh), runs queued one at a time, and re-checks cancellation before every clear; a hot-swap to another account clears only when nothing is waiting to sync, otherwise the owner check above applies. The voluntary-sign-out flag expires after 15 s so a failed sign-out cannot make a later involuntary loss look deliberate. In the 'keep' case (`unsyncedWork.ts`) every synced row **not referenced by the outbox is purged** and the pull cursors are reset (the next sign-in re-pulls), so the readable cache of patient data is not left on the device; the login notice and the foreign-account screen offer **Download unsynced changes** (a JSON file of the data behind each queued change). A device with unsynced work but no recorded owner (`lastUserId` absent, from before owners were recorded) is treated like a different account (`confirm-discard`) instead of being synced blind; an empty, new device is unaffected. After a session
  starts the app calls `navigator.storage.persist()` (`lib/persistStorage.ts`)
  so the browser doesn't evict the outbox.
- **Walk-in IDs are reserved by the server when online** (`20261015120000_reserve_walk_in_mrno.sql`): `reserve_walk_in_mrno(clinic, prefix, yy)` (security definer, member-checked, authenticated-only) returns the next `{prefix}{yy}-NNNN` from a persistent per-clinic counter table (`walk_in_mrno_counters`, RLS on with no policies) that never goes below the highest number already used by a patient, so two reservations made before either patient syncs still differ. `patientService.create` uses it online and falls back to the local mint offline or on any error (a reserved number that is already used locally is ignored).
- **Colliding walk-in IDs are re-issued, not reverted.** Walk-in IDs
  (`W26-0001`) are minted from the local list, so two offline devices can mint
  the same one; the server's unique `(clinic_id, mrno)` rejects the later push
  (`23505`). `SyncEngine.push` detects that (`isMrnoCollision`), and for an
  auto-minted ID replaces it with the next free number from local + server rows
  (`reissueWalkInMrno`, up to 3 tries) and pushes again. A typed hospital ID is
  left as a visible failure: the patient is kept and the outbox entry is not retried each cycle until the row is edited again. The re-issue re-reads the row in a transaction, escapes the `LIKE` prefix, and tells the user ("ID W26-0001 was taken, so X is now W26-0003"). Previously the permanent-failure path reverted to
  server truth, which deleted the patient locally and stranded its visits.
- **Sync status tells the truth.** `lastSuccessAt` (persisted in `db.meta`,
  display only) feeds the badge: "Last synced 14:32 / 12 min ago", "Sync issue"
  when the last attempt errored, amber "Not synced recently" past 30 minutes
  while online. `lastSyncAt` stays in-memory and is still the Shell's "first
  sync has settled" gate, so a persisted value can never satisfy it. The
  "Preparing..." screen offers Retry and Sign out after 15 s
  (`PreparingEscape`).
- **Unsaved work registry** (`lib/unsavedWork.ts`): screens register a probe with `useUnsavedWorkProbe(() => dirty)` (the booking sheet, both note editors); `hasUnsavedWork()` feeds the update system's background-apply check alongside the DOM heuristic. The booking sheet asks "Discard this booking?" when Escape, the backdrop or the X would throw away typed patient details.

- **Refused changes** (`OutboxEntry` in `lib/db.ts`). For visits and patients an entry remembers the row from before the
  first change still waiting (`base`; null = new row; absent on bulk imports and entries from before 30 Dec 2026).
  - *A visit billed on another device while it was edited here* (`sync/billedVisit.ts`): the server refuses the whole row
    ("financial fields are frozen"), so the engine reads the billed visit, puts only the clinical fields changed here on
    top (condition, notes, treatments, consent and signature, note status) and sends that. Changes to the bill, date,
    therapist, place or a removal are not saved, and a notice names them. Without a `base`, any filled-in clinical field
    counts as changed.
  - *Refused for good* (`isPermanentFailure`): this device goes back to the server's version as before, but the entry
    becomes a **settled** notice (`settled`, `mine` = the refused version). It is not pushed again, does not stop the row
    from being pulled or billed (`pendingVisitSync`), and goes when it is dismissed or the row is edited again. Clinical
    notes are the exception: they keep the local text and keep trying.
  - *Everything else* (a full package, an advance used up, a plan limit) keeps the change on the device and keeps trying,
    with its own words in `lib/errors.ts`.
  - **"Not sent yet" list** (tap the sync badge; `UnsentItem`, `sync/unsentDetail.ts`, `domain/unsentChange.ts`): whose
    record, the visit's day, which fields changed, why it is not sent, **Copy my text** (what was typed, as
    "Label: text" lines), **Send now**, and Discard / Dismiss as a small link that offers the text once more first.

### 1b. Push order for service lines and shares (`visit_items` / `visit_credits`)
Lines and shares are separate rows from the visit and sync as separate outbox entries, so the order they reach the server matters.
- **The outbox merges every queued entry for one row at that row's OLDEST queued position.** A later edit never moves a row later in the queue. Anything that relies on "queued after X" must account for this.
- **A package-line swap queues the slot-freeing row first.** The server allows one live package line per visit (unique index), so the line that stops being the package line (or is removed) is queued before the line that takes the slot (`putWithChildren`; tag-clearing line writes go before the visit row via `itemsFirst`). Known gap: a slot-taking row that already had an older pending entry can invert this, the server answers 23505 and the row reverts.
- **Do not issue an invoice while a visit's lines or shares are pending or refused.** `issue_invoice` freezes lines the moment `invoice_id` is set, so unsynced lines would be rejected (42501) and the bill would not match. The app refuses with a message instead.
- **The server freezes lines once `invoice_id` is set, but not shares** (who gets paid is internal and not on the invoice). An upsert of an existing frozen line that changes no content column passes (backup restore, sync retry); a new line or a real change is refused.
- **A visit can arrive on another device before its lines.** `visits.service_lines_count` records how many live lines the visit was saved with, and the invoice builder refuses a visit with fewer local lines than that. Any new path that rewrites a visit's lines must set it too.
- Backup restore follows the same rule: visits are put first, then `visit_items`, then `visit_credits`.

### 2. Revenue Split Snapshot at Billing
- **Rates stored with each visit** (clinic_split_pct, tax_pct, tds_basis)
- **Computed once at invoice time**: bm_share, post_tax, tds, hv
- **Immutable invoice** via DB trigger
- **Rate changes** only affect new visits, not historical records

### 2b. Reporting-Layer Attribution (`reportService.monthly`'s `netPostTaxPaise`)
The per-visit split above answers "how was this bill divided between the
clinic and the partner hospital" — a billing fact, never touched after the
fact. A separate question, answered only at the reporting layer (never
stored on the visit itself), is "how much did this THERAPIST actually
generate" — which the raw per-visit numbers get wrong for two real cases:

- **Multi-session packages**: a package's full price is billed on one
  session's visit; every other session is logged separately at ₹0 so it
  isn't double-billed. Naively summing `postTaxPaise` per therapist credits
  100% of a 3-session package to whoever logged session 1, even when a
  colleague ran the other two.
- **Same-visit revenue shares**: a visit's bill can be shared between the
  therapists on it — today as `visit_credits` rows (each therapist's ₹ share
  of the bill, from the service lines or edited by hand); on older visits
  without credit rows, as the legacy % (`visits.shared_therapist_id`/`shared_pct`,
  no longer written).

Both are folded into ONE number, `TherapistMonthRow.netPostTaxPaise`
(`reportService.ts`), rather than kept as parallel concepts: the base is
each row's summed `postTaxPaise`, adjusted by (1) the manual-split delta
(a same-visit % moved between two named therapists, always net-zero across
the month) and (2) an automatic package-attribution delta, computed
**per package group, as explicit movements the biller gives away** —
`attributionMovements()` in `src/domain/payBase.ts`:
1. Find the group's **billing visit**: the visit whose live **package
   line** (`visit_items.is_package_line`) has `price_paise > 0`. For groups
   billed before lines existed, today's rule over the visits **without
   lines** — the largest bill (everything else is logged at ₹0 by
   convention) — so a continuation with a paid add-on (a bigger bill) can
   never become the billing visit; mixed groups work. A group where every
   visit has lines but none has a priced package line has **nothing to
   attribute** (no max-bill fallback over visits with lines).
2. The package's **base**: with a package line, that line's part of the
   billing visit's Post-Tax (and clinic share) when those are split over the
   visit's live lines by their nets (`lineNets`) with
   `largestRemainderRupees` — the same rule `line_share` uses, so the
   biller's held amount and the base agree to within ₹1 (the per-session
   floor below absorbs the difference) — so a consultation billed in the
   same visit never leaks into the sessions; without lines, the visit's
   whole figures.
   `perSessionShare = floor(base / 100 / packageTotal) × 100` — a fixed
   whole-rupee amount, computed from the package's **declared** session
   count so it stays stable as later sessions get logged.
3. The **biller** is whoever holds the package money, read from the
   **stored shares, never the live setting**: the package line's deliverer
   (`assisting_therapist_id ?? visit therapist`) on the billing visit if that
   therapist's effective credit there (stored rows if valid, else the
   repaired ones) is ≥ the package line's net; otherwise the billing visit's
   primary (e.g. the visit was billed with split off, so every rupee sits
   with the primary). A visit without lines: its therapist. So switching the
   setting never changes who billed a package. A session's **runner**
   follows the **current** setting: split on → the deliverer of that
   session visit's package line; split off → the session visit's primary;
   a visit without lines → its therapist. Consequence: toggling the
   therapist-split setting re-attributes package sessions whose package line
   names an assistant, in every month (closed ones included). For every *other*
   logged session whose runner is **not** the biller, move one
   `perSessionShare` from the biller's row to the runner's. A session the
   biller ran themselves needs no delta.
4. Whatever isn't explicitly claimed this way stays with the biller —
   including the share reserved for sessions **not yet logged**. Earlier
   versions of this algorithm divided evenly across only the *logged*
   sessions, which silently dropped the un-logged share into neither
   row (confirmed on live data as ~53% of a month's revenue missing from
   every therapist's Net); the current version never leaves a rupee
   unattributed.

**Settlement is scoped to the report's own month, not the whole package.**
Step 3's giving-loop only considers sibling sessions whose own `visitDate`
falls inside the report's `[from,to]` window — a package spanning several
months settles **incrementally**, one month's sessions at a time, instead
of re-applying every session's share retroactively whenever a later
month's report touches the same group. Two consequences worth knowing:
- **A past month's report is immutable to later events.** Re-running
  `monthly()` for a month that has already "closed" always reproduces the
  same numbers, because no future visit's date can ever fall inside a
  past window — there is no stored/materialized report to retroactively
  edit, only a live computation over dated rows.
- **The biller can get a zero-visit row with a negative Net** in a later
  period, if a colleague runs that period's session of a package the
  biller billed earlier. This is the debit actually landing, not a bug —
  the row is forced into existence via `rowFor` specifically so the debit
  has somewhere to go; an earlier version of this fix instead skipped
  creating the row (`rowsById.get` returning nothing), which silently
  credited the colleague without debiting anyone and broke the invariant
  below for any package spanning more than one report period.

Deltas always sum to zero **within a single `monthly()` call**, so
`total.netPostTaxPaise` is untouched, and `sum(rows.netPostTaxPaise)`
always equals `total.netPostTaxPaise` for every report period — with no
exception, unlike an earlier version of this doc that carved one out for
cross-month packages (that carve-out described the bug, not a real
limit).

This is the one number used everywhere a therapist's own "how much revenue
did I generate" is shown — Trends KPI/chart, Therapist Comparison (both the
trend and the live table — which also gained a `Post Tax {own}` column and a
Total row alongside Net, so the reconciliation is visible there too, not
just on the Monthly Statement), and the Monthly Statement's "Net" column
(shown unconditionally, unlike "Shared" which stays behind the
`enableTherapistSplit` opt-in). There is no separate "gross attributed
revenue, ignoring splits" concept anymore — that used to be a parallel
`attributedRevenuePaise` field/column, folded into `netPostTaxPaise` instead
so there's one lens, not two.

**Pay base — one function for each therapist's money** (`src/domain/payBase.ts`).
Both mechanisms live in ONE pure module, never re-implemented elsewhere:
`attributionMovements(input)` returns every therapist-to-therapist
`Movement` for a `[from,to]` window (`mechanism` `line_share` |
`manual_split` | `package_attribution`), each carrying the gross,
clinic-share and post-tax amount moved (and `repaired: true` on a
`line_share` from repaired shares, below); `payBaseByTherapist(input)` puts
every in-window visit's billed amounts under its primary therapist and
applies every movement (equal and opposite, so Σ over therapists always
equals Σ over visits on all three bases). Input is
`{ visits, packageGroups, items, credits, splitEnabled, from, to }`
(`items` / `credits`: `visit_items` / `visit_credits` rows by visit id, for
the window's visits AND every package group's visits; empty maps = every
visit is a visit without lines, i.e. the pre-lines behaviour exactly). The
function is pure, so callers fetch everything themselves —
`loadPayBaseInput` in `reportService.ts` (package groups via
`repos.visits.listByPackageGroup`, then ONE `listByVisitIds` call per child
table, plus the clinic's `enableTherapistSplit`, default on); the audit uses
the same loader. Rules:
- **A visit with live credit rows** moves one `line_share` per non-primary
  therapist, from the primary: gross = that therapist's ₹ share; clinic share
  and post-tax = the same proportion (share ÷ bill) of the visit's own
  figures, split over all the visit's shares (primary at index 0) with
  `largestRemainderRupees` (`src/domain/money.ts` — the ONE proportional
  money-split rule, also behind `lineNets` and the package base: floor each
  part's whole rupees, leftover rupees to the largest remainders, ties to
  the lower index, zero weights last, stray paise to the next in line), so
  each base sums exactly to the visit's figure. Credit rows replace the
  legacy split — the two never both apply. Rows are valid only if they
  include a row for the primary, hold no negative share and sum to the bill;
  otherwise they are recomputed with `autoCredits(lines, primary, bill,
  { splitEnabled })` for the report, and every movement from them carries
  `repaired: true`. A repair that moves nothing (e.g. everything lands on
  the primary) produces no movement and so **no audit row** — the repair is
  then invisible in the audit.
- **A visit without credit rows** keeps the legacy formula, so closed months
  reproduce to the rupee: `sharedPct` moves `roundToRupeeHalfUp(amount ×
  sharedPct / 100)` of the bill, clinic share and post-tax each
  (`manual_split`); no split → nothing moves.
- A package session moves `perSessionShare` of clinic share and post-tax
  (above), and **no gross** (so `Shared` is exactly the revenue-share /
  legacy-split movement).
- **A share on a paid service.** Any non-package line may carry `session_share_therapist_id` + `session_share_pct`
  ("Share" pill on a service row). `autoCredits` gives that colleague `roundToRupeeHalfUp(line net × pct / 100)`
  and the line's deliverer the rest, so the shares still total the bill (₹2,000 done by Prem shared with BM at 30% →
  Prem ₹1,400, BM ₹600; with a ₹200 discount the % applies to the ₹1,800 net → ₹1,260 / ₹540). It flows through the
  visit's credit rows and `line_share` movements like any other share; `autoCredits` ignores the share on a PACKAGE
  line (below) so nothing counts twice, and ignores it when the clinic's split is off. A visit whose shares were
  edited manually keeps them (Edit split wins). Exact ₹ amounts: Edit split after saving.
- **A colleague's part of a package session.** A package line may carry the same two columns
  (New Visit / Edit visit: "Share" pill on a package row, with the clinic's therapist split on). The
  session's per-session share then splits: the helper gets `roundToRupeeHalfUp(share × pct / 100)` of the clinic
  share and of post-tax, the runner (the line's deliverer) keeps the rest, both paid by the biller as separate
  `package_attribution` movements (the helper's carries `packageRole: 'helper'`, both carry `sessionSharePct`);
  a recipient who is the biller moves nothing. It works on any session including the billing visit's own, is
  ignored when the split is off, and a line without the columns behaves exactly as before. The audit's Basis reads
  "Session 2 of 3 · Dr B helped (40%) · from Dr A's ₹3,000 package billed …" / "run by Dr C (keeps 60%)". The next
  session of the same package starts with the last session's share (`lastPackageShare`, if that colleague is still
  active), editable and marked "Same as last session".
`reportService` (Shared / Net / `netClinicSharePaise`) and the attribution
audit both read from it; future payroll will too. **Never compute
therapist attribution anywhere else** — add an input to `PayBaseInput`
instead. `TherapistMonthRow.netClinicSharePaise` is the clinic share after
the same movements (the payroll base); like Net, its Total equals the
billed `clinicSharePaise`.

**Manual Shared and package attribution move money on different bases.**
The `Shared` column is a % of the **gross** bill; the amount actually
reflected in `Net` for the same split is the same % applied to
**post-tax**. Same visit, two different numbers by design — `Shared` is a
useful gross reconciliation figure against the original bill, `Net` is the
real take-home. The Monthly Statement's Shared column tooltip states this
explicitly so it doesn't read as the two disagreeing by mistake.

**Attribution audit view** (`attributionAuditService.ts`,
`AttributionAuditPage.tsx`, Reports → "Attribution audit" tab): a
per-transaction ledger for a month — every rupee any mechanism moved,
with the visit, patient, from/to therapist, and gross/post-tax amounts —
so a disputed Shared or Net figure can be traced back to the specific
visit(s) that produced it, rather than taken on faith. Built from the
same `loadPayBaseInput` + `attributionMovements()` output `reportService`
aggregates (same source visits, lines and shares, same in-window scoping for
package attribution; the movement → entry mapping is an exhaustive `switch`) so the list
always sums to the same deltas that produced that month's Net figures. A **Basis** column
shows what the moved amount is a share OF — a bare "₹500" moved between
two names is unverifiable on its own: for `manual_split`, the full visit
bill and the % applied; for `line_share` ("Revenue share"), the full visit
bill (gross is the therapist's ₹ share of it; entries from repaired shares
show a **Repaired** tag, `AttributionEntry.repaired`); for
`package_attribution`, the package's price (its package line's net, or the
billing visit's bill for visits without lines), the package's declared session count, and which session
number triggered this row (e.g. "Session 2 of 3 · ₹1,500 package"). Gross
is null for every `package_attribution` row by design — continuation
sessions are billed at ₹0, so only a Post-Tax share (derived from the
billing visit) ever moves there; the UI explains this via a tooltip on
the empty cell rather than leaving it unexplained.

The audit tab also has a **therapist filter** (rows where they gave or received) and a patient search, a
**Gave / Received / Net change** summary per therapist, and **Download CSV** of the visible rows (pure helpers in
`features/reports/attributionAuditView.ts`). A package row's Basis names the runner, the biller, the package
price and the date the package was billed (`AttributionEntry.billingVisitDate`), e.g. "Session 2 of 3 · run by
Dr B · from Dr A's ₹3,000 package billed 23/10/26". The Monthly Statement's Shared cell and the negative-Net
"Why?" link open the audit for that month filtered to that therapist (`/insights?tab=audit&therapist=`).

**Credits and debits** (`features/visits/CreditsTab.tsx`, **Ledger → Credits**): see the Ledger tabs above. It reads the same `attributionAuditService.monthly` rows (`myRows`, `colleagueTotals`, `creditsSummary`, `clinicTotals` in `creditsView.ts`; post-tax, the pay base) and never shows a visit's bill or a package's price; the admin's Attribution audit in Reports has those.

**`hv_paise` (Partner Share) is the bill split between the two
organizations, pre-tax — not "everything that isn't the clinic's post-tax
take."** `hvPaise = billPaise - bmSharePaise`, so `bmSharePaise + hvPaise
=== billPaise` always. An earlier formula (`billPaise - postTaxPaise`)
silently folded TDS into the partner-share figure, since
`postTaxPaise = bmSharePaise - tdsPaise` — the partner's column read as
their share plus the clinic's own withheld tax, overstating it by exactly
the TDS every time. `TDS Deducted` already has its own column, so this was
a wrong formula, not a missing one. Fixed going forward in
`computeVisitSplit` (`src/domain/split.ts`); existing rows were backfilled
live via a flag-gated bypass of the invoice-freeze trigger (migration
`20260822034435_backfill_hv_paise.sql` — the same `app.allow_invoice_amendment`
flag `amend_invoice()` uses for `invoice_id` re-points, extended to also
cover `hv_paise`, since correcting this one snapshot field is the same
kind of narrow, flag-gated exception; every other financial field on an
invoiced visit stays frozen either way). `hv_paise` never drives real
payout logic — the hospital settlement in `MonthlyStatementPage` reconciles
against `postTaxPaise` only — so the backfill carries no risk to real
figures, only to a previously-mislabeled report column.

### 2c. One function for each therapist's money (`payBase`)
`src/domain/payBase.ts` is the ONLY place that decides how much of a visit's money belongs to which therapist (revenue shares, legacy splits, package attribution). Monthly reports, the attribution audit and any future payroll all read it. **Never re-derive attribution elsewhere**: add an input to `PayBaseInput` instead. See §2b for the rules.

### 3. Sequential Gap-Free Invoices
- **Server-issued numbers** via `issue_invoice()` RPC
- **Per-clinic per-FY counter** in `invoice_counters` table
- **Prevents concurrent duplicates** with DB locking
- **Online-only** to maintain gap-free guarantee

### 3b. Invoice Amendments
A TPA/insurance payer sometimes asks for a corrected bill-cum-receipt on an
already-issued invoice (e.g. missing visit dates added). Invoices are
immutable by design (`invoices_immutable` trigger, corrections raise "issued
invoices are immutable; corrections require an amendment record") — so a
correction is a brand-new invoice that **supersedes** the old one, never an
edit to it. Both stay on record for audit; only the latest is what a payer
should honor.

- **`invoices.supersedes_invoice_id`** — a one-directional forward pointer
  (new → old) only. The old invoice can never be updated to point at its
  replacement without violating immutability, so "X is amended by Y" is
  always derived by querying `where supersedes_invoice_id = X.id`, never
  stored on X itself.
- **`amend_invoice()` RPC** mirrors `issue_invoice()`'s membership/
  entitlement/access checks and gets its own real, gap-free sequential
  invoice number from the same counter — but accepts visit IDs already on
  the invoice being amended (in addition to any newly-added, previously
  uninvoiced visits) and stamps `supersedes_invoice_id`.
- **`protect_invoiced_visit()` trigger bypass**: re-pointing `invoice_id`
  on an already-invoiced visit is normally blocked unconditionally.
  `amend_invoice()` sets a transaction-local flag
  (`set_config('app.allow_invoice_amendment', 'true', true)`) that the
  trigger checks specifically for that one field — every other financial-
  field freeze on an invoiced visit stays fully enforced even during an
  amendment, so an amendment can only add/re-point visits, never edit a
  visit's billed amount. The same flag also gates `hv_paise` (extended in
  `20260822034435_backfill_hv_paise.sql` to backfill the corrected
  Partner Share formula, §2b) — the only two fields this bypass ever
  covers; every other check in the trigger's OR-chain is unconditional.
- **UI**: `InvoicePrintPage` shows a "Superseded by …" banner on an old
  invoice and an "Amendment to …" banner on the new one, each linking to
  the other. **Change bill › Add a missed visit** opens `AmendInvoiceDialog`
  (`src/components/AmendInvoiceDialog.tsx`), which carries the original's
  own visits forward and lets staff pick additional uninvoiced visits for
  the same patient before issuing.
- **Reporting impact**: none needed — `reportService`/`dashboardService`
  query `visits` directly, and each visit's `invoice_id` always points to
  whichever invoice currently claims it, so reports automatically reflect
  only the latest state.

### 3c. Voiding an invoice, and the invoice policy

**Fix a wrong visit (2026-12-13).** The bill page's **Change bill › Fix a wrong visit** (`CorrectInvoiceDialog.tsx`, same permission as Void: admin or front desk) strings the existing pieces together for a wrong date, therapist, note or a missed day: it voids the invoice with a reason, lists the visits it carried each with Edit (`EditVisitModal`), then "Bill these visits again" opens `IssueInvoiceDialog` with all of them on one new invoice ("Collected now" starts off unless every visit is already paid). A missed day is logged in New Visit, whose Give bill then offers all unbilled visits. Nothing skips the server's rules; the old invoice stays in the numbered series marked VOID.
An amendment can add visits or re-point them but never change a billed amount,
so a wrong price, patient or date on an issued invoice had no fix. **Void**
keeps the invoice and its number in the series, marked VOID, and releases its
visits so they can be corrected and billed again with a new invoice.

- **`void_invoice(invoice_id, reason)` RPC** (`supabase/migrations/20261005110000_void_invoice.sql`): membership / entitlement / `billing_enabled` gates like `issue_invoice()` and `amend_invoice()`, but **admin / front desk only whatever `invoicing_access` says** (`20261001195227_void_invoice_staff_only.sql` — voiding can release another person's invoiced visits and can't be undone, so a therapist can issue and amend but not void; the print page hides the button for them); a reason is required; refuses an invoice that was already amended ("void the latest version") or is already void. It upserts `invoice_payments` to `status = 'void'` (with `void_reason`, `voided_at`) — **no UPDATE on `invoices`**, which stay immutable — and sets `visits.invoice_id = null` using the same `app.allow_invoice_amendment` transaction flag `amend_invoice()` uses (every other frozen visit field stays frozen). It returns the `invoice_payments` row id so the client mirrors the same row. Payments already recorded stay with the visits (they are `payments` rows, not on the invoice), so a fully paid voided visit becomes `collected_no_receipt` and can be billed again.
- **Void is final everywhere**: `computeVisitPaymentState` treats a visit still pointing at a void invoice as not invoiced (never as paid), and `backupService.restoreBundle` never pushes a status row for a voided invoice, never overwrites one that is void on the device, and releases visits an older backup still links to one — the server rejects client writes to a void row, so a restore would otherwise leave permanently failing sync rows and put released visits back on a dead invoice.
- **Client**: `invoiceService.voidInvoice()` (online only) calls the RPC then mirrors locally (`visits.markUninvoiced`, `invoicePayments.putLocal`, no outbox). `VoidInvoiceDialog` (reason required; says received money stays recorded) opens from the bill page's **Change bill › Cancel this bill**; a void invoice shows a VOID watermark, a VOID stamp, a banner with the reason, and no Change bill menu. The Invoices tab shows a "Void" pill and excludes void invoices from its totals.
- **Bills after a visit** (the former `clinics.invoice_policy` setting was removed; every clinic behaves as the old `on_request`): a payment is always recorded; an invoice is a separate, immutable document, offered by a **Give bill** button on the saved-visit screen, with the Needs receipt list and the Invoices-tab badge always shown. The old `always` (bill step opens straight after a paid visit) and `never_nag` (hide the Needs receipt list) behaviours no longer exist; an old row holding either value is ignored. Display-level only — `issue_invoice()` enforces nothing here.
- **Saved-visit screen**: **Take payment · ₹X** (while anything is still owed; part payments fine) and **Give bill** (replacing "Issue invoice"; primary once nothing is owed). "Record payment" on an invoice is now also **Take payment** — it is the same dialog (`TakePaymentDialog`) and the same `payments` rows.

**"Not invoiced" nudge for a trailing package session** — `issue_invoice()`
sweeps in every session that exists in a package group *at issue time*
(including ₹0 continuations), stamping `invoice_id` on all of them. A
session logged **after** that point never gets swept in, so two ₹0 rows
of the same package can show arbitrarily different lock state (one 🔒,
one not) with nothing explaining why — this is exactly the case
Invoice Amendments exists to fix, but nothing pointed a viewer at it.
`VisitCardData.packageInvoicePending` (`src/components/VisitCard.tsx`)
closes that gap: true for a ₹0 package-continuation row whose own
`invoiceId` is null but a sibling in the same `packageGroupId` already
has one, rendered as an amber "Not invoiced" pill next to the status
chip. Computed independently at each of the three places that build
`VisitCardData` (Ledger, Workspace, Patient Profile) since each already
shapes its own rows from a different source query — Ledger/Workspace
check the full package group via `repos.visits.listByPackageGroup()`
(their loaded visit list is date/day-scoped and would miss an
out-of-window sibling), while Patient Profile scans its already-loaded,
unbounded per-patient visit history directly.

### 3c. Adding a Parameter to an Existing RPC Function (Postgres identity gotcha)

Postgres identifies a function by **name + argument types**, not name
alone. `create or replace function` with a **changed argument list does
not replace the existing function** — it silently creates a second,
distinct one alongside it. `issue_invoice()`/`amend_invoice()` needed a new
optional trailing `p_clinical_snapshot jsonb default null` parameter for
Billing & Notes Rebuild Phase 1's clinical-context feature; the naive
`create or replace` approach would have left the old N-arg function live
next to a new N+1-arg one, and the moment both matched a call (any
unrefreshed client still sending the old arg set), PostgREST/Postgres can
no longer tell which one to call — **invoice issuance hard-fails clinic-
wide for the deploy window**, on the one operation in this app that can't
be retried offline.

**Correct pattern, used by the migration that added this field**: an
explicit `drop function <exact old signature>` followed by
`create function <new signature>`, in the same migration transaction, so
exactly one candidate function ever exists. PostgREST's own
missing-key-resolves-to-SQL-default behavior then means an old client
sending only the original argument set still succeeds against the new
function (the omitted parameter resolves to its `default`), while a
refreshed client sending the new key succeeds too. Any signature-scoped
grant/revoke (e.g. `revoke execute … from anon`, see RLS Hardening in
Phase-0-era migrations) must be **re-issued against the new signature** —
it does not carry over from the old one, since as far as Postgres is
concerned this is a different function, not an edit to the old one.

### 3d. Invoice Clinical-Details Editing
Amendment (§3b) is the right tool for a correction that changes what's
being billed — added visits, a different total. Most real-world "fix this
invoice" requests are narrower than that: a diagnosis was mistyped, a
physician's registration number was missing. Minting a whole new invoice
number for a metadata typo is disproportionate, so `clinical_snapshot` gets
its own narrow in-place edit path instead.

- **`reject_invoice_mutation()` trigger, narrowed**: previously rejected
  every update unconditionally. Now allows an update through IFF (a) it
  runs inside `update_invoice_clinical_details()`'s transaction-local
  `set_config('app.allow_invoice_clinical_edit', 'true', true)` bypass —
  the same pattern §3b's amendment flag uses — AND (b) no column outside
  `clinical_snapshot` actually changed, checked column-by-column in the
  trigger itself as a second line of defense against a bug in the RPC.
  Every other financial field (amount, line items, invoice number, payment
  mode, `supersedes_invoice_id`, …) stays genuinely immutable.
- **`update_invoice_clinical_details()` RPC** — same membership +
  `invoicing_access` permission check as `issue_invoice()`/`amend_invoice()`
  (any clinic member when `all_staff`, admin/front_desk only when
  `billing_staff`), `security definer` so it can bypass invoices' select-
  only RLS policy the same way the other two invoice RPCs do.
- **`invoices` now carries the generic `audit_log` trigger** (see §M0's
  `audit_row_change()`), added in the same migration. It was deliberately
  excluded when `audit_log` first shipped, on the reasoning that a fully
  immutable table could never produce a meaningful before/after row — that
  reasoning no longer holds now that one field can change, so every
  clinical-details edit gets a genuine before/after audit row like any
  other editable table.
- **UI**: `EditInvoiceDetailsDialog` (see "Editing clinical details after
  issuance" in §3) — reachable from `InvoicePrintPage`'s "Edit details"
  button, hidden once an invoice is superseded (same guard as "Amend this
  invoice").
- Migration: `20260827000004_invoice_clinical_edit.sql`.

### 4. Walk-In MRNO Auto-Generation
- **Sequential per clinic per year**: `PREFIXYY-NNNN` (W26-0001, W26-0002)
- **Sequence derived by scanning** existing walk-in MRNOs (no running counter)
- **Naturally resets each January** when YY changes
- **Auto-widening** past 9999 via padStart no-op behavior
- **Collision retry loop** for offline generation safety

### 5. Episode of Care via Enrollments
- **patient_module_enrollments** tracks when a patient enters/exits a clinical episode
- **Consultation notes** linked to enrollment for follow-up context
- **Carry-forward** logic in follow-up mode uses this enrollment

### 6. Role-Based Access Control (Server-Side RLS)
- **Three roles**: admin, therapist, front_desk
- **Postgres RLS policies** restrict table visibility and write scope
- **Helper functions**: `is_clinic_member()`, `is_clinic_admin()`
- **SECURITY DEFINER RPCs** bypass RLS where needed (e.g., `issue_invoice()`)

### 7. Audit Trail & Compliance
- **audit_log table** logs mutations per row (`table_name`, `row_id`, `action`)
- **old_data / new_data** capture the full before/after row as jsonb
- **changed_by** tracks who made the change
- **created_by / updated_by** on financial tables (visits, invoices, payments)

### 8. Soft Deletes for Safety
- **Patients**: `deleted_at` — soft delete, still resolves in notes
- **Visits**: `deleted` boolean — hard delete via RPC only
- **Therapists**: `active` boolean — deactivation, hard delete only if zero visits

### 9. Date Display: Short On-Screen, Full On Paper
- **"Today" is the local calendar day — `toLocalDateStr(new Date())` (`src/domain/schedule.ts`), never `new Date().toISOString().slice(0, 10)`.** Visit and payment dates are local `YYYY-MM-DD` strings; the UTC date is a day behind from midnight to 5:30 AM in India, which dated an early-morning visit (and its payment) yesterday and made Today's list, Collected and the Daybook disagree. `dashboardService` (`todayWorklist`, `recentVisits`, the repeat-visit lookback), Log visit's default date, the payment dialogs' dates and the note baseline all use the local day. A page that can stay open past midnight reads it through `useToday()` (`src/lib/useToday.ts`; re-checked every 30 s, on focus and when the tab is shown again): Workspace, Daybook and New Visit do.
- **`formatDateDM`** (`DD/MM`, no year) — the default for interactive
  on-screen dates: visit rows/cards, invoice dates, note editor/list dates.
  The year is redundant when the date is always close to "now" in context.
- **`formatDateDMY`** (`DD/MM/YY`) — reserved for dates that can legitimately
  be a very different year: first/last visit, package start, arbitrary
  date-range filter text, historical import rows.
- **All printed/exported documents keep full-year dates unconditionally**
  (visits CSV, invoice print, monthly ledger print, note print) — they're
  standalone records that may be reviewed later without app context.
- Both functions live in `src/domain/fiscalYear.ts`; the choice between them
  is a per-usage judgment call, not something to change without checking
  which bucket a given date falls into.

### 9b. iPhone Safe Areas

`index.html` sets `viewport-fit=cover` (with the `black-translucent` status bar), so content runs edge to edge and `env(safe-area-inset-*)` is non-zero. Anything anchored to a screen edge must pad by it: the Shell header (`pt-[env(safe-area-inset-top)]`), the phone tab bar and `<main>` bottom padding, bottom sheets (`pb-[max(1rem,env(safe-area-inset-bottom))]` — `Panel`, `BookSlotSheet` footer, `ReminderSheet`, `ClosedDaysSheet`, `AppointmentDetailsPanel`), toasts above the tab bar (`bottom-[calc(5rem+env(safe-area-inset-bottom))]`), and the public booking form's pinned bar. New edge-anchored UI should follow the same pattern.

### 9c. Typography — three families, fixed roles

Defined in `src/index.css`; use the classes, never ad-hoc families (`font-serif`, `font-mono`, inline `fontFamily`):
- **Inter** (`font-display`, semibold, 500/600 loaded, tracking -0.01em; replaced Fraunces, which is no longer loaded or used anywhere) — page and section titles, card titles, the greeting, the Schedule date headline, the TheraNet wordmark, and **patient names wherever they appear** (visit cards, package cards and table rows, Today appointment and request rows, Ledger).
- **IBM Plex Sans** (body default) — everything else: labels, buttons, pills, table text, therapist names, times.
- **IBM Plex Sans with tabular figures** (`font-num`) — money, stat-tile numbers, patient IDs (MRNO), invoice numbers. Every digit is the same width so columns line up, and the commas stay narrow (the earlier IBM Plex Mono gave each comma a full digit cell, so "₹1,50,000" looked gappy). IBM Plex Mono is now only used where a code should look like code (the booking link, clinic code field).
- **Table cell typography** (`td`, `tdNum`, `thNum`, `cellSub` in `components/ui.tsx`): the value a column is about is **14px** (`td` for text and dates, `tdNum` for amounts, right-aligned under a `thNum` header, ink colour, regular weight); a second line under it ("3 visits", "₹500 due", an ID under a name) is **12px** (`cellSub`, muted, or a status colour). The Visits table, the Patients list (Last visit and Bill), Invoices, Daybook and the reports all follow it. `components/tableTypography.test.ts` reads the source and fails when a table cell shows a primary date or amount at 12px or smaller.
- Weights actually loaded: Inter 500/600, Plex Sans 400/500/600, Plex Mono 400/500. Use `font-semibold` at most, never `font-bold` (700 is not loaded, so the browser fakes it); the Settings screens are already swept, other screens still have some `font-bold`.

### 9c2. Buttons, pills and chips (`components/ui.tsx`)

One set of shared styles; nothing hand-rolls a pill or a chip.
- **Shape says the level.** Rounded rectangles (`btnPrimary`, `btnSecondary`) are the page's own buttons (Log visit, Book in the header, Save in a dialog). Pills are one row's actions (a visit, a bill, a request, a follow-up).
- **One size for row actions:** the compact ladder `pillSmPrimary` (the main action; one filled pill per row), `pillSmAccent` (teal outline), `pillSmNeutral` (quiet), `pillSmAttention` (amber, still to do), `pillSmDanger` (destructive), plus `pillSmDue` / `pillSmOverdue` for Collect. 24px tall, 12px medium text, no shadow. On a touch screen an invisible band (4px above and below, 2px at the sides, `pointer-coarse:`) makes each 32px to tap without growing on screen; the usual 8px gap keeps neighbouring bands apart. The full-size `pillPrimary` / `pillAccent` / `pillNeutral` / `pillAttention` / `pillDanger` (32px) stay only beside a card title ("+ Enquiry", "Schedule →", Hide / Show) and in empty states.
- **Team page type (2026-12-23):** the Team tabs share one ladder. Section titles are `font-display text-base font-semibold` (Inter 16px, as `SectionCard`); a group label inside a tab is `font-display text-sm font-semibold` (no capitals); table headers use the shared `th` (11px capitals); a choice between views of one thing (Attendance Today | Month, Leave Month | By person) is the joined switch `segGroup` + `segBtn(on)` from `components/ui.tsx`, never two loose pills; a box on these tabs is white with no outline, shadow or inner frame and only faint lines between rows (`SectionCard plain`, the shift tables); links are `linkChip` or pills, never underlined text (names linking to a person only turn teal on hover).
- **Pill = you can do this; text = where things stand.** Statuses (Draft, ★ Responded, ✓ Feedback sent) are plain text or a tinted `Pill` badge, never an outlined pill that looks pressable. At most three pills per row; a rare action (Mark outstanding on a bill) goes into the row's `KebabMenu`.
- **Choices**, always with `aria-pressed` (or `role="tab"` + `aria-selected`): `segTrack` + `segOption(active)` to switch a view (All | Mine, Place, Follow up tabs, Past | Upcoming, report periods and Compare); `filterChip(active)` to narrow a list or pick values (only the chosen chip is filled; a multi-pick adds "✓ "); status-coloured chips (Schedule feedback status, History outcomes) keep their own colour and get `ring-1 ring-current` when chosen. A count sits inside the chip via `ChipCount` ("Due 3"), never "(3)". Form choices in sheets (follow-up date, sessions, validity) use the same filter look at a larger, form-sized height.
- **Amber text uses `--amber-strong`** (#80591a, 5.3:1 on `--amber-light`); `--amber` stays for borders, fills and the decorative stat icon. No raw hex colours in components.

### 9d. Page titles

A top-level page doesn't repeat its name as a big heading when a visible nav item already names it: the `<h1>` is screen-reader only (`sr-only`). That's Schedule and Ledger at every width (bottom bar on phones, top nav from `sm:`), and Patients and Reports from `sm:` (`sm:sr-only`). Patients and Reports are reached through **More** on phones, where nothing else names them, so they keep a compact `text-lg` title there. Workspace's greeting is its title. Settings, More and detail pages keep a visible `text-lg` title. The Ledger's "+ Log visit" button shows from `sm:` only — the phone bar's + is Log visit.

**Patient profile — care place and bills** (`PatientProfilePage`): (1) *Home address* — `PatientAddressLine` under the Patient ID line, only when the clinic has Home visit on and the patient has an address, with `CopyAddressButton` (the same button the appointment panel uses); no map link. (2) *Place* — `placeLabelFor(clinic, record)` (`domain/careLocations.ts`) gives "Home visit" / "Inpatient" for a visit or appointment away from the clinic and nothing otherwise; it is shown only when the clinic offers more than one place, so a clinic-only clinic's screens are unchanged. It appears on the Next appointment strip (time written in the clinic zone by `formatAppointmentWhen`) and on past visits (`VisitCardData.placeLabel`; a "Place" row on the card, under the service in the table). (3) *Invoices tab* — `PatientViewTabs` (`Visits (n) | Invoices (m)`, a real tablist; `?view=invoices` in the URL so Back from a bill returns to it) shown only when `usePermissions().invoicingOnPlan && invoiceRoleOk`; `invoicesForPatient` (`domain/patientInvoices.ts`) picks the patient's bills by the permanent id in the invoice snapshot **or** through a non-deleted visit billed on it (bills issued before the snapshot kept the id have only the visit link); `m` leaves out superseded bills. `PatientInvoicesList` shows number, date, total, status (`invoiceDisplayStatus`, one place for the Paid / Partially paid / Outstanding / Superseded / Void label and colour, shared with the Ledger's Invoices tab), `X collected · Y due` for a partly paid bill (`invoiceBalance`), **Print** (opens the bill with `from=/patients&patient=<id>`, so its Back goes to the profile's Invoices tab), **Take payment** (outstanding, not superseded, a visit still exists, `canCollectPayment`) and **Send WhatsApp reminder** (`features/invoices/remindToPay.ts`, shared with the Ledger). The side Payments card links "N bills · View".

**Log visit's return target**: `/visits/new` takes `from` (`/workspace`, `/schedule`, `/ledger`, `/patients`), set by whatever opened it — the appointment panel (`returnTo`), Today's Complete visit, the Ledger and Patients buttons, the phone bar's + (the page it's tapped on). Done / Cancel / the invoice print's ← Back return there. Without `from`, a visit opened with a `patientId` returns to that patient's profile (the profile's own Log visit button) and anything else to Workspace. Previously every appointment-started visit (which carries `patientId`) ended on the patient profile.

**Log visit layout & quick-picks (Phase 1)**:
- **Responsive breakpoint (`desktop:` at 1000px)**: The two-column layout (sidebar + visit form) switches on at `desktop:` (1000px), not `tab:` (744px). On phones and iPad portrait (768px–834px), the layout remains a single full-width column, avoiding cramped multi-column squeezing and preventing on-screen keyboard collisions. iPad landscape (1024px+) and desktop remain two columns with sticky patient sidebar.
- **Compact confirmed patient banner**: Replaces vertical SummaryTiles with a compact horizontal ribbon (~60px): Line 1 shows Patient Name, Patient ID (`patient.mrno`), Age/Sex/Condition, `Edit` link, and quick action buttons (`[ ✍️ Start note ]` preserving arrival tracking, and `[ Change ]` at top right). Line 2 folds active package status (`📦 Service (X/Y)`, `Renew soon` badge, `+N more` pill) and last visit summary into a single scannable row.
- **Quick-pick services**: Top 3 services ranked by usage over the last 90 days (`rankServicesByUsage` in `src/domain/serviceUsage.ts`, `dashboardService.serviceUsageCounts`), falling back to catalog order. Rendered as 1-tap chips above `+ Add another service`; automatically hidden if inactive or already added to the visit. Tapping a package service chip adds a package-purchase row with its catalog price.
- **Multiple open package chips**: When a patient has $\ge 2$ open packages, `ServiceRows` renders package chips (`[ 📦 Name (X of Y) ]`) so staff can tap to continue any package with one tap rather than dropping to a blank row.
- **New package while one is open** (`openSamePackage` in `ServiceRows.tsx`): a row that buys a package service (more than one session) while the patient still has a session open on that same service gets one quiet amber line under it — "{name} still has session 3 of 3 on this package. This starts a new one." — with two links, **Use remaining session** (swaps the row for the continuation, keeping a colleague's share) and **Keep new package** (hides the line). Not blocking, because renewing early is legitimate. The general "has an open package" line is hidden while this one covers the same package. **Quick add** (was "Suggested") skips free services (₹0) and a package that is already open.
- **Patient card details** (New Visit): *Last visit* shows date, service, package session info, and therapist name, with an elevated **[ ↻ Repeat visit ]** action button that pre-fills therapist, condition, notes, treatments, location, and service from that visit in one click. A patient with **no open package but one that just finished** shows "Package — Last package finished 25/10/26 · Exercise Therapy 7 Days (7 of 7 used)" with a **[ + Renew {N}d pkg ]** action button that immediately adds that package service to the visit lines (`lastFinishedPackage` in `draftVisit.ts`).
- **Treatments "+ N more"** is the last chip of the same row (`MultiToggle`'s `trailing`), not a row of its own. **Services**: "+ Add another service" is a dashed chip under the last service, on the same row as the "Quick add:" chips, left-aligned; it is not shown while a row is still empty (that empty row is where the next service goes).
- **New Visit layout (unified card for patient and visit context, two columns on desktop)**: the container expands to `max-w-5xl` (1024px) utilizing side whitespace without cramping. The left column is permanently a single unified `SectionCard` (sticky `22.5rem` on `desktop:`): before patient selection, it holds patient search/creation and the This visit context; once selected, it smoothly transitions to patient identity, recessed history well (`bg-[var(--paper)]`), and This visit context with no structural or column jumping. The Place of service segmented toggle (`Clinic` | `Home visit`) sits cleanly to the right of the **This visit** section header (`font-display text-base font-semibold text-[var(--ink)]`).
- **Navigational header & back button**: Single compact row featuring the outlined `BackLink`-style back button (`‹ Workspace`, `‹ Ledger`, `‹ Schedule`, or `‹ Patients`), the `Log visit` `<h1>` title immediately beside it, and the live amber `● Unsaved changes` badge to the far right. Patient identity is housed cleanly within the dedicated patient card in the left column without redundant subtitle duplication.
- **Unsaved changes & discard confirmation**: Intercepts in-app navigation (`Workspace`, `Ledger`, `Schedule`, `Reports`, `Settings`), browser back/forward, and form Cancel/Back actions via TanStack Router's `useBlocker` (`withResolver: true`). If dirty, opens a styled `<ConfirmDialog>` ("Discard this visit? You have unsaved changes...") with "Keep editing" and "Discard & leave"; untouched forms exit immediately without prompting.
- **Start clinical note integration**: `StartVisitSheet` portals directly to `document.body` (`z-50`), eliminating background bleed-through. When opened from New Visit with a confirmed patient, it displays the patient's identity tile directly, tailors actions to "Start note" and "Cancel", and seamlessly creates the walk-in and transitions to Core Assessment note editor.
- **Treatments folds once** (`shouldFoldTreatments`, `visibleTreatmentOptions` in `draftVisit.ts`): the chips are one list (most used first, the first six plus anything ticked, "+ N more" for the rest) with "Other treatments / notes" below. When a service is chosen after something was ticked or typed, the card folds to one line ("Exercise Therapy · SMR/MFR · FM An/Re", **Edit ▾**); never while ticking, never again once re-opened, and open again for the next patient. **Done ▴** folds it by hand.
- **Balance due line** in the patient card: "Balance due ₹2,000 · 1 unpaid visit" (amber) from the patient's own visits by the Ledger's rule (`patientDue` in `domain/patientDue.ts`: `computeVisitPaymentState` + `visitDuePaise`, so it cannot disagree with the Ledger or Workspace).
- **Patient card** (New Visit): structured hierarchy. *Header*: name (`font-display`) + Edit link (Change button at the right), then "Patient ID <span className="font-num">W26-0002</span> · 45y · M" (condition deduplicated to the interactive condition selector). *Recessed History Well* (`bg-[var(--paper)]`): contains open packages (progress dots, started date, payment badge) or finished package with `[ + Renew {N}d pkg ]`, and last visit with payment badge, session index, who treated, treatments, and `[ ↻ Repeat visit ]`. Elevated white pill action buttons (`bg-[var(--surface)]`) pop out against the well background. Bottom full-width action provides the clinical bridge (`Start a note first`).
- **Therapist default skips people who have left**: a returning patient's last therapist is the default only while still active (`lastActiveTherapistId`); otherwise the logged-in therapist is used. Before, an inactive therapist was picked but the field (active therapists only) looked empty while the visit would have been credited to them; Save now also refuses a therapist who isn't in the list ("Choose who treated the patient.").
- **Messages**: "Choose a patient first, or add a new one.", "Choose who treated the patient.", "Check the service marked in red.", "Add a reason for the discount or extra.", "Choose a service." / "Choose a service for each row, or remove the empty one.", "Only one package per visit — remove X or the other one.", "Enter their share (1–99%).", "Package session 3 of 7 · ₹0", "First visit". The same wording is used in Edit visit.
- **Open package line** (no package on the visit yet): "**Open package:** Advanced Therapy 3 Days — 1 session left (2 of 3 used)." with **Use a session for this visit (₹0)**; with two or more: "**Open packages:** Aravind has 2. Use one for this visit (₹0):" and a chip per package ("Advanced Therapy 3 Days · 1 session left"). Replaces "has an open package (session 3 of 3). It isn't used on this visit. Add package session", which did not say which package or what the link does.
- **A share's empty % is not an error until it matters**: a share just added shows no "Enter the % to share." (and no red card) until its % box is left empty or Save is pressed (`revealProblems` on `ServiceRows`, set by a failed Save); the box starts empty, not with a "0" placeholder that read as 0%.
- **Payment layout**: Row 1 keeps `[ Collected now | Take payment later ]` and payment method chips (`[ UPI | Cash | Card | Other ▾ ]`) side-by-side without wrapping when UPI is selected. Row 2 holds `[ 📷 Show UPI QR ]` and "Scan to collect ₹X directly to clinic UPI" cleanly underneath.
- **Save bar (2026-12-31)**: `VisitSaveBar` stays at the foot of Log visit at every width, with the total (over every visit being saved), what the save records in the words the visit will carry ("Paid · UPI", "₹400 due", "Pay later", "No charge") and Save; it replaces the total and buttons at the end of the Payment card. The form's order is Services, Treatments, Payment. Treatments start from today's session note when one was written before the visit was logged (`domain/noteForVisit.ts`).
- **Payment card (Unified Checkout)**: Services card contains pure clinical services without any billing or discount clutter. All billing math and payment options live in the Payment card. Directly beneath the payment method and UPI QR controls, `BillAdjustmentFields` provides the compact adjustment bar with a joined pill `[ ₹ | % | 10 ]` and 1-tap reason quick-pick chips (`[ Loyalty ] [ Package / Bulk ] [ Staff / Family ] [ + Other... ]`). With a discount or an extra, one line at the end of the card says how the total is reached (`₹5,400 (Advanced 3 Days) − ₹540 discount (10% · Loyalty)`).
- **Service rows and picker**: Every service row is rendered as a clean, unified single card (`rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-3.5`) without nested "box-in-box" borders. When editing/selecting a service, the search input integrates seamlessly with a magnifying glass icon, no redundant "Service" title, and an instant "Cancel" option. Package rows display reassuring per-session clarity and usage badges (`3-session package · ₹1,800/session · Uses 1 of 3 today`). Subtle remove button (`✕`) is consistently available on all rows (clearing the single row to blank search, or removing additional rows). The dropdown list separates name and metadata (left) from price in tabular numerals (right) with sticky category headers and checkmarks for selected items.
- **Share row layout**: "Shared with" on its own line on phones, then the colleague box, the % box (% sign inside, no spinner) and the remove button on one line, then "Their share of this service ≈ ₹x" (sessions say "session"); from `sm:` the label and controls share one line.
- **Typography and sizing system**: (1) Section Card titles (`Patient`, `This visit`, `Treatments`, `Services`, `Payment`) and patient names use `font-display` (`Inter` 16px font-semibold); (2) Field labels uniformly use `text-label font-medium text-[var(--muted)]` (13px; hints `text-hint` 11px; captions such as chart rulers and legends `text-caption` 10px on phones and tablets, 11px from the `desktop:` width (1000px) up; the three tiers are defined in `index.css` `@theme` and sit under `text-xs` 12px so secondary text stays clearly below the main information) (`Date`, `Therapist *`, `Condition`, `Service`, `Other treatments / notes`, `Quick add:`); (3) Patient IDs (MRNOs), prices, totals, and rupee values consistently use `font-num` (`IBM Plex Mono` tabular numerals) aligning with Ledger and Invoices; (4) Interactive chips are 32px height with 12px medium text.
- **Smart compact adjustment drawer (`BillAdjustmentFields`)**: Collapsed by default as `+ Discount / Extra`. When expanded, renders a clean, recessed card (`rounded-xl border border-[var(--border)] bg-[var(--paper)] p-2.5`):
  1. **Row 1 ("How Much")**: (a) Mode toggle `[ Discount | Extra ]`; (b) Fused compact input + unit toggle `[ 10 | % | ₹ ]` (~84px wide with center-aligned font-num value); (c) Context-aware 1-tap pill presets adapting dynamically to % vs ₹ and Discount vs Extra:
     - Discount %: `[ 5% ] [ 10% ] [ 15% ] [ 20% ]`
     - Discount ₹: `[ ₹100 ] [ ₹200 ] [ ₹500 ]` plus smart round-off chip when the subtotal has an odd rupee remainder (e.g. `[ Round to ₹5,000 ]` on ₹5,400);
     - Extra ₹: `[ +₹150 ] [ +₹300 ] [ +₹500 ]`
     - Extra %: `[ +5% ] [ +10% ] [ +15% ] [ +20% ]`;
     (d) Live computed delta badge (e.g. `−₹540` or `+₹200`) right beside presets; (e) Dismiss `✕` on far right.
  2. **Row 2 ("Why")**: Context-aware reasons with matching `rounded-full` pill geometry:
     - Discount reasons: `[ ✓ Package / Bulk ] [ Loyalty ] [ Staff / Family ] [ Courtesy ] [ + Other... ]`, auto-linked to `Package / Bulk` when a package is in the cart or `Loyalty` otherwise;
     - Extra reasons: `[ ✓ Consumables / Tape ] [ Home Visit ] [ Extended Session ] [ Equipment ] [ + Other... ]`, auto-linked to `Consumables / Tape`;
     - `+ Other...` expands an inline auto-focused input with an instant cancel button.
  3. Suppresses standalone summary boxes (`hideSummaryBoxes`) when integrated into unified checkout footer.
- **Therapist label says why** (`therapistReason` in `draftVisit.ts`): beside the Therapist label small grey text reads "Booked" (the appointment's therapist), or "You" (the patient card already names the last visit's therapist, so no label for that default); nothing for a hand-picked therapist. It used to repeat the name already in the field.
- **Post-save confirmation screen (`VisitLoggedCard`)**: Designed to eliminate mobile "button stack fatigue" (previously 6 stacked full-width outlines) with an aesthetic receipt card and tactile layout:
  1. **Celebratory Header**: Soft teal checkmark badge `[ ✓ ]` with `Visit logged` in `Inter` (`font-display`) alongside the formatted visit date (`25 Oct 2026`).
  2. **Recessed Receipt Card**: Includes Patient Name, Patient ID, repositioned top-right `[ ✎ Edit ]` subtle pill button, package progress indicator with filled/open visual dots (`● ● ○ Package session (2 of 3) · ₹0`), and metadata grid (Service, Date, Therapist).
  3. **Primary Hero Action**: Single full-width solid teal CTA for the immediate priority action (`Take payment · ₹X` if owed, else `▤ Add session note` on a follow-up / `▤ Add clinical note` on a first visit, else `🧾 Give bill`).
  4. **Compact Secondary Action Tile Grid**: 2- or 3-column tactile icon tiles for remaining patient actions (`[ 🧾 Give bill ]`, `[ ☆ Request review ]`, `[ 👤+ Another visit for Patient ]`) saving ~130px of vertical height.
  5. **Split Bottom Navigation**: Single split row pairing `[ Done ]` (4 cols) and `[ 👤+ Log visit for next patient ]` (8 cols) side-by-side.
- **Phone header**: on phones the app header is hidden on `/visits/new` (`shouldShowPhoneAppHeader` in `Shell.tsx`; the bottom tab bar is hidden there too) and the page shows a slim sticky header — back arrow (asks before discarding), "Log visit · {patient}" and an amber dot while there are unsaved changes.

**Ledger top, two rows at every width**: (1) the Visits / Patients / Invoices / Daybook / Credits switch (a scroll strip with no scrollbar, `.hide-scrollbar`; the open tab is centred in it on every change because five tabs do not fit 360px; the Invoices tab carries no count badge), the patient-filter chip when set, and "+ Log visit" on the right (from `sm:`). (2) The Visits toolbar, directly on the page (no card, no field labels): the **date presets on the left**, then on the right search ("Find patient or ID"), therapist select (from `sm:`), a **Filters** button (count badge of active filters, teal when any are on) that expands the three "only" checkboxes (and therapist on phones) in a row below, and ⋮ (Export CSV, Generate report). On phones the presets are their own horizontally scrolling row above search / Filters / ⋮. Landing with `?filter=not_collected` (Workspace's Dues tile) starts on All time with Not collected on and the filters open. The monthly statement's "due" pill adds `&year=&month=`, so the list opens on that month's dates only and matches the figure tapped. A linked landing is never saved as the remembered filters, even after switching tabs. The "Includes N unsynced visits" caption shows only while visits are waiting to sync (the header's sync dot covers "all synced").

### 10. Responsive Breakpoints & the Mobile-Card/Table Split
- **Two custom breakpoints** (`src/index.css`'s `@theme`), not Tailwind's
  defaults: `tab:` at 744px (iPad Mini portrait — deliberately below
  Tailwind's `md:` 768px, so the phone/tablet split doesn't misclassify it)
  and `desktop:` at 1000px. Every "does this count as a working tablet"
  decision in the app uses `tab:`, so the answer stays consistent app-wide.
- **Every table needs a phone-card twin.** A bare `<table>` with no
  `tab:hidden`/`hidden tab:block` pair renders unusably on a phone —
  horizontal scroll inside a cramped column, not a bug that shows up in
  typecheck/lint/tests. The established pattern (Workspace's Packages
  table, Ledger, Patients, Reports, Invoices, Attribution Audit, and —
  since this pattern's writeup — Workspace's "Expected today" and
  Requests' Feedback/Appointments tables) is always the same two blocks:
  `<div className="tab:hidden space-y-2">` of rounded-2xl pill cards
  (phone, below 744px) immediately followed by
  `<div className="hidden tab:block overflow-x-auto"><table>...</table></div>`
  (tab: and up) — same data, same actions, just laid out differently.
  When adding a new table-shaped list, build both from the start rather
  than shipping the table alone and coming back for the card later.
- **Header width budget** (`Shell.tsx`'s header) — the row carries the
  brand, five nav items, the sync badge, and the account trigger inside
  `max-w-6xl`, which doesn't fit with full text everywhere at once. These
  rules keep it fitting, all the way down to a 744px iPad-portrait width:
  1. Only the clinic pill's name shrinks (truncates; hidden between
     `tab:` and `desktop:`) — the TheraNet mark, nav and the
     sync/account cluster are `shrink-0`, so a tight row never squeezes
     the things you click.
  2. Nav item labels show from `tab:` up; below that they're icon-only
     with `aria-label`/`title` carrying the accessible name (a
     `hidden`/`display:none` span is skipped by screen readers).
  3. `SyncBadge` is a dot (the label stays in the tooltip and aria-label) whenever nothing is wrong - online,
     nothing failed, no error, not stale. That includes the routine "Syncing…" and "N pending" moments, which come
     and go every few seconds: the dot pulses teal and the header never changes width. It widens with text only
     when something needs a look (offline, a failed sync, an error, not synced recently), at every width, phone
     included. Below `desktop:` the widened badge is absolutely positioned over the fixed bell/sync slot so the
     account avatar does not shift; from `desktop:` it grows in the row. The slot is reserved only for roles that
     show a bell (admin, front desk, manager, a linked therapist), so other roles get no blank space.
  4. What the breakpoints cannot know (six menu items, several places or clinics, the clock pill) is measured:
     `trackHeaderFit` (`lib/headerFit.ts`) sets `data-tight1`, then `2`, then `3` on the row until it fits, and the children
     hide their words with `group-data-[tight1]/hdr:hidden` (1 = names of the other menu items; 2 = the current item's name,
     app name, clinic name; 3 = the clock pill's words and tighter spacing). A new header control must hide its words the
     same way and keep an accessible name.
     `SyncStatusBanners` separately
     covers offline/failure states with a full-width banner regardless of
     breakpoint or badge state.
  4. The account trigger's display name is `desktop:`-only (was `sm:`) —
     below that it's just the avatar initials. This one's still
     deliberately conservative rather than measured-and-widened like
     SyncBadge, since the dropdown it opens already repeats the name.
- **Visit table row backgrounds use one CSS variable on the `<tr>`, applied
  on every `<td>`.** `VisitCard.tsx` sets `--visit-row-bg` per row and
  gives each cell the same `bg-[var(--visit-row-bg)]` +
  `group-hover:bg-[var(--teal-light)]` classes (including the sticky
  Status column) so stripes and hover stay even — Safari won't reliably
  paint alternating `bg-[var(--paper)]` / `bg-[var(--surface)]` classes on
  sticky cells when the class name swaps row to row. Status pills stay the
  standard rounded `Pill` components; contrast comes from the pill tones,
  not full-width cell fills.
- **Sync-freshness caption** (`syncFreshnessCaption` in `syncCopy.ts`) — a
  shared one-liner ("As of last sync HH:MM." / "Includes N unsynced
  visits.") for any screen whose numbers are derived from local Dexie data
  that might be behind the server or ahead of the last-sync timestamp.
  Unsynced local changes take priority in the copy — "as of 14:02" would
  understate what's actually showing if newer edits are still queued.
  Ledger's totals and Workspace's "Collected today" stat both carry it;
  any other screen aggregating from `visits` (or another synced table)
  for a number people check repeatedly through the day should too.
- **A `<button>` needs `uppercase` re-declared, not inherited.** Every
  sortable column header goes through `SortHeader` (`sortable.tsx`),
  which wraps the label in a `<button>` so the whole header is clickable.
  Browsers reset a `<button>`'s `text-transform` to `none` by default,
  and that reset doesn't inherit through from the ancestor `<th>` — so
  every sortable header silently rendered in plain case while every
  plain, non-sortable `<th className={th}>` in the same table correctly
  showed the `th`/`thNum` uppercase styling, a mismatch easy to miss
  since nothing in typecheck/lint/tests catches a CSS property silently
  not applying. Fixed by adding `uppercase` directly to `SortHeader`'s
  `<button>` class list. The general lesson: a `<button>` (or `<input>`/
  `<select>`) wrapping styled text doesn't automatically inherit
  `text-transform`/`letter-spacing` the way a plain element would —
  re-declare them on the control itself, don't assume the ancestor's
  class is enough.

### 5. Revenue-Split Change Visibility (Workspace)
A `hasPartner`/`bmSplitPct`/`taxPct`/`tdsBasis` edit in Settings
already recomputes every not-yet-invoiced visit's split
(`recomputeUninvoicedSplits`) — but that recompute was previously invisible
to anyone but the admin who made it, so a therapist's Net figure could move
with no explanation. `clinics.last_split_change_at` is stamped by both
`saveProfile()`/`savePartner()` (SettingsPage) whenever their own
`splitAffected` check trips; `WorkspacePage`'s `SplitChangeBanner` shows a
plain-language notice for 14 days afterward, dismissible per-device (Dexie
`meta` key `splitChangeAck:{clinicId}`, keyed by the exact timestamp so a
*later* change re-shows the banner even if an earlier one was dismissed).

### 6. Therapist Self-Serve "My Numbers"
Reports/Monthly Statement are admin/front_desk-only (§ Locked Decisions),
which previously meant a therapist asking "how much have I made this month"
needed an admin to run a report for them. `WorkspacePage`'s
`MyNumbersThisMonth` (visible to any signed-in user with a linked
`therapists` row, i.e. `useWorkspaceScope().myTherapistId`) calls the same
`reportService.monthly()` every report page uses, computed live from local
Dexie, and reads out only that one therapist's own row (`netPostTaxPaise`,
`visitCount`) — never another therapist's figures or a clinic-wide total —
so it doesn't widen the admin/front_desk reports boundary, just answers one
narrower question in real time.

### 7. Attribution Audit Link on a Negative Net
A package-attribution debit (§2b) can leave a therapist with a genuine
zero-visit, negative-Net row — correct, but indistinguishable from a bug to
someone who hasn't read reportService's own doc comment. `MonthlyReportTable`
accepts an optional `auditLinkMonth`; when set, any row whose
`netPostTaxPaise < 0` gets a "Why?" link straight to that month's
Attribution Audit tab (`/insights?tab=audit`). Only `MonthlyStatementPage`
passes it — the print surfaces (`MonthlyLedgerPrintPage`,
`MonthlyPerformanceReportPage`) have no in-app navigation to link to.

### 11. Assessment layers and the method-module contract (decided 2026-12-06; read before adding VM, CST or Neuro)

**Three layers.**
1. **Core:** the seven sections, always present. The only place complaint, history and safety facts are stored.
2. **Focus lenses** (MSK, Neuro, Cardio, Internal; later Vestibular, Pelvic, Paediatric): change what shows *inside* Core (Objective blocks, scales, wording, hints). They never add tabs and are carried on re-assessment (`buildFreshAssessment`).
3. **Method modules** (FM now; VM and CST later): tabs with their own cards, added per note, optionally gated by a plan feature.

**Every method module must:**
1. **Store** its data under `payload.modules.<id>` (assessment) and `payload.<id>` (session), through `read<Id>` / `with<Id>` / `clean<Id>` helpers. FM's legacy `payload.fm` is the only exception and stays readable. Session-level fields (`sessionResponse`, `sinceLast`) belong to `SessionNotePayload`, mapped by adapters (like `RESPONSE_TO_SESSION`); a module never duplicates them or writes them back to the assessment.
2. **Read Core facts through a bridge** (as `fmBridge` does); never copy them.
3. **Count treated work as treatment everywhere it is checked:** completion (`hasIntervention`), the session log, the note summary, `SessionContextCard`, via an `<id>TreatmentLine()` helper.
4. **Session pop-up:** work inside the session-note pop-up, saying which assessment and date its facts come from, or that the assessment is still a draft.
5. **Print:** a print block and a one-line summary.
6. **Re-assessment:** carry structure, never scores (FM keeps rows and drops `vrs`).
7. **Earlier visits:** read by clinical date, not save time. The same applies to historical grids and logs and to "last score" lookups (`latestEpisodePain`, tracked symptoms).
8. **Remove:** offer Undo and make the removal stick. FM uses `fmDismissed?: boolean`; the convention for future modules is `dismissedModules?: string[]` (`fmDismissed` is not migrated until a second module needs it). Undo is granular: removing a module or sub-item restores only what was removed (`restoreCells`, `restoreFmKeys`), never edits made since.
9. **Pure domain boundary:** `src/domain/<id>/` never imports Dexie, Supabase or service hooks.
10. **Read-only and non-mutating Core links:** a completed note never mutates on open; a module never auto-ticks Core treatments or Impression (derived read-only lines only).
11. **Print audience:** each module's print block declares whether it prints in `insurer` packets or clinical-only (`PrintContext.audience`).
12. **Tests** covering each item above.

**Objective item metadata** (`areaExamItems.ts`, `splitExamItems`): every exam item may declare `regions`, `areas?` (`EXAM_ITEM_AREAS`), `problems?` (`EXAM_ITEM_PROBLEMS`), `lenses?`, `ages?` (`child | adult | older`, read from `Patient.age`) and `settings?` (`clinic | home | ipd | tele`, read from `Episode.careSetting`). One filter decides what shows. An untagged dimension matches everything (narrowing is opt-in), and an item with a recorded result is never hidden. Today `regions`, `areas` and `problems` are implemented; `lenses`, `ages` and `settings` are the agreed shape for later.

**Deferred, made possible by this structure:** age-aware scales and a falls screen over 65; care-setting wording (IPD and home levels, telehealth "not tested (remote)"); an optional ICD-10 code on the working diagnosis (needs a code list first).

---

## Deferred Ideas

Recorded so they aren't re-discovered from scratch, not because they're
scheduled — pick back up only if the underlying need actually shows up.

- **Per-visit or per-location partner/split, not per-clinic.** Today
  `hasPartner`/`partnerHospitalName`/`bmSplitPct` all live on the `clinics`
  row — one clinic can have exactly one partner hospital and one split. A
  practice whose therapists split time across two or more partner hospitals
  with different splits has to run each as a separate "clinic" in the app
  today, which fragments the same patients/therapists across accounts.
  Fixing this properly means moving partner/split from clinic-level to
  visit-level or location-level — a materially bigger change (schema,
  `computeVisitSplit` call sites, every report surface) than the other
  partnership improvements shipped alongside this note, so it was
  deliberately deferred rather than bundled in. Revisit if multi-hospital
  therapists turn out to be a real, recurring setup rather than a
  hypothetical.

---

## Key Technologies

### Frontend
- **React 18** with hooks
- **TanStack Router** for URL-first routing
- **TypeScript** for type safety
- **Tailwind CSS** for styling
- **Dexie** for IndexedDB local-first storage
- **Supabase Client** for realtime subscriptions and storage

### Backend
- **Supabase** (Postgres database)
- **Row-Level Security (RLS)** policies
- **Postgres Functions** (SECURITY DEFINER RPCs)
- **DB Triggers** for immutability and audit trails

### Testing & Quality
- **Vitest** for unit tests
- **Playwright** for e2e smoke tests (`e2e/enquiries.spec.ts` covers add enquiry, Book prefilled, close; skipped without E2E credentials)
- **TypeScript strict mode** (`tsc --noEmit`)
- **ESLint** for code quality

---

## Security & Data Governance

- **Every table carries `clinic_id`** — RLS restricts all access to clinic members
- **Patient data is health data** — no anonymous read path
- **Issued invoices and visits frozen** by DB triggers; corrections go through the invoice-amendment feature (§3b) — a new invoice that supersedes the old one, never an edit to it
- **Rate/tax changes apply to new visits only** — history keeps the rates it was billed under
- **Completed clinical notes are locked unless reopened**: `consultation_notes_completed_lock` rejects (SQLSTATE 42501, so the app reverts its local copy) any change to a completed note's content, scores or session count unless `reopened_at` is set (its own therapist or an admin reopens with one tap, no reason; **Finish editing** clears it). Status, mode, patient, episode and clinic can never change, reopened or not; linking to its visit/appointment, reassigning the therapist and archiving stay allowed. A reopened note stays `status = 'completed'`, so the clinical picture, carry-forward, invoices and insurer packet keep seeing it. The database stamps `edited_after_completion_at` when content really changes, and prints show "Edited after completion on <date>". A structured amend with `supersedes_note_id` and a reason prompt was considered and rejected (2026-12-07).
- **Database-only edge functions** (`send-push`, `send-agenda`, `notify-therapist`) check an `x-hook-secret` header (`_shared/hookAuth.ts`) against the `EDGE_HOOK_SECRET` setting; the database sends it from Vault secret `edge_hook_secret` through `edge_hook_headers()` (migration `20261022120000_edge_hook_secret.sql`). With no setting the functions accept every call, so the secret can be switched on after deploying
- **Export monthly CSVs** — this app should never be the only copy of financial records

---

## Deployment & Environment

### One-Time Setup
1. Create Supabase project
2. Apply migrations in filename order from `supabase/migrations/`
3. Run `supabase/seed.sql`
4. Provision a clinic and its first admin via `supabase/provision_clinic.sql`
   / grant further clinic access via `supabase/setup_members.sql`
5. Deploy the `invite-therapist` edge function (`supabase/functions/`) —
   used by Team → People to invite a new login without exposing a
   service-role key to the browser. `supabase/config.toml` pins
   `[functions.invite-therapist] verify_jwt = false` so browser CORS
   preflights reach the handler (the function still checks the caller's
   JWT + admin role inside). Redeploy after changing the function or
   config: `supabase functions deploy invite-therapist`. Ensure
   Authentication → URL configuration lists every production/staging
   origin in **Redirect URLs** (the invite link uses
   `{origin}/reset-password`) and that **SMTP** or Supabase's built-in
   mailer is configured under Authentication → Email — without it,
   `inviteUserByEmail()` creates the user but no message is delivered.
6. `cp .env.example .env` and fill in project URL + anon key
7. `npm install && npm run dev`

### Development Commands
| Command | Purpose |
|---------|---------|
| `npm run dev` | Dev server on :5173 |
| `npm test` | Unit tests (domain + services) |
| `npm run typecheck` | Strict TypeScript check |
| `npm run lint` | ESLint |
| `npm run build` | Production build |
| `npm run e2e` | Playwright smoke tests |

### Sync & Offline Handling
- **SyncBadge** component shows connection state and sync status
- **Outbox pattern** queues changes offline
- **Delta pull** on reconnection fetches updates
- **Realtime subscriptions** keep local store fresh

---

## Phase Roadmap

### Phase 1: Ledger & Revenue ✅ LIVE
- Visit entry and ledger
- Invoice issuance (gap-free sequential)
- Revenue split tracking
- Offline-first sync
- Historical import

### Phase 2: Core Assessment ✅ LIVE
- Consultation notes (initial/follow-up)
- Clinical assessment fields (ROM, MMT, neuro, pain profiling)
- Episode-of-care tracking
- Outcome tracking with direction-aware cards

### Phase 3: Role Model & Billing Access ✅ LIVE
- Server-side role enforcement (admin/therapist/front_desk)
- Billing access gating
- Therapist comparison chart
- Nav restructure

### Phase 3b: Sync Fixes & Patient ID Redesign ✅ LIVE
- Sequential walk-in MRNO format (PREFIXYY-NNNN)
- Auto-widening behavior
- Yearly reset capability
- Schema drift fixes (missing columns)
- useClinicRole empty clinicId fix
