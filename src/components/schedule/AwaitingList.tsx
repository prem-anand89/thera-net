import { pillSmPrimary, pillSmAccent, pillSmNeutral } from '@/components/ui';
import type { AppointmentRequest } from '@/domain/types';
import { ageClass, ageLabel, awaitingOrder, awaitingWants, isPastDay, type AgeClass } from '@/domain/awaiting';
import { OnlineTag } from './RequestsInbox';

/** The age chip: quiet text when fresh, amber over 24 h, rust over 3 days. */
const AGE_CHIP: Record<AgeClass, string> = {
  normal: 'text-xs text-[var(--muted)]',
  amber: 'rounded-full bg-[var(--amber-light)] px-1.5 text-[11px] font-medium leading-4 text-[var(--amber-strong)]',
  rust: 'rounded-full bg-[var(--rust-light)] px-1.5 text-[11px] font-medium leading-4 text-[var(--rust)]',
};

/** Left stripe on a row that has waited too long (an inset shadow, so the row does not shift). */
const AGE_STRIPE: Record<AgeClass, string> = {
  normal: '',
  amber: 'shadow-[inset_4px_0_0_var(--amber)]',
  rust: 'shadow-[inset_4px_0_0_var(--rust)]',
};

/**
 * Workspace → Enquiries (was Awaiting): everyone who asked for an appointment and has no time yet, public requests and
 * staff entries in one list. Book opens the usual booking sheet with their details; WhatsApp sends the "we've noted
 * your request" message (it never promises a time); Close removes them after a confirm.
 */
export function AwaitingList({
  requests,
  today,
  limit,
  therapistNameFor,
  onBook,
  onMessage,
  onClose,
  onSeeAll,
  canMessage = () => true,
  bookedNoteFor,
  now = Date.now(),
}: {
  requests: AppointmentRequest[];
  /** ISO date of today, to tell entries whose day has passed. */
  today: string;
  limit: number;
  therapistNameFor: (id: string | null) => string | null;
  onBook: (request: AppointmentRequest) => void;
  onMessage: (request: AppointmentRequest) => void;
  onClose: (request: AppointmentRequest) => void;
  onSeeAll: () => void;
  /** False when this number belongs to a patient who asked not to be messaged. */
  canMessage?: (request: AppointmentRequest) => boolean;
  /** "Already booked for Fri, 6 Nov, 9:30 AM" when this person has an upcoming appointment. */
  bookedNoteFor?: (request: AppointmentRequest) => string | null;
  /** Clock for the age cues (epoch ms); tests inject it. */
  now?: number;
}) {
  const ordered = awaitingOrder(requests, today);
  const shown = ordered.slice(0, limit);
  return (
    <ul className="-mx-5 divide-y divide-[var(--border)] border-y border-[var(--border)]">
      {shown.map((request) => {
        const therapist = therapistNameFor(request.preferredTherapistId);
        const past = isPastDay(request, today);
        const age = ageClass(request.createdAt, now);
        return (
          <li key={request.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2.5 ${AGE_STRIPE[age]}`.trim()}>
            <span className="min-w-0 flex-1 basis-48">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-display text-sm font-medium text-[var(--ink)]">{request.name}</span>
                <OnlineTag request={request} />
                <span data-age={age} className={AGE_CHIP[age]}>{ageLabel(request.createdAt, now)}</span>
                <a href={`tel:${request.phone}`} className="py-0.5 text-xs text-[var(--teal)] hover:underline">
                  {request.phone}
                </a>
              </span>
              <span className="block text-xs text-[var(--muted)]">
                <span className={past ? 'font-medium text-[var(--amber-strong)]' : undefined}>{awaitingWants(request, today)}</span>
                {therapist ? `, with ${therapist}` : ''}
                {request.notes && <span className="text-[var(--ink)]"> · {request.notes}</span>}
              </span>
              {bookedNoteFor?.(request) && <span className="block text-xs font-medium text-[var(--teal-strong)]">{bookedNoteFor(request)}</span>}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className={pillSmPrimary}
                aria-label={`Book ${request.name}`}
                onClick={() => onBook(request)}
              >
                Book
              </button>
              {canMessage(request) && (
              <button
                type="button"
                className={pillSmAccent}
                aria-label={`WhatsApp ${request.name}`}
                onClick={() => onMessage(request)}
              >
                WhatsApp
              </button>
              )}
              <button
                type="button"
                className={pillSmNeutral}
                aria-label={`Close ${request.name}`}
                onClick={() => onClose(request)}
              >
                Close
              </button>
            </span>
          </li>
        );
      })}
      {ordered.length > shown.length && (
        <li className="px-5 py-2">
          <button type="button" className="text-xs font-medium text-[var(--teal)] hover:underline" onClick={onSeeAll}>
            See all {ordered.length} open enquiries
          </button>
        </li>
      )}
    </ul>
  );
}
