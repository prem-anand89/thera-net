import type { Repos } from '@/repositories/types';
import type {
  Admission,
  Appointment,
  CatalogItem,
  Clinic,
  ConsultationNote,
  Invoice,
  InvoicePayment,
  NoReturnReasonItem,
  Patient,
  PatientAdvance,
  PatientModuleEnrollment,
  Payment,
  ReferringSourceItem,
  Settlement,
  SettlementPayment,
  Therapist,
  TreatmentItem,
  UUID,
  Visit,
  VisitCredit,
  VisitItem,
} from '@/domain/types';

// Version 3 stays current: everything added since is an optional key, so an older v3 file restores without it and an
// older app still opens a newer file.
const BACKUP_VERSION = 3;

export interface BackupBundle {
  version: number;
  exportedAt: string;
  clinicId: UUID;
  clinic: Clinic;
  therapists: Therapist[];
  catalog: CatalogItem[];
  patients: Patient[];
  visits: Visit[];
  /** Inpatient stays. Absent in backups taken before admissions existed. */
  admissions?: Admission[];
  /** Service lines and revenue shares of the visits. Absent in backups taken before multi-service visits. */
  visitItems?: VisitItem[];
  visitCredits?: VisitCredit[];
  invoices: Invoice[];
  invoicePayments: InvoicePayment[];
  payments: Payment[];
  settlements: Settlement[];
  settlementPayments: SettlementPayment[];
  consultationNotes: ConsultationNote[];
  // Added 2026-12-26; absent in earlier files.
  patientAdvances?: PatientAdvance[];
  appointments?: Appointment[];
  /** Lists that patients point at: without them the server refuses the patient. */
  referringSources?: ReferringSourceItem[];
  noReturnReasons?: NoReturnReasonItem[];
  treatments?: TreatmentItem[];
  /** Which modules a patient is enrolled in; notes point at these. */
  moduleEnrollments?: PatientModuleEnrollment[];
}

type BackupData = keyof Omit<BackupBundle, 'version' | 'exportedAt' | 'clinicId'>;

/** What the backup card says is in the file. Typed by key, so data added to the bundle must be named here too. */
export const BACKUP_CONTENTS: Record<BackupData, string> = {
  patients: 'patients',
  appointments: 'appointments',
  visits: 'visits',
  visitItems: 'services on each visit',
  visitCredits: 'revenue shares',
  consultationNotes: 'clinical notes',
  invoices: 'invoices',
  invoicePayments: 'invoice payment status',
  payments: 'payments',
  patientAdvances: 'patient advances',
  settlements: 'partner settlements',
  settlementPayments: 'settlement payments',
  admissions: 'inpatient stays',
  therapists: 'therapists',
  catalog: 'services and prices',
  treatments: 'treatment list',
  referringSources: 'referral sources',
  noReturnReasons: "reasons for not returning",
  moduleEnrollments: 'clinical modules each patient uses',
  clinic: 'clinic settings (for reference, not restored)',
};

export const BACKUP_LEFT_OUT = [
  'uploaded images (logos, signatures, photos)',
  'consent forms',
  'home exercise programs',
  'clinical questionnaire answers',
  'booking requests',
  'patient feedback',
  'expenses',
  'staff records, hours, attendance and leave',
  'pay',
  'logins',
];

/** What the server did with the appointments of a restore. */
export interface AppointmentRestoreResult {
  restored: number;
  /** Already on the server, so left as they are. */
  existing: number;
  failed: { id: UUID; reason: string }[];
  /** The appointments could not be sent at all (offline, or the server refused the call). */
  error?: string;
}

/** The server side of a restore; see `appointmentRestore.ts`. */
export type RestoreAppointments = (clinicId: UUID, rows: Appointment[]) => Promise<AppointmentRestoreResult>;

export interface RestoreSummary {
  patientAdvances: number;
  appointments: AppointmentRestoreResult;
  therapists: number;
  catalog: number;
  patients: number;
  admissions: number;
  visits: number;
  visitItems: number;
  visitCredits: number;
  invoices: number;
  invoicePayments: number;
  payments: number;
  settlements: number;
  settlementPayments: number;
  consultationNotes: number;
}

