import type { Clinic } from './types';

/** What a clinic's bills say about refunds (`clinics.refund_policy`). Printing only: who may record a refund is separate. */
export type RefundPolicy = 'none' | 'allowed' | 'no_line';

export const REFUND_POLICY_OPTIONS: readonly { value: RefundPolicy; label: string }[] = [
  { value: 'none', label: 'No refunds' },
  { value: 'allowed', label: 'Refunds allowed' },
  { value: 'no_line', label: 'Print nothing about refunds' },
];

const LINES: Record<RefundPolicy, string | null> = {
  none: 'All payments are final and non-refundable.',
  allowed: "Refunds are given at the clinic's discretion.",
  no_line: null,
};

/** The refund line a bill prints, or null for none. A clinic that never chose keeps the original line. */
export function refundLine(clinic: Pick<Clinic, 'refundPolicy'>): string | null {
  return LINES[clinic.refundPolicy ?? 'none'] ?? null;
}
