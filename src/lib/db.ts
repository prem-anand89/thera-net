import Dexie, { type Table } from 'dexie';
import type {
  Clinic,
  Therapist,
  CatalogItem,
  NoReturnReasonItem,
  ReferringSourceItem,
  TreatmentItem,
  Patient,
  Admission,
  Visit,
  VisitItem,
  VisitCredit,
  Invoice,
  InvoicePayment,
  Payment,
  Settlement,
  SettlementPayment,
  ConsultationNote,
  PatientModuleEnrollment,
  PatientAdvance,
  FeedbackRequest,
  FeedbackResponse,
  AppointmentRequest,
  Appointment,
  ClinicClosedDate,
  ShiftTemplate,
  TherapistShiftAssignment,
  TherapistLeaveDay,
  UserSeenMarker,
  UserPushPreference,
} from '@/domain/types';
import type { Exercise } from '@/domain/hep';

/**
 * Queued local mutation awaiting push to Supabase. Only the row id is stored —
 * the current row state is read from Dexie at push time, so rapid edits to the
 * same row coalesce into one upsert.
 */
export interface OutboxEntry {
  seq?: number;
  table: SyncedTable;
  rowId: string;
  ts: number;
  /** Last push error, if any — kept visible instead of dropped */
  error?: string;
  /**
   * Postgrest/Postgres error code for `error`, when the rejection carried
   * one (e.g. '42501' for an RLS permission denial). Lets the UI tell a
   * permanent rejection (retrying will never succeed) apart from a
   * transient one, instead of showing the same "keep retrying" copy for
   * both — see SyncBadge.
   */
  errorCode?: string;
  /**
   * Visits and patients only: the row as it was before the first change still waiting (null = the row is new). It says
   * what was changed here, so a refused edit can be put on top of the server's newer row, and the "Not sent yet" list
   * can name the fields. Absent on entries queued by an older version or by a bulk import.
   */
  base?: Record<string, unknown> | null;
  /** The refused version of the row, kept when this device's copy went back to the server's, so its text can be copied. */
  mine?: Record<string, unknown>;
  /**
   * This device already holds the server's version again; the entry only tells the user what was not saved, until they
   * dismiss it. Never pushed, and it does not stop the row from being pulled.
   */
  settled?: boolean;
  /** What the "Not sent yet" list says about it, kept when the records it is read from are no longer on this device. */
  detail?: UnsentDetail;
  /** Visits and patients: what someone else changed at the same time. Theirs is saved; this is this device's version. */
  conflict?: { label: string; mine: string; theirs: string }[];
  /** The same, as values, to put this device's version back in place on request. */
  conflictValues?: Record<string, unknown>;
}

export interface UnsentDetail {
  /** Whose record it is; null when it is not about a patient, or the patient is not on this device. */
  patientName: string | null;
  /** The visit's day (YYYY-MM-DD) for anything that belongs to a visit. */
  visitDate: string | null;
  /** What was changed here, in the words of the form. Empty when it can't be told. */
  changed: string[];
  isNew: boolean;
  /** What was typed, ready to paste somewhere else; null when nothing was. */
  text: string | null;
}

export interface MetaEntry {
  key: string;
  value: string;
}

export type SyncedTable =
  | 'clinics'
  | 'therapists'
  | 'service_catalog'
  | 'no_return_reason_catalog'
  | 'referring_source_catalog'
  | 'treatment_catalog'
  | 'patients'
  | 'admissions'
  | 'visits'
  | 'visit_items'
  | 'visit_credits'
  | 'invoices'
  | 'invoice_payments'
  | 'payments'
  | 'settlements'
  | 'settlement_payments'
  | 'consultation_notes'
  | 'patient_module_enrollments'
  | 'patient_advances'
  | 'feedback_requests'
  | 'feedback_responses'
  | 'appointment_requests'
  | 'appointments'
  | 'clinic_closed_dates'
  | 'shift_templates'
  | 'therapist_shift_assignments'
  | 'therapist_leave_days'
  | 'user_seen_markers'
  | 'user_push_preferences'
  | 'exercises';

