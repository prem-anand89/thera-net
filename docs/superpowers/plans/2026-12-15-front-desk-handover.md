# Front desk handover: walk-in check-in and collecting at the counter (minimal)

**Status:** Planned 2026-12-15 · **Decisions locked 2026-12-16** (owner grill) · Not started implementation.  
**Supersedes:** The earlier “Patient flow / To pay” plan (keep **Awaiting** and the appointment flow as-is; add walk-in check-in and counter collection only).  
**UI reference:** The desktop mockup on Claude artifact `XPBMBrzpRMJx8j9LNf2b7e` shows the older, fuller design — **this document wins**.

> **For implementers:** Update `FEATURES_AND_SCHEMA.md` (and `README.md` if user-visible) in the **same PR** as each phase. Migrations: apply live **and** commit under `supabase/migrations/`. Run `npm run typecheck && npm run lint && npm run test` before each commit touching `src/`.

---

## Locked decisions (2026-12-16)

| Topic | Decision |
|--------|-----------|
| **Counter clinic (`hasCounter`)** | **Both** must be true: `clinics.invoicingAccess === 'billing_staff'` **and** the team has **at least one active `front_desk`** member. Otherwise behave like today (no Check in; therapists collect on New visit when `everyone` mode). |
| **Roles** | Use **admin** and **front_desk** only (no separate “manager” role in app). `canManageBookings` = clinic-wide view = admin + front_desk. |
| **Done UI (collectors)** | **C:** Always-visible **To collect** lists outpatient visits that still have money to record. Folded **Done → Logged** shows **paid/settled** rows and rows that are **not** on To collect (ward, home, fully partner-collected) — **no duplicate** of a To collect row inside the fold. |
| **Done UI (non-collectors)** | No **To collect** section. All finished appointment rows stay in folded **Done** with summary (`3 logged · 1 due`) and **Due** / **Paid ✓** / **Collected by {hospital}** as **read-only text** (no Take payment). |
| **Who sees To collect** | **Counter clinic only**, and only people who **can collect**. A solo clinic (`everyone`, no front desk) never gets this section. They collect on New visit and Today's visits. Due on Appointments stays inside folded Done as text. |
| **To collect eligibility** | **Outpatient (`location = clinic`) only**, while money is still unrecorded (`visitDuePaise > 0`). Includes a visit the hospital will collect, until someone records it (**Take payment** opens on **Collected by {hospital}** when `partnerCollects`). **Exclude** ward and home (those dues stay on **Today's visits**). A visit **fully** recorded as partner-collected is **settled**: label **Collected by {hospital}**, never **Due**, never **Take payment** (`isFullyPartnerCollected`). A **partial** partner payment stays due and stays on To collect if it is outpatient. |
| **In-progress heading** | Title: **In progress** · Subtitle: **Arrived · add service** (count on title). Row actions unchanged (`Complete visit` / Walk-in tag). |
| **Settings** | **Single knob** (`invoicingAccess`): relabel + hint that it gates **who issues invoices and who takes payment**; everyone can still **log** visits. No split in v1. |
| **Duplicate on New visit** | **Open that visit** → `EditVisitModal` on existing visit (respect `touchedRef` / unsaved-changes guard). **Add treatments** (therapist) → same modal on that visit when front desk logged with no treatments. Invoiced: frozen bill + “ask front desk to amend” (verify treatment freeze vs service lines). |
| **Check in scope** | **OP / clinic** only when `hasCounter` and active department is outpatient clinic. **Home / ward therapists** do **not** use Check in — they log via **New visit** (and Today’s visits) as today. Desk staff on Home department: switch to OP to Check in, or use New visit. |
| **Walk-in RPC** | One path: **`bookingService.startWalkIn`** (align with `StartVisitSheet`; no second implementation). Phase **1b** migration required before “Any therapist” (today `start_walk_in` **requires** `p_therapist_id`). |
| **Phase 2 delete** | **Keep** today's rule: an **admin**, or the **visit's own therapist**, may soft-delete any day. **Add** a second path: **front_desk**, or the user in `created_by` when they are not already covered, may soft-delete only when **all** hold: visit date is **today** (clinic TZ), **no invoice**, **no payment rows**, **no completed clinical note**, and any `appointments.visit_id` is cleared the way an admin delete already does. Confirm copy names who logged it (not always "you"). |

---

## Principle

No new top-level Workspace sections, no renamed cards, no new lifecycle stages. The **Appointments** card keeps **Awaiting → In progress → Upcoming → Done (+ To collect for collectors only)**. **Today’s visits** stays as-is.

Add only:

1. **Check in** for counter walk-ins (Phase 1b).  
2. **To collect** + **Take payment** on appointment rows that are due at the clinic counter (Phase 1a).  
3. **Duplicate / already-logged-today** guard on New visit (Phase 1a).

Everything in between already exists: **Arrived**, note flows, **New visit** link, **Due** / **Paid ✓**.

---

## How a day runs (after shipping)

### Booked patient (unchanged)

1. **Upcoming** → **Arrived** → **In progress**.  
2. Therapist logs visit → **Done** (paid/settled in **Logged** fold; due at counter in **To collect** for collectors).

### Walk-in, counter clinic (Phase 1b)

1. Front desk **+ Check in** → find/add patient → therapist or **Any therapist** → `start_walk_in`.  
2. Row in **In progress** with **Walk-in** tag.  
3. Same as booked from there (`Complete visit` → New visit).

### Walk-in without Check in

Therapist or desk uses **New visit** only → appears in **Today’s visits** (existing); Take payment there when due.

### At the counter (collectors, Phase 1a)

- Outpatient visits with money still unrecorded appear in **To collect** with **Take payment** (even when **Done** is folded). Ward and home do not.  
- **Done** shows paid/settled rows, plus ward, home, and fully partner-collected rows (those are not duplicated in To collect).  
- **Take payment** dialog: summary header (patient, **Patient ID**, therapist, time, bill, paid so far); **Change bill ›** → `EditVisitModal`; invoiced service lines frozen + message.

### Patient at counter before visit logged

Front desk uses **In progress** row **Complete visit** → New visit → service + collect. **Already logged today** banner reduces double log.

### No counter clinic

`hasCounter` false: hide **Check in**; no **To collect** on appointments (non-collectors already use folded Done). Therapists in `everyone` mode still collect on New visit as today.

---

## Names

- Keep card title **Appointments** (optional subtitle later: “Appointments & walk-ins” — not required for v1).  
- **Today’s visits** unchanged.  
- UI copy: **Patient ID** (never “MR no.”) in new/refined payment surfaces.

---

## Phase 1a — No migration (ship first)

### 1. Appointments card structure (`TodayAppointments` + `WorkspacePage`)

- [ ] Rename in-progress heading to **In progress** with subtitle **Arrived · add service**; keep **Complete visit** and Walk-in / Arrived row notes.  
- [ ] When `canCollectPayment && hasCounter`:  
  - [ ] Build **To collect** from today’s appointments with `visitId` joined to `todayWorklist` rows.  
  - [ ] Include only `location === 'clinic'` and `visitDuePaise > 0`. A fully partner-collected visit is not due. A partial partner payment still qualifies.  
  - [ ] Row action: **Take payment** → existing `TakePaymentDialog` (wire amounts, patientId, invoice id, open Edit bill). When `partnerCollects`, the dialog still defaults to **Collected by {hospital}**.  
  - [ ] Partition **logged** appointments: outpatient still-due → **To collect** only. Paid/settled, ward, home, and fully partner-collected → **Done** (partner-settled label is **Collected by {hospital}**, not **Due**).  
- [ ] When the user **cannot** collect, or `hasCounter` is false: no **To collect**. Keep a single folded **Done**; summary `N logged · M due`; drop **Visit logged** on rows; **Due** / **Paid ✓** / **Collected by {hospital}** as text only.

**Data:** Extend props beyond `dueByVisitId: Map<id, boolean>` — pass `TodayVisitRow`-shaped fields (or a slim map) for due paise, `location`, `partnerCollectedPaise` / payment state.

### 2. Take payment dialog (`TakePaymentDialog.tsx`)

- [ ] Top summary: patient name, **Patient ID**, therapist, visit time, bill, paid so far.  
- [ ] No treatments or clinical notes in summary.  
- [ ] **Change bill ›** opens `EditVisitModal` for that visit.  
- [ ] If invoiced: state that service lines are frozen (existing `EditVisitModal` behavior).

### 3. New visit (`NewVisitPage.tsx`)

- [ ] Billing-staff mode + user cannot collect: **“Front desk collects ₹X after you save.”** (₹0: **“Nothing to collect.”**) Replace generic unbilled copy.  
- [ ] **Already logged today** banner after patient selected: non-deleted visits with `visitDate === today` for that patient.  
  - Example: “Prem logged a Single session (₹800).” Add a clock time only when the visit has a real one. Do not use `created_at` (sync time).  
  - **Open that visit** → `EditVisitModal` (honor `touchedRef` / exit guard).  
  - **This is a second visit** dismisses banner and allows another save.  
- [ ] Therapist variant when someone else logged with no treatments: “Divya logged this at 10:05. Add the treatments.” → **Add treatments** → `EditVisitModal`.  
- [ ] Invoiced: “Bill already issued, ask front desk to amend.” Confirm whether treatments are editable when invoiced (match `EditVisitModal`).

### 4. Settings copy (`BillingSections.tsx` or adjacent)

- [ ] Relabel select to reflect **who takes payment and issues bills** (keep `invoicingAccess` values).  
- [ ] Options (wording): **Everyone who logs visits** / **Only front desk and admins**.  
- [ ] Hint: **Everyone can always log visits. This only decides who takes money and issues invoices.**

### 5. First front desk hire (optional but in scope)

- [ ] After admin adds **first** `front_desk` member while clinic still `invoicingAccess === 'everyone'`: one-shot sheet — **“Should front desk handle all billing?”** Yes → set `billing_staff`; No → leave `everyone`. **No** means Check in and To collect stay off until someone changes the setting (both halves of `hasCounter` are required). Removing the last front-desk person turns `hasCounter` off again. Tied to the add action (no per-device flag).

### 6. Tests

- [ ] `TodayAppointments` / partition: collector sees due in To collect, not in Logged fold; non-collector sees due inside Done only.  
- [ ] Ward and home fixtures stay out of To collect. A fully partner-collected outpatient row is **Collected by {hospital}** inside Done. A partial partner payment on an outpatient visit is in To collect.  
- [ ] New visit banner + navigation to edit modal (mocked).

**Docs:** `FEATURES_AND_SCHEMA.md` — Workspace appointments, payment permissions, New visit duplicate UX.

---

## Phase 1b — RPC migration, then Check in

### Migration (functions only; no new tables)

- [ ] **`start_walk_in`:** accept **null** `p_therapist_id` (“Any therapist”). Verify `can_manage_appointment` for null; no overlap check for walk-ins (existing product rule).  
- [ ] **`link_appointment_visit`:** when appointment `therapist_id` is null, set from visit’s therapist on link.  
- [ ] Rolled-back DO-block tests for both; apply live; fix migration history row to match file.

### UI: **+ Check in** (Appointments header, beside **+ Awaiting**)

- [ ] Visible when `hasCounter && canManageBookings && department === 'clinic'` (OP).  
- [ ] **Step 1 — Patient:** shared search (same matching as Awaiting form).  
  - Existing + booked today → **Mark arrived** (`markAppointmentArrived`, offline OK).  
  - Existing + not booked → step 2.  
  - New → **Add new patient** via `AddPatientSheet` (prefill from search, `onUseExisting`, `patientService.create`) → step 2.  
  - Confirm **front_desk** may create patients (RLS).  
- [ ] **Step 2 — Therapist:** pick therapist or **Any therapist** → `start_walk_in` with `p_patient_id` when known.  
- [ ] Online-only RPC: offline → **“Check in needs a connection.”**  
- [ ] Result: **In progress**, **Walk-in** tag; unassigned visible to therapists (confirm schedule/workspace filters).  
- [ ] **Later (optional):** Awaiting entry same phone → offer check-in and clear request.

### Tests & verify

- [ ] Full `npm run test` + `npm run build`.  
- [ ] Manual: counter clinic OP — Check in → Complete visit → pay at To collect.

**Docs:** RPC signatures, walk-in flow, `hasCounter`, offline behavior.

---

## Phase 2 — Migration: front desk / admin / creator delete mistake

### Server (`guard_visit_soft_delete` in `20261024100000_visit_items_hardening.sql`)

Do **not** replace the current trigger. Today an **admin**, or the **visit's own therapist** (`is_own_therapist`), may soft-delete with no today / invoice / payment limit. Keep that.

- [ ] **Add** a second allow: caller is **front_desk**, or `visits.created_by = auth.uid()` and the existing rule did not already allow them, only when **all** hold:  
  - visit **date is today** (clinic timezone),  
  - **no invoice**, **no payments**, **no completed clinical note**,  
  - if `appointments.visit_id` links this visit, clear it the way an admin delete already does (read that path before writing SQL).

### UI

- [ ] Eligible rows: **Remove mistaken log** (confirm dialog).  
- [ ] Copy names who logged it. Use **Logged by you today** only when the caller is `created_by`. Do not show `created_at` (sync time).  
- [ ] DO-block test: existing admin / own-therapist delete of an older visit still works; the new path refuses yesterday, a payment, an invoice, and a completed note. Apply live; docs.

---

## Later (only if owners ask)

- Therapist → front desk note on visit (needs column).  
- Flag “needs treatments” on front-desk-logged empty visits.  
- Dedicated To pay list, push alerts, Send back to therapist.

---

## Explicitly dropped

- Patient flow rename; Here now / To pay sections.  
- “With therapist” stage.  
- Counter-cleared marker.  
- Send to front desk, finish checklist, wait timers, Take patient.  
- Codex handoff-events table; collecting lock.

---

## Key code touchpoints

| Area | Files |
|------|--------|
| Appointments UX | `src/components/schedule/TodayAppointments.tsx`, `todayPartition.ts`, `src/features/workspace/WorkspacePage.tsx` |
| Due / partner / ward | `src/domain/paymentState.ts`, `src/components/visit/VisitRowActions.tsx`, `src/services/dashboardService.ts` (`todayWorklist`) |
| Payments | `src/components/TakePaymentDialog.tsx`, `EditVisitModal.tsx` |
| New visit | `src/features/visits/NewVisitPage.tsx` |
| Check in | New sheet (or extend booking flows), `bookingService.startWalkIn`, `AddPatientSheet` |
| Permissions | `src/app/usePermissions.ts` (`collectPaymentAllowed`), team roster for `hasCounter` |
| RPCs | `supabase/migrations/*start_walk_in*`, `*link_appointment_visit*`, `*visits_guard_soft_delete*` |

---

## Verification matrix (three clinic shapes)

| Shape | Expect |
|--------|--------|
| **Solo / everyone, no front_desk** | No Check in, no appointment To collect. Due stays inside folded Done as text. Duplicate banner + settings copy only. Collect on New visit and Today's visits. |
| **Counter: billing_staff + front_desk** | Check in (OP). To collect is outpatient still-unrecorded only. Ward and home dues stay on Today's visits. Fully partner-collected reads **Collected by {hospital}**. Therapists who cannot collect see Due in Done as text only. |
| **billing_staff + admin who treats** | Admin can collect. Phase 2 still lets them delete any day as admin. **Add treatments** uses Edit visit. |

**Every commit:** `npm run typecheck`, `npm run lint`, related vitest.  
**Phase 1b & 2:** full test suite + build.

---

## Closed in review (2026-12-16)

1. **Ward and home** are off appointment **To collect**. Their balances stay on **Today's visits** (ward: advance during the stay, rest at discharge; home: the therapist collects on the visit).  
2. **Partial partner payment** on an outpatient visit stays on **To collect**. Fully recorded partner collection is settled, not due.  
3. **Everyone mode / no front desk** does **not** get appointment **To collect**.