// Therapist pay is never in a backup: it is server-only (older backups that carry it are restored without it).
export function createBackupService(repos: Repos, restoreAppointments: RestoreAppointments) {
  /** Everything scoped to one clinic, bundled for a downloadable backup. */
  async function exportBundle(clinicId: UUID): Promise<BackupBundle> {
    const [
      clinic,
      therapists,
      catalog,
      patients,
      admissions,
      visits,
      visitItems,
      visitCredits,
      invoices,
      invoicePayments,
      payments,
      settlements,
      settlementPayments,
      consultationNotes,
      patientAdvances,
      appointments,
      referringSources,
      noReturnReasons,
      treatments,
      moduleEnrollments,
    ] = await Promise.all([
      repos.clinics.get(clinicId),
      repos.therapists.list(clinicId, true),
      repos.catalog.list(clinicId, true),
      repos.patients.list(clinicId),
      repos.admissions.listByClinic(clinicId),
      repos.visits.list({ clinicId }),
      repos.visitItems.listByClinic(clinicId),
      repos.visitCredits.listByClinic(clinicId),
      repos.invoices.list(clinicId),
      repos.invoicePayments.list(clinicId),
      repos.payments.list(clinicId),
      repos.settlements.list(clinicId),
      repos.settlementPayments.list(clinicId),
      repos.consultationNotes.listByClinic(clinicId),
      repos.patientAdvances.listByClinic(clinicId),
      repos.appointments.listByClinic(clinicId),
      repos.referringSourceCatalog.list(clinicId, true),
      repos.noReturnReasonCatalog.list(clinicId, true),
      repos.treatmentCatalog.list(clinicId, true),
      repos.patientModuleEnrollments.listAll(clinicId),
    ]);
    if (!clinic) throw new Error('Clinic not found');

    return {
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      clinicId,
      clinic,
      therapists,
      catalog,
      patients,
      admissions,
      visits,
      visitItems,
      visitCredits,
      invoices,
      invoicePayments,
      payments,
      settlements,
      settlementPayments,
      consultationNotes,
      patientAdvances,
      appointments,
      referringSources,
      noReturnReasons,
      treatments,
      moduleEnrollments,
    };
  }

  return {
    exportBundle,

    /** Triggers a browser download of the export as a JSON file. */
    async downloadBackup(clinicId: UUID, clinicName: string): Promise<void> {
      const bundle = await exportBundle(clinicId);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${clinicName.replace(/[^a-z0-9]+/gi, '-')}-backup-${bundle.exportedAt.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    },

    /**
     * Restores a bundle exported from THIS SAME clinic. Refuses a bundle
     * from a different clinic — this is a backup/restore safety net, not a
     * cross-clinic data-migration tool (invoice numbering is tied to a
     * server-side sequence per clinic; blindly replaying another clinic's
     * invoice rows here would corrupt that).
     *
     * Writes go through repos.*.put() (queues the outbox, so restored rows
     * sync back up) for every client-writable table. Invoices are
     * server-issued and read-only from the client, so they're restored via
     * putLocal (local cache only) — if Supabase still has them, the normal
     * pull sync repopulates this anyway; this only matters for getting the
     * local cache usable again before that next sync.
     *
     * Appointments are written only by server functions, so they go last, straight to the server, once the records they
     * point at have been sent. It adds only the missing ones and tells nobody.
     */
    async restoreBundle(bundle: BackupBundle, currentClinicId: UUID): Promise<RestoreSummary> {
      // Version 2 predates settlementPayments (SettlementCard's move from
      // one editable settlement per month to multiple tranches) — its
      // bundles simply have no such rows to restore, not an unsupported
      // shape. Accept both rather than stranding every backup a clinic took
      // before this field existed.
      if (bundle.version !== BACKUP_VERSION && bundle.version !== 2) {
        throw new Error(`Unsupported backup version ${bundle.version} (expected ${BACKUP_VERSION}).`);
      }
      if (bundle.clinicId !== currentClinicId) {
        throw new Error('This backup was exported from a different clinic — restore is only supported into the same clinic it came from.');
      }
      const settlementPayments = bundle.settlementPayments ?? [];
      // Backups from before multi-service visits have no lines or shares.
      const admissions = bundle.admissions ?? [];
      const visitItems = bundle.visitItems ?? [];
      const visitCredits = bundle.visitCredits ?? [];
      const patientAdvances = bundle.patientAdvances ?? [];
      const appointments = bundle.appointments ?? [];

      // A voided invoice stays void. The server owns that (void_invoice()
      // releases the visits and rejects any client write of status 'void' or
      // any change to a void row), so an older backup must neither push a
      // status row for it nor re-link its released visits — that would put
      // the visits back onto an invoice that no longer counts. Void rows
      // already on this device (and on the server) are left exactly as they are.
      const currentStatuses = await repos.invoicePayments.list(currentClinicId);
      const voidedInvoiceIds = new Set<UUID>([
        ...currentStatuses.filter((p) => p.status === 'void').map((p) => p.invoiceId),
        ...bundle.invoicePayments.filter((p) => p.status === 'void').map((p) => p.invoiceId),
      ]);
      const visitsToRestore = bundle.visits.map((v) =>
        v.invoiceId && voidedInvoiceIds.has(v.invoiceId) ? { ...v, invoiceId: null } : v
      );
      const statusRowsToRestore = bundle.invoicePayments.filter((p) => !voidedInvoiceIds.has(p.invoiceId));

      // The lists first: patients point at referral sources and reasons.
      await Promise.all([
        ...(bundle.referringSources ?? []).map((r) => repos.referringSourceCatalog.put(r)),
        ...(bundle.noReturnReasons ?? []).map((r) => repos.noReturnReasonCatalog.put(r)),
        ...(bundle.treatments ?? []).map((t) => repos.treatmentCatalog.put(t)),
      ]);
      await Promise.all([
        ...bundle.therapists.map((t) => repos.therapists.put(t)),
        ...bundle.catalog.map((c) => repos.catalog.put(c)),
        ...bundle.patients.map((p) => repos.patients.put(p)),
      ]);
      // Advances before the payments drawn from them, and modules before the notes filed under them.
      await Promise.all([
        ...patientAdvances.filter((a) => !a.refundOf).map((a) => repos.patientAdvances.put(a)),
        ...(bundle.moduleEnrollments ?? []).map((e) => repos.patientModuleEnrollments.put(e)),
      ]);
      await Promise.all(patientAdvances.filter((a) => a.refundOf).map((a) => repos.patientAdvances.put(a)));
      // Stays after their patients and before the visits that point at them: the outbox pushes in queue order, and
      // a visit with an admission needs that admission on the server first.
      for (const admission of admissions) await repos.admissions.put(admission);
      await Promise.all([
        ...visitsToRestore.map((v) => repos.visits.put(v)),
        ...bundle.invoices.map((inv) => repos.invoices.putLocal(inv)),
        ...statusRowsToRestore.map((p) => repos.invoicePayments.put(p)),
        ...bundle.payments.filter((p) => !p.refundOf).map((p) => repos.payments.put(p)),
        ...bundle.settlements.map((s) => repos.settlements.put(s)),
        ...settlementPayments.map((p) => repos.settlementPayments.put(p)),
        ...bundle.consultationNotes.map((n) => repos.consultationNotes.put(n)),
      ]);
      // A refund names the payment it gives back, so that one goes first.
      await Promise.all(bundle.payments.filter((p) => p.refundOf).map((p) => repos.payments.put(p)));
      // Children after their visits: the outbox pushes in queue order, and a
      // line or share row needs its visit row on the server first.
      await repos.visitItems.bulkPut(visitItems);
      await repos.visitCredits.bulkPut(visitCredits);

      const appointmentResult: AppointmentRestoreResult = appointments.length
        ? await restoreAppointments(currentClinicId, appointments)
        : { restored: 0, existing: 0, failed: [] };

      return {
        patientAdvances: patientAdvances.length,
        appointments: appointmentResult,
        therapists: bundle.therapists.length,
        catalog: bundle.catalog.length,
        patients: bundle.patients.length,
        admissions: admissions.length,
        visits: bundle.visits.length,
        visitItems: visitItems.length,
        visitCredits: visitCredits.length,
        invoices: bundle.invoices.length,
        invoicePayments: statusRowsToRestore.length,
        payments: bundle.payments.length,
        settlements: bundle.settlements.length,
        settlementPayments: settlementPayments.length,
        consultationNotes: bundle.consultationNotes.length,
      };
    },
  };
}
