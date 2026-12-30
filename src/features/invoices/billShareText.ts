import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount, type Paise } from '@/domain/money';

/** The WhatsApp text that goes in place of the PDF. While something is due it says what was paid and what is left. */
export function billShareText(input: {
  invoiceNo: string;
  patientName: string;
  clinicName: string;
  totalPaise: Paise;
  /** Left out while payments load, and for a void bill. */
  ledger?: { paidPaise: Paise; balancePaise: Paise };
  today: string;
}): string {
  const { invoiceNo, patientName, clinicName, totalPaise, ledger, today } = input;
  const balance =
    ledger && ledger.balancePaise > 0
      ? ` Paid ${formatAmount(ledger.paidPaise)}, balance due ${formatAmount(ledger.balancePaise)} as on ${formatDateDMY(today)}.`
      : '';
  return `Bill ${invoiceNo} for ${patientName} — ${formatAmount(totalPaise)}.${balance} From ${clinicName}.`;
}
