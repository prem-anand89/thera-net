# TheraNet — Patient Visit Ledger & Revenue Tracking

Offline-first visit ledger, clinical notes, revenue-split tracker, and invoice
book for physiotherapy clinics: standalone, inside a partner hospital, and
visiting patients at home (home care is open to every clinic; inpatient is not
offered yet). Structured for
multi-clinic operations from day one, with configurable revenue-split models
(simple or hospital partnership).

**Stack:** React + Vite + TypeScript · Supabase (Postgres/Auth/Realtime/Storage)
· Dexie (IndexedDB) local-first store with outbox sync · Tailwind CSS.

**Current scope:** the visit ledger (visits, invoices, reports, dashboard),
revenue tracking, multi-clinic isolation, and Core Assessment (clinical
consultation notes with comprehensive pain profiling, functional status tracking,
and objective neurological examination). The database already has schema and
RLS scaffolding for optional Region Modules (FaCE Scale, Facial Palsy, and
others) as future extensions of Core Assessment, but none of them has any
client-side implementation yet — no UI, no Dexie/sync integration. See
`FEATURES_AND_SCHEMA.md` for the current state of that scaffolding.

## What it does

### Visit Management & Ledger
- **Push notifications** — opt-in alerts to therapists (their appointments) and admin/front desk (new booking requests, low-rated feedback) on installed apps and desktop browsers. Booking-request alerts show the patient name, date, and slot; other alerts carry no patient data.
- **First steps and help** — the setup card starts with the home screen, alerts and a practice visit (nothing is saved); **See plans** in the account menu leads to payment; **Help** has searchable guides and a way to ask for a call.
- **Visit entry & patient lookup** — search by MRNO/name (create-if-missing, walk-in MRNO auto-generation with sequential format `PREFIXYY-NNNN`, e.g. `W26-0001` for the first walk-in of 2026, resetting yearly and auto-widening past 9999), visit entry with catalog price autofill, several services per visit (service rows, each optionally tagged with an assisting therapist, with a read-only revenue-share line; a saved visit's shares are corrected in the revenue share editor, by admin, front desk or the visit's therapist), one overall discount or extra with a mandatory reason, package sessions chosen in the service picker (1/3, 2/3 … as ₹0 continuation rows), and a phone save bar that states the payment choice. A therapist who only assisted on a colleague's visit sees it in their Workspace, in the Ledger when filtered to them, and in patient history as an "Assisted" row with just their own share (never the bill or Collect), and the Monthly statement adds an Assisted count. Once a patient's confirmed, a reference panel shows their last visit and open-package progress alongside the form.
- **Multi-service visits** — several services per visit; each service can be tagged with an assisting therapist.
  - The revenue share is split automatically from the services and can be edited by the primary therapist, front desk or an admin (shares stay editable after invoicing; services lock once invoiced).
  - Time comes from optional per-service durations (Settings), which feed utilisation.
  - The assistant sees their own share and the visit in their Workspace, Ledger and patient history (read-only, no bill); the Monthly statement shows an Assisted count and counts each visit once.
  - The invoice prints one line per service and only the primary therapist.
