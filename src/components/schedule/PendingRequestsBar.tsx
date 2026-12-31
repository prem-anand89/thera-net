import { linkChip, pillSmAccent, pillSmPrimary } from '@/components/ui';
import { followUpState } from '@/domain/enquiry';
import type { AppointmentRequest, UUID } from '@/domain/types';
import { EnquiryStatusChip } from './EnquiryStatusChip';
import { requestWants, timeAgo, WaitlistTag } from './RequestsInbox';

/** The request staff should look at first: the one wanted soonest (no date = last), then the one waiting longest. */
export function mostUrgentRequest(requests: AppointmentRequest[]): AppointmentRequest | null {
  const sorted = [...requests].sort((a, b) => {
    const da = a.preferredDate ?? '9999-12-31';
    const db = b.preferredDate ?? '9999-12-31';
    return da.localeCompare(db) || a.createdAt.localeCompare(b.createdAt);
  });
  return sorted[0] ?? null;
}

/**
 * The bar above the calendar: always there while a booking request waits, whatever day is on screen, so whoever
 * is at the desk can answer it straight away instead of finding it in the side list. Shows the most urgent one with
 * Update / Book / Show on calendar; any others are one tap away. Someone with a reminder for a later day is left out
 * until then, so answering "No answer" moves the bar on; they stay in the side list.
 */
export function PendingRequestsBar({
  requests,
  therapistNameFor,
  onConfirm,
  onUpdate,
  onFocus,
  onSeeAll,
  today,
}: {
  requests: AppointmentRequest[];
  therapistNameFor: (id: UUID | null) => string | null;
  onConfirm: (request: AppointmentRequest) => void;
  onUpdate: (request: AppointmentRequest) => void;
  onFocus: (request: AppointmentRequest) => void;
  onSeeAll: () => void;
  /** ISO date of today in the clinic's zone. */
  today: string;
}) {
  const waiting = requests.filter((r) => followUpState(r, today) !== 'upcoming');
  const request = mostUrgentRequest(waiting);
  if (!request) return null;
  const therapist = therapistNameFor(request.preferredTherapistId);
  const others = waiting.length - 1;
  return (
    <div
      role="region"
      aria-label="Enquiries"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-[var(--amber)]/30 bg-[var(--amber-light)] px-3 py-2 text-sm text-[var(--ink)]"
    >
      <span className="min-w-0">
        <strong className="font-medium">{request.name}</strong> asked for {requestWants(request)}
        {therapist ? ` · ${therapist}` : ''}
        <span className="text-xs text-[var(--muted)]"> · {timeAgo(request.createdAt)}</span> <WaitlistTag request={request} /> <EnquiryStatusChip request={request} today={today} />
        {others > 0 && (
          <button type="button" className={`ml-2 ${linkChip}`} onClick={onSeeAll}>
            +{others} more
          </button>
        )}
      </span>
      <span className="flex items-center gap-2">
        <button type="button" className={pillSmAccent} onClick={() => onUpdate(request)}>
          Update
        </button>
        <button type="button" className={pillSmPrimary} onClick={() => onConfirm(request)}>
          Book
        </button>
        <button type="button" className={linkChip} onClick={() => onFocus(request)}>
          Show on calendar
        </button>
      </span>
    </div>
  );
}
