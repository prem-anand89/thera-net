# Front desk handover: walk-in check-in and collecting at the counter (minimal)

**Status:** Planned 2026-12-15 · **Decisions locked 2026-12-16** (owner grill) · Not started implementation.  
**Supersedes:** The earlier “Patient flow / To pay” plan (keep **Awaiting** and the appointment flow as-is; add walk-in check-in and counter collection only).  
**UI reference:** The desktop mockup on Claude artifact `XPBMBrzpRMJx8j9LNf2b7e` shows the older, fuller design — **this document wins**.

> **For implementers:** Update `FEATURES_AND_SCHEMA.md` (and `README.md` if user-visible) in the **same PR** as each phase. Migrations: apply live **and** commit under `supabase/migrations/`. Run `npm run typecheck && npm run lint && npm run test` before each commit touching `src/`.

---

## Locked decisions (2026-12-16)

| Topic | Decision |
|--------|-----------|
| **Desk present** | An active **front_desk** member, **or** an active **manager** with no therapist row (non-treating; `is_non_clinical_member`). A manager who also treats does not by itself turn the desk on. |
| **Check in vs To collect** | **Separate.** Check in when desk present, the viewer can manage bookings, and the department is OP. Not gated on `billing_staff`. To collect when `invoicingAccess === 'billing_staff'` and the viewer can collect. `everyone` mode has Check in (if a desk exists) and no To collect. |
| **Roles** | **admin**, **front_desk**, **therapist**, and **manager** (`20261213110000_hr_gate_and_manager_role.sql`). Clinic-wide view includes managers. `collectPaymentAllowed` includes `isManager`. The line "no manager role" was wrong. |
| **Done UI (collectors)** | **C:** Always-visible **To collect** lists outpatient visits that still have money to record. Folded **Done → Logged** shows **paid/settled** rows and rows that are **not** on To collect (ward, home, fully partner-collected) — **no duplicate** of a To collect row inside the fold. |
| **Done UI (non-collectors)** | No **To collect** section. All finished appointment rows stay in folded **Done** with summary (`3 logged · 1 due`) and **Due** / **Paid ✓** / **Collected by {hospital}** as **read-only text** (no Take payment). |
| **Who sees To collect** | `billing_staff` and the viewer can collect (admin, front desk, or manager). Not in `everyone` mode. Sourced from **today's visits**, so a visit with no appointment is included. |
| **To collect eligibility** | **Outpatient (`location = clinic`) only**, while money is still unrecorded (`visitDuePaise > 0`). Includes a visit the hospital will collect, until someone records it (**Take payment** opens on **Collected by {hospital}** when `partnerCollects`). **Exclude** ward and home (those dues stay on **Today's visits**). A visit **fully** recorded as partner-collected is **settled**: label **Collected by {hospital}**, never **Due**, never **Take payment** (`isFullyPartnerCollected`). A **partial** partner payment stays due and stays on To collect if it is outpatient. |
| **In-progress heading** | Title: **In progress** · Subtitle: **Arrived · add service** (count on title). Row actions unchanged (`Complete visit` / Walk-in tag). |
| **Settings** | **Single knob** (`invoicingAccess`): relabel + hint that it gates **who issues invoices and who takes payment**; everyone can still **log** visits. Option copy: **Everyone who logs visits** / **Only front desk, admins and managers**. No split in v1. |
| **Duplicate on New visit** | **Open that visit** → `EditVisitModal` on existing visit (respect `touchedRef` / unsaved-changes guard). **Add treatments** (therapist) → same modal on that visit when front desk logged with no treatments. Invoiced: frozen bill + “ask front desk to amend” (verify treatment freeze vs service lines). |
| **Check in scope** | **OP** only, when a desk is present. **Home / ward therapists** do **not** use Check in — they log via **New visit**. Desk staff on Home: switch to OP, or use New visit. |
| **Walk-in RPC** | One path: **`bookingService.startWalkIn`** (align with `StartVisitSheet`; no second implementation). Phase **1b** migration required before “Any therapist” (today `start_walk_in` **requires** `p_therapist_id`). **Requirement:** an arrived walk-in with `therapist_id` null stays visible to every therapist. Today `todayAppointments` drops a row when a therapist filter is set and `therapistId` does not match, so null is hidden. Include null therapist ids in that filter. |
| **Phase 2 delete** | **Keep** today's rule: an **admin**, or the **visit's own therapist**, may soft-delete any day. Managers are **not** given a new delete (same as the HR migration). **Add** one narrow path: `visits.created_by = auth.uid()` when the existing rule did not already allow them, only if the visit date is **today** (clinic TZ), there is **no invoice**, **no payment**, and **no completed clinical note**. Do **not** allow every front-desk user to delete every same-day visit. The note check runs **inside** the security-definer trigger: front desk and non-treating managers cannot read `consultation_notes`. Clear `appointments.visit_id` the way an admin delete already does. |

---

## Principle

No new top-level Workspace sections, no renamed cards, no new lifecycle stages. The **Appointments** card keeps **Awaiting → In progress → Upcoming → Done (+ To collect for collectors only)**. **Today’s visits** stays as-is.

Add only:

1. **Check in** for counter walk-ins (Phase 1b).  
2. **To collect** + **Take payment** for outpatient visits that are still due, booked or not (Phase 1a).  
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

- **To collect** is built from **today's visits**, not from appointments. A visit logged from New visit with no appointment still appears. Outpatient and still unrecorded only. Ward and home do not.  
- Appointment **Done** does not repeat those due rows. It keeps paid/settled appointments, plus ward, home, and fully partner-collected ones.  
- **Take payment** dialog: summary header (patient, **Patient ID**, therapist, time, bill, paid so far); **Change bill ›** → `EditVisitModal`; invoiced service lines frozen + message.

### Patient at counter before visit logged

Front desk uses **In progress** row **Complete visit** → New visit → service + collect. **Already logged today** banner reduces double log.

### No counter clinic

No desk login: hide **Check in**. `everyone` mode: hide **To collect** even if a desk login exists. Therapists collect on New visit and Today's visits.

---

## Names

- Keep card title **Appointments** (optional subtitle later: “Appointments & walk-ins” — not required for v1).  
- **Today’s visits** unchanged.  
- UI copy: **Patient ID** (never “MR no.”) in new/refined payment surfaces.

---

## Phase 1a — No migration (ship first)

### 1. Appointments card structure (`TodayAppointments` + `WorkspacePage`)

- [ ] Rename in-progress heading to **In progress** with subtitle **Arrived · add service**; keep **Complete visit** and Walk-in / Arrived row notes.  
- [ ] When `invoicingAccess === 'billing_staff' && canCollectPayment`:  
  - [ ] Build **To collect** from `todayWorklist` (today's visits), **not** from appointments. A New visit with no appointment is included.  
  - [ ] Include only `location === 'clinic'` and `visitDuePaise > 0`. A fully partner-collected visit is not due. A partial partner payment still qualifies.  
  - [ ] Row action: **Take payment** → existing `TakePaymentDialog` (amounts, patientId, invoice id, Edit bill). When `partnerCollects`, the dialog still defaults to **Collected by {hospital}**.  
  - [ ] Do not also list that visit under appointment **Done**. Done keeps paid/settled appointments, ward, home, and fully partner-collected (label **Collected by {hospital}**, not **Due**).  
- [ ] Otherwise: no **To collect**. Folded **Done** only; summary `N logged · M due`; drop **Visit logged**; **Due** / **Paid ✓** / **Collected by {hospital}** as text.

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
- [ ] Therapist variant when someone else logged with no treatments: “Divya logged a Single session. Add the treatments.” No clock time. → **Add treatments** → `EditVisitModal`.  
- [ ] Invoiced: “Bill already issued, ask front desk to amend.” Confirm whether treatments are editable when invoiced (match `EditVisitModal`).

### 4. Settings copy (`BillingSections.tsx` or adjacent)

- [ ] Relabel select to reflect **who takes payment and issues bills** (keep `invoicingAccess` values).  
- [ ] Options (wording): **Everyone who logs visits** / **Only front desk, admins and managers**.  
- [ ] Hint: **Everyone can always log visits. This only decides who takes money and issues invoices.**

### 5. First front desk hire (optional but in scope)

- [ ] After an admin adds the **first** desk login (front desk, or a non-treating manager) while mode is still `everyone`: one-shot sheet — **“Should the desk handle all billing?”** Yes → `billing_staff` (turns **To collect** on). No → stay `everyone` (**Check in** still shows; **To collect** does not). Tied to the add action.  
- [ ] Removing the **last** desk login while mode is still `billing_staff`: warn before save. Collection then stays with admins and any remaining managers; therapists still cannot collect.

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

- [ ] Visible when desk present && `canManageBookings` && department is OP. Not gated on `billing_staff`.  
- [ ] **Step 1 — Patient:** shared search (same matching as Awaiting form).  
  - Existing + booked today → **Mark arrived** (`markAppointmentArrived`, offline OK).  
  - Existing + not booked → step 2.  
  - New → **Add new patient** via `AddPatientSheet` (prefill from search, `onUseExisting`, `patientService.create`) → step 2.  
  - Confirm **front_desk** may create patients (RLS).  
- [ ] **Step 2 — Therapist:** pick therapist or **Any therapist** → `start_walk_in` with `p_patient_id` when known.  
- [ ] Online-only RPC: offline → **“Check in needs a connection.”**  
- [ ] Result: **In progress**, **Walk-in** tag. **Requirement:** `todayAppointments` / `expectedToday` include rows with `therapistId == null` even when a therapist filter is on. Otherwise **Any therapist** never reaches the therapist.  
- [ ] **Later (optional):** Awaiting entry same phone → offer check-in and clear request.

### Tests & verify

- [ ] Full `npm run test` + `npm run build`.  
- [ ] Manual: counter clinic OP — Check in → Complete visit → pay at To collect.

**Docs:** RPC signatures, walk-in flow, desk-present vs billing mode, offline behavior.

---

## Phase 2 — Migration: front desk / admin / creator delete mistake

### Server (`guard_visit_soft_delete` in `20261024100000_visit_items_hardening.sql`)

Do **not** replace the current trigger. Today an **admin**, or the **visit's own therapist** (`is_own_therapist`), may soft-delete with no today / invoice / payment limit. Keep that.

- [ ] **Add** one allow: `visits.created_by = auth.uid()` and the existing rule did not already allow them, only when **all** hold:  
  - visit **date is today** (clinic timezone),  
  - **no invoice**, **no payments**, **no completed clinical note** (query notes in this security-definer function; do not trust the client),  
  - if `appointments.visit_id` links this visit, clear it the way an admin delete already does (read that path before writing SQL).  
- [ ] Do not add `is_front_desk` or `is_manager` as a blanket allow. A front-desk user deletes only a visit they created. A manager deletes only as admin-equivalent today does **not** — only if they are the visit's therapist, or they are `created_by` under the rules above.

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
| Permissions | `src/app/usePermissions.ts` (`collectPaymentAllowed`, manager), team roster for desk-present |
| RPCs | `supabase/migrations/*start_walk_in*`, `*link_appointment_visit*`, `*visits_guard_soft_delete*` |

---

## Verification matrix (three clinic shapes)

| Shape | Expect |
|--------|--------|
| **Solo / everyone, no desk login** | No Check in, no To collect. Due stays inside folded Done as text. Collect on New visit and Today's visits. |
| **Desk login, mode still everyone** | Check in (OP). No To collect. Therapists can still collect. |
| **billing_staff + desk** | Check in (OP). To collect is today's outpatient visits still unrecorded, with or without an appointment. Ward and home stay on Today's visits. Fully partner-collected reads **Collected by {hospital}**. Therapists who cannot collect see Due in Done as text only. A non-treating manager sees To collect. |
| **billing_staff, last desk login removed** | Warn on remove. Admins and treating-or-not managers can still collect. Therapists cannot. Check in hides. |

**Every commit:** `npm run typecheck`, `npm run lint`, related vitest.  
**Phase 1b & 2:** full test suite + build.

---

## Closed in review (2026-12-16, second pass)

1. **Ward and home** are off **To collect**. Their balances stay on **Today's visits**.  
2. **Partial partner payment** on an outpatient visit stays on **To collect**. Fully recorded partner collection is settled, not due.  
3. **`everyone` mode** does **not** get **To collect**, even when a desk login exists. **Check in** does show when a desk login exists.  
4. **Manager** is a real role and collects. The earlier line "no manager role" was wrong.  
5. **To collect** is sourced from today's visits, so a visit with no appointment is included.  
6. **Any therapist** walk-ins must show for every therapist (null `therapist_id` survives the therapist filter).  
7. Front desk delete is **creator only**. The note check is server-side.  
8. The Claude artifact mockup is stale on the In progress heading, the settings wording, and To collect (outpatient, still due, partner-settled label). This file wins.