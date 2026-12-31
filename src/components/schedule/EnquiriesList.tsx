import { Fragment, useState } from 'react';
import { inputCls, KebabMenu, linkChip, menuItem, Pill, pillSmAccent, pillSmNeutral, pillSmPrimary, segOption, segTrack } from '@/components/ui';
import type { AppointmentRequest } from '@/domain/types';
import { ageLabel, awaitingWants, isPastDay, type AgeClass } from '@/domain/awaiting';
import {
  KIND_LABEL,
  closeReasonLabel,
  contactLine,
  enquiriesForTab,
  enquiryKind,
  enquiryStage,
  enquiryStatus,
  matchesEnquirySearch,
  modeLabel,
  primaryAction,
  rowUrgency,
  shortDay,
  topicLabel,
  workOrder,
  type EnquiryTab,
} from '@/domain/enquiry';
import { telHref } from '@/lib/pdfShare';
import { IconPhone } from '@/components/StatIcons';
import { useMediaQuery } from '@/components/useMediaQuery';
import { EnquiryStatusChip } from './EnquiryStatusChip';
import { OnlineTag, WaitlistTag } from './RequestsInbox';

/** The age chip: quiet text when fresh, amber over 24 h, rust over 3 days. */
const AGE_CHIP: Record<AgeClass, string> = {
  normal: 'text-xs text-[var(--muted)]',
  amber: 'rounded-full bg-[var(--amber-light)] px-1.5 text-[11px] font-medium leading-4 text-[var(--amber-strong)]',
  rust: 'rounded-full bg-[var(--rust-light)] px-1.5 text-[11px] font-medium leading-4 text-[var(--rust-text)]',
};

/** Left stripe on a row nobody has dealt with in time, or whose call is due (an inset shadow, so the row does not shift). */
const AGE_STRIPE: Record<AgeClass, string> = {
  normal: '',
  amber: 'shadow-[inset_4px_0_0_var(--amber)]',
  rust: 'shadow-[inset_4px_0_0_var(--rust)]',
};

const TABS: { tab: EnquiryTab; label: string }[] = [
  { tab: 'open', label: 'Open' },
  { tab: 'booked', label: 'Booked' },
  { tab: 'closed', label: 'Closed' },
];

/** Booked and Closed are history: only the latest rows are listed in the card. */
const HISTORY_LIMIT = 20;

/** The full page's Open tab in the order it is worked: due follow-ups, then new ones, then those with a later date. */
const GROUPS = ['Follow-up due', 'New enquiries', 'Scheduled follow-ups', 'No follow-up date'];
function openGroup(r: AppointmentRequest, today: string): number {
  if (r.followUpOn) return r.followUpOn <= today ? 0 : 2;
  return enquiryStage(r) === 'new' ? 1 : 3;
}

/** The columns from iPad up, in the style of the Appointments table: fixed Contact and Action columns, Action at the right edge. */
const TABLE_COLS =
  'tab:items-center tab:gap-x-3 tab:gap-y-0 tab:grid-cols-[minmax(7rem,1fr)_minmax(0,1.3fr)_5rem_minmax(0,1.3fr)_5.25rem_4rem] desktop:grid-cols-[minmax(8rem,1fr)_minmax(0,1.6fr)_6.5rem_minmax(0,1.5fr)_8.5rem_8rem]';

/** Call and WhatsApp look the same here as in the Appointments table. */
const contactPill = 'relative whitespace-nowrap rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium pointer-coarse:before:absolute pointer-coarse:before:-inset-x-0.5 pointer-coarse:before:-inset-y-2 pointer-coarse:before:content-[\'\']';

/** The day a row was closed, in the clinic's zone (the stamp is UTC, so slicing it gives the wrong day near midnight). */
function closedDay(closedAt: string, zone?: string): string {
  return new Date(closedAt).toLocaleDateString('en-CA', zone ? { timeZone: zone } : undefined);
}

/**
 * Enquiries: everyone who asked for an appointment or asked a question. One list with Open / Booked / Closed tabs, shared
 * by the Workspace card, the full page and the Schedule panel. An open row has Call, WhatsApp, Update (what happened) and Book;
 * the filled one is Book for an appointment request and Update for a general enquiry. Closed rows show why and can be
 * reopened (unless they were booked). `table` spreads each row into columns from iPad up; phones, the narrow Schedule
 * panel and the Workspace card on a computer show `EnquiryCard`s.
 */
