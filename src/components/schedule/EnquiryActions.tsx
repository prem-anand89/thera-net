import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Field, SheetDialog, btnPrimary, btnSecondary, filterChip, inputCls } from '@/components/ui';
import { bookingService, repos } from '@/services';
import { notify } from '@/lib/notify';
import { toFriendlyMessage } from '@/lib/errors';
import { CLOSE_REASONS, CONTACT_RESULT_LABEL, isAppointmentRequest, reopenFollowUp } from '@/domain/enquiry';
import { addDays } from '@/domain/schedule';
import type { TimeOfDay } from '@/domain/waitlistMatch';
import type { AppointmentRequest, EnquiryCloseReason, EnquiryContactResult, ReferringSourceItem, UUID } from '@/domain/types';

/** The clinic's Referral sources (Settings → General): all of them for names on rows, the active ones for the Source dropdown. */
export function useReferralSources(clinicId: UUID): { all: ReferringSourceItem[]; active: ReferringSourceItem[]; nameFor: (id: string | null | undefined) => string | null } {
  const all = useLiveQuery(() => repos.referringSourceCatalog.list(clinicId, true), [clinicId]);
  return useMemo(() => {
    const list = all ?? [];
    const byId = new Map(list.map((s) => [s.id, s.name]));
    return { all: list, active: list.filter((s) => s.active), nameFor: (id) => (id ? byId.get(id) ?? null : null) };
  }, [all]);
}

