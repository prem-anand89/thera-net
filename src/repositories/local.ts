import { db, type SyncedTable, type OutboxEntry } from '@/lib/db';
import { getSupabase } from '@/lib/supabase';
import { remotePayMonths, remoteTherapistPayPayments, remoteTherapistPayRules } from './payRemote';
import { listPendingLinks, withPendingLinks } from '@/sync/pendingLinks';
import type {
  UserSeenMarker,
  UserPushPreference,
  Clinic,
  Therapist,
  CatalogItem,
  NoReturnReasonItem,
  ReferringSourceItem,
  TreatmentItem,
  Patient,
  Visit,
  VisitItem,
  VisitCredit,
  Invoice,
  InvoicePayment,
  Payment,
  Settlement,
  SettlementPayment,
  TherapistPayPayment,
  ConsultationNote,
  UUID,
} from '@/domain/types';
import { coerceReferringSource } from '@/domain/types';
import { seenMarkerId } from '@/domain/seenMarker';
import { pushPreferenceId } from '@/domain/pushPreferences';
import type {
  UserSeenMarkersRepo,
  UserPushPreferencesRepo,
  ClinicRepo,
  TherapistRepo,
  CatalogRepo,
  NoReturnReasonCatalogRepo,
  ReferringSourceCatalogRepo,
  TreatmentCatalogRepo,
  PatientRepo,
  VisitRepo,
  VisitFilter,
  VisitChildRepo,
  InvoiceRepo,
  InvoicePaymentRepo,
  PaymentRepo,
  SettlementRepo,
  SettlementPaymentRepo,
  ConsultationNoteRepo,
  PatientModuleEnrollmentRepo,
  PatientAdvanceRepo,
  AdmissionRepo,
  FeedbackRequestRepo,
  FeedbackResponseRepo,
  AppointmentRequestRepo,
  AppointmentRepo,
  ClinicClosedDateRepo,
  TherapistLeaveDaysRepo,
  ShiftTemplatesRepo,
  TherapistShiftAssignmentsRepo,
  Repos,
} from './types';

/**
 * Local-first repositories: every write lands in Dexie plus an outbox entry
 * in the same transaction, so the UI is instant and nothing is lost offline.
 * The sync engine drains the outbox to Supabase when a connection exists.
 */

let notifySync: (() => void) | null = null;
/** The sync engine registers here so local writes trigger an immediate push attempt. */
export function onLocalWrite(cb: () => void) {
  notifySync = cb;
}

/** Tables whose outbox entries remember the row from before the change (`OutboxEntry.base`). */
const TABLES_WITH_BASE: ReadonlySet<SyncedTable> = new Set<SyncedTable>(['visits', 'patients']);

/**
 * What the next outbox entry for this row should carry as `base`. Call it before the row is written, in the same
 * transaction. Changes that are still waiting count as one change, so a later one keeps the first one's base.
 */
async function baseForEntry(table: SyncedTable, rowId: string): Promise<Pick<OutboxEntry, 'base'>> {
  if (!TABLES_WITH_BASE.has(table)) return {};
  const waiting = (await db.outbox.where('table').equals(table).and((e) => e.rowId === rowId && !e.settled).sortBy('seq'))[0];
  if (waiting) return 'base' in waiting ? { base: waiting.base } : {};
  return { base: ((await db.table(table).get(rowId)) as Record<string, unknown> | undefined) ?? null };
}

async function putWithOutbox<T extends { id: string; updatedAt: string }>(
  table: SyncedTable,
  entity: T
): Promise<void> {
  await db.transaction('rw', db.table(table), db.outbox, async () => {
    const before = await baseForEntry(table, entity.id);
    await db.table(table).put(entity);
    await db.outbox.add({ table, rowId: entity.id, ts: Date.now(), ...before });
  });
  notifySync?.();
}