export function EnquiriesList({
  requests,
  today,
  limit,
  therapistNameFor,
  sourceNameFor,
  onBook,
  onMessage,
  onUpdate,
  onReopen,
  onHistory,
  onSeeAll,
  zone,
  countryCode,
  full = false,
  table = full,
  canMessage = () => true,
  bookedNoteFor,
  appointmentLabelFor,
  now = Date.now(),
}: {
  /** Every request, whatever its status: the tabs sort them. */
  requests: AppointmentRequest[];
  /** ISO date of today, to tell entries whose day has passed and follow-ups that are due. */
  today: string;
  /** How many open rows to show before "See all". */
  limit: number;
  therapistNameFor: (id: string | null) => string | null;
  /** The Referral source name for a row's `referringSourceId`. */
  sourceNameFor: (id: string | null | undefined) => string | null;
  onBook: (request: AppointmentRequest) => void;
  onMessage: (request: AppointmentRequest) => void;
  /** Opens "What happened?": a call, a reminder, booking or closing. */
  onUpdate: (request: AppointmentRequest) => void;
  onReopen: (request: AppointmentRequest) => void;
  /** Opens the contact history (Booked and Closed rows; an open row shows it inside Update). */
  onHistory?: (request: AppointmentRequest) => void;
  onSeeAll: () => void;
  /** The clinic's time zone, for the closed date. */
  zone?: string;
  /** The clinic's phone country code, so a search by digits ignores the code and a leading 0. */
  countryCode?: string;
  /** The full page: filters, search, and "Show 20 more" paging (no cap on the open list). */
  full?: boolean;
  /** Columns from iPad up. On for the full page; the Workspace card turns it on where it has the page's full width. */
  table?: boolean;
  /** False when this number belongs to a patient who asked not to be messaged. */
  canMessage?: (request: AppointmentRequest) => boolean;
  /** "Already booked for Fri, 6 Nov, 9:30 AM" when this person has an upcoming appointment. */
  bookedNoteFor?: (request: AppointmentRequest) => string | null;
  /** "Appointment Fri, 6 Nov, 9:30 am" for a booked row. */
  appointmentLabelFor?: (request: AppointmentRequest) => string | null;
  /** Clock for the age cues (epoch ms); tests inject it. */
  now?: number;
}) {
  const phone = useMediaQuery('(max-width: 743px)');
  const Row = table && !phone ? EnquiryRow : EnquiryCard;
  const [tab, setTab] = useState<EnquiryTab>('open');
  const counts: Record<EnquiryTab, number> = {
    open: requests.filter((r) => r.status === 'pending').length,
    booked: requests.filter((r) => r.status === 'confirmed').length,
    closed: requests.filter((r) => r.status === 'declined').length,
  };
  const [query, setQuery] = useState('');
  const [extra, setExtra] = useState(0);
  const groupOf = (r: AppointmentRequest) => openGroup(r, today);
  const worked = workOrder(requests, today, now);
  const base = tab !== 'open' ? enquiriesForTab(requests, tab) : full ? [...worked].sort((a, b) => groupOf(a) - groupOf(b)) : worked;
  const ordered = full
    ? base.filter((r) => matchesEnquirySearch(r, query, sourceNameFor(r.referringSourceId), countryCode))
    : base;
  const cap = full ? (tab === 'open' ? ordered.length : HISTORY_LIMIT + extra) : tab === 'open' ? limit : Math.min(limit, HISTORY_LIMIT);
  const shown = ordered.slice(0, cap);
  const narrowed = full && query.trim() !== '';

  return (
    <div>
      <div className={`${segTrack} mb-2`} role="tablist" aria-label="Enquiries">
        {TABS.map(({ tab: value, label }) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={`${segOption(tab === value)} pointer-coarse:min-h-9`} onClick={() => { setTab(value); setExtra(0); }}>
            {label} <span className="ml-1 font-num tabular-nums opacity-80">{counts[value]}</span>
          </button>
        ))}
      </div>
      {full && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            type="search"
            aria-label="Search enquiries"
            placeholder="Search name, phone or notes"
            className={`${inputCls} ml-auto w-full sm:w-64`}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setExtra(0); }}
          />
        </div>
      )}
      {ordered.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{narrowed ? 'Nothing matches' : tab === 'open' ? 'No open enquiries' : tab === 'booked' ? 'No booked enquiries' : 'No closed enquiries'}</p>
      ) : (
        <>
        {table && (
          <div
            aria-hidden="true"
            className={`-mx-5 hidden border-t border-[var(--border)] bg-[var(--paper)] px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)] tab:grid ${TABLE_COLS}`}
          >
            <span>Name</span>
            <span>Asked for</span>
            <span>Received</span>
            <span>{tab === 'open' ? 'Status' : tab === 'booked' ? 'Appointment' : 'Outcome'}</span>
            <span>Contact</span>
            <span className="text-right">Action</span>
          </div>
        )}
        <ul className="-mx-4 divide-y sm:-mx-5 divide-[var(--border)] border-y border-[var(--border)]" aria-label={`${TABS.find((t) => t.tab === tab)!.label} enquiries`}>
          {shown.map((request, i) => (
            <Fragment key={request.id}>
            {full && tab === 'open' && (i === 0 || groupOf(shown[i - 1]) !== groupOf(request)) && (
              <li className="flex items-center justify-between bg-[var(--paper)] px-4 py-1.5 text-xs font-semibold text-[var(--ink)] sm:px-5">
                <span>{GROUPS[groupOf(request)]}</span>
                <span className="font-num font-medium tabular-nums text-[var(--muted)]">{shown.filter((r) => groupOf(r) === groupOf(request)).length}</span>
              </li>
            )}
            <Row
              request={request}
              tab={tab}
              today={today}
              now={now}
              zone={zone}
              therapist={therapistNameFor(request.preferredTherapistId)}
              source={sourceNameFor(request.referringSourceId)}
              bookedNote={bookedNoteFor?.(request) ?? null}
              appointmentLabel={appointmentLabelFor?.(request) ?? null}
              canMessage={canMessage(request)}
              onBook={onBook}
              onMessage={onMessage}
              onUpdate={onUpdate}
              onReopen={onReopen}
              onHistory={onHistory}
            />
            </Fragment>
          ))}
          {ordered.length > shown.length && (
            <li className="px-4 py-2 sm:px-5">
              {tab === 'open' ? (
                <button type="button" className={linkChip} onClick={onSeeAll}>
                  See all {ordered.length} open enquiries
                </button>
              ) : (
                full ? (
                  <button type="button" className={linkChip} onClick={() => setExtra((n) => n + HISTORY_LIMIT)}>
                    Show {Math.min(HISTORY_LIMIT, ordered.length - shown.length)} more ({ordered.length - shown.length} left)
                  </button>
                ) : (
                  <span className="text-xs text-[var(--muted)]">Showing the latest {shown.length} of {ordered.length}</span>
                )
              )}
            </li>
          )}
        </ul>
        </>
      )}
    </div>
  );
}