/**
 * Every table the sync engine pushes/pulls — the single source of truth
 * for "what data does this app cache locally," so the push/pull loop and
 * the sign-out clear can't drift apart the way they did before (sign-out
 * left consultation_notes/patient_module_enrollments/expected_visits
 * behind because that list was hand-maintained separately). The
 * `_exhaustiveCheck` line fails to typecheck if a new SyncedTable member
 * is ever added here without being added below.
 */
export const ALL_SYNCED_TABLES = [
  'clinics',
  'therapists',
  'service_catalog',
  'no_return_reason_catalog',
  'referring_source_catalog',
  'treatment_catalog',
  'patients',
  'admissions',
  'visits',
  'visit_items',
  'visit_credits',
  'invoices',
  'invoice_payments',
  'payments',
  'settlements',
  'settlement_payments',
  'consultation_notes',
  'patient_module_enrollments',
  'patient_advances',
  'feedback_requests',
  'feedback_responses',
  'appointment_requests',
  'appointments',
  'clinic_closed_dates',
  'shift_templates',
  'therapist_shift_assignments',
  'therapist_leave_days',
  'user_seen_markers',
  'user_push_preferences',
  'exercises',
] as const satisfies readonly SyncedTable[];
type _AssertAllSyncedTablesCovered = SyncedTable extends (typeof ALL_SYNCED_TABLES)[number]
  ? true
  : never;
const _exhaustiveCheck: _AssertAllSyncedTablesCovered = true;
void _exhaustiveCheck;

/**
 * Tables the client is allowed to write. Invoices are server-issued only;
 * `feedback_responses` is the same shape (pulled, never pushed) — a
 * response is only ever written by the anonymous patient's own
 * SECURITY DEFINER RPC call, never by a signed-in staff member.
 * `appointment_requests`/`appointments` (Slice 5) are the same shape too,
 * for a different reason: every mutation on either — public submit,
 * confirm/decline, reschedule/no-show/cancel, mark-arrived/link-visit —
 * needs either anonymous-write or role-checked-online-only semantics the
 * Dexie/outbox model can't express, so all of it goes through RPCs; see
 * `src/services/bookingService.ts`. `feedback_requests` joined this list
 * for the same reason: it started as a normal outbox-writable table, but
 * that meant a freshly-created request's server-generated token wasn't
 * available to share until the next sync pull, so the very first "Ask for
 * feedback" click never opened a share sheet. Both create
 * (`create_feedback_request`) and resend (`rotate_feedback_request_token`)
 * now go through online-only RPCs instead, so every local write is a
 * `putLocal` caching a server-confirmed row, never a queued outbox push.
 */
export const CLIENT_WRITABLE_TABLES = [
  'clinics',
  'therapists',
  'service_catalog',
  'no_return_reason_catalog',
  'referring_source_catalog',
  'treatment_catalog',
  'patients',
  'admissions',
  'visits',
  'visit_items',
  'visit_credits',
  'invoice_payments',
  'payments',
  'settlements',
  'settlement_payments',
  'consultation_notes',
  'patient_module_enrollments',
  'patient_advances',
  'user_seen_markers',
  'user_push_preferences',
] as const satisfies readonly SyncedTable[];