- **Edit visit** — condition, treatment notes, treatments performed, and (while not yet invoiced) bill amount, therapist, and date, editable after the fact from Ledger's row menu — scoped to the visit's own therapist, front desk or an admin (delete stays admin or the visit's therapist). Clinical fields stay editable after invoicing; only billing locks.
- **Treatment tracking** — a clinic-editable list of treatment types (Manual Therapy, Exercise Therapy, Kinesio Taping, ...), independent of billing and of Core Assessment. Checked off per visit as "Treatments performed"; Patient Profile's Care plan card shows a running per-package count (e.g. "Manual Therapy: 4 · Exercise: 6").
- **Today-first workspace** — default landing page showing today's visits with payment state at a glance (Paid / Collect ₹X / Package / No charge — the last two both mean ₹0 billed, but for different reasons: a package session already billed elsewhere vs. a standalone complimentary visit) as boxed cards on phone, a table on tablet/desktop, and a Packages panel (Open / Needs attention, "Mine only" for anyone with a linked therapist record) for tracking sessions still owed. The header card combines the greeting, a stat strip (today and this month) and chips for what needs doing; admins confirm public booking requests right from Today → Appointments.
- **Branding** — the TheraNet mark sits at the left of the app header, the clinic's own logo and name in a separate clinic pill on the right (which also switches and adds clinics); loading screens, sign-in and the account menu footer carry the TheraNet mark, and public patient pages say "Powered by TheraNet".
- **Ledger** — full visit history with dense table, patient enrichment (last visit + count, treatment, condition, bill amount), therapist filter, date range search, bulk actions (invoice, repeat, split, delete). Visits/Invoices/Daybook sub-tabs are URL-addressable (`/ledger?tab=daybook`); the Invoices and Daybook sub-tabs only appear for roles with billing access. The Daybook provides an end-of-day cash reconciliation log that correctly prevents double-counting by excluding advance drawdowns, while making staff accountable for given discounts by displaying their adjustment reasons. Invoices are only ever issued against a real visit — there's no standalone "manual invoice" path.

### Clinical Assessment & Notes
- **Clinical note status in visit tables** — the Workspace, Ledger, and Patient Profile visit tables now display note status: a "Draft" pill with an Edit link for in-progress notes, a "Completed" pill with a View link for finished notes (read-only until its therapist reopens it for editing), "+ Note" for visits needing a note, and nothing when no note is needed. Reminders cover key visits only or every visit (Settings → After a visit). The initial assessment is suggested, never required. Front desk can open and print completed notes, without psychosocial notes; drafts never reach them.
- **Assessment (v1.4 editor)** — the redesigned v1.4 Assessment editor (all seven sections, layered body chart, colour rules, phone layout) is the default editor for new notes in every clinic; older v1.3 notes still open in the legacy editor, which is scheduled for removal once no v1.3 draft remains. "Core Assessment" and "Clinical Note" are older names for Assessment. See `FEATURES_AND_SCHEMA.md` §2.
- **Core Assessment (Initial/Follow-up)** — comprehensive consultation notes with automatic episode-of-care tracking via patient enrollments. Follow-up notes collapse read-only carry-forward sections (medical history, screening) while narrowing objective examination to new findings.
- **Chief Complaint & History** — anatomical region selection (9 regions: Cervical/Thoracic/Lumbar Spine, Shoulder, Elbow, Wrist/Hand, Hip, Knee, Ankle/Foot), onset/mechanism/episode pattern timeline, occupation/activity context, trauma & surgical history with structured dates, and secondary complaints array.
- **Pain Profiling** — NRS current/best/worst (3-point scale tracking), pain pattern (constant/intermittent/night-only/morning stiffness), sleep disturbance, aggravating/easing factors. Previous pain history section for tracking historical episodes.
- **Functional Status (PSFS)** — up to 5 activities with baseline (locked on first save, carryable to follow-ups) and current function scores, MCID crossing counter.
- **Sports: ACL pathway (being tested)** — a phase-by-phase ACL pathway in assessments and session notes: goals with targets, results typed per visit, a post-op safety check, limits with an end date and return-to-sport targets. Open only to clinics with early access, then switched on in Settings.
- **Body Chart** — interactive tap-to-mark front/back/left-lateral outline with 4 mark types (pain/numbness/stiffness/referred), responsive canvas layout.
- **Objective Examination** — region-driven ROM movements (quick spine preset table for cervical/thoracic/lumbar with flexion/extension/lateral flexion/rotation), manual muscle testing with nerve-root tags (derived read-only myotome display), 4-state neurological screening (dermatomes/myotomes, T1/L2/L3/S2 extended levels), red/yellow flag tri-state screening banner with collapsible detail.
- **Treatment & HEP** — load management block (weight-bearing %, PWB %, brace, ROM limits), structured interventions with session duration quick-pick, HEP exercise rows with sets/reps/frequency, plan & goals with target timeframe (short/long-term).
- **Outcome Tracking** — direction-aware outcome cards per instrument (NRS: ▼ Improving for lower scores, PSFS: ▲ Improving for higher scores) comparing against most recent prior note in same episode.

### Revenue & Invoicing
- **Revenue split** — per visit, computed at billing time and stored with the rate snapshot: BM Share (75%), Post-Tax (90% of share), TDS (configurable basis: % of gross bill or % of BM share), HV share. Rounding: half-up to the rupee, once per visit — rollups reconcile by construction.
- **Invoices** — server-issued, gap-free sequential numbers per clinic per FY (`BM/26-27/0001`), immutable once issued (DB triggers), printable A4/A5 with clinic letterhead + optional partner-hospital branding. Titled "BILL" while outstanding and "BILL CUM RECEIPT" once paid, rather than "Invoice"/"Tax Invoice" — matches how insurers/TPAs expect these documents to read for GST-exempt healthcare services. TPA-facing print layout: dates-of-service and per-session rate get their own columns, a treatment period line, and a caption whenever a package's real total and its printed rate don't multiply out exactly — plus an optional "Clinical details" block (diagnosis, referring physician, place of service) pre-filled from the patient's note at issue time and then frozen with the rest of the bill. Several independently-logged visits of the same service now collapse onto one "bill by service" line instead of a package-only grouping.
- **Payment status & HV settlement** — a three-fact payment model (Billed / Collected / Receipted) distinguishes cash collected without a receipt from an issued-but-unpaid invoice, so neither reads as the other. Display collapses to Paid / Partial / Due / Overdue (past 30 days unpaid) with a promoted `Collect ₹X` action wherever money can still be taken; a "Needs receipt" queue on the Invoices tab surfaces every visit collected but never invoiced. Monthly report shows HV settlement card for variance tracking.
- **Billing access control** — clinics can restrict who is allowed to issue invoices ("everyone" vs. "billing staff only"), enforced server-side inside `issue_invoice()`, not just hidden in the UI.
- **Split and part payments** — one visit can be paid in more than one way, or partly now and the rest later; the bill says how it was really paid.
- **Advance payments** — record money received ahead of treatment from Patient Profile; draws down against real visits (oldest advance first) as ordinary payments once treatment happens, so every existing payment-state computation already handles it correctly.
- **Monthly report** — fiscal-year-aware (Apr–Mar), per-therapist Bill / BM Share / TDS / Post-Tax / HV / unique patients + total, CSV export.

### Data & Offline
- **Offline-first** — all entry works offline; changes queue in an outbox and sync when a connection returns. Invoice issuance is deliberately online-only (gap-free numbers need the server counter).
- **Historical import** (Settings → Import historical visits) — one-time import of pre-go-live visits from the clinic's Excel ledger: matches/creates patients by MRNO, parses freeform service names into catalog items and package sessions, and flags anything it can't confidently resolve for manual review before committing.

### Analytics & Dashboard
- **Dashboard** — rolling last-6-months view: billed revenue trend, open packages sorted by days since last visit (flagged stale past 14 days), outstanding invoices summary. Charts are hand-built SVG (no charting dependency), colored from validated categorical palette.
- **Therapist comparison** — revenue and visit-count side-by-side per therapist, shown automatically to admins on a plan with the revenue split when the clinic has two or more active therapists. No setting; therapists never see colleagues' revenue.

### Patient Communications (optional module, off by default)
- **Feedback** — staff ask a patient for feedback from a visit row; a one-time link takes them to a public, no-login star-rating + comment form. Admin sees every response with its rating and comment on Requests → Feedback; a 4-5★ response can be nudged toward a Google review.
- **Re-engagement reminders** — one-click "Send reminder" on stale packages and single-visit patients, reusing the existing dashboard lists.
- **Schedule** — the clinic calendar at `/schedule`: therapist columns with appointments sized by length, a current-time line, click-to-book free time, a mini month, closed days and holidays, and a details panel for arrive / reschedule / cancel / no-show / create visit. Phones get a Day view (cards for one therapist, a column per therapist for several) and a 3-Day view, with visible free time and a Now line. Staff start times can be every 15 or 30 minutes independent of the appointment length (online booking keeps the appointment length). Drag to move (15-minute steps; on phones and iPad press and hold, then drag, with edge auto-scroll) or resize, repeat bookings tied to packages, per-therapist working hours with breaks, WhatsApp reminders and therapist notifications, and a no-show history badge. Therapists book and manage their own schedule and set their own hours, and can view colleagues' booked slots read-only. Front desk confirms public booking requests from an inline inbox. Therapists can start notes before choosing a service (a visit in progress), and complete the visit with the service and payment later.
- **Leave** (Practice Pro, HR on) — therapists ask for leave from the account menu (full or half days); admins and managers approve or decline on the Team page's Leave tab (Team also shows who is away today), record leave for anyone including support staff, and see any booked appointments to move. Approved leave takes those times off the public booking page, shows "On leave" on the Schedule, and staff booking on a leave day asks "isn't working this day — book anyway?" like any day off; the public page learns only that the therapist is away, never why. Yearly limits per leave type (set by an admin, 0 = not tracked) give everyone a balance; a request over what is left is refused, and the rest can be asked for as Unpaid leave. Unpaid leave and absences are offered as loss of pay when pay is worked out.
- **Attendance and expenses** (Practice Pro, HR on) — clocking in and out with a month view per person, clinic expenses and monthly profit. One switch (Settings → Modules, open to every Practice Pro clinic since 2026-12-24) turns on leave, attendance and expenses together; attendance can be turned off for a person on their Team page.
- **Team** (`/team`, every plan) — one page for the people who run the clinic. **Staff** lists everyone, each opening a page of their own (details, hours, leave, login). With HR on, **Attendance** (today and the month) and **Leave** come before it. **Shifts** (when the clinic has shifts to show) is the usual week, by person or by day, with who covers what: pick a shift, Custom times, Off or clinic hours, then tap the days. Admins see the Team item on every plan; managers (Practice Pro, HR on) can see the list, edit hours and decide requests, while inviting, roles and removing people stay with admins.
- **Public booking** — a public form (`/book/$clinicSlug`) where patients pick a day and a free time (closed days and booked times are hidden); front desk confirms each request into an appointment.
- All sends go through the staff member's own WhatsApp (copy link / share sheet) — no WhatsApp Business API integration in v1.

## Architecture

```
src/domain/            pure business logic (money, splits, fiscal year, clinical assessments) — no framework imports, unit-tested
src/repositories/      data-access interfaces + Dexie implementations (UI reads/writes local only)
src/sync/              outbox push / delta pull engine against Supabase
src/services/          visit/invoice/report/patient/dashboard/consultation-note/advance orchestration — no React imports
src/features/          UI pages and components (React + TanStack Router)
  ├── workspace/       WorkspacePage (default landing: header stats, Today, Open Packages, therapist comparison)
  ├── visits/          LedgerPage at /ledger (Visits/Patients/Invoices/Daybook sub-tabs); DaybookPage; NewVisitPage
  ├── patients/        PatientsList (embedded in /ledger), PatientProfilePage, NoteEditorDispatch (Assessment / Session note)
  ├── reports/         ReportsPage at /insights (Trends + monthly statement; nav label is "Reports")
  ├── settings/        SettingsPage at /settings (nav label: "Settings", in main header nav for admins); CreateClinicForm
  ├── requests/        /schedule — the calendar (schedule/), Requests, History, and Feedback (admin)
  ├── publicFeedback/  Public, no-login feedback form at /f/$token
  └── publicBooking/   Public, no-login booking request form at /book/$clinicSlug
src/components/        Shared UI components (BodyChart, ScaleWidget, TreatmentNote, ColumnsPicker, etc.)
supabase/              SQL migrations (schema, RLS, RPCs, realtime publications), seed
```

**App Routes:**
- `/workspace` (default, `/` redirects here) — today's work, recent history, open packages, pending items
- `/ledger` — historical visit records, patients list, invoices, and daybook as URL-addressable sub-tabs (`?tab=visits|patients|invoices|daybook`); `/patients` redirects to `/ledger?tab=patients`. The Invoices/Daybook tabs are hidden without billing access
- `/patients/$patientId` — individual patient profile with clinical notes history (Back returns to `/ledger?tab=patients`)
- `/patients/$patientId/notes/$noteId` — Core Assessment note editor (Initial/Follow-up consultation notes)
- `/insights` — Dashboard + monthly per-therapist statement (nav label: "Reports"; `?tab=monthly` for the statement). Hidden from plain therapists — a colleague's individual earnings stay admin/front_desk-only, same as the monthly statement always has been. The one exception, the therapist comparison chart, surfaces on `/workspace` instead so therapists can still reach it.
- `/settings` — clinic configuration, MRNO settings, billing mode, rate setup, feature toggles (nav label: "Settings", promoted to header nav for admins; removed from AccountMenu)
- `/schedule` — clinic calendar for every role (therapists see their own), booking requests (admin + front_desk), Feedback (admin)
- `/f/$token`, `/book/$clinicSlug` — public, no-login, no-Shell forms for patient feedback and booking requests
- `/archive`, `/setup`, `/invoices`, `/reports` — legacy paths, kept as redirects to the routes above for old bookmarks

Business logic never imports Supabase or Dexie — swapping the backend means
reimplementing the repository interfaces, nothing above them.

## Roles & permissions

Four roles per clinic membership, enforced server-side via Postgres RLS
(not just hidden in the UI):

- **admin** — full read/write on everything in the clinic: roster, service
  catalog, all therapists' visits, billing settings, feature toggles.
- **therapist** — clinic-wide reads, but writes (edit/delete) are scoped to
  their own visits and notes only. Cannot touch the roster or service
  catalog pricing.
- **manager** (Practice Pro, HR on) — front desk's work plus leave, attendance,
  hours, expenses and most of Numbers. No clinic settings, pay plans or month
  lock.
- **front_desk** — reads and visit/invoice entry; clinical notes only as
  completed notes to open and print (never drafts, never stored on the device);
  no roster/catalog writes. Excluded from clinical dashboards (e.g. the
  therapist comparison chart) since they have no clinical work to compare.

`useWorkspaceScope()` / `usePermissions()` centralize these checks
client-side for UI framing; the RLS policies and `SECURITY DEFINER` RPCs
in `supabase/migrations/` are the actual enforcement boundary.

One clinic-level setting layers on top of the role model: **billing
access** (who's allowed to issue invoices — everyone or billing staff
only). The therapist comparison has no setting: admins see it on a plan
with the revenue split when the clinic has 2+ active therapists.

**Onboarding** — inviting a `therapist` from Team → People creates their
login *and* their service-roster entry (linked to that login) in one step;
`admin`/`front_desk` invites only need the login. A therapist can always be
**deactivated** (keeps history intact) and, once they have zero visits
(including visits they assisted on or hold a revenue share of), notes, or
invoices on record, **permanently deleted** — matching how patients work.

## Status

**Phase 1 (Ledger & Revenue): Complete ✅** Merged to main and deployed.
**Phase 2 (Core Assessment): Complete ✅** Merged to main and deployed.
**Phase 3 (Role model, billing access & nav overhaul): Complete ✅** See below.

### Phase 1 Deliverables (LIVE)

**WorkspacePage (New Default Landing)**
- `/` now redirects to `/workspace` as the primary entry point
- **Today section** — visits entered today with payment state chips (Paid / Collect ₹X / Package / No charge), organized as table rows
- **Recent section** — rolling 7/15/30 day windows with same column structure as Today, excludes today's visits for continuous timeline
- **Open Packages** — active treatment packages with stale indicators (14+ days since last visit)
- **Dues** — Workspace shows what is still owed (the whole clinic for admin/front desk, a therapist's own visits for them) and opens the unpaid visits in the Ledger; payments are taken with **Take payment** (part payments fine), and an invoice is an optional, immutable **Give bill** step that can be **voided** and reissued if the amount was wrong
- **Stat strip** — Today's visits count, collected today, new patients this month, packages this month

**Archive Page (`/archive`, since renamed to Ledger at `/ledger` — see Phase 3)**
- Renamed from Visits page, serves as historical records hub
- **Ledger sub-tabs** — Visits, Patients, Invoices, and Daybook sub-tabs
- **Visits tab columns** — Date, Patient ID, Name, Service, Package, Bill, Invoice Status, Therapist, actions
- **Patients tab columns** — Patient ID, Name, Primary Condition, Last Visit, actions (All / My patients chips)
- **Filters** — Therapist dropdown, unified `DatePresetBar` (This week, This month, Last month, All time, Custom), patient search (MRNO prefix + name substring)
- **Actions** — Invoice, Repeat, Split, Delete on individual rows

**Services Layer** (`dashboardService.ts`)
- `todayWorklist(clinicId)` — today's visits with derived payment states (paid/outstanding/uninvoiced/zero_session)
- `pendingWork(clinicId)` — aggregated unresolved items (stale packages, outstanding invoice totals, incomplete notes)
- `recentVisitsWindow(clinicId, days)` — rolling window query excluding today
- `openPackages(clinicId)` — active packages with days-since-last-visit calculation
- `weeklySummary(clinicId)` — weekly visit counts and collected revenue

**Auth & Account**
- Sign-up flow with email confirmation messaging on LoginPage
- User email displayed in header
- Clinic creation simplified for new users

**Database Fix**
- Migration `20260713000002_fix_clinic_creation_rls.sql` resolves clinic creation RLS error
- `add_creator_as_admin()` trigger now SECURITY DEFINER to bypass RLS during clinic founder onboarding
- Multi-tenant isolation verified: no patient data leaks between clinics

### Phase 2 Deliverables (LIVE)

**Assessment (v1.4 editor, `features/patients/assessment/`)**
- Complete clinical consultation note builder with Initial/Follow-up modes
- Episode-of-care tracking via `patient_module_enrollments` (Supabase RLS + Dexie sync)
- Multi-section accordion layout: Chief Complaint, History, Subjective (Pain Profile + Body Chart), Functional Status (PSFS), Objective (Neuro/ROM/MMT), Treatment & HEP, Screening Banner
- Derived scalar columns (`nrsScore`, `psfsMean`, `redFlagCount`) extracted at save time for filtering/reporting
- Follow-up mode auto-collapses read-only carry-forward, editable only for clinical follow-up sections
- Body chart with responsive tap-to-mark canvas and 4 mark types
- NRS tracking (current/best/worst), PSFS per-activity baseline & current
- Secondary complaints array for multi-region presentations
- Previous pain history section for historical episode tracking
- Outcome cards with direction-aware trends (per-instrument polarity)
- Unit test coverage for domain logic (`computeBmi`, `computeWaistToHeightRatio`, `outcomeTrend`, `computeDerivedFields`)

**Patient Profile Integration**
- New "Clinical notes" section on patient profile drilling into note editor
- Contraindication banner for clinical safety flags

**New Visit Form Enhancements**
- Always-visible patient form fields with auto-prefill from search
- Support for pre-filling with `patientId` or `prefillName` search params
- Seamless patient selection → form population → visit creation flow

---

### Phase 3 Deliverables (LIVE)

15 PRs across two build plans (`docs/BUILD-PLAN-compiled-changes.md`,
`docs/BUILD-PLAN-role-model-and-billing.md`):

- **Server-side role enforcement** — a third role (`front_desk`) and RLS
  policies that actually scope writes (previously any clinic member could
  write any other therapist's visits/roster/pricing; see Roles &
  permissions above).
- **Nav restructure** — `/archive` → `/ledger`, `/setup` → `/settings`,
  "Insights" → "Reports" in the nav (path stays `/insights`); Ledger's
  Visits/Invoices/Reports sub-tabs became URL-addressable.
- **Payment-state correctness** — the three-fact Billed/Collected/
  Receipted model, replacing an `invoiceId`-only check that had
  independently drifted wrong in five places across the codebase.
- **Billing access control** — clinics can gate who's allowed to issue
  invoices, enforced inside the `issue_invoice()` RPC.
- **Therapist comparison chart** — shown to admins automatically when a
  clinic has 2+ active therapists (originally an opt-in visible to therapists).
- **Responsive breakpoint fix** — a dedicated `tab:` (744px) Tailwind
  token so iPad Mini gets the tablet layout instead of the phone layout.
- Plus a New Visit rebuild, notes-completion prompting, Ledger hygiene,
  and Patients integrated into the Ledger tab. Full detail and shipped
  corrections are in the two build-plan docs.

---

### Phase 3b: Sync Fixes & Patient ID Redesign (LIVE)

**Sequential Patient ID Format**
- Walk-in MRNOs changed from date+random (e.g., `W-260816-K3F`) to sequential per-clinic-per-year format (`PREFIXYY-NNNN`, e.g., `W26-0001`, `W26-0002`).
- Sequence derived by scanning the clinic's existing walk-in MRNOs for the highest number already used this year, ensuring consistency across offline devices and naturally resetting each January.
- Auto-widening: once a clinic's yearly count exceeds 9999, the sequence automatically widens (e.g., `W26-10000`); no configuration needed, leveraging the existing `walkInMrnoPrefix` field in Setup.
- Offline creation fully supported via retry-on-collision loop if a generated number collides.

**Schema & Sync Fixes**
- Added missing `pending_payment_note text` column to `visits` table — this nullable field (set from NewVisitPage, displayed on Workspace's Needs-attention list) was blocking all new visit creates with schema-cache 400 errors, preventing visit logging entirely.
- Added missing `walk_in_mrno_prefix text` column to `clinics` table — SetupPage's clinic profile form always includes this field, so every clinic profile save was failing the same way.
- Fixed `useClinicRole` querying with empty `clinicId` during Shell render before active clinic resolves — the hook now skips the query until it has a real clinic ID, eliminating wasted 400 errors on invalid uuid parameters.
- Confirmed via direct SQL reproduction against the live project, then re-verified after migration application.

---

---

All original features remain: offline-first sync, revenue split tracking, invoice issuance, monthly reports, historical import, payment status, dashboard analytics, clinical documentation (consultation notes, consent ledger, AI generation log).

## One-time setup

1. Create a Supabase project (free tier is fine).
2. Apply the migrations, in filename order: paste each file in
   `supabase/migrations/` into the SQL editor (or `supabase db push` with the
   CLI), then run `supabase/seed.sql`. For an already-live project, only the
   migration file(s) not yet applied need to be run.
3. Create the two auth users (Authentication → Users → Add user), then run
   `supabase/setup_members.sql` with their real emails to grant clinic access.
4. `cp .env.example .env` and fill in the project URL + anon key
   (Project Settings → API).
5. `npm install && npm run dev`

## Development

| Command             | What                          |
| ------------------- | ----------------------------- |
| `npm run dev`       | dev server on :5173           |
| `npm test`          | unit tests (domain + services) |
| `npm run typecheck` | strict TS                     |
| `npm run lint`      | eslint                        |
| `npm run build`     | production build              |
| `npm run e2e`       | Playwright: boot smoke always; login→visit→sync when `.env` has Supabase (local defaults to `admin@thera.local`) |

## Security & data notes

- Every table carries `clinic_id`; RLS restricts all access to clinic members.
  Patient data is health data — there is no anonymous read path.
- Issued invoices and their visits are frozen by DB triggers; corrections are
  a future amendment/credit-note feature, not edits.
- Rate/tax changes in Settings apply to new visits only; history keeps the rates
  it was billed under.
- Founder operations & subscription management run through the private `platform_admin` schema via Supabase Studio (ledger, tier upgrades, renewal tracking, manual locking).
- The owner's page, `/platform-admin`, shows which clinics use TheraNet now and who needs a follow-up (names and counts only).
- The owner's admin page (`/platform-admin`): clinics, where they are stuck, and plan changes, behind an authenticator code. See `FEATURES_AND_SCHEMA.md` §0f.
- Export monthly CSVs — this app should never be the only copy of financial
  records.