interface RowProps {
  request: AppointmentRequest;
  tab: EnquiryTab;
  today: string;
  now: number;
  zone?: string;
  therapist: string | null;
  source: string | null;
  bookedNote: string | null;
  appointmentLabel: string | null;
  canMessage: boolean;
  onBook: (request: AppointmentRequest) => void;
  onMessage: (request: AppointmentRequest) => void;
  onUpdate: (request: AppointmentRequest) => void;
  onReopen: (request: AppointmentRequest) => void;
  onHistory?: (request: AppointmentRequest) => void;
}

/** "Appointment, Fri, 6 Nov, with Asha", "Question about fees": the one line that says why they got in touch. */
function wantsText(request: AppointmentRequest, today: string): string {
  if (enquiryKind(request) === 'general') {
    const topic = topicLabel(request.topic);
    return topic ? `Question about ${topic.toLowerCase()}` : KIND_LABEL.general;
  }
  const wants = awaitingWants(request, today);
  return request.preferredDate || request.preferredTimeText ? wants : `Appointment, ${wants.toLowerCase()}`;
}

/**
 * One enquiry where there is no room for columns: who and since when, what they want, a quiet line of notes, then the
 * number to call, WhatsApp and the one thing to do next. The other actions are under the ⋮.
 */
function EnquiryCard({ request, tab, today, now, zone, therapist, bookedNote, appointmentLabel, canMessage, onBook, onMessage, onUpdate, onReopen, onHistory }: RowProps) {
  const open = tab === 'open';
  const status = enquiryStatus(request, today);
  const age: AgeClass = open && status.tone === 'new' ? rowUrgency(request, today, now) : 'normal';
  const lead = primaryAction(request);
  const quiet = [request.notes, open ? contactLine(request, now) : null, open ? request.lastContactNote : null].filter(Boolean).join(' · ');
  const others = [
    ...(open ? [lead === 'book' ? { label: 'Update', act: onUpdate } : { label: 'Book', act: onBook }] : []),
    ...(!open && onHistory && enquiryStage(request) === 'contacted' ? [{ label: 'Contact history', act: onHistory }] : []),
  ];
  const ended = [request.closedAt && shortDay(closedDay(request.closedAt, zone)), request.closedNote].filter(Boolean).join(' · ');
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex min-h-7 items-center gap-2">
        <span className="min-w-0 break-words font-display text-sm font-semibold text-[var(--ink)]">{request.name}</span>
        <OnlineTag request={request} />
        <WaitlistTag request={request} />
        <span className="ml-auto shrink-0">
          {!open || status.tone === 'new' ? (
            <span data-age={age} className={age === 'normal' ? 'text-xs text-[var(--muted)]' : `text-xs font-medium ${age === 'rust' ? 'text-[var(--rust-text)]' : 'text-[var(--amber-strong)]'}`}>
              {age === 'normal' ? '' : 'Waiting '}
              {age === 'normal' ? ageLabel(request.createdAt, now) : ageLabel(request.createdAt, now).replace(/ ago$/, '')}
            </span>
          ) : (
            <Pill tone={status.tone === 'overdue' ? 'rust' : status.tone === 'due' ? 'amber' : 'slate'}>{status.label}</Pill>
          )}
        </span>
        {others.length > 0 && (
          <span className="-my-1.5 -mr-3 shrink-0">
            <KebabMenu ariaLabel={`More for ${request.name}`}>
              {(close) =>
                others.map(({ label, act }) => (
                  <button
                    key={label}
                    type="button"
                    className={menuItem}
                    onClick={() => {
                      close();
                      act(request);
                    }}
                  >
                    {label}
                  </button>
                ))
              }
            </KebabMenu>
          </span>
        )}
      </div>
      <p className={`mt-0.5 break-words text-sm ${open && isPastDay(request, today) ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>
        {wantsText(request, today)}
        {therapist && enquiryKind(request) !== 'general' ? `, with ${therapist}` : ''}
      </p>
      {quiet && <p className="mt-0.5 break-words text-xs text-[var(--muted)]">{quiet}</p>}
      {open && bookedNote && <p className="mt-0.5 text-xs font-medium text-[var(--teal-strong)]">{bookedNote}</p>}
      {tab === 'booked' && <p className="mt-0.5 text-sm text-[var(--ink)]">{appointmentLabel ?? 'Booked'}</p>}
      {tab === 'closed' && (
        <p className="mt-0.5 text-xs text-[var(--muted)]">
          <span className={request.closedReason === 'lapsed' ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}>{closeReasonLabel(request.closedReason)}</span>
          {ended && ` · ${ended}`}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <a
          href={telHref(request.phone)}
          onClick={open ? () => onUpdate(request) : undefined}
          aria-label={`Call ${request.name}`}
          className={`${contactPill} inline-flex items-center gap-1 text-[var(--teal)] hover:border-[var(--teal)]`}
        >
          <IconPhone className="h-3.5 w-3.5" />
          <span className="font-num tabular-nums">{request.phone}</span>
        </a>
        {open && canMessage && (
          <button type="button" aria-label={`WhatsApp ${request.name}`} className={`${contactPill} text-[var(--moss)] hover:border-[var(--moss)]`} onClick={() => onMessage(request)}>
            WhatsApp
          </button>
        )}
        {open && (
          <button
            type="button"
            className={`${pillSmPrimary} ml-auto`}
            aria-label={`${lead === 'book' ? 'Book' : 'Update'} ${request.name}`}
            onClick={() => (lead === 'book' ? onBook : onUpdate)(request)}
          >
            {lead === 'book' ? 'Book' : 'Update'}
          </button>
        )}
        {tab === 'closed' && !request.appointmentId && (
          <button type="button" className={`${pillSmAccent} ml-auto`} aria-label={`Reopen ${request.name}`} onClick={() => onReopen(request)}>
            Reopen
          </button>
        )}
      </div>
    </li>
  );
}

function EnquiryRow({ request, tab, today, now, zone, therapist, source, bookedNote, appointmentLabel, canMessage, onBook, onMessage, onUpdate, onReopen, onHistory }: RowProps) {
  const general = enquiryKind(request) === 'general';
  const open = tab === 'open';
  const contacted = enquiryStage(request) === 'contacted';
  const urgency = open ? rowUrgency(request, today, now) : 'normal';
  // Once there is a reminder or a contact, the status chip carries the colour and the age goes quiet.
  const age: AgeClass = enquiryStatus(request, today).tone === 'new' ? urgency : 'normal';
  const last = contactLine(request, now);
  const lead = primaryAction(request);
  const muted = 'text-xs text-[var(--muted)]';

  return (
    <li className={`grid px-4 py-2.5 sm:px-5 ${TABLE_COLS} ${AGE_STRIPE[urgency]}`}>
      <div className="min-w-0">
        <div className="break-words font-display text-sm font-medium text-[var(--ink)]">{request.name}</div>
        <div className={`font-num tabular-nums ${muted}`}>{request.phone}</div>
      </div>

      <div className="min-w-0 text-sm text-[var(--ink)]">
        <div>
          <span className={open && !general && isPastDay(request, today) ? 'font-medium text-[var(--amber-strong)]' : undefined}>{wantsText(request, today)}</span>
          {!general && therapist ? `, with ${therapist}` : ''} <WaitlistTag request={request} />
        </div>
        {request.notes && <div className={`break-words ${muted}`}>{request.notes}</div>}
        {open && bookedNote && <div className="text-xs font-medium text-[var(--teal-strong)]">{bookedNote}</div>}
      </div>

      <div className="min-w-0 text-xs">
        <span data-age={age} className={`whitespace-nowrap ${AGE_CHIP[age]}`}>
          {ageLabel(request.createdAt, now)}
        </span>
        <div className={`break-words ${muted}`}>
          {[source, modeLabel(request.contactMode)].filter(Boolean).join(', ') || <OnlineTag request={request} />}
        </div>
      </div>

      <div className="flex min-w-0 flex-col items-start gap-y-0.5">
        {open && (
          <>
            <EnquiryStatusChip request={request} today={today} />
            <span className={`break-words ${muted}`}>{last ? [last, request.lastContactNote].filter(Boolean).join(' · ') : contacted ? '' : 'Not contacted yet'}</span>
          </>
        )}
        {tab === 'booked' && <span className="text-sm text-[var(--ink)]">{appointmentLabel ?? 'Booked'}</span>}
        {tab === 'closed' && (
          <>
            <span className={`text-sm ${request.closedReason === 'lapsed' ? 'text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}>{closeReasonLabel(request.closedReason)}</span>
            <span className={`break-words ${muted}`}>
              {[request.closedAt && shortDay(closedDay(request.closedAt, zone)), request.closedNote].filter(Boolean).join(' · ')}
            </span>
          </>
        )}
      </div>

      <div className="min-w-0 flex flex-wrap items-center gap-1.5 self-center">
        <a href={telHref(request.phone)} onClick={open ? () => onUpdate(request) : undefined} aria-label={`Call ${request.name}`} className={`${contactPill} text-[var(--teal)] hover:border-[var(--teal)]`}>
          Call
        </a>
        {open && canMessage && (
          <button type="button" aria-label={`WhatsApp ${request.name}`} className={`${contactPill} text-[var(--moss)] hover:border-[var(--moss)]`} onClick={() => onMessage(request)}>
            WhatsApp
          </button>
        )}
      </div>

      <div className="min-w-0 flex flex-wrap items-center justify-end gap-1.5 self-center">
        {open && (
          <>
            <button type="button" className={lead === 'update' ? pillSmPrimary : pillSmAccent} aria-label={`Update ${request.name}`} onClick={() => onUpdate(request)}>
              Update
            </button>
            <button type="button" className={lead === 'book' ? pillSmPrimary : pillSmAccent} aria-label={`Book ${request.name}`} onClick={() => onBook(request)}>
              Book
            </button>
          </>
        )}
        {!open && onHistory && contacted && (
          <button type="button" className={pillSmNeutral} aria-label={`Contact history ${request.name}`} onClick={() => onHistory(request)}>
            History
          </button>
        )}
        {tab === 'closed' && !request.appointmentId && (
          <button type="button" className={pillSmAccent} aria-label={`Reopen ${request.name}`} onClick={() => onReopen(request)}>
            Reopen
          </button>
        )}
      </div>
    </li>
  );
}