export class ClinicDB extends Dexie {
  clinics!: Table<Clinic, string>;
  therapists!: Table<Therapist, string>;
  service_catalog!: Table<CatalogItem, string>;
  no_return_reason_catalog!: Table<NoReturnReasonItem, string>;
  referring_source_catalog!: Table<ReferringSourceItem, string>;
  treatment_catalog!: Table<TreatmentItem, string>;
  patients!: Table<Patient, string>;
  admissions!: Table<Admission, string>;
  visits!: Table<Visit, string>;
  visit_items!: Table<VisitItem, string>;
  visit_credits!: Table<VisitCredit, string>;
  invoices!: Table<Invoice, string>;
  invoice_payments!: Table<InvoicePayment, string>;
  payments!: Table<Payment, string>;
  settlements!: Table<Settlement, string>;
  settlement_payments!: Table<SettlementPayment, string>;
  consultation_notes!: Table<ConsultationNote, string>;
  patient_module_enrollments!: Table<PatientModuleEnrollment, string>;
  patient_advances!: Table<PatientAdvance, string>;
  feedback_requests!: Table<FeedbackRequest, string>;
  feedback_responses!: Table<FeedbackResponse, string>;
  appointment_requests!: Table<AppointmentRequest, string>;
  appointments!: Table<Appointment, string>;
  clinic_closed_dates!: Table<ClinicClosedDate, string>;
  shift_templates!: Table<ShiftTemplate, string>;
  therapist_shift_assignments!: Table<TherapistShiftAssignment, string>;
  therapist_leave_days!: Table<TherapistLeaveDay, string>;
  user_seen_markers!: Table<UserSeenMarker, string>;
  user_push_preferences!: Table<UserPushPreference, string>;
  /** HEP library. Pull-only like appointments: every write goes through the save_exercise RPC (online). */
  exercises!: Table<Exercise, string>;
  outbox!: Table<OutboxEntry, number>;
  meta!: Table<MetaEntry, string>;