const clinics: ClinicRepo = {
  get: (id) => db.clinics.get(id),
  list: () => db.clinics.toArray(),
  put: (clinic) => putWithOutbox('clinics', clinic),
  putLocal: async (clinic) => {
    await db.clinics.put(clinic);
  },
};

const therapists: TherapistRepo = {
  async list(clinicId, includeInactive = false) {
    const all = await db.therapists.where('clinicId').equals(clinicId).toArray();
    return all
      .filter((t) => includeInactive || t.active)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  put: (t) => putWithOutbox('therapists', t),
  removeLocal: async (id) => {
    await db.therapists.delete(id);
  },
};

const catalog: CatalogRepo = {
  async list(clinicId, includeInactive = false) {
    const all = await db.service_catalog.where('clinicId').equals(clinicId).toArray();
    return all
      .filter((c) => includeInactive || c.active)
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  },
  get: (id) => db.service_catalog.get(id),
  put: (item) => putWithOutbox('service_catalog', item),
  bulkPut: (items) => bulkPutWithOutbox('service_catalog', items),
  removeLocal: async (id) => {
    await db.service_catalog.delete(id);
  },
};

const noReturnReasonCatalog: NoReturnReasonCatalogRepo = {
  async list(clinicId, includeInactive = false) {
    const all = await db.no_return_reason_catalog.where('clinicId').equals(clinicId).toArray();
    return all
      .filter((r) => includeInactive || r.active)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  get: (id) => db.no_return_reason_catalog.get(id),
  put: (item) => putWithOutbox('no_return_reason_catalog', item),
};

const referringSourceCatalog: ReferringSourceCatalogRepo = {
  async list(clinicId, includeInactive = false) {
    const all = await db.referring_source_catalog.where('clinicId').equals(clinicId).toArray();
    return all
      .filter((r) => includeInactive || r.active)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  get: (id) => db.referring_source_catalog.get(id),
  put: (item) => putWithOutbox('referring_source_catalog', item),
};

const treatmentCatalog: TreatmentCatalogRepo = {
  async list(clinicId, includeInactive = false) {
    const all = await db.treatment_catalog.where('clinicId').equals(clinicId).toArray();
    return all
      .filter((r) => includeInactive || r.active)
      .sort((a, b) => a.name.localeCompare(b.name));
  },
  get: (id) => db.treatment_catalog.get(id),
  put: (item) => putWithOutbox('treatment_catalog', item),
};

const patients: PatientRepo = {
  get: (id) => db.patients.get(id),
  getByMrno: (clinicId, mrno) =>
    db.patients.where('[clinicId+mrno]').equals([clinicId, mrno]).first(),
  async search(clinicId, query, limit = 15) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    // Phone matching runs on digits only, so "98765 43210", "+91 98765-43210",
    // and "9876543210" all find the same patient regardless of how either
    // side was formatted. A short query (e.g. "98") still requires 3+ digits
    // to avoid matching every record's area code by accident.
    const qDigits = q.replace(/\D/g, '');
    const all = await db.patients.where('clinicId').equals(clinicId).toArray();
    return all
      .filter((p) => !p.deletedAt)
      .filter(
        (p) =>
          p.mrno.toLowerCase().startsWith(q) ||
          p.name.toLowerCase().includes(q) ||
          (qDigits.length >= 3 &&
            [p.phone, p.altPhone].some((phone) => (phone ?? '').replace(/\D/g, '').includes(qDigits)))
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit);
  },
  async list(clinicId) {
    const all = await db.patients.where('clinicId').equals(clinicId).toArray();
    return all.sort((a, b) => a.name.localeCompare(b.name));
  },
  put: (p) =>
    putWithOutbox('patients', { ...p, referringSource: coerceReferringSource(p.referringSource) }),
  removeLocal: async (id) => {
    await db.patients.delete(id);
  },
  async moveVisitLocal(visitId, patientId) {
    const v = await db.visits.get(visitId);
    if (v) await db.visits.put({ ...v, patientId });
  },
  async removeLocalWithVisits(patientId) {
    await db.transaction('rw', [db.patients, db.visits, db.visit_items, db.visit_credits, db.payments], async () => {
      const ids = (await db.visits.where('patientId').equals(patientId).primaryKeys()) as string[];
      await db.payments.where('visitId').anyOf(ids).delete();
      await db.visit_items.where('visitId').anyOf(ids).delete();
      await db.visit_credits.where('visitId').anyOf(ids).delete();
      await db.visits.bulkDelete(ids);
      await db.patients.delete(patientId);
    });
  },
};

const visits: VisitRepo = {
  get: (id) => db.visits.get(id),
  async list(filter: VisitFilter) {
    // A date range (Workspace's "today", Ledger's date presets, dashboard
    // aggregations) can go straight to the matching rows via the compound
    // index instead of loading the clinic's entire visit history and
    // filtering in memory. An open-ended range still needs a bound on each
    // side, so a missing `from`/`to` is filled with a value date never goes
    // below/above.
    let rows: Visit[];
    if (filter.from || filter.to) {
      const from = filter.from ?? '0000-00-00';
      const to = filter.to ?? '9999-99-99';
      rows = await db.visits
        .where('[clinicId+visitDate]')
        .between([filter.clinicId, from], [filter.clinicId, to], true, true)
        .toArray();
    } else {
      rows = await db.visits.where('clinicId').equals(filter.clinicId).toArray();
    }
    rows = rows.filter((v) => !v.deleted);
    if (filter.therapistId) rows = rows.filter((v) => v.therapistId === filter.therapistId);
    if (filter.patientId) rows = rows.filter((v) => v.patientId === filter.patientId);
    return rows.sort(
      (a, b) => b.visitDate.localeCompare(a.visitDate) || b.updatedAt.localeCompare(a.updatedAt)
    );
  },
  async listByIds(ids) {
    const rows = await db.visits.bulkGet(ids);
    return rows.filter((v): v is Visit => Boolean(v));
  },
  async listByInvoiceId(invoiceId) {
    const rows = await db.visits.where('invoiceId').equals(invoiceId).toArray();
    return rows.filter((v) => !v.deleted).sort((a, b) => a.visitDate.localeCompare(b.visitDate));
  },
  async listByPackageGroup(packageGroupId) {
    const rows = await db.visits.where('packageGroupId').equals(packageGroupId).toArray();
    return rows.filter((v) => !v.deleted).sort((a, b) => a.visitDate.localeCompare(b.visitDate));
  },
  // A service can be on a visit's own column (older visits, and every visit's first line) or only on a
  // later line of a multi-service visit, so both count. `visit_items` has no index on the service
  // (this runs once per deactivated catalog row on the Settings page), so it filters the table.
  async countByService(serviceCatalogId) {
    const onVisits = await db.visits.where('serviceCatalogId').equals(serviceCatalogId).count();
    const onLines = await db.visit_items
      .filter((i) => i.serviceCatalogId === serviceCatalogId && !i.deleted)
      .count();
    return onVisits + onLines;
  },
  put: (v) => putWithOutbox('visits', v),
  async putWithChildren(visit, items, credits, opts) {
    await db.transaction('rw', db.visits, db.visit_items, db.visit_credits, db.outbox, async () => {
      const ts = Date.now();
      const writeVisit = async () => {
        const before = await baseForEntry('visits', visit.id);
        await db.visits.put(visit);
        await db.outbox.add({ table: 'visits', rowId: visit.id, ts, ...before });
      };
      const writeItems = async () => {
        // Row order is queue order: callers put a line that frees the package slot before the one that takes it.
        for (const item of items) {
          await db.visit_items.put(item);
          await db.outbox.add({ table: 'visit_items', rowId: item.id, ts });
        }
      };
      if (opts?.itemsFirst) {
        await writeItems();
        await writeVisit();
      } else {
        await writeVisit();
        await writeItems();
      }
      for (const credit of credits) {
        await db.visit_credits.put(credit);
        await db.outbox.add({ table: 'visit_credits', rowId: credit.id, ts });
      }
    });
    notifySync?.();
  },
  async softDelete(id) {
    const visit = await db.visits.get(id);
    if (!visit) return;
    if (visit.invoiceId)
      throw new Error('This visit is on an issued invoice and cannot be deleted.');
    await putWithOutbox('visits', { ...visit, deleted: true });
    // The money recorded against a deleted visit goes with it: payments have no "deleted" flag, so a row left behind
    // would keep counting in the Daybook and the collected totals. The server does the same when the visit's delete
    // arrives (`visits_remove_payments`), and its tombstones clear the other devices; this clears this one at once.
    const gone = (await db.payments.where('visitId').equals(id).toArray()).map((p) => p.id);
    if (gone.length) {
      const ids = new Set(gone);
      await db.transaction('rw', db.payments, db.outbox, async () => {
        await db.payments.bulkDelete(gone);
        await db.outbox.where('table').equals('payments').and((e) => ids.has(e.rowId)).delete();
      });
    }
  },
  async markUninvoiced(ids: UUID[]) {
    // The server released these rows inside void_invoice(); mirror it locally
    // without queueing an outbox write.
    await db.transaction('rw', db.visits, async () => {
      for (const id of ids) {
        const v = await db.visits.get(id);
        if (v) await db.visits.put({ ...v, invoiceId: null });
      }
    });
  },
  async markInvoiced(ids: UUID[], invoiceId: UUID) {
    // Server already stamped these rows inside issue_invoice(); this mirrors
    // the result locally without queueing an outbox write.
    await db.transaction('rw', db.visits, async () => {
      for (const id of ids) {
        const v = await db.visits.get(id);
        if (v) await db.visits.put({ ...v, invoiceId });
      }
    });
  },
};

/** Every row is written and queued in one transaction, so a visit's lines/shares sync together. */
async function bulkPutWithOutbox<T extends { id: string; updatedAt: string }>(
  table: SyncedTable,
  rows: T[]
): Promise<void> {
  if (!rows.length) return;
  await db.transaction('rw', db.table(table), db.outbox, async () => {
    await db.table(table).bulkPut(rows);
    const ts = Date.now();
    await db.outbox.bulkAdd(rows.map((r) => ({ table, rowId: r.id, ts })));
  });
  notifySync?.();
}

/** Shared by visit_items and visit_credits: both hang off a visit and are read per visit or per clinic. */
function visitChildRepo<T extends { id: string; visitId: string; deleted: boolean; updatedAt: string }>(
  table: 'visit_items' | 'visit_credits'
): VisitChildRepo<T> {
  const t = () => db.table<T, string>(table);
  return {
    async listByVisitIds(ids) {
      if (!ids.length) return [];
      const rows = await t().where('visitId').anyOf(ids).toArray();
      return rows.filter((r) => !r.deleted);
    },
    async listByClinic(clinicId, range) {
      if (!range) {
        const rows = await t().where('clinicId').equals(clinicId).toArray();
        return rows.filter((r) => !r.deleted);
      }
      // The rows carry no date of their own; the range is the parent visit's date.
      const visitIds = (
        await db.visits
          .where('[clinicId+visitDate]')
          .between([clinicId, range.from], [clinicId, range.to], true, true)
          .toArray()
      )
        .filter((v) => !v.deleted)
        .map((v) => v.id);
      return this.listByVisitIds(visitIds);
    },
    listByClinicIncludingDeleted: (clinicId) => t().where('clinicId').equals(clinicId).toArray(),
    bulkPut: (rows) => bulkPutWithOutbox(table, rows),
  };
}

const visitItems = visitChildRepo<VisitItem>('visit_items');
const visitCredits = visitChildRepo<VisitCredit>('visit_credits');

const invoices: InvoiceRepo = {
  get: (id) => db.invoices.get(id),
  async list(clinicId) {
    const all = await db.invoices.where('clinicId').equals(clinicId).toArray();
    return all.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  },
  putLocal: async (invoice: Invoice) => {
    await db.invoices.put(invoice);
  },
};

const invoicePayments: InvoicePaymentRepo = {
  getByInvoiceId: (invoiceId) => db.invoice_payments.where('invoiceId').equals(invoiceId).first(),
  list: (clinicId) => db.invoice_payments.where('clinicId').equals(clinicId).toArray(),
  put: (payment) => putWithOutbox('invoice_payments', payment),
  async putLocal(payment) {
    await db.invoice_payments.put(payment);
  },
};

const settlements: SettlementRepo = {
  getByPeriod: (clinicId, year, month) =>
    db.settlements.where('[clinicId+year+month]').equals([clinicId, year, month]).first(),
  list: (clinicId) => db.settlements.where('clinicId').equals(clinicId).toArray(),
  put: (settlement) => putWithOutbox('settlements', settlement),
};

// Therapist pay is server-only: see ./payRemote.
const therapistPayRules = remoteTherapistPayRules;
const therapistPayPayments = remoteTherapistPayPayments;
const payMonths = remotePayMonths;

const DELETE_NEEDS_CONNECTION = 'Removing a payment needs a connection. Nothing was removed. Reconnect and try again.';

const settlementPayments: SettlementPaymentRepo = {
  listByPeriod: (clinicId, year, month) =>
    db.settlement_payments.where('[clinicId+year+month]').equals([clinicId, year, month]).toArray(),
  list: (clinicId) => db.settlement_payments.where('clinicId').equals(clinicId).toArray(),
  put: (payment) => putWithOutbox('settlement_payments', payment),
  // Deleted on the server first, then here: the outbox carries only saves, so a delete made on this device alone would
  // leave the payment on every other one and let it come back. The table's tombstone trigger clears the other devices.
  // Online only for that reason; on a failure nothing changes anywhere.
  delete: async (id) => {
    const supabase = getSupabase();
    if (!supabase || !navigator.onLine) throw new Error(DELETE_NEEDS_CONNECTION);
    const { error } = await supabase.from('settlement_payments').delete().eq('id', id);
    if (error) throw navigator.onLine && error.code ? error : new Error(DELETE_NEEDS_CONNECTION);
    await db.transaction('rw', db.settlement_payments, db.outbox, async () => {
      await db.settlement_payments.delete(id);
      // A save of it still waiting (added or edited offline) must not put it back.
      await db.outbox.where('table').equals('settlement_payments').and((e) => e.rowId === id).delete();
    });
  },
};

const payments: PaymentRepo = {
  get: (id) => db.payments.get(id),
  async list(clinicId) {
    return db.payments.where('clinicId').equals(clinicId).toArray();
  },
  async listByDate(clinicId, date) {
    return db.payments.where('[clinicId+receivedDate]').equals([clinicId, date]).toArray();
  },
  async listByVisit(visitId) {
    return db.payments.where('visitId').equals(visitId).toArray();
  },
  async listByAdvanceId(advanceId) {
    return db.payments.where('advanceId').equals(advanceId).toArray();
  },
  put: (payment) => putWithOutbox('payments', payment),
  delete: async (id) => {
    await db.payments.delete(id);
  },
};

const consultationNotes: ConsultationNoteRepo = {
  get: (id) => db.consultation_notes.get(id),
  async listByPatient(clinicId, patientId) {
    const all = await db.consultation_notes.where('patientId').equals(patientId).toArray();
    return all
      .filter((n) => n.clinicId === clinicId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async listByClinic(clinicId) {
    const all = await db.consultation_notes.where('clinicId').equals(clinicId).toArray();
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async getOpenDraft(clinicId, patientId, modes, visitId) {
    const all = await this.listByPatient(clinicId, patientId);
    return all.find(
      (n) =>
        n.status === 'draft' &&
        modes.includes(n.noteMode ?? 'initial') &&
        (visitId == null || n.visitId === visitId)
    );
  },
  async listByEnrollment(enrollmentId) {
    const all = await db.consultation_notes.where('enrollmentId').equals(enrollmentId).toArray();
    return all.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  },
  async getByVisitId(visitId) {
    const all = await db.consultation_notes.where('visitId').equals(visitId).toArray();
    if (all.length === 0) return undefined;
    return (
      all.find((n) => n.status === 'completed') ??
      all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    );
  },
  put: (note) => putWithOutbox('consultation_notes', note),
};

const patientModuleEnrollments: PatientModuleEnrollmentRepo = {
  get: (id) => db.patient_module_enrollments.get(id),
  listAll: (clinicId) => db.patient_module_enrollments.where('clinicId').equals(clinicId).toArray(),
  async listByPatient(clinicId, patientId, moduleType) {
    const all = await db.patient_module_enrollments.where('patientId').equals(patientId).toArray();
    return all
      .filter((e) => e.clinicId === clinicId && e.moduleType === moduleType)
      .sort((a, b) => a.enrolledAt.localeCompare(b.enrolledAt));
  },
  async getActive(clinicId, patientId, moduleType) {
    const all = await this.listByPatient(clinicId, patientId, moduleType);
    return all.find((e) => e.status === 'active');
  },
  async listByClinic(clinicId, moduleType) {
    const all = await db.patient_module_enrollments.where('clinicId').equals(clinicId).toArray();
    return all.filter((e) => e.moduleType === moduleType);
  },
  put: (enrollment) => putWithOutbox('patient_module_enrollments', enrollment),
};

const admissions: AdmissionRepo = {
  get: (id) => db.admissions.get(id),
  async listByClinic(clinicId) {
    const all = await db.admissions.where('clinicId').equals(clinicId).toArray();
    return all.filter((a) => !a.deleted).sort((a, b) => b.admittedOn.localeCompare(a.admittedOn));
  },
  async listByPatient(clinicId, patientId) {
    const all = await db.admissions.where('patientId').equals(patientId).toArray();
    return all
      .filter((a) => a.clinicId === clinicId && !a.deleted)
      .sort((a, b) => b.admittedOn.localeCompare(a.admittedOn));
  },
  async listOpen(clinicId) {
    const all = await this.listByClinic(clinicId);
    return all.filter((a) => !a.dischargedOn);
  },
  put: (admission) => putWithOutbox('admissions', admission),
};

const patientAdvances: PatientAdvanceRepo = {
  get: (id) => db.patient_advances.get(id),
  listByClinic: (clinicId) => db.patient_advances.where('clinicId').equals(clinicId).toArray(),
  async listByPatient(clinicId, patientId) {
    const all = await db.patient_advances.where('patientId').equals(patientId).toArray();
    return all
      .filter((a) => a.clinicId === clinicId && !a.deleted)
      .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate));
  },
  async listByDate(clinicId, date) {
    const all = await db.patient_advances.where('clinicId').equals(clinicId).toArray();
    return all.filter((a) => !a.deleted && a.receivedDate?.slice(0, 10) === date);
  },
  put: (advance) => putWithOutbox('patient_advances', advance),
};

const feedbackRequests: FeedbackRequestRepo = {
  async getByVisitId(clinicId, visitId) {
    const all = await db.feedback_requests.where('visitId').equals(visitId).toArray();
    return all
      .filter((r) => r.clinicId === clinicId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  },
  listByClinic: (clinicId) => db.feedback_requests.where('clinicId').equals(clinicId).toArray(),
  putLocal: async (request) => {
    await db.feedback_requests.put(request);
  },
};

const feedbackResponses: FeedbackResponseRepo = {
  listByClinic: (clinicId) => db.feedback_responses.where('clinicId').equals(clinicId).toArray(),
};

const appointmentRequests: AppointmentRequestRepo = {
  listByClinic: (clinicId) => db.appointment_requests.where('clinicId').equals(clinicId).toArray(),
};

const appointments: AppointmentRepo = {
  // With any not-yet-sent visit links applied (see sync/pendingLinks.ts), so
  // every screen agrees an appointment whose visit was just saved is done.
  async listByClinic(clinicId) {
    const [rows, links] = await Promise.all([
      db.appointments.where('clinicId').equals(clinicId).toArray(),
      listPendingLinks(),
    ]);
    return withPendingLinks(rows, links);
  },
};

const clinicClosedDates: ClinicClosedDateRepo = {
  listByClinic: async (clinicId) =>
    (await db.clinic_closed_dates.where('clinicId').equals(clinicId).toArray()).filter(
      (row) => !row.removedAt
    ),
};

const shiftTemplates: ShiftTemplatesRepo = {
  async list(clinicId, includeInactive = false) {
    const all = await db.shift_templates.where('clinicId').equals(clinicId).toArray();
    return all
      .filter((t) => !t.removedAt && (includeInactive || t.active))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
};

const therapistShiftAssignments: TherapistShiftAssignmentsRepo = {
  listByClinic: (clinicId) => db.therapist_shift_assignments.where('clinicId').equals(clinicId).toArray(),
  listByTherapist: (therapistId) =>
    db.therapist_shift_assignments.where('therapistId').equals(therapistId).toArray(),
};

const therapistLeaveDays: TherapistLeaveDaysRepo = {
  async listByClinic(clinicId) {
    return (await db.therapist_leave_days.where('clinicId').equals(clinicId).toArray()).filter((d) => !d.deleted);
  },
};

const userSeenMarkers: UserSeenMarkersRepo = {
  get: (userId, clinicId, key) => db.user_seen_markers.get(seenMarkerId(userId, clinicId, key)),
  async markSeen(userId, clinicId, key, at = new Date().toISOString()) {
    const id = seenMarkerId(userId, clinicId, key);
    const existing = await db.user_seen_markers.get(id);
    if (existing && existing.seenAt >= at) return;
    const now = new Date().toISOString();
    const row: UserSeenMarker = {
      id,
      userId,
      clinicId,
      markerKey: key,
      seenAt: at,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await putWithOutbox('user_seen_markers', row);
  },
};

const userPushPreferences: UserPushPreferencesRepo = {
  listForUser: (userId, clinicId) =>
    db.user_push_preferences.where('clinicId').equals(clinicId).filter((p) => p.userId === userId).toArray(),
  async setEnabled(userId, clinicId, category, enabled) {
    const id = pushPreferenceId(userId, clinicId, category);
    const existing = await db.user_push_preferences.get(id);
    if (existing && existing.enabled === enabled) return;
    const now = new Date().toISOString();
    const row: UserPushPreference = {
      id,
      userId,
      clinicId,
      category,
      enabled,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await putWithOutbox('user_push_preferences', row);
  },
};

export const repos: Repos = {
  clinics,
  therapists,
  catalog,
  noReturnReasonCatalog,
  referringSourceCatalog,
  treatmentCatalog,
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
  therapistPayRules,
  therapistPayPayments,
  payMonths,
  consultationNotes,
  patientModuleEnrollments,
  patientAdvances,
  feedbackRequests,
  feedbackResponses,
  appointmentRequests,
  appointments,
  clinicClosedDates,
  shiftTemplates,
  therapistShiftAssignments,
  therapistLeaveDays,
  userSeenMarkers,
  userPushPreferences,
};

// Narrow re-exports used by the sync engine and UI helpers
export type {
  Clinic,
  Therapist,
  CatalogItem,
  NoReturnReasonItem,
  ReferringSourceItem,
  TreatmentItem,
  Patient,
  Visit,
  Invoice,
  InvoicePayment,
  Payment,
  Settlement,
  SettlementPayment,
  TherapistPayPayment,
  ConsultationNote,
};
