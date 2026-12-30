import type { InvoicePayment, PatientAdvance, Payment, PaymentChange, PaymentMethod, UUID, Visit } from '@/domain/types';
import type { Paise } from '@/domain/money';
import { departmentOf } from '@/domain/departments';
import { getSupabase } from '@/lib/supabase';
import { db } from '@/lib/db';
import { rowToDomain } from '@/repositories/rowMapping';

/** How long a change waits for this device's own unsent work to go first. */
const SYNC_WAIT_MS = 8000;

export interface VisitOwing {
  visit: Visit;
  patientName: string;
  mrno: string;
  duePaise: Paise;
}

type Rows = Record<string, unknown>[];
interface ChangeResult { removed: UUID[]; payments: Rows; advances: Rows; invoices: Rows }

/**
 * Putting a payment right. Everything here happens on the server in one step (admin and front desk only, always with a
 * reason, the old entry kept in `payment_changes`), so it needs a connection. The answer is stored on this device at once.
 */
async function call(fn: string, args: Record<string, unknown>): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) throw new Error('Supabase is not configured');
  if (!navigator.onLine) throw new Error('Changing a payment needs a connection. Reconnect and try again.');
  // A payment taken on this device a moment ago may not have been sent yet: the server can only change what it has.
  await Promise.race([
    import('@/sync/engine').then(({ syncEngine }) => syncEngine.syncAndWait()).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, SYNC_WAIT_MS)),
  ]);
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  const r = data as ChangeResult;
  await db.transaction('rw', db.payments, db.patient_advances, db.invoice_payments, async () => {
    await db.payments.bulkDelete(r.removed);
    await db.payments.bulkPut(r.payments.map((x) => rowToDomain<Payment>(x)));
    await db.patient_advances.bulkPut(r.advances.map((x) => rowToDomain<PatientAdvance>(x)));
    await db.invoice_payments.bulkPut(r.invoices.map((x) => rowToDomain<InvoicePayment>(x)));
  });
}

interface Seen { ids: UUID[]; amountPaise: Paise }
export interface MoneyDetails { amountPaise: Paise; method: PaymentMethod; date: string; notes: string }

export const paymentChangeService = {
  correct: (requestId: UUID, seen: Seen, to: MoneyDetails, reason: string) =>
    call('correct_payment', {
      p_request: requestId, p_ids: seen.ids, p_seen_paise: seen.amountPaise, p_amount_paise: to.amountPaise,
      p_method: to.method, p_received_date: to.date, p_notes: to.notes, p_reason: reason,
    }),

  move: (requestId: UUID, seen: Seen, visitId: UUID, reason: string) =>
    call('move_payment', { p_request: requestId, p_id: seen.ids[0], p_seen_paise: seen.amountPaise, p_visit: visitId, p_reason: reason }),

  /** Also takes out a refund that did not happen (`amountPaise` is then negative, as the refund's own row is). */
  remove: (requestId: UUID, seen: Seen, reason: string) =>
    call('remove_payment', { p_request: requestId, p_ids: seen.ids, p_seen_paise: seen.amountPaise, p_reason: reason }),

  refund: (requestId: UUID, seen: Seen, back: MoneyDetails, reason: string) =>
    call('refund_payment', {
      p_request: requestId, p_ids: seen.ids, p_seen_paise: seen.amountPaise, p_amount_paise: back.amountPaise,
      p_method: back.method, p_refund_date: back.date, p_notes: back.notes, p_reason: reason,
    }),

  changeAdvance: (requestId: UUID, advance: Pick<PatientAdvance, 'id' | 'amountPaise'>, action: 'correct' | 'remove' | 'refund', to: MoneyDetails | null, reason: string) =>
    call('change_advance', {
      p_request: requestId, p_advance: advance.id, p_seen_paise: advance.amountPaise, p_action: action,
      p_amount_paise: to?.amountPaise ?? null, p_method: to?.method ?? null, p_date: to?.date ?? null, p_notes: to?.notes ?? null, p_reason: reason,
    }),

  /** What was changed on these visits' payments (moved here included), or on a patient's advances; newest first. */
  async history(of: { visitIds: UUID[] } | { patientId: UUID }): Promise<PaymentChange[]> {
    const supabase = getSupabase();
    if (!supabase || ('visitIds' in of && of.visitIds.length === 0)) return [];
    const q = supabase.from('payment_changes').select('id, payment_id, advance_id, visit_id, kind, before, after, reason, by_name, at, request_id');
    const { data, error } = await ('patientId' in of
      ? q.eq('patient_id', of.patientId).not('advance_id', 'is', null)
      : q.or([`visit_id.in.(${of.visitIds.join(',')})`, ...of.visitIds.map((id) => `after->>visitId.eq.${id}`)].join(','))
    ).order('at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((r) => rowToDomain<PaymentChange>(r as Record<string, unknown>));
  },

  /** Visits that still owe at least this much, the patient's own first: where a payment could have belonged. */
  async visitsOwing(clinicId: UUID, amountPaise: Paise, exceptVisitId: UUID, patientId: UUID): Promise<VisitOwing[]> {
    const [visits, payments, patients] = await Promise.all([
      db.visits.where('clinicId').equals(clinicId).filter((v) => !v.deleted && v.actualBillPaise >= amountPaise).toArray(),
      db.payments.where('clinicId').equals(clinicId).toArray(),
      db.patients.where('clinicId').equals(clinicId).toArray(),
    ]);
    const paid = new Map<UUID, Paise>();
    for (const p of payments) paid.set(p.visitId, (paid.get(p.visitId) ?? 0) + p.amountPaise);
    const patientById = new Map(patients.map((p) => [p.id, p]));
    return visits
      // An inpatient session is billed with the stay, never by itself.
      .filter((v) => v.id !== exceptVisitId && (departmentOf(v) !== 'ward' || v.invoiceId))
      .map((visit) => ({
        visit,
        patientName: patientById.get(visit.patientId)?.name ?? 'Unknown',
        mrno: patientById.get(visit.patientId)?.mrno ?? '',
        duePaise: visit.actualBillPaise - (paid.get(visit.id) ?? 0),
      }))
      .filter((o) => o.duePaise >= amountPaise)
      .sort((a, b) =>
        Number(b.visit.patientId === patientId) - Number(a.visit.patientId === patientId) || b.visit.visitDate.localeCompare(a.visit.visitDate));
  },
};