  constructor() {
    super('thera-net');
    this.version(1).stores({
      clinics: 'id',
      therapists: 'id, clinicId',
      service_catalog: 'id, clinicId',
      patients: 'id, clinicId, [clinicId+mrno]',
      visits: 'id, clinicId, visitDate, patientId, therapistId, packageGroupId, invoiceId',
      invoices: 'id, clinicId, invoiceNo',
      outbox: '++seq, table',
      meta: 'key',
    });
    this.version(2).stores({
      invoice_payments: 'id, clinicId, invoiceId',
      settlements: 'id, clinicId, [clinicId+year+month]',
    });
    this.version(6).stores({
      payments: 'id, clinicId, visitId, receivedDate',
    });
    this.version(5).stores({
      // Keyed by clinicId (not id) — one row per clinic the signed-in user
      // belongs to, written only by the sync engine's read-only pull.
      my_memberships: 'clinicId',
    });
    this.version(7).stores({
      consultation_notes: 'id, clinicId, patientId, visitId, status',
    });
    this.version(8).stores({
      patient_module_enrollments: 'id, clinicId, patientId, moduleType, status',
      expected_visits: 'id, clinicId, visitDate, status',
      // Re-declared with enrollmentId added — Dexie index changes on an
      // existing table require the full index string at the new version.
      consultation_notes: 'id, clinicId, patientId, visitId, status, enrollmentId',
    });
    this.version(9).stores({
      no_return_reason_catalog: 'id, clinicId',
    });
    this.version(10).stores({
      // Compound index so a date-bounded query (Workspace's "today",
      // Ledger's date presets, dashboard aggregations) can jump straight to
      // the matching rows instead of loading every visit the clinic has
      // ever logged and filtering in memory.
      visits:
        'id, clinicId, visitDate, patientId, therapistId, packageGroupId, invoiceId, [clinicId+visitDate]',
    });
    this.version(11).stores({
      referring_source_catalog: 'id, clinicId',
    });
    this.version(12).stores({
      treatment_catalog: 'id, clinicId',
    });
    this.version(13).stores({
      patient_advances: 'id, clinicId, patientId, status',
    });
    // Expected-today shipped, got a Workspace section, then that section
    // was removed during a redesign without anyone dropping this table —
    // `null` is Dexie's way to delete an object store; the earlier
    // version(8) call that created it is left untouched (rewriting a past
    // version's .stores() breaks the upgrade path for anyone whose IndexedDB
    // is still on an older version).
    this.version(14).stores({
      expected_visits: null,
    });
    // my_memberships (declared at version(5) above) was scaffolded for a
    // clinic switcher but never wired to a reader or writer — the switcher
    // built later reads db.clinics.toArray() directly instead, which
    // already carries every clinic this account belongs to. Same "delete
    // unused scaffolding" precedent as expected_visits above.
    this.version(15).stores({
      my_memberships: null,
    });
    this.version(16).stores({
      // status indexed for a future "pending" filter; visitId is the
      // hot lookup path (one card row checks "does this visit already
      // have a request" per render).
      feedback_requests: 'id, clinicId, visitId, patientId, therapistId, status',
    });
    this.version(17).stores({
      // requestId is the join key back to feedback_requests (Requests →
      // Feedback page); no status/rating index needed at this scale.
      feedback_responses: 'id, clinicId, requestId',
    });
    this.version(18).stores({
      // status indexed for the Requests → Bookings pending-queue filter.
      appointment_requests: 'id, clinicId, status',
      // scheduledAt is the hot lookup path — Workspace's "Expected today"
      // filters to the current calendar day on every render.
      appointments: 'id, clinicId, scheduledAt, status',
    });
    this.version(19).stores({
      // Same compound index as settlements — multiple rows per
      // [clinicId+year+month] now (one per payment tranche), not one.
      settlement_payments: 'id, clinicId, [clinicId+year+month]',
    });
    this.version(20).stores({
      // Pull-only, like appointments — writes go through RPCs.
      clinic_closed_dates: 'id, clinicId, closedDate',
    });
    this.version(21).stores({
      // serviceCatalogId added so "has this service ever been used"
      // (gating the hard-delete option) is an indexed count, not a full
      // scan of the clinic's visit history.
      visits:
        'id, clinicId, visitDate, patientId, therapistId, packageGroupId, invoiceId, [clinicId+visitDate], serviceCatalogId',
    });
    this.version(22).stores({
      shift_templates: 'id, clinicId, active',
      therapist_shift_assignments: 'id, clinicId, therapistId, status, shiftTemplateId',
    });
    // Indexed lookups instead of whole-clinic scans: an advance's draw-downs,
    // and one day's payments (Daybook).
    this.version(23).stores({
      payments: 'id, clinicId, visitId, receivedDate, advanceId, [clinicId+receivedDate]',
    });
    // Per-user "seen up to" markers (replace the device-only last-viewed timestamps).
    this.version(24).stores({
      user_seen_markers: 'id, clinicId, userId, [userId+clinicId+markerKey]',
    });
    // Per-person push alert switches (read by the send-push edge function).
    this.version(25).stores({
      user_push_preferences: 'id, clinicId, userId, [userId+clinicId+category]',
    });
    // A visit's service lines and revenue shares (multi-service, multi-therapist visits).
    this.version(26).stores({
      visit_items: 'id, clinicId, visitId, [clinicId+updatedAt]',
      visit_credits: 'id, clinicId, visitId, therapistId',
    });
    // Inpatient stays (ward rounds, discharge bill). Opens and discharges are read by patient and by clinic.
    this.version(27).stores({
      admissions: 'id, clinicId, patientId, [clinicId+updatedAt]',
    });
    // HEP exercise library: read-only cache for offline browsing (writes are online-only RPCs).
    this.version(28).stores({
      exercises: 'id, clinicId, bodyRegion, [clinicId+updatedAt]',
    });
    // Therapist pay rules and the payments made against a month's earnings (admin-only to write; a therapist reads their own).
    this.version(29).stores({
      therapist_pay_rules: 'id, clinicId, therapistId, [clinicId+updatedAt]',
      therapist_pay_payments: 'id, clinicId, therapistId, [clinicId+year+month]',
    });
    // Pay data is server-only (2026-12-11): it never lives on a device. Dropping the stores deletes every cached
    // row; queued pushes for them are cleared so the outbox cannot hold a table the sync engine no longer knows.
    this.version(30)
      .stores({ therapist_pay_rules: null, therapist_pay_payments: null })
      .upgrade(async (tx) => {
        await tx
          .table('outbox')
          .where('table')
          .anyOf(['therapist_pay_rules', 'therapist_pay_payments'])
          .delete();
      });
    // Approved leave days of treating therapists (date-only). Pull-only: never in the outbox or CLIENT_WRITABLE_TABLES.
    this.version(31).stores({
      therapist_leave_days: 'id, clinicId, therapistId, leaveDate, [clinicId+updatedAt]',
    });
  }
}

export const db = new ClinicDB();