/** "Contacted": how did it go? Only the latest result is kept, with an optional note and follow-up date. Online only. */
export function ContactedSheet({ request, today, onClose }: { request: AppointmentRequest; today: string; onClose: () => void }) {
  const [result, setResult] = useState<EnquiryContactResult | null>(null);
  const [note, setNote] = useState('');
  const [followUpOn, setFollowUpOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!result) return setError('Choose how it went.');
    setBusy(true);
    setError(null);
    try {
      await bookingService.logEnquiryContact({ requestId: request.id, result, note, followUpOn: followUpOn || null });
      onClose();
    } catch (saveError) {
      setError(toFriendlyMessage(saveError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      title="How did it go?"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} onClick={() => void save()} disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <p className="text-sm text-[var(--muted)]">{request.name}. Needs a connection.</p>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Result">
        {(['spoke', 'no_reply'] as const).map((value) => (
          <button key={value} type="button" className={filterChip(result === value)} aria-pressed={result === value} onClick={() => setResult(value)}>
            {CONTACT_RESULT_LABEL[value]}
          </button>
        ))}
      </div>
      <div className="mt-3">
        <Field label="Note (optional)" htmlFor="enquiry-contact-note">
          <textarea id="enquiry-contact-note" rows={2} className={`${inputCls} h-auto py-2`} value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Follow up quickly">
        {[
          { label: 'Tomorrow', days: 1 },
          { label: 'In 3 days', days: 3 },
          { label: 'In a week', days: 7 },
        ].map(({ label, days }) => (
          <button
            key={label}
            type="button"
            className={filterChip(followUpOn === addDays(today, days))}
            aria-pressed={followUpOn === addDays(today, days)}
            onClick={() => setFollowUpOn(followUpOn === addDays(today, days) ? '' : addDays(today, days))}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-3">
        <Field label="Follow up on (optional)" htmlFor="enquiry-follow-up">
          <input id="enquiry-follow-up" type="date" min={today} className={inputCls} value={followUpOn} onChange={(event) => setFollowUpOn(event.target.value)} />
        </Field>
      </div>
    </SheetDialog>
  );
}

/** Every contact recorded for an enquiry, newest first. Online only. */
export function ContactHistorySheet({ request, onClose }: { request: AppointmentRequest; onClose: () => void }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof bookingService.listEnquiryContacts>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    bookingService
      .listEnquiryContacts(request.id)
      .then((list) => live && setRows(list))
      .catch((e: unknown) => live && setError(toFriendlyMessage(e)));
    return () => {
      live = false;
    };
  }, [request.id]);
  return (
    <SheetDialog
      open
      title="Contact history"
      onClose={onClose}
      error={error}
      footer={
        <button type="button" className={btnSecondary} onClick={onClose}>
          Close
        </button>
      }
    >
      <p className="text-sm text-[var(--muted)]">{request.name}. Needs a connection.</p>
      {rows === null && !error && <p className="mt-3 text-sm text-[var(--muted)]">Loading…</p>}
      {rows?.length === 0 && <p className="mt-3 text-sm text-[var(--muted)]">No contact recorded yet.</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-3 divide-y divide-[var(--border)]" aria-label="Contacts">
          {rows.map((row) => (
            <li key={row.id} className="py-2 text-sm">
              <span className="font-medium text-[var(--ink)]">{CONTACT_RESULT_LABEL[row.result]}</span>
              <span className="text-xs text-[var(--muted)]"> · {new Date(row.contactedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
              {row.note && <span className="block text-xs text-[var(--ink)]">{row.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </SheetDialog>
  );
}

/** Close enquiry: one tap on a reason closes it. Other asks for a note first. Online only. */
export function CloseEnquirySheet({
  request,
  onClose,
  onClosed,
}: {
  request: AppointmentRequest;
  onClose: () => void;
  onClosed: (request: AppointmentRequest) => void;
}) {
  const [otherChosen, setOtherChosen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function close(reason: Exclude<EnquiryCloseReason, 'lapsed'>) {
    if (reason === 'other' && !note.trim()) return setError('Add a note for Other.');
    setBusy(true);
    setError(null);
    try {
      await bookingService.closeEnquiry(request.id, reason, reason === 'other' ? note : null);
      onClosed(request);
      onClose();
    } catch (closeError) {
      setError(toFriendlyMessage(closeError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetDialog
      open
      title="Close enquiry"
      onClose={onClose}
      busy={busy}
      error={error}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {otherChosen && (
            <button type="button" className={btnPrimary} onClick={() => void close('other')} disabled={busy || !note.trim()}>
              {busy ? 'Closing…' : 'Close enquiry'}
            </button>
          )}
        </>
      }
    >
      <p className="text-sm text-[var(--muted)]">
        {request.name}. Choose why. You can reopen this later. Needs a connection.
      </p>
      <ul className="mt-3 space-y-1.5" aria-label="Reason">
        {CLOSE_REASONS.map((reason) => (
          <li key={reason.value}>
            <button
              type="button"
              disabled={busy}
              aria-pressed={reason.value === 'other' ? otherChosen : undefined}
              className={`flex min-h-11 w-full items-center rounded-lg border px-3 text-left text-sm font-medium transition-colors disabled:opacity-50 ${
                reason.value === 'other' && otherChosen
                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)]'
              }`}
              onClick={() => (reason.value === 'other' ? setOtherChosen(true) : void close(reason.value))}
            >
              {reason.label}
            </button>
          </li>
        ))}
      </ul>
      {otherChosen && (
        <div className="mt-3">
          <Field label="Note (required)" htmlFor="enquiry-close-note">
            <textarea id="enquiry-close-note" rows={2} className={`${inputCls} h-auto py-2`} value={note} onChange={(event) => setNote(event.target.value)} autoFocus />
          </Field>
        </div>
      )}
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
  const [preferredDate, setPreferredDate] = useState(today);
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
        <Field label="Preferred day" htmlFor="enquiry-kind-day">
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
  therapists,
  onBook,
  onClosed,
}: {
  today: string;
  therapists: { id: UUID; name: string }[];
  onBook: (request: AppointmentRequest) => void;
  onClosed?: (request: AppointmentRequest) => void;
}): {
  contactRequest: (request: AppointmentRequest) => void;
  historyRequest: (request: AppointmentRequest) => void;
  closeRequest: (request: AppointmentRequest) => void;
  bookRequest: (request: AppointmentRequest) => void;
  reopenRequest: (request: AppointmentRequest) => void;
  sheets: ReactNode;
} {
  const [contacting, setContacting] = useState<AppointmentRequest | null>(null);
  const [closing, setClosing] = useState<AppointmentRequest | null>(null);
  const [viewingHistory, setViewingHistory] = useState<AppointmentRequest | null>(null);
  const [changing, setChanging] = useState<AppointmentRequest | null>(null);

  const sheets = (
    <>
      {contacting && <ContactedSheet key={contacting.id} request={contacting} today={today} onClose={() => setContacting(null)} />}
      {viewingHistory && <ContactHistorySheet key={viewingHistory.id} request={viewingHistory} onClose={() => setViewingHistory(null)} />}
      {closing && (
        <CloseEnquirySheet key={closing.id} request={closing} onClose={() => setClosing(null)} onClosed={(request) => onClosed?.(request)} />
      )}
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
    contactRequest: setContacting,
    historyRequest: setViewingHistory,
    closeRequest: setClosing,
    bookRequest: (request) => (isAppointmentRequest(request) ? onBook(request) : setChanging(request)),
    reopenRequest: (request) => {
      bookingService.reopenEnquiry(request.id, reopenFollowUp(request, today)).catch((error: unknown) => notify.error(toFriendlyMessage(error)));
    },
    sheets,
  };
}
