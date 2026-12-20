import { useState } from 'react';
import { filterChip, inputCls, linkChip, pillSmAccent, pillSmNeutral, pillSmPrimary, segOption, segTrack } from '@/components/ui';
import type { AppointmentRequest, EnquiryKind } from '@/domain/types';
import { ageClass, ageLabel, awaitingWants, isPastDay, type AgeClass } from '@/domain/awaiting';
import {
  KIND_LABEL,
  closeReasonLabel,
  contactLine,
  enquiriesForTab,
  enquiryKind,
  enquiryStage,
  followUpState,
  topicLabel,
  workOrder,
  type EnquiryTab,
} from '@/domain/enquiry';
import { phoneKey } from '@/domain/phoneDigits';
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

const TABS: { tab: EnquiryTab; label: string }[] = [
  { tab: 'open', label: 'Open' },
  { tab: 'booked', label: 'Booked' },
  { tab: 'closed', label: 'Closed' },
];

/** Booked and Closed are history: only the latest rows are listed in the card. */
const HISTORY_LIMIT = 20;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shortDay(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

const KIND_FILTER_LABEL = { all: 'All open', appointment: 'Appointment requests', general: 'General enquiries' } as const;

function matchesFilters(r: AppointmentRequest, kind: 'all' | EnquiryKind, query: string, countryCode?: string): boolean {
  if (kind !== 'all' && enquiryKind(r) !== kind) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (r.name.toLowerCase().includes(q)) return true;
  const digits = q.replace(/\D/g, '');
  return digits.length >= 3 && phoneKey(r.phone, countryCode).includes(phoneKey(digits, countryCode));
}

/** The day a row was closed, in the clinic's zone (the stamp is UTC, so slicing it gives the wrong day near midnight). */
function closedDay(closedAt: string, zone?: string): string {
  return new Date(closedAt).toLocaleDateString('en-CA', zone ? { timeZone: zone } : undefined);
}

/**
 * Enquiries: everyone who asked for an appointment or asked a question. One list with Open / Booked / Closed tabs, shared
 * by the Workspace card and the Schedule panel. Open rows lead with Book for an appointment request and with Contacted for
 * a general enquiry; every action is a pill. Closed rows show why and can be reopened (unless they were booked).
 */
export function EnquiriesList({
  requests,
  today,
  limit,
  therapistNameFor,
  sourceNameFor,
  onBook,
  onMessage,
  onContacted,
  onClose,
  onReopen,
  onHistory,
  onSeeAll,
  zone,
  countryCode,
  full = false,
  canMessage = () => true,
  bookedNoteFor,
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
  onContacted: (request: AppointmentRequest) => void;
  onClose: (request: AppointmentRequest) => void;
  onReopen: (request: AppointmentRequest) => void;
  /** Opens the contact history (shown on a row that has been contacted). */
  onHistory?: (request: AppointmentRequest) => void;
  onSeeAll: () => void;
  /** The clinic's time zone, for the closed date. */
  zone?: string;
  /** The clinic's phone country code, so a search by digits ignores the code and a leading 0. */
  countryCode?: string;
  /** The full page: kind filter, search by name or phone, and "Show 20 more" paging (no cap on the open list). */
  full?: boolean;
  /** False when this number belongs to a patient who asked not to be messaged. */
  canMessage?: (request: AppointmentRequest) => boolean;
  /** "Already booked for Fri, 6 Nov, 9:30 AM" when this person has an upcoming appointment. */
  bookedNoteFor?: (request: AppointmentRequest) => string | null;
  /** Clock for the age cues (epoch ms); tests inject it. */
  now?: number;
}) {
  const [tab, setTab] = useState<EnquiryTab>('open');
  const counts: Record<EnquiryTab, number> = {
    open: requests.filter((r) => r.status === 'pending').length,
    booked: requests.filter((r) => r.status === 'confirmed').length,
    closed: requests.filter((r) => r.status === 'declined').length,
  };
  const [kind, setKind] = useState<'all' | EnquiryKind>('all');
  const [query, setQuery] = useState('');
  const [extra, setExtra] = useState(0);
  const base = tab === 'open' ? workOrder(requests, today, now) : enquiriesForTab(requests, tab);
  const ordered = full ? base.filter((r) => matchesFilters(r, tab === 'open' ? kind : 'all', query, countryCode)) : base;
  const cap = full ? (tab === 'open' ? ordered.length : HISTORY_LIMIT + extra) : tab === 'open' ? limit : Math.min(limit, HISTORY_LIMIT);
  const shown = ordered.slice(0, cap);
  const kindCounts = {
    all: counts.open,
    appointment: requests.filter((r) => r.status === 'pending' && enquiryKind(r) === 'appointment').length,
    general: requests.filter((r) => r.status === 'pending' && enquiryKind(r) === 'general').length,
  };

  return (
    <div>
      <div className={`${segTrack} mb-2`} role="tablist" aria-label="Enquiries">
        {TABS.map(({ tab: value, label }) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value} className={segOption(tab === value)} onClick={() => { setTab(value); setExtra(0); }}>
            {label} <span className="font-num tabular-nums opacity-80">{counts[value]}</span>
          </button>
        ))}
      </div>
      {full && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {tab === 'open' &&
            (['all', 'appointment', 'general'] as const).map((value) => (
              <button key={value} type="button" className={filterChip(kind === value)} aria-pressed={kind === value} onClick={() => setKind(value)}>
                {KIND_FILTER_LABEL[value]} <span className="font-num tabular-nums opacity-80">{kindCounts[value]}</span>
              </button>
            ))}
          <input
            type="search"
            aria-label="Search enquiries by name or phone"
            placeholder="Search name or phone"
            className={`${inputCls} ml-auto w-full sm:w-64`}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setExtra(0); }}
          />
        </div>
      )}
      {ordered.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{tab === 'open' ? 'No open enquiries' : tab === 'booked' ? 'No booked enquiries' : 'No closed enquiries'}</p>
      ) : (
        <>
        {full && (
          <div
            aria-hidden="true"
            className="-mx-5 hidden gap-x-4 border-t border-[var(--border)] bg-[var(--paper)] px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)] md:grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_6.5rem_minmax(0,1.4fr)_auto]"
          >
            <span>Who</span>
            <span>Enquiry</span>
            <span>Received</span>
            <span>{tab === 'closed' ? 'Outcome' : 'Last contact'}</span>
            <span className="text-right">Actions</span>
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
              canMessage={canMessage(request)}
              onBook={onBook}
              onMessage={onMessage}
              onContacted={onContacted}
              onClose={onClose}
              onReopen={onReopen}
              onHistory={onHistory}
              grid={full}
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
  canMessage,
  onBook,
  onMessage,
  onContacted,
  onClose,
  onReopen,
  onHistory,
  grid = false,
}: {
  onHistory?: (request: AppointmentRequest) => void;
  grid?: boolean;
  request: AppointmentRequest;
  tab: EnquiryTab;
  today: string;
  now: number;
  zone?: string;
  therapist: string | null;
  source: string | null;
  bookedNote: string | null;
  canMessage: boolean;
  onBook: (request: AppointmentRequest) => void;
  onMessage: (request: AppointmentRequest) => void;
  onContacted: (request: AppointmentRequest) => void;
  onClose: (request: AppointmentRequest) => void;
  onReopen: (request: AppointmentRequest) => void;
}) {
  const general = enquiryKind(request) === 'general';
  const open = tab === 'open';
  const age = ageClass(request.createdAt, now);
  const past = isPastDay(request, today);
  const stage = enquiryStage(request);
  const last = contactLine(request, now);
  const followUp = followUpState(request, today);
  const topic = topicLabel(request.topic);
  const book = (
    <button
      key="book"
      type="button"
      className={general ? pillSmAccent : pillSmPrimary}
      aria-label={`Book ${request.name}`}
      onClick={() => onBook(request)}
    >
      Book
    </button>
  );
  const contacted = (
    <button
      key="contacted"
      type="button"
      className={general ? pillSmPrimary : pillSmNeutral}
      aria-label={`Contacted ${request.name}`}
      onClick={() => onContacted(request)}
    >
      Contacted
    </button>
  );
  const actionPills = (
    <>
      {open && (
        <span className="flex shrink-0 flex-wrap items-center gap-2">
          {general ? [contacted, book] : [book, contacted]}
          {canMessage && (
            <button type="button" className={pillSmAccent} aria-label={`WhatsApp ${request.name}`} onClick={() => onMessage(request)}>
              WhatsApp
            </button>
          )}
          {onHistory && stage === 'contacted' && (
            <button type="button" className={pillSmNeutral} aria-label={`Contact history ${request.name}`} onClick={() => onHistory(request)}>
              History
            </button>
          )}
          <button type="button" className={pillSmNeutral} aria-label={`Close ${request.name}`} onClick={() => onClose(request)}>
            Close
          </button>
        </span>
      )}
      {tab === 'closed' && !request.appointmentId && (
        <span className="flex shrink-0 items-center gap-2">
          <button type="button" className={pillSmNeutral} aria-label={`Reopen ${request.name}`} onClick={() => onReopen(request)}>
            Reopen
          </button>
        </span>
      )}
    </>
  );
  if (grid) {
    const stageChip = (
      <span
        data-stage={stage}
        className={
          stage === 'new'
            ? 'rounded-full bg-[var(--teal-light)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--teal-strong)]'
            : 'rounded-full bg-[var(--paper)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--muted)] ring-1 ring-[var(--border)]'
        }
      >
        {stage === 'new' ? 'New' : 'Contacted'}
      </span>
    );
    const kindChip = (
      <span className="rounded-full bg-[var(--paper)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--muted)] ring-1 ring-[var(--border)]">
        {KIND_LABEL[enquiryKind(request)]}
      </span>
    );
    return (
      <li
        className={`grid gap-x-4 gap-y-1.5 px-5 py-3 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_6.5rem_minmax(0,1.4fr)_auto] md:items-start ${open ? AGE_STRIPE[age] : ''}`.trim()}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="font-display text-sm font-medium text-[var(--ink)]">{request.name}</div>
          <a href={`tel:${request.phone}`} className={linkChip}>
            {request.phone}
          </a>
          <div className="flex flex-wrap items-center gap-1">
            {source && <span className="text-xs text-[var(--muted)]">Source: {source}</span>}
            <OnlineTag request={request} />
          </div>
        </div>
        <div className="min-w-0 space-y-0.5 text-xs text-[var(--muted)]">
          <div>{kindChip}</div>
          <div>
            {general ? (
              topic ?? 'General enquiry'
            ) : (
              <>
                <span className={open && past ? 'font-medium text-[var(--amber-strong)]' : undefined}>{awaitingWants(request, today)}</span>
                {therapist ? `, with ${therapist}` : ''}
              </>
            )}
          </div>
          {request.notes && <div className="text-[var(--ink)]">{request.notes}</div>}
          {open && bookedNote && <div className="font-medium text-[var(--teal-strong)]">{bookedNote}</div>}
        </div>
        <div>
          <span data-age={open ? age : 'normal'} className={open ? AGE_CHIP[age] : AGE_CHIP.normal}>
            {ageLabel(request.createdAt, now)}
          </span>
        </div>
        <div className="min-w-0 space-y-0.5 text-xs text-[var(--muted)]">
          {open && <div>{stageChip}</div>}
          {open && last && (
            <div>
              {last}
              {request.lastContactNote && <span className="text-[var(--ink)]"> · {request.lastContactNote}</span>}
            </div>
          )}
          {open && followUp && (
            <div className={followUp === 'upcoming' ? undefined : 'font-medium text-[var(--amber-strong)]'}>
              {followUp === 'overdue' ? 'Follow-up overdue' : followUp === 'today' ? 'Follow up today' : 'Follow up'} ({shortDay(request.followUpOn!)})
            </div>
          )}
          {tab === 'closed' && (
            <div>
              <span className={request.closedReason === 'lapsed' ? 'font-medium text-[var(--amber-strong)]' : 'font-medium text-[var(--ink)]'}>
                {closeReasonLabel(request.closedReason)}
              </span>
              {request.closedNote && <span className="text-[var(--ink)]"> · {request.closedNote}</span>}
              {request.closedAt && ` · ${shortDay(closedDay(request.closedAt, zone))}`}
            </div>
          )}
        </div>
        <div className="md:justify-self-end">{actionPills}</div>
      </li>
    );
  }
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2.5 ${open ? AGE_STRIPE[age] : ''}`.trim()}>
      <span className="min-w-0 flex-1 basis-48">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-sm font-medium text-[var(--ink)]">{request.name}</span>
          {general && (
            <span className="rounded-full bg-[var(--paper)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--muted)] ring-1 ring-[var(--border)]">
              {KIND_LABEL.general}
            </span>
          )}
          <OnlineTag request={request} />
          {open && (
            <span
              data-stage={stage}
              className={
                stage === 'new'
                  ? 'rounded-full bg-[var(--teal-light)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--teal-strong)]'
                  : 'rounded-full bg-[var(--paper)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--muted)] ring-1 ring-[var(--border)]'
              }
            >
              {stage === 'new' ? 'New' : 'Contacted'}
            </span>
          )}
          <span data-age={open ? age : 'normal'} className={open ? AGE_CHIP[age] : AGE_CHIP.normal}>
            {ageLabel(request.createdAt, now)}
          </span>
          <a href={`tel:${request.phone}`} className={linkChip}>
            {request.phone}
          </a>
        </span>
        <span className="block text-xs text-[var(--muted)]">
          {general ? (
            topic ?? 'General enquiry'
          ) : (
            <>
              <span className={open && past ? 'font-medium text-[var(--amber-strong)]' : undefined}>{awaitingWants(request, today)}</span>
              {therapist ? `, with ${therapist}` : ''}
            </>
          )}
          {request.notes && <span className="text-[var(--ink)]"> · {request.notes}</span>}
        </span>
        {source && <span className="block text-xs text-[var(--muted)]">Source: {source}</span>}
        {open && last && (
          <span className="block text-xs text-[var(--muted)]">
            Last contact: {last}
            {request.lastContactNote && <span className="text-[var(--ink)]"> · {request.lastContactNote}</span>}
          </span>
        )}
        {open && followUp && (
          <span className={`block text-xs ${followUp === 'upcoming' ? 'text-[var(--muted)]' : 'font-medium text-[var(--amber-strong)]'}`}>
            {followUp === 'overdue' ? 'Follow-up overdue' : followUp === 'today' ? 'Follow up today' : 'Follow up'} ({shortDay(request.followUpOn!)})
          </span>
        )}
        {tab === 'closed' && (
          <span className="block text-xs text-[var(--muted)]">
            <span className={request.closedReason === 'lapsed' ? 'font-medium text-[var(--amber-strong)]' : 'font-medium text-[var(--ink)]'}>
              {closeReasonLabel(request.closedReason)}
            </span>
            {request.closedNote && <span className="text-[var(--ink)]"> · {request.closedNote}</span>}
            {request.closedAt && ` · ${shortDay(closedDay(request.closedAt, zone))}`}
          </span>
        )}
        {open && bookedNote && <span className="block text-xs font-medium text-[var(--teal-strong)]">{bookedNote}</span>}
      </span>
      {actionPills}
    </li>
  );
}
