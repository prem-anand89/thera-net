import { therapistPayService } from '@/services';
import { clinicCurrencyCode } from '@/domain/clinicRegion';
import { payRegisterCsv } from '@/domain/payRegister';
import { downloadFile } from '@/lib/pdfShare';
import type { Clinic } from '@/domain/types';

/**
 * Downloads one month's pay register as CSV for the accountant: a locked month reads its saved figures, an open month is
 * worked out now and marked "Open (provisional)" in the file. Returns whether the month was locked.
 */
export async function downloadPayRegister(clinic: Clinic, year: number, month: number): Promise<boolean> {
  const [status, rows] = await Promise.all([therapistPayService.monthStatus(clinic.id, year, month), therapistPayService.earnings(clinic.id, year, month)]);
  const locked = status?.status === 'locked';
  const csv = payRegisterCsv({
    year,
    month,
    currency: clinicCurrencyCode(clinic),
    locked,
    rows: rows.map((r) => ({
      name: r.name,
      planText: r.planText ?? null,
      visits: r.visits,
      netRevenuePaise: r.netRevenuePaise ?? null,
      earningsPaise: r.totalPaise + r.deductionsPaise,
      deductionsPaise: r.deductionsPaise,
      netPayPaise: r.totalPaise,
      paidPaise: r.paidPaise,
      duePaise: r.duePaise,
    })),
  });
  downloadFile(new File([csv], `pay-register-${year}-${String(month).padStart(2, '0')}.csv`, { type: 'text/csv' }));
  return locked;
}
