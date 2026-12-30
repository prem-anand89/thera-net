import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Field, SheetDialog, btnPrimary, btnSecondary, filterChip, inputCls, linkChip, pillSmNeutral } from '@/components/ui';
import { bookingService, repos } from '@/services';
import { notify } from '@/lib/notify';
import { toFriendlyMessage } from '@/lib/errors';
import { awaitingWants } from '@/domain/awaiting';
import { telHref } from '@/lib/pdfShare';
import { CLOSE_REASONS, CONTACT_RESULT_LABEL, KIND_LABEL, contactLine, isAppointmentRequest, reopenFollowUp, shortDay, topicLabel } from '@/domain/enquiry';
import { addDays } from '@/domain/schedule';
import type { TimeOfDay } from '@/domain/waitlistMatch';
import type { AppointmentRequest, EnquiryCloseReason, ReferringSourceItem, UUID } from '@/domain/types';

/** The clinic's Referral sources (Settings → General): all of them for names on rows, the active ones for the Source dropdown. */
export function useReferralSources(clinicId: UUID): { all: ReferringSourceItem[]; active: ReferringSourceItem[]; nameFor: (id: string | null | undefined) => string | null } {
  const all = useLiveQuery(() => repos.referringSourceCatalog.list(clinicId, true), [clinicId]);
  return useMemo(() => {
    const list = all ?? [];
    const byId = new Map(list.map((s) => [s.id, s.name]));
    return { all: list, active: list.filter((s) => s.active), nameFor: (id) => (id ? byId.get(id) ?? null : null) };
  }, [all]);
}

type UpdateOutcome = 'spoke' | 'no_reply' | 'wants_to_book' | 'not_going_ahead';

const OUTCOMES: { value: UpdateOutcome; label: string; hint: string }[] = [
  { value: 'spoke', label: 'Spoke, call again', hint: 'Still deciding' },
  { value: 'no_reply', label: 'No reply', hint: 'Try again later' },
  { value: 'wants_to_book', label: 'Wants to book', hint: 'Opens the booking screen' },
  { value: 'not_going_ahead', label: 'Not going ahead', hint: 'Closes the enquiry' },
];

type Reminder = 'tomorrow' | 'three_days' | 'week' | 'date' | 'none';

const REMINDERS: { value: Reminder; label: string; days?: number }[] = [
  { value: 'tomorrow', label: 'Tomorrow', days: 1 },
  { value: 'three_days', label: 'In 3 days', days: 3 },
  { value: 'week', label: 'In a week', days: 7 },
  { value: 'date', label: 'Pick a date' },
  { value: 'none', label: 'No reminder' },
];

const SAVE_LABEL: Record<UpdateOutcome, string> = {
  spoke: 'Save',
  no_reply: 'Save',
  wants_to_book: 'Save and book',
  not_going_ahead: 'Close enquiry',
};

/** For a question, the usual end is that it was answered, so the closing choice says that. */
const QUESTION_CLOSE = { label: 'Nothing more needed', hint: 'Answered, or not going ahead' };

/**
 * "Update": what happened with this person? One sheet for every outcome of a call. Spoke and No reply need a reminder
 * choice ("No reminder" is one), so nobody is dropped by leaving a box empty; an existing later reminder is offered
 * again rather than wiped. After No reply it offers a WhatsApp (its own tap, because browsers block a window opened
 * after a save). Wants to book saves the call, then opens booking. Not going ahead asks why and closes it.
 * Online only.
 */
