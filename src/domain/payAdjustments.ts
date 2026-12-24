import type { Paise } from './money';
import type { UUID } from './types';
import type { EarningsLine } from './therapistPay';
import type { LeavePart } from './leave';

/**
 * Bonuses, reimbursements and deductions against a therapist's month (plan 2026-12-11, step 3). The first two add
 * to the pay; the rest come off it. The net pay formula lives here and in `therapistEarnings`: the earnings lines
 * plus the earning adjustments, minus the deductions. A locked month stores the result; nothing recomputes it.
 */
export type PayAdjustmentKind = 'bonus' | 'reimbursement' | 'advance_recovery' | 'professional_tax' | 'tds' | 'loss_of_pay' | 'other_deduction';

export const ADJUSTMENT_LABELS: Record<PayAdjustmentKind, string> = {
  bonus: 'Bonus',
  reimbursement: 'Reimbursement',
  advance_recovery: 'Advance recovery',
  professional_tax: 'Professional tax',
  tds: 'TDS',
  loss_of_pay: 'Loss of pay',
  other_deduction: 'Other deduction',
};

export const ADJUSTMENT_KINDS = Object.keys(ADJUSTMENT_LABELS) as PayAdjustmentKind[];

/** India-only kinds (FEATURES_AND_SCHEMA §0e): outside GST-India "TDS" reads "Tax withheld" and professional tax is not offered. */
export function adjustmentLabel(kind: PayAdjustmentKind, india: boolean): string {
  if (!india && kind === 'tds') return 'Tax withheld';
  return ADJUSTMENT_LABELS[kind];
}
export function adjustmentKindsFor(india: boolean): PayAdjustmentKind[] {
  return india ? ADJUSTMENT_KINDS : ADJUSTMENT_KINDS.filter((k) => k !== 'professional_tax');
}
export const isEarningKind = (k: PayAdjustmentKind) => k === 'bonus' || k === 'reimbursement';

/** One day (or half) a loss-of-pay deduction stands for. */
export interface LossDay {
  date: string;
  part: LeavePart;
  why: 'unpaid' | 'absent';
}

export interface PayAdjustment {
  id: UUID;
  clinicId: UUID;
  therapistId: UUID;
  year: number;
  month: number;
  kind: PayAdjustmentKind;
  amountPaise: Paise;
  note: string | null;
  /** Loss of pay only: the days it stands for (the server refuses a day already deducted). None when typed by hand. */
  days?: LossDay[] | null;
  deleted: boolean;
  updatedAt: string;
  createdBy?: UUID | null;
  updatedBy?: UUID | null;
}

/** An adjustment as copied into a locked snapshot (the server copies it). */
export interface AdjustmentLine {
  id?: UUID;
  kind: PayAdjustmentKind;
  amountPaise: Paise;
  note: string | null;
}

export interface PayTotals {
  earningsPaise: Paise;
  deductionsPaise: Paise;
  netPaise: Paise;
}

/** Earnings lines plus the month's adjustments: total earnings, total deductions and net pay. */
export function payTotals(lines: Pick<EarningsLine, 'amountPaise'>[], adjustments: Pick<AdjustmentLine, 'kind' | 'amountPaise'>[]): PayTotals {
  const base = lines.reduce((s, l) => s + l.amountPaise, 0);
  const added = adjustments.filter((a) => isEarningKind(a.kind)).reduce((s, a) => s + a.amountPaise, 0);
  const deductionsPaise = adjustments.filter((a) => !isEarningKind(a.kind)).reduce((s, a) => s + a.amountPaise, 0) as Paise;
  const earningsPaise = (base + added) as Paise;
  return { earningsPaise, deductionsPaise, netPaise: (earningsPaise - deductionsPaise) as Paise };
}

/** One locked month, as stored. */
export interface PayMonthStatus {
  year: number;
  month: number;
  status: 'locked' | 'open';
  lockedAt: string | null;
  lockedBy?: UUID | null;
  unlockedAt: string | null;
  unlockReason: string | null;
}

export interface PayMonthLine {
  therapistId: UUID;
  therapistName: string;
  planText: string | null;
  visitCounts: Record<string, unknown>;
  earnings: EarningsLine[];
  adjustments: AdjustmentLine[];
  totalEarningsPaise: Paise;
  totalDeductionsPaise: Paise;
  netPayPaise: Paise;
}

/** One locked month of the signed-in therapist's own pay, as `list_my_pay` returns it. Payments are live; notes are not sent. */
export interface MyPayMonth {
  year: number;
  month: number;
  line: PayMonthLine;
  payments: { id: string; amountPaise: Paise; paidDate: string | null; method: PayMethod | null; reference: string | null }[];
}

/** Where a therapist's payslip request for a locked month stands ('none' = not asked yet). */
export type PayslipStatus = 'none' | 'pending' | 'issued' | 'declined';

/** One of the signed-in therapist's locked months with its request status (`list_my_payslips`). */
export interface MyPayslipMonth {
  year: number;
  month: number;
  status: PayslipStatus;
  declineNote: string | null;
  /** When the month was locked again after the slip was issued (its figures may have changed); else null. */
  revisedAt: string | null;
}

/** A pending request in the admin's inbox (`list_payslip_requests`). */
export interface PayslipRequest {
  id: string;
  therapistId: string;
  therapistName: string;
  year: number;
  month: number;
  requestedAt: string;
}

/** What the app sends to `lock_pay_month` for one therapist: the earnings only; the server adds the rest. */
export interface LockLineInput {
  therapistId: UUID;
  name: string;
  planText: string | null;
  visitCounts: Record<string, unknown>;
  earnings: EarningsLine[];
}

/** A lock works from this device's visits, so the device must be fully synced and recently pulled. */
export const LOCK_MAX_SYNC_AGE_MS = 10 * 60 * 1000;

/** Why the month cannot be locked right now, or null when it can. */
export function lockBlockedReason(s: { online?: boolean; pending?: number; lastSuccessAt?: number }, now: number): string | null {
  if (s.online === false) return 'Locking needs a connection.';
  if ((s.pending ?? 0) > 0) return `This device has ${s.pending} change${s.pending === 1 ? '' : 's'} not yet synced. Let it finish syncing, then lock.`;
  if (s.lastSuccessAt === undefined || now - s.lastSuccessAt > LOCK_MAX_SYNC_AGE_MS) return 'This device has not synced in the last few minutes. Sync first, so the figures are current, then lock.';
  return null;
}

import type { PayMethod } from './types';
/** Payment methods offered for a pay payment; UPI is India-only (FEATURES_AND_SCHEMA §0e). */
export const PAY_METHOD_LABELS: Record<PayMethod, string> = { cash: 'Cash', bank: 'Bank transfer', upi: 'UPI', cheque: 'Cheque', other: 'Other' };
export const payMethodsFor = (india: boolean): PayMethod[] => (india ? ['bank', 'upi', 'cash', 'cheque', 'other'] : ['bank', 'cash', 'cheque', 'other']);
