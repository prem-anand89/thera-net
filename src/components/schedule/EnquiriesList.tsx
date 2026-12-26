import { useState } from 'react';
import { filterChip, inputCls, linkChip, pillSmAccent, pillSmNeutral, pillSmPrimary, segOption, segTrack } from '@/components/ui';
import type { AppointmentRequest, EnquiryKind } from '@/domain/types';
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
  needsAttention,
  primaryAction,
  rowUrgency,
  shortDay,
  topicLabel,
  workOrder,
  type EnquiryTab,
} from '@/domain/enquiry';
import { OnlineTag } from './RequestsInbox';

/** The age chip: quiet text when fresh, amber over 24 h, rust over 3 days. */
const AGE_CHIP: Record<AgeClass, string> = {
  normal: 'text-xs text-[var(--muted)]',
  amber: 'rounded-full bg-[var(--amber-light)] px-1.5 text-[11px] font-medium leading-4 text-[var(--amber-strong)]',
  rust: 'rounded-full bg-[var(--rust-light)] px-1.5 text-[11px] font-medium leading-4 text-[var(--rust)]',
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

const STATUS_CHIP: Record<ReturnType<typeof enquiryStatus>['tone'], string> = {
  new: 'bg-[var(--teal-light)] text-[var(--teal-strong)]',
  quiet: 'bg-[var(--paper)] text-[var(--muted)] ring-1 ring-[var(--border)]',
  due: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
  overdue: 'bg-[var(--rust-light)] text-[var(--rust)]',
};

type OpenFilter = 'all' | 'attention' | EnquiryKind;
const OPEN_FILTERS: { value: OpenFilter; label: string }[] = [
  { value: 'all', label: 'All open' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'appointment', label: 'Appointment requests' },
  { value: 'general', label: 'General enquiries' },
];

/** The columns from iPad up. The actions column has a fixed width so every row and the headings line up. */
const TABLE_COLS =
  'tab:gap-x-4 tab:grid-cols-[minmax(8.5rem,1.3fr)_minmax(0,1.4fr)_5rem_minmax(0,1.2fr)_8.25rem] desktop:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_6rem_minmax(0,1.4fr)_14.5rem]';

/** The day a row was closed, in the clinic's zone (the stamp is UTC, so slicing it gives the wrong day near midnight). */
function closedDay(closedAt: string, zone?: string): string {
  return new Date(closedAt).toLocaleDateString('en-CA', zone ? { timeZone: zone } : undefined);
}

/**
 * Enquiries: everyone who asked for an appointment or asked a question. One list with Open / Booked / Closed tabs, shared
 * by the Workspace card, the full page and the Schedule panel. An open row has Update (what happened), Book and WhatsApp;
 * the filled one is Book for an appointment request and Update for a general enquiry. Closed rows show why and can be
 * reopened (unless they were booked). `table` spreads each row into columns from iPad up; phones and the narrow Schedule
 * panel stack the same parts.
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
  /** Opens the contact history (shown on a row that has been contacted, on every tab). */
  onHistory?: (request: AppointmentRequest) => void;
  onSeeAll: () => void;
  /** The clinic's time zone, for the closed date. */
  zone?: string;
  /** The clinic's phone country code, so a search by digits ignores the code and a leading 0. */
  countryCode?: string;
  /** The full page: filters, search, and "Show 20 more" paging (no cap on the open list). */
  full?: boolean;
  /** Columns from iPad up. On for the full page; the Workspace card turns it on too. */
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
  const [tab, setTab] = useState<EnquiryTab>('open');
  const counts: Record<EnquiryTab, number> = {
    open: requests.filter((r) => r.status === 'pending').length,
    booked: requests.filter((r) => r.status === 'confirmed').length,
    closed: requests.filter((r) => r.status === 'declined').length,
  };
  const [filter, setFilter] = useState<OpenFilter>('all');
  const [query, setQuery] = useState('');
  const [extra, setExtra] = useState(0);
  const inFilter = (r: AppointmentRequest, value: OpenFilter) =>
    value === 'all' || (value === 'attention' ? needsAttention(r, today, now) : enquiryKind(r) === value);
  const base = tab === 'open' ? workOrder(requests, today, now) : enquiriesForTab(requests, tab);
  const ordered = full
    ? base.filter((r) => (tab !== 'open' || inFilter(r, filter)) && matchesEnquirySearch(r, query, sourceNameFor(r.referringSourceId), countryCode))
    : base;
  const cap = full ? (tab === 'open' ? ordered.length : HISTORY_LIMIT + extra) : tab === 'open' ? limit : Math.min(limit, HISTORY_LIMIT);
  const shown = ordered.slice(0, cap);
  const openCount = (value: OpenFilter) => requests.filter((r) => r.status === 'pending' && inFilter(r, value)).length;
  const narrowed = full && (query.trim() !== '' || (tab === 'open' && filter !== 'all'));

  return (
    <div>
      <div className={`${segTrack} mb-2`} role="tablist" aria-label="Enquiries">
        {TABS.map(({ tab: value, label }) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={segOption(tab === value)} onClick={() => { setTab(value); setExtra(0); }}>
            {label} <span className="ml-1 font-num tabular-nums opacity-80">{counts[value]}</span>
          </button>
        ))}
      </div>
      {full && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {tab === 'open' &&
            OPEN_FILTERS.map(({ value, label }) => (
              <button key={value} type="button" className={filterChip(filter === value)} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                {label} <span className="font-num tabular-nums opacity-80">{openCount(value)}</span>
              </button>
            ))}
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
            <span>Who</span>
            <span>Asked for</span>
            <span>Received</span>
            <span>{tab === 'open' ? 'Last contact' : 'Outcome'}</span>
            <span>Actions</span>
          </div>
        )}
        <ul className="-mx-5 divide-y divide-[var(--border)] border-y border-[var(--border)]" aria-label={`${TABS.find((t) => t.tab === tab)!.label} enquiries`}>
          {shown.map((request) => (
            <EnquiryRow
              key={request.id}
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
              table={table}
            />
          ))}
          {ordered.length > shown.length && (
            <li className="px-5 py-2">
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

function EnquiryRow({
  request,
  tab,
  today,
  now,
  zone,
  therapist,
  source,
  bookedNote,
  appointmentLabel,
  canMessage,
  onBook,
  onMessage,
  onUpdate,
  onReopen,
  onHistory,
  table,
}: {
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
  table: boolean;
}) {
  const general = enquiryKind(request) === 'general';
  const open = tab === 'open';
  const contacted = enquiryStage(request) === 'contacted';
  const status = enquiryStatus(request, today);
  const urgency = open ? rowUrgency(request, today, now) : 'normal';
  // Once there is a reminder or a contact, the status chip carries the colour and the age goes quiet.
  const age: AgeClass = status.tone === 'new' ? urgency : 'normal';
  const last = contactLine(request, now);
  const topic = topicLabel(request.topic);
  const lead = primaryAction(request);
  const history = onHistory && contacted && (
    <button type="button" className={pillSmNeutral} aria-label={`Contact history ${request.name}`} onClick={() => onHistory(request)}>
      History
    </button>
  );
  const quiet = 'text-xs text-[var(--muted)]';
  /** A part that takes the full width when stacked and one column in the table. */
  const cell = (order: string) => `min-w-0 col-span-2 ${order} ${table ? 'tab:order-none tab:col-span-1' : ''}`;

  return (
    <li
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 px-5 py-3 ${table ? TABLE_COLS : ''} ${AGE_STRIPE[urgency]}`}
    >
      <div className={`order-1 min-w-0 space-y-1 ${table ? 'tab:order-none' : ''}`}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-display text-sm font-medium text-[var(--ink)]">{request.name}</span>
          {open && (
            <span data-status={status.tone} className={`whitespace-nowrap rounded-full px-1.5 text-[11px] font-semibold leading-4 ${STATUS_CHIP[status.tone]}`}>
              {status.label}
            </span>
          )}
          <OnlineTag request={request} />
        </div>
        <a href={`tel:${request.phone}`} className={`${linkChip} whitespace-nowrap`}>
          {request.phone}
        </a>
        {source && <div className={quiet}>Source: {source}</div>}
      </div>

      <div className={`${cell('order-3')} space-y-0.5 pt-0.5 ${quiet}`}>
        <div>
          {general ? (
            <>
              <span className="whitespace-nowrap rounded-full bg-[var(--paper)] px-1.5 text-[11px] font-semibold leading-4 text-[var(--muted)] ring-1 ring-[var(--border)]">
                {KIND_LABEL.general}
              </span>
              {topic && <span className="ml-1.5">{topic}</span>}
            </>
          ) : (
            <>
              <span className={open && isPastDay(request, today) ? 'font-medium text-[var(--amber-strong)]' : undefined}>{awaitingWants(request, today)}</span>
              {therapist ? `, with ${therapist}` : ''}
            </>
          )}
        </div>
        {request.notes && <div className="break-words text-[var(--ink)]">{request.notes}</div>}
        {open && bookedNote && <div className="font-medium text-[var(--teal-strong)]">{bookedNote}</div>}
      </div>

      <div className={`order-2 pt-0.5 text-xs leading-4 ${table ? 'tab:order-none' : ''}`}>
        <span data-age={age} className={`whitespace-nowrap ${AGE_CHIP[age]}`}>
          {ageLabel(request.createdAt, now)}
        </span>
      </div>

      {open && !last && !contacted ? (
        // The New chip already says this when stacked; the table column should not look empty.
        table && <div className={`hidden pt-0.5 tab:block ${quiet}`}>Not contacted yet</div>
      ) : (
        <div className={`${cell('order-4')} space-y-1 pt-0.5 ${quiet}`}>
          {open && last && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                <span className={table ? 'tab:hidden' : undefined}>Last contact: </span>
                {last}
              </span>
              {history}
            </div>
          )}
          {open && request.lastContactNote && <div className="break-words text-[var(--ink)]">{request.lastContactNote}</div>}
          {tab === 'booked' && <div className="font-medium text-[var(--ink)]">{appointmentLabel ?? 'Booked'}</div>}
          {tab === 'closed' && (
            <div>
              <span className={request.closedReason === 'lapsed' ? 'font-medium text-[var(--amber-strong)]' : 'font-medium text-[var(--ink)]'}>
                {closeReasonLabel(request.closedReason)}
              </span>
              {request.closedNote && <span className="text-[var(--ink)]"> · {request.closedNote}</span>}
              {request.closedAt && ` · ${shortDay(closedDay(request.closedAt, zone))}`}
            </div>
          )}
          {!(open && last) && history && <div>{history}</div>}
        </div>
      )}

      <div className={`${cell('order-5')} flex flex-wrap items-center gap-2`}>
        {open && (
          <>
            <button type="button" className={lead === 'update' ? pillSmPrimary : pillSmAccent} aria-label={`Update ${request.name}`} onClick={() => onUpdate(request)}>
              Update
            </button>
            <button type="button" className={lead === 'book' ? pillSmPrimary : pillSmAccent} aria-label={`Book ${request.name}`} onClick={() => onBook(request)}>
              Book
            </button>
            {canMessage && (
              <button type="button" className={pillSmNeutral} aria-label={`WhatsApp ${request.name}`} onClick={() => onMessage(request)}>
                WhatsApp
              </button>
            )}
          </>
        )}
        {tab === 'closed' && !request.appointmentId && (
          <button type="button" className={pillSmNeutral} aria-label={`Reopen ${request.name}`} onClick={() => onReopen(request)}>
            Reopen
          </button>
        )}
      </div>
    </li>
  );
}