export function UpdateEnquirySheet({
  request,
  today,
  zone,
  onClose,
  onBook,
  onClosed,
  onMessage,
  bookedNote = null,
}: {
  request: AppointmentRequest;
  today: string;
  /** The clinic's time zone, for the times in the earlier contacts. */
  zone?: string;
  onClose: () => void;
  /** Called after the contact is saved, for Wants to book. */
  onBook: (request: AppointmentRequest) => void;
  /** Called after the enquiry is closed, for Not going ahead. */
  onClosed: (request: AppointmentRequest) => void;
  /** "Already booked for …" when this person has an upcoming appointment, so nobody books them twice from here. */
  bookedNote?: string | null;
  /** Opens the "we tried to call you" WhatsApp. Omit when this person must not be messaged. */
  onMessage?: (request: AppointmentRequest) => void;
}) {
  const current = request.followUpOn && request.followUpOn > today ? request.followUpOn : null;
  const [outcome, setOutcome] = useState<UpdateOutcome | null>(null);
  const [pickedReminder, setPickedReminder] = useState<Reminder | null>(null);
  const [date, setDate] = useState(current ?? '');
  const question = !isAppointmentRequest(request);
  const [reason, setReason] = useState<Exclude<EnquiryCloseReason, 'lapsed'> | null>(question ? 'information_only' : null);
  const [showHistory, setShowHistory] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** No reply is saved and the WhatsApp is on offer. */
  const [missedCallSaved, setMissedCallSaved] = useState(false);

  const asksReminder = outcome === 'spoke' || outcome === 'no_reply';
  // Until staff choose: No reply means try tomorrow; Spoke keeps the reminder already set, if there is one.
  const reminder = pickedReminder ?? (outcome === 'no_reply' ? 'tomorrow' : outcome === 'spoke' && current ? 'date' : null);
  const wants = question ? topicLabel(request.topic) ?? KIND_LABEL.general : awaitingWants(request, today);
  const last = contactLine(request);

  function problem(): string | null {
    if (!outcome) return 'Choose what happened.';
    if (outcome === 'not_going_ahead') {
      if (!reason) return 'Choose why you are closing it.';
      if (reason === 'other' && !note.trim()) return 'Add a note for Other.';
    }
    if (asksReminder) {
      if (!reminder) return 'Choose when to call again, or No reminder.';
      if (reminder === 'date' && !date) return 'Pick a date.';
      if (reminder === 'date' && date < today) return 'Pick today or a later date.';
    }
    return null;
  }

  function followUpOn(): string | null {
    // If the booking is not finished, they stay on today's list instead of being forgotten.
    if (outcome === 'wants_to_book') return today;
    if (reminder === 'date') return date;
    const days = REMINDERS.find((r) => r.value === reminder)?.days;
    return days ? addDays(today, days) : null;
  }

  async function save() {
    const wrong = problem();
    if (wrong || !outcome) return setError(wrong);
    setBusy(true);
    setError(null);
    try {
      if (outcome === 'not_going_ahead') {
        await bookingService.closeEnquiry(request.id, reason!, note.trim() || null);
        onClosed(request);
        onClose();
        return;
      }
      await bookingService.logEnquiryContact({
        requestId: request.id,
        result: outcome === 'no_reply' ? 'no_reply' : 'spoke',
        note,
        followUpOn: followUpOn(),
      });
      if (outcome === 'no_reply' && onMessage) return setMissedCallSaved(true);
      onClose();
      if (outcome === 'wants_to_book') onBook(request);
    } catch (saveError) {
      setError(toFriendlyMessage(saveError));
    } finally {
      setBusy(false);
    }
  }

  if (missedCallSaved && onMessage) {
    const next = followUpOn();
    return (
      <SheetDialog
        open
        title="Saved"
        onClose={onClose}
        footer={
          <>
            <button type="button" className={btnSecondary} onClick={onClose}>
              Done
            </button>
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                onMessage({ ...request, lastContactResult: 'no_reply' });
                onClose();
              }}
            >
              Open WhatsApp
            </button>
          </>
        }
      >
        <p className="text-sm text-[var(--ink)]">
          {request.name} did not answer. {next ? `You will be reminded to call again on ${shortDay(next)}.` : 'No reminder is set.'}
        </p>
        <p className="mt-1 text-sm text-[var(--muted)]">Want to let them know you tried to call?</p>
      </SheetDialog>
    );
  }

  return (
    <SheetDialog
      open
      title={`What happened with ${request.name}?`}
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : outcome ? SAVE_LABEL[outcome] : 'Save'}
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--muted)]">
        <a href={telHref(request.phone)} className={linkChip}>
          {request.phone}
        </a>
        <span>{wants}</span>
      </div>
      {bookedNote && (
        <p className="mt-2 rounded-lg bg-[var(--amber-light)] px-3 py-2 text-sm font-medium text-[var(--amber-strong)]" data-testid="enquiry-booked-note">
          {bookedNote}
        </p>
      )}
      {request.notes && <p className="mt-1 text-sm text-[var(--ink)]">{request.notes}</p>}
      {last && (
        <div className="mt-2 rounded-lg bg-[var(--paper)] px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <span>
              Last contact: {last}
              {request.lastContactNote ? ` · ${request.lastContactNote}` : ''}
            </span>
            <button type="button" className={pillSmNeutral} aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
              {showHistory ? 'Hide' : 'All contacts'}
            </button>
          </div>
          {showHistory && <ContactHistoryList requestId={request.id} zone={zone} />}
        </div>
      )}

      <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="What happened">
        {OUTCOMES.map((o) => (question && o.value === 'not_going_ahead' ? { ...o, ...QUESTION_CLOSE } : bookedNote && o.value === 'wants_to_book' ? { ...o, hint: 'Books another appointment' } : o)).map(({ value, label, hint }) => (
          <button
            key={value}
            type="button"
            aria-label={label}
            aria-pressed={outcome === value}
            disabled={busy}
            className={`flex min-h-14 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left transition-colors ${
              outcome === value ? 'border-[var(--teal)] bg-[var(--teal-light)] ring-1 ring-[var(--teal)]' : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--paper)]'
            }`}
            onClick={() => {
              setOutcome(value);
              setError(null);
            }}
          >
            <span className={`text-sm font-semibold ${outcome === value ? 'text-[var(--teal-strong)]' : 'text-[var(--ink)]'}`}>{label}</span>
            <span className="text-xs text-[var(--muted)]">{hint}</span>
          </button>
        ))}
      </div>

      {asksReminder && (
        <div className="mt-4">
          <p className="text-xs font-medium text-[var(--muted)]">Remind me to call again</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Remind me to call again">
            {REMINDERS.map(({ value, label }) => (
              <button key={value} type="button" className={`${filterChip(reminder === value)} pointer-coarse:min-h-10 pointer-coarse:px-3`} aria-pressed={reminder === value} onClick={() => setPickedReminder(value)}>
                {label}
              </button>
            ))}
          </div>
          {reminder === 'date' && (
            <input type="date" aria-label="Reminder date" min={today} className={`${inputCls} mt-2 sm:w-48`} value={date} onChange={(event) => setDate(event.target.value)} />
          )}
          {reminder === 'none' && <p className="mt-1.5 text-xs text-[var(--muted)]">Nobody will be reminded, and the enquiry closes by itself later.</p>}
          {current && reminder !== 'date' && <p className="mt-1.5 text-xs text-[var(--muted)]">This replaces the reminder for {shortDay(current)}.</p>}
        </div>
      )}

      {outcome === 'not_going_ahead' && (
        <div className="mt-4">
          <p className="text-xs font-medium text-[var(--muted)]">Reason for closing. You can reopen it later.</p>
          <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Reason for closing">
            {CLOSE_REASONS.map(({ value, label }) => (
              <button key={value} type="button" className={`${filterChip(reason === value)} pointer-coarse:min-h-10 pointer-coarse:px-3`} aria-pressed={reason === value} onClick={() => setReason(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {outcome && (
        <div className="mt-4">
          <Field label={reason === 'other' && outcome === 'not_going_ahead' ? 'Note (required)' : 'Note (optional)'} htmlFor="enquiry-update-note">
            <textarea id="enquiry-update-note" rows={2} className={`${inputCls} h-auto py-2`} value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
        </div>
      )}
    </SheetDialog>
  );
}

/** Every contact recorded for an enquiry, newest first. Read online. */
function ContactHistoryList({ requestId, zone }: { requestId: UUID; zone?: string }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof bookingService.listEnquiryContacts>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    bookingService
      .listEnquiryContacts(requestId)
      .then((list) => live && setRows(list))
      .catch((e: unknown) => live && setError(toFriendlyMessage(e)));
    return () => {
      live = false;
    };
  }, [requestId]);
  if (error) return <p className="text-sm text-[var(--rust)]">{error}</p>;
  if (rows === null) return <p className="text-sm text-[var(--muted)]">Loading…</p>;
  if (rows.length === 0) return <p className="text-sm text-[var(--muted)]">No contact recorded yet.</p>;
  return (
    <ul className="divide-y divide-[var(--border)]" aria-label="Contacts">
      {rows.map((row) => (
        <li key={row.id} className="py-2 text-sm">
          <span className="font-medium text-[var(--ink)]">{CONTACT_RESULT_LABEL[row.result]}</span>
          <span className="text-xs text-[var(--muted)]"> · {new Date(row.contactedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) })}</span>
          {row.note && <span className="block text-xs text-[var(--ink)]">{row.note}</span>}
        </li>
      ))}
    </ul>
  );
}

/** The contact history of a Booked or Closed enquiry. */
export function ContactHistorySheet({ request, zone, onClose }: { request: AppointmentRequest; zone?: string; onClose: () => void }) {
  return (
    <SheetDialog
      open
      title={`Contact history: ${request.name}`}
      onClose={onClose}
      footer={
        <button type="button" className={btnSecondary} onClick={onClose}>
          Close
        </button>
      }
    >
      <ContactHistoryList requestId={request.id} zone={zone} />
    </SheetDialog>
  );
}

const TIME_OF_DAY_OPTIONS: { value: TimeOfDay | 'any'; label: string }[] = [
  { value: 'any', label: 'Any time' },
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'evening', label: 'Evening' },
];

