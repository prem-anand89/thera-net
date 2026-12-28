import type { Paise } from './money';

/**
 * The one rule for the revenue figure on Numbers › Trends (tile, trend chart, month table and printed review).
 * The clinic as a whole is shown what it billed; a therapist's own view keeps their after-tax figure with shared
 * packages attributed (`netPostTaxPaise`).
 */
type Scope = { clinicWide: boolean; therapistId?: string | null };

export function trendsRevenuePaise(
  report: { total: { billPaise: Paise }; rows: { therapistId: string; netPostTaxPaise: Paise }[] },
  { clinicWide, therapistId }: Scope
): Paise {
  if (clinicWide) return report.total.billPaise;
  return report.rows.find((r) => r.therapistId === therapistId)?.netPostTaxPaise ?? 0;
}

export function trendsRevenueLabel(args: { clinicWide: boolean; partnerSplit: boolean; ownLabel: string }): string {
  if (args.clinicWide) return 'Billed';
  return args.partnerSplit ? `Post-Tax ${args.ownLabel}` : 'Revenue';
}
