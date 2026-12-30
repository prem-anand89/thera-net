import { enquiryStatus } from '@/domain/enquiry';
import type { AppointmentRequest } from '@/domain/types';

const TONE: Record<ReturnType<typeof enquiryStatus>['tone'], string> = {
  new: 'bg-[var(--teal-light)] text-[var(--teal-strong)]',
  quiet: 'bg-[var(--paper)] text-[var(--muted)] ring-1 ring-[var(--border)]',
  due: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  overdue: 'bg-[var(--rust-light)] text-[var(--rust-text)]',
};

/** What to do next with an open enquiry (New, Call again 29 Dec, Call today…): the same chip wherever it is listed. */
export function EnquiryStatusChip({ request, today }: { request: AppointmentRequest; today: string }) {
  const status = enquiryStatus(request, today);
  return (
    <span data-status={status.tone} className={`inline-block whitespace-nowrap rounded-full px-1.5 text-[11px] font-semibold leading-4 ${TONE[status.tone]}`}>
      {status.label}
    </span>
  );
}