/** A general enquiry has no day, time or therapist, so it cannot be booked. This turns it into an appointment request first. */
export function ChangeToAppointmentSheet({
  request,
  today,
  therapists,
  onClose,
  onChanged,
}: {
  request: AppointmentRequest;
  today: string;
  therapists: { id: UUID; name: string }[];
  onClose: () => void;
  /** The request as an appointment request, ready for the usual Book step. */
  onChanged: (request: AppointmentRequest) => void;
}) {
  const [preferredDate, setPreferredDate] = useState('');
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay | 'any'>('any');
  const [therapistId, setTherapistId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await bookingService.setEnquiryKind({
        requestId: request.id,
        preferredTherapistId: therapistId || null,
        preferredDate: preferredDate || null,
        preferredTimeOfDay: timeOfDay,
      });
      onChanged({
        ...request,
        kind: 'appointment',
        preferredTherapistId: therapistId || null,
        preferredDate: preferredDate || null,
        preferredTimeOfDay: timeOfDay,
      });
    } catch (saveError) {
      setError(toFriendlyMessage(saveError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      title="Change to appointment request"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy}>
            {busy ? 'Changing…' : 'Change and book'}
          </button>
        </>
      }
    >
      <p className="text-sm text-[var(--muted)]">
        {request.name} asked a question. To book a time, this becomes an appointment request first. Needs a connection.
      </p>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Preferred day (empty = any day)" htmlFor="enquiry-kind-day">
          <input id="enquiry-kind-day" type="date" min={today} className={inputCls} value={preferredDate} onChange={(event) => setPreferredDate(event.target.value)} />
        </Field>
        <Field label="Time of day" htmlFor="enquiry-kind-time">
          <select id="enquiry-kind-time" className={inputCls} value={timeOfDay} onChange={(event) => setTimeOfDay(event.target.value as TimeOfDay | 'any')}>
            {TIME_OF_DAY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {therapists.length > 0 && (
        <div className="mt-3">
          <Field label="Preferred therapist" htmlFor="enquiry-kind-therapist">
            <select id="enquiry-kind-therapist" className={inputCls} value={therapistId} onChange={(event) => setTherapistId(event.target.value)}>
              <option value="">Any</option>
              {therapists.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}
    </SheetDialog>
  );
}

/**
 * The state and sheets behind the row actions, shared by the Workspace card and the Schedule panel so both behave the
 * same. `bookRequest` goes straight to `onBook` for an appointment request; a general enquiry opens the change step
 * first and books afterwards. `reopenRequest` needs no sheet. Render `sheets` once, anywhere in the page.
 */
export function useEnquiryActions({
  today,
  zone,
  therapists,
  onBook,
  onClosed,
  onMessage,
  canMessage = () => true,
  bookedNoteFor,
}: {
  today: string;
  /** The clinic's time zone, for the times in the contact history. */
  zone?: string;
  therapists: { id: UUID; name: string }[];
  onBook: (request: AppointmentRequest) => void;
  onClosed?: (request: AppointmentRequest) => void;
  /** Opens the WhatsApp for a row; offered after No reply. */
  onMessage?: (request: AppointmentRequest) => void;
  /** False when this number belongs to a patient who asked not to be messaged. */
  canMessage?: (request: AppointmentRequest) => boolean;
  /** The same "Already booked for …" the row shows. */
  bookedNoteFor?: (request: AppointmentRequest) => string | null;
}): {
  updateRequest: (request: AppointmentRequest) => void;
  historyRequest: (request: AppointmentRequest) => void;
  bookRequest: (request: AppointmentRequest) => void;
  reopenRequest: (request: AppointmentRequest) => void;
  sheets: ReactNode;
} {
  const [updating, setUpdating] = useState<AppointmentRequest | null>(null);
  const [viewingHistory, setViewingHistory] = useState<AppointmentRequest | null>(null);
  const [changing, setChanging] = useState<AppointmentRequest | null>(null);

  const bookRequest = (request: AppointmentRequest) => (isAppointmentRequest(request) ? onBook(request) : setChanging(request));

  const sheets = (
    <>
      {updating && (
        <UpdateEnquirySheet
          key={updating.id}
          request={updating}
          today={today}
          zone={zone}
          onClose={() => setUpdating(null)}
          onBook={bookRequest}
          onClosed={(request) => onClosed?.(request)}
          onMessage={onMessage && canMessage(updating) ? onMessage : undefined}
          bookedNote={bookedNoteFor?.(updating) ?? null}
        />
      )}
      {viewingHistory && <ContactHistorySheet key={viewingHistory.id} request={viewingHistory} zone={zone} onClose={() => setViewingHistory(null)} />}
      {changing && (
        <ChangeToAppointmentSheet
          key={changing.id}
          request={changing}
          today={today}
          therapists={therapists}
          onClose={() => setChanging(null)}
          onChanged={(request) => {
            setChanging(null);
            onBook(request);
          }}
        />
      )}
    </>
  );

  return {
    updateRequest: setUpdating,
    historyRequest: setViewingHistory,
    bookRequest,
    reopenRequest: (request) => {
      bookingService.reopenEnquiry(request.id, reopenFollowUp(request, today)).catch((error: unknown) => notify.error(toFriendlyMessage(error)));
    },
    sheets,
  };
}
