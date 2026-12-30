import { visitDuePaise } from '@/domain/paymentState';
import type { Paise } from '@/domain/money';
import type { UUID } from '@/domain/types';
import type { TodayVisitRow } from '@/services/dashboardService';

/**
 * What the counter needs to take a payment, and nothing clinical: no
 * condition, treatments, notes or note state (the To collect section is
 * shown to front desk, who don't see clinical detail).
 */
export interface ToCollectRow {
  visitId: UUID;
  patientId: UUID;
  patientName: string;
  /** The patient's registration number; shown as "Patient ID". */
  mrno: string;
  therapistName: string;
  billPaise: Paise;
  collectedPaise: Paise;
  /** The part of `collectedPaise` the partner collected. */
  partnerCollectedPaise: Paise;
  duePaise: Paise;
  /** "Will pay next Monday": about the money, never clinical. */
  paymentNote?: string | null;
  invoiceId: UUID | null;
}

/**
 * Today's outpatient visits that still owe money, as minimal rows.
 * Outpatient = location 'clinic' or none (older rows); ward and home visits
 * are collected elsewhere. A visit the partner fully collected owes nothing
 * (its collected amount covers the bill), while a partial partner payment
 * keeps the remainder on the list. Built from whole-clinic rows, so the
 * Workspace therapist filter never hides someone else's dues.
 */
export function buildToCollect(rows: readonly TodayVisitRow[]): ToCollectRow[] {
  const out: ToCollectRow[] = [];
  for (const row of rows) {
    if (row.location != null && row.location !== 'clinic') continue;
    const duePaise = visitDuePaise(row.paymentState, row.billPaise, row.collectedPaise);
    if (duePaise <= 0) continue;
    out.push({
      visitId: row.visitId,
      patientId: row.patientId,
      patientName: row.patientName,
      mrno: row.mrno,
      therapistName: row.therapistName,
      billPaise: row.billPaise,
      collectedPaise: row.collectedPaise,
      partnerCollectedPaise: row.partnerCollectedPaise ?? 0,
      duePaise,
      paymentNote: row.paymentNote?.trim() || null,
      invoiceId: row.invoiceId,
    });
  }
  return out;
}